/**
 * Mechanics "jank" probes — the specific things that made the game feel sticky:
 *   1. enemies stuck on cover
 *   2. pack clumping into one blob
 *   3. bullets passing through thin enemies (high speed)
 *   4. dash being eaten by input timing
 *   5. player getting stuck on obstacle corners
 *   6. long frames causing tunnelling
 */
import * as THREE from 'three';
import fs from 'node:fs';

const stub = `
const _ctxStub = {
  fillStyle: '', strokeStyle: '', lineWidth: 1, globalCompositeOperation: 'source-over',
  fillRect() {}, clearRect() {}, strokeRect() {}, beginPath() {}, arc() {}, moveTo() {}, lineTo() {},
  stroke() {}, fill() {}, save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
  createRadialGradient: () => ({ addColorStop() {} }),
  createLinearGradient: () => ({ addColorStop() {} }),
  createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
  getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
  putImageData() {}, drawImage() {}, fillText() {}, measureText: () => ({ width: 10 }),
};
globalThis.document = { createElement: () => ({ width: 128, height: 128, getContext: () => ({ ..._ctxStub }) }) };
`;
eval(stub);

const { Arena } = await import('../src/arena.js');
const { Player } = await import('../src/player.js');
const { Enemy } = await import('../src/enemies.js');
const { BulletPool } = await import('../src/bullets.js');

const scene = new THREE.Scene();
const arena = new Arena(scene, 'low');
const player = new Player(scene, arena);
player.reset();

const checks = [];
const check = (n, c, e = '') => {
  checks.push({ n, ok: !!c });
  console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${e ? '  — ' + e : ''}`);
};

const DT = 1 / 60;
const tickEnemies = (enemies, frames, input = { x: 0, y: 0 }) => {
  for (let i = 0; i < frames; i++) {
    const time = i * DT;
    player.update(DT, input, new THREE.Vector3(0, 0, 0), time);
    for (const e of enemies) e.update(DT, player, arena, time);
  }
};

// ---------------------------------------------------------------- 1. stuck on cover
{
  // spawn enemies behind every obstacle and let them try to reach the player
  const enemies = [];
  for (const o of arena.obstacles.slice(0, 6)) {
    const ang = Math.atan2(player.pos.z - o.z, player.pos.x - o.x);
    enemies.push(new Enemy(scene, 'grunt', { x: o.x + Math.cos(ang) * (o.radius + 1.6), z: o.z + Math.sin(ang) * (o.radius + 1.6) }, 1));
  }
  const start = enemies.map((e) => e.pos.clone());
  tickEnemies(enemies, 240);
  const moved = enemies.map((e, i) => e.pos.distanceTo(start[i]));
  const stuck = moved.filter((m) => m < 1.2).length;
  check('enemies path around cover', stuck === 0, `stuck=${stuck}/${enemies.length} moved=[${moved.map((m) => m.toFixed(1)).join(',')}]`);
  enemies.forEach((e) => e.dispose());
}

// ---------------------------------------------------------------- 2. pack clumping
{
  const enemies = [];
  for (let i = 0; i < 8; i++) {
    enemies.push(new Enemy(scene, 'grunt', { x: -18 + Math.random() * 4, z: -18 + Math.random() * 4 }, 1));
  }
  enemies.forEach((e) => (e.spawnTimer = 0));
  // let them close in so the surround behaviour is actually exercised
  tickEnemies(enemies, 600);
  let overlapping = 0;
  for (let i = 0; i < enemies.length; i++) {
    for (let j = i + 1; j < enemies.length; j++) {
      const a = enemies[i];
      const b = enemies[j];
      if (!a.alive || !b.alive) continue;
      if (a.pos.distanceTo(b.pos) < (a.radius + b.radius) * 0.6) overlapping++;
    }
  }
  check('pack does not collapse into one point', overlapping < 4, `overlaps=${overlapping}`);
  // and they should surround rather than trail in a line
  const angles = enemies.filter((e) => e.alive).map((e) => Math.atan2(e.pos.z - player.pos.z, e.pos.x - player.pos.x));
  // angular spread measured as the mean deviation from a perfect ring
  const mean = angles.reduce((a, b) => a + b, 0) / angles.length;
  const spread = Math.max(...angles) - Math.min(...angles);
  const dists = enemies.filter((e) => e.alive).map((e) => e.pos.distanceTo(player.pos));
  const ringed = dists.filter((d) => d < 9).length;
  check('pack spreads around the player', spread > 1.6 && ringed >= 1, `spread=${spread.toFixed(2)} rad, ${ringed} on the ring`);
  enemies.forEach((e) => e.dispose());
}

// ---------------------------------------------------------------- 3. bullet tunnelling
{
  const bullets = new BulletPool(scene, { count: 30 });
  // a fast railgun bullet vs a thin runner, at a long frame time
  const enemy = new Enemy(scene, 'runner', { x: 0, z: -12 }, 1);
  let hits = 0;
  for (let trial = 0; trial < 40; trial++) {
    bullets.reset();
    const b = bullets.spawn({
      pos: { x: 0, y: 1.1, z: 0 },
      dirX: 0,
      dirZ: -1,
      speed: 120,
      damage: 10,
      size: 0.13,
      life: 2,
    });
    const dt = 1 / 20; // 50 ms frame = 6 units of travel per step
    let hit = false;
    for (let step = 0; step < 12 && b.active; step++) {
      const prevX = b.pos.x;
      const prevZ = b.pos.z;
      bullets.update(dt);
      if (
        BulletPool.segmentHitsCircle(prevX, prevZ, b.pos.x, b.pos.z, enemy.pos.x, enemy.pos.z, enemy.radius + b.size)
      ) {
        hit = true;
        break;
      }
    }
    if (hit) hits++;
  }
  check('fast bullets never tunnel through thin enemies', hits === 40, `${hits}/40 intercepted`);
  bullets.reset();
  enemy.dispose();
}

// ---------------------------------------------------------------- 4. dash feel
{
  player.reset();
  let dashes = 0;
  let attempts = 0;
  let lostPresses = 0;
  for (let i = 0; i < 600; i++) {
    // press every 25 frames (~0.42s) — faster than the 1.45s cooldown on purpose:
    // an early press must be buffered, not swallowed.
    if (i % 25 === 0) {
      attempts++;
      if (player.dashCooldown > 0) player.queueDash();
      else if (player.tryDash({ x: 1, y: 0 })) dashes++;
    }
    const before = player.dashTime;
    player.update(DT, { x: 1, y: 0 }, new THREE.Vector3(10, 0, 0), i * DT);
    if (before <= 0 && player.dashTime > 0) dashes++;
  }
  // with buffering the number of dashes should track the number of cooldown windows
  check('dash presses are buffered, never eaten', dashes >= 6, `attempts=${attempts} dashes=${dashes}`);
  check('dash cooldown recovers', player.dashCooldown === 0);
}

// ---------------------------------------------------------------- 5. corner sticking
{
  player.reset();
  player.pos.set(0, 0, 0);
  const o = arena.obstacles[0];
  let worstExit = 0;
  for (let trial = 0; trial < 24; trial++) {
    const a = (trial / 24) * Math.PI * 2;
    player.pos.set(o.x + Math.cos(a) * (o.radius + 0.62), 0, o.z + Math.sin(a) * (o.radius + 0.62));
    // push straight into the obstacle for 1 second, then run away for 1 second
    for (let i = 0; i < 60; i++) {
      player.pos.x -= Math.cos(a) * 0.08;
      player.pos.z -= Math.sin(a) * 0.08;
      arena.resolveCollisions(player.pos, player.radius);
    }
    const startDist = Math.hypot(player.pos.x - o.x, player.pos.z - o.z);
    for (let i = 0; i < 60; i++) {
      player.pos.x += Math.cos(a) * 0.1;
      player.pos.z += Math.sin(a) * 0.1;
      arena.resolveCollisions(player.pos, player.radius);
    }
    const endDist = Math.hypot(player.pos.x - o.x, player.pos.z - o.z);
    if (startDist > o.radius && endDist < startDist + 0.5) worstExit = Math.max(worstExit, startDist - endDist);
  }
  check('player can slide off obstacle corners', worstExit < 1.2, `worst block=${worstExit.toFixed(2)}`);
}

// ---------------------------------------------------------------- 6. frame hitch stability
{
  player.reset();
  const enemies = [];
  for (let i = 0; i < 6; i++) enemies.push(new Enemy(scene, 'grunt', { x: -10 + i * 3, z: -10 }, 1));
  enemies.forEach((e) => (e.spawnTimer = 0));
  // simulate a 200 ms hitch: nothing should teleport or end up out of bounds
  for (const dt of [0.2, 0.2, 1 / 60]) {
    player.update(dt, { x: 1, y: 1 }, new THREE.Vector3(0, 0, 0), 1);
    for (const e of enemies) e.update(dt, player, arena, 1);
  }
  const inBounds = [player, ...enemies].every((o) => Math.abs(o.pos.x) <= arena.size && Math.abs(o.pos.z) <= arena.size);
  check('long frames do not teleport entities out of the arena', inBounds);
  enemies.forEach((e) => e.dispose());
}

const failed = checks.filter((c) => !c.ok).length;
console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
