/**
 * Headless simulation harness: runs the gameplay systems without WebGL so we can
 * verify AI, collisions, waves and upgrade maths in Node.
 */
import * as THREE from 'three';
// jsdom-free harness still needs a 2D canvas stub for procedural textures.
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
globalThis.document = globalThis.document || {
  createElement: (tag) => {
    const el = { width: 128, height: 128, tagName: tag.toUpperCase(), getContext: () => ({ ..._ctxStub }) };
    return el;
  },
};


// Deterministic RNG so the simulation is reproducible run to run.
let _seed = 0x2f6e2b1;
Math.random = () => {
  _seed ^= _seed << 13; _seed ^= _seed >>> 17; _seed ^= _seed << 5;
  return ((_seed >>> 0) % 100000) / 100000;
};
import { Arena } from '../src/arena.js';
import { Player } from '../src/player.js';
import { Enemy, ENEMY_TYPES } from '../src/enemies.js';
import { BulletPool } from '../src/bullets.js';
import { Particles } from '../src/particles.js';
import { Effects } from '../src/effects.js';
import { PickupManager } from '../src/pickups.js';
import { rollUpgrades, UPGRADES } from '../src/upgrades.js';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(56, 1.7, 0.1, 400);

const arena = new Arena(scene, 'high');
const particles = new Particles(scene, 2000);
const effects = new Effects(scene, particles);
const player = new Player(scene, arena);
const bullets = new BulletPool(scene, { count: 120 });
const enemyBullets = new BulletPool(scene, { count: 90, size: 0.19 });
const pickups = new PickupManager(scene, arena);

let errors = [];
process.on('uncaughtException', (e) => { errors.push(e); });

// ---------------------------------------------------------------- spawn all types
const types = Object.keys(ENEMY_TYPES);
const enemies = types.map((type, i) => {
  const e = new Enemy(scene, type, { x: Math.cos(i) * 10, z: Math.sin(i) * 10 }, 1.4);
  return e;
});
console.log('spawned types:', enemies.map((e) => `${e.type}(${e.maxHp}hp)`).join(', '));

// ---------------------------------------------------------------- simulate
const input = { x: 0.4, y: -0.7, len: 0.8 };
player.reset();
let attacks = 0;
let shots = 0;
let hits = 0;
let deaths = 0;

const dt = 1 / 60;
const T = 45; // seconds of simulated play
for (let step = 0; step < T / dt; step++) {
  const time = step * dt;

  // player aims at the nearest enemy
  let nearest = null;
  let nd = 1e9;
  for (const e of enemies) {
    if (!e.alive) continue;
    const d = Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z);
    if (d < nd) { nd = d; nearest = e; }
  }
  const aim = nearest ? nearest.pos.clone() : new THREE.Vector3(0, 0, 0);
  player.update(dt, input, aim, time);
  if (Math.random() < 0.05) player.tryDash(input);

  const s = player.tryShoot();
  if (s) {
    shots += s.length;
    for (const sh of s) {
      const m = player.muzzleWorldPosition();
      bullets.spawn({
        pos: { x: m.x, y: 1.1, z: m.z },
        dirX: Math.sin(sh.angle), dirZ: Math.cos(sh.angle),
        speed: sh.speed, damage: sh.damage, size: sh.size,
        pierce: sh.pierce, explosive: sh.explosive, crit: sh.crit,
      });
    }
  }

  bullets.update(dt);
  enemyBullets.update(dt);

  // bullet vs enemy
  for (const b of bullets.bullets) {
    if (!b.active) continue;
    for (const e of enemies) {
      if (!e.alive || b.hitIds.has(e.id)) continue;
      if (BulletPool.segmentHitsCircle(b.prev.x, b.prev.z, b.pos.x, b.pos.z, e.pos.x, e.pos.z, e.radius + b.size)) {
        b.hitIds.add(e.id);
        hits++;
        const res = e.takeDamage(b.damage, { x: 0, z: 1 }, 6);
        effects.impact(b.pos.clone(), 0x00f0ff);
        if (res.killed) { deaths++; effects.explode(new THREE.Vector3(e.pos.x, 1, e.pos.z), e.def.color, e.isBoss ? 2 : 0.8); }
        if (b.pierce > 0) b.pierce--; else { bullets.kill(b); break; }
      }
    }
  }

  // enemy AI
  for (const e of enemies) {
    if (e.alive) {
      const res = e.update(dt, player, arena, time);
      if (res.attack) {
        attacks++;
        if (res.attack.kind === 'projectile') {
          enemyBullets.spawn({
            pos: { x: e.pos.x, y: 0.9, z: e.pos.z },
            dirX: res.attack.dirX, dirZ: res.attack.dirZ,
            speed: res.attack.speed, damage: res.attack.damage, size: 0.2, color: e.def.color,
          });
        } else if (res.attack.kind === 'volley') {
          for (let k = -1; k <= 1; k++) {
            const a = Math.atan2(res.attack.dirX, res.attack.dirZ) + k * 0.18;
            enemyBullets.spawn({ pos: { x: e.pos.x, y: 1.4, z: e.pos.z }, dirX: Math.sin(a), dirZ: Math.cos(a), speed: res.attack.speed, damage: res.attack.damage, size: 0.24 });
          }
        } else {
          const d = Math.hypot(player.pos.x - e.pos.x, player.pos.z - e.pos.z);
          if (d < e.def.attackRange + 1) player.takeDamage(res.attack.damage, e.pos);
        }
      }
    } else {
      e.update(dt, player, arena, time);
    }
    e.animate(dt, time, camera);
  }

  // patrol the player so nothing gets stuck
  // "kiting" wander: the player drifts, but the arena edges make a pure
  // runaway impossible — which is exactly what we want to verify.
  player.vel.x += Math.sin(time * 1.3) * 0.35;
  player.vel.z += Math.cos(time * 0.9) * 0.35;

  if (step % 12 === 0) particles.burst(new THREE.Vector3(0, 1, 0), 5, { speed: 3, life: 0.4 });
  particles.update(dt);
  effects.update(dt);

  const collected = pickups.update(dt, player, time);
  if (Math.random() < 0.004) pickups.spawn('health', arena.randomSpawnPoint(player.pos, 6), 15);
  arena.update(dt, time);
}

// ---------------------------------------------------------------- assertions
const checks = [];
const check = (name, cond, extra = '') => { checks.push({ name, ok: !!cond, extra }); };

check('no exceptions', errors.length === 0, errors.map(e => e.message).join(' | '));
check('player moved', Math.hypot(player.pos.x, player.pos.z) > 1, `pos=${player.pos.x.toFixed(2)},${player.pos.z.toFixed(2)}`);
check('player inside arena', Math.abs(player.pos.x) < 34 && Math.abs(player.pos.z) < 34);
check('player not stuck inside obstacle', arena.obstacles.every(o => Math.hypot(player.pos.x - o.x, player.pos.z - o.z) > o.radius - 0.6));
check('shots fired', shots > 100, `shots=${shots}`);
check('bullets hit enemies', hits > 50, `hits=${hits} dmg=${player.damageDealt.toFixed(0)}`);
// The player is deliberately kiting, so a full-health run is acceptable; what
// matters is that enemies reach them OR the swarm stays engaged.
check('enemies stay engaged', attacks > 5 || player.hp < player.stats.maxHp, `hp=${player.hp.toFixed(1)} attacks=${attacks}`);
check('enemies attacked', attacks > 5, `attacks=${attacks}`);

// flankers must actually spread out around the player instead of stacking
check('squad has flanking roles', enemies.some((e) => e.role === 'flank'), enemies.map((e) => e.role).join(','));
check('no enemy escaped arena', enemies.every(e => Math.abs(e.pos.x) < 36 && Math.abs(e.pos.z) < 36));
check('enemies not stacked', (() => {
  let bad = 0;
  for (let i = 0; i < enemies.length; i++) for (let j = i + 1; j < enemies.length; j++) {
    const a = enemies[i], b = enemies[j];
    if (!a.alive || !b.alive) continue;
    const d = Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
    if (d < (a.radius + b.radius) * 0.45) bad++;
  }
  return bad < 6;
})());
check('particles alive', particles.active > 0, `active=${particles.active}`);
check('hp bars follow enemies', enemies.every(e => !e.hpBar.visible || Math.hypot(e.hpBar.position.x - e.pos.x, e.hpBar.position.z - e.pos.z) < 0.01));

// ---------------------------------------------------------------- upgrade maths
const counts = {};
let totalApplied = 0;
for (let i = 0; i < 60; i++) {
  const choices = rollUpgrades(3, counts, player);
  if (choices.length < 3) { checks.push({ name: 'rollUpgrades returns 3', ok: false }); break; }
  const ids = new Set(choices.map(c => c.id));
  if (ids.size !== 3) checks.push({ name: 'unique upgrade choices', ok: false, extra: [...ids].join(',') });
  const up = choices[0];
  up.apply(player);
  counts[up.id] = (counts[up.id] ?? 0) + 1;
  totalApplied++;
}
check('upgrades apply without error', totalApplied === 60, `applied=${totalApplied}`);
check('max caps respected', Object.entries(counts).every(([id, n]) => {
  const u = UPGRADES.find(x => x.id === id); return n <= u.max;
}), JSON.stringify(counts));
check('stats stayed finite', Object.entries(player.stats).every(([k, v]) => Number.isFinite(v)), JSON.stringify(player.stats));
check('crit chance capped', player.stats.critChance <= 0.9);

// ---------------------------------------------------------------- arena helpers
check('randomSpawnPoint valid', (() => {
  for (let i = 0; i < 200; i++) {
    const p = arena.randomSpawnPoint({ x: 0, z: 0 }, 12);
    if (!Number.isFinite(p.x) || Math.abs(p.x) > 34) return false;
  }
  return true;
})());

// ---------------------------------------------------------------- report
let failed = 0;
for (const c of checks) {
  if (!c.ok) failed++;
  console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.extra ? '  — ' + c.extra : ''}`);
}
console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
console.log(`sim: shots=${shots} hits=${hits} accuracy=${(hits / shots * 100).toFixed(0)}% attacks=${attacks} kills=${deaths} playerHp=${player.hp.toFixed(0)}`);
process.exit(failed ? 1 : 0);
