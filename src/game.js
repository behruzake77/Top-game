import * as THREE from 'three';
import { Arena } from './arena.js';
import { Player } from './player.js';
import { Enemy, ENEMY_TYPES } from './enemies.js';
import { BulletPool } from './bullets.js';
import { Particles } from './particles.js';
import { Effects } from './effects.js';
import { PickupManager } from './pickups.js';
import { rollUpgrades } from './upgrades.js';
import { clamp, damp, lerp, rand, weightedPick, t } from './utils.js';

const CAMERA_OFFSET = new THREE.Vector3(0, 12.5, 13.5);
const CAMERA_LOOK = new THREE.Vector3(0, 1.1, 0);

/**
 * Wave composition. Each wave scales enemy count, HP and damage.
 */
function buildWave(wave) {
  const spawns = [];
  const budget = 6 + wave * 2.6 + Math.pow(wave, 1.35);

  const pool = [];
  if (wave >= 1) pool.push({ type: 'grunt', weight: 100, cost: 1 });
  if (wave >= 2) pool.push({ type: 'runner', weight: 65, cost: 1 });
  if (wave >= 3) pool.push({ type: 'shooter', weight: 55, cost: 1.6 });
  if (wave >= 4) pool.push({ type: 'tank', weight: 42, cost: 2.6 });
  if (wave >= 6) pool.push({ type: 'lancer', weight: 40, cost: 2.2 });

  // Bias variety by wave so later waves feel different.
  let remaining = budget;
  let guard = 0;
  while (remaining > 0.9 && guard++ < 200) {
    const choice = weightedPick(pool);
    if (choice.cost > remaining + 0.5) {
      // fall back to the cheapest option
      const cheapest = pool.reduce((a, b) => (a.cost <= b.cost ? a : b));
      spawns.push(cheapest.type);
      remaining -= cheapest.cost;
      continue;
    }
    spawns.push(choice.type);
    remaining -= choice.cost;
  }

  return spawns;
}

export class Game {
  constructor({ canvas, audio, save, callbacks, createRenderer }) {
    this.canvas = canvas;
    this.audio = audio;
    this.save = save;
    this.cb = callbacks; // { onHud, onToast, onLevelUp, onGameOver, onWave, onHit }

    this.quality = save.data.quality || 'high';
    this.state = 'menu'; // menu | waveIntro | playing | paused | upgrade | dead

    this.renderer =
      createRenderer?.(canvas, this.quality) ??
      new THREE.WebGLRenderer({
        canvas,
        antialias: this.quality !== 'low',
        powerPreference: 'high-performance',
      });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.quality === 'high' ? 2 : 1.25));
    this.renderer.shadowMap.enabled = this.quality === 'high';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x05060f, 0.0125);

    this.camera = new THREE.PerspectiveCamera(56, 1, 0.1, 420);
    this.cameraTarget = new THREE.Vector3();

    this.arena = new Arena(this.scene, this.quality);
    this.particles = new Particles(this.scene, this.quality === 'high' ? 2600 : 1300);
    this.effects = new Effects(this.scene, this.particles);
    this.player = new Player(this.scene, this.arena);
    this.bullets = new BulletPool(this.scene, { count: 120, color: 0x00f0ff, size: 0.16 });
    this.enemyBullets = new BulletPool(this.scene, { count: 90, color: 0xff8a3c, size: 0.19 });
    this.pickups = new PickupManager(this.scene, this.arena);

    this.enemies = [];
    this.pendingSpawns = [];
    this.raycaster = new THREE.Raycaster();
    this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    // Where the bullets are actually going (laser sight + ground reticle).
    this.aimLine = new THREE.Mesh(
      new THREE.PlaneGeometry(0.045, 1),
      new THREE.MeshBasicMaterial({
        color: 0x00f0ff,
        transparent: true,
        opacity: 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.aimLine.rotation.x = -Math.PI / 2;
    this.scene.add(this.aimLine);

    this.reticle = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.56, 24),
      new THREE.MeshBasicMaterial({
        color: 0x00f0ff,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.reticle.rotation.x = -Math.PI / 2;
    this.scene.add(this.reticle);
    this.aimPoint = new THREE.Vector3(0, 0, 0);
    this.tmpVec = new THREE.Vector3();

    this.time = 0;
    this.runTime = 0;
    this.score = 0;
    this.kills = 0;
    this.level = 1;
    this.xp = 0;
    this.xpNeeded = 26;
    this.wave = 0;
    this.waveState = 'idle';
    this.waveTimer = 0;
    this.spawnQueue = [];
    this.spawnTimer = 0;
    this.shakeAmount = 0;
    this.overdrive = 0;
    this.shield = 0;
    this.bossActive = null;
    this.upgradeChoices = [];
    this.upgradeTaken = {};
    this.pendingLevelUps = 0;
    this.hitStop = 0;

    this._boundLoop = this.loop.bind(this);
    this._lastTime = performance.now();
    this._camPos = CAMERA_OFFSET.clone();
    this._camLook = CAMERA_LOOK.clone();
    this._hudTick = 0;

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  /* ------------------------------------------------------------------ */
  /* Lifecycle                                                           */
  /* ------------------------------------------------------------------ */
  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    const aspect = w / h;
    // widen FOV on portrait phones so the arena stays readable
    this.camera.fov = aspect < 0.85 ? 72 : 56;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  setQuality(q) {
    this.quality = q;
    this.renderer.shadowMap.enabled = q === 'high';
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, q === 'high' ? 2 : q === 'medium' ? 1.5 : 1));
    this.arena.dir.castShadow = q === 'high';
    this.save.set('quality', q);
  }

  start() {
    this.resetRun();
    this.state = 'waveIntro';
    this.wave = 0;
    this.waveTimer = 1.15;
    this.cb.onWaveStart?.(0);
    this.audio.startMusic();
    this._lastTime = performance.now();
  }

  resetRun() {
    for (const e of this.enemies) e.dispose();
    this.enemies.length = 0;
    this.pendingSpawns.length = 0;
    this.bullets.reset();
    this.enemyBullets.reset();
    this.pickups.reset();
    this.particles.reset();
    this.effects.reset();

    this.player.stats = {
      maxHp: 100,
      speed: 9.2,
      damage: 12,
      fireRate: 6.2,
      bulletSpeed: 46,
      bulletSize: 0.16,
      pierce: 0,
      multishot: 1,
      spread: 0.035,
      critChance: 0.08,
      critMult: 2.0,
      lifeSteal: 0,
      magnet: 2.2,
      regen: 0,
      explosiveness: 0,
      knockback: 1,
      dashCooldownMult: 1,
    };
    this.player.reset();

    this.score = 0;
    this.kills = 0;
    this.level = 1;
    this.xp = 0;
    this.xpNeeded = 26;
    this.runTime = 0;
    this.overdrive = 0;
    this.shield = 0;
    this.bossActive = null;
    this.upgradeTaken = {};
    this.pendingLevelUps = 0;
    this.hitStop = 0;
    this.waveState = 'idle';
    this.spawnQueue.length = 0;
    this.shakeAmount = 0;

    this.camera.position.set(0, 16, 24);
    this.camera.lookAt(0, 1, 0);
    this.cb.onBoss?.(null);
    this.pushHud();
  }

  /** Tear the run down and hand control back to the menu showcase. */
  toMenu() {
    this.state = 'menu';
    for (const e of this.enemies) e.dispose();
    this.enemies.length = 0;
    this.bullets.reset();
    this.enemyBullets.reset();
    this.pickups.reset();
    this.particles.reset();
    this.effects.reset();
    this.spawnQueue.length = 0;
    this.wave = 0;
    this.waveState = 'idle';
    this.bossActive = null;
    this.shakeAmount = 0;
    this.player.stats.maxHp = 100;
    this.player.reset();
    this.player.mesh.visible = true;
    this.aimLine.visible = false;
    this.reticle.visible = false;
    this.cb.onBoss?.(null);
    this.audio.stopMusic();
  }

  pause() {
    if (this.state !== 'playing' && this.state !== 'waveIntro') return;
    this._resumeState = this.state;
    this.state = 'paused';
    this.audio.stopMusic();
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = this._resumeState || 'playing';
    this.audio.startMusic();
    this._lastTime = performance.now();
  }

  /* ------------------------------------------------------------------ */
  /* Wave flow                                                           */
  /* ------------------------------------------------------------------ */
  startWave(n) {
    this.wave = n;
    this.waveState = 'spawning';
    this.spawnQueue = buildWave(n);
    this.spawnTimer = 0;
    this.waveEnemyTotal = this.spawnQueue.length + (n % 5 === 0 ? 1 : 0);
    this.audio.waveStart();
    this.cb.onWaveStart?.(n);

    if (n % 5 === 0) {
      // boss wave
      this.spawnBoss(n);
    }
    this.cb.onBoss?.(n % 5 === 0 ? { name: 'WARLORD', hp: 1 } : null);
  }

  spawnBoss(wave) {
    const pos = this.arena.randomSpawnPoint(this.player.pos, 16);
    const e = new Enemy(this.scene, 'boss', pos, 1 + (wave / 5 - 1) * 0.55);
    e.maxHp = Math.round(950 * Math.pow(1.35, wave / 5 - 1));
    e.hp = e.maxHp;
    this.enemies.push(e);
    this.bossActive = e;
    this.audio.bossSpawn();
    this.effects.explode(new THREE.Vector3(pos.x, 1.5, pos.z), 0xff2f6d, 2.2);
    this.cb.onBoss?.({ name: 'WARLORD', hp: e.hp / e.maxHp });
  }

  updateWave(dt) {
    if (this.waveState === 'spawning') {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && this.spawnQueue.length > 0) {
        const type = this.spawnQueue.shift();
        this.spawnEnemy(type);
        // spawn faster as waves progress
        this.spawnTimer = Math.max(0.16, 0.75 - this.wave * 0.025) * rand(0.7, 1.3);
      }
      if (this.spawnQueue.length === 0) this.waveState = 'fighting';
    }

    if (this.waveState === 'fighting' && this.spawnQueue.length === 0) {
      const living = this.enemies.filter((e) => e.alive).length;
      if (living === 0) {
        this.waveState = 'cleared';
        this.waveTimer = 2.4;
        this.audio.pickup();
        this.cb.onToast?.(t('waveCleared'), 'good');
        this.score += 40 + this.wave * 20;
        // reward pickups
        const p = this.arena.randomSpawnPoint(this.player.pos, 6);
        this.pickups.spawn('health', p, 18);
        this.cb.onBoss?.(null);
        this.bossActive = null;
      }
    }

    if (this.waveState === 'cleared') {
      this.waveTimer -= dt;
      if (this.waveTimer <= 0) {
        this.startWave(this.wave + 1);
      }
    }
  }

  spawnEnemy(type) {
    const pos = this.arena.randomSpawnPoint(this.player.pos, 15);
    const waveScale = 1 + (this.wave - 1) * 0.13;
    const e = new Enemy(this.scene, type, pos, waveScale);
    // Later waves get a small speed ramp so the player can't endlessly kite.
    e.speed *= 1 + Math.min(0.35, (this.wave - 1) * 0.018);
    this.enemies.push(e);

    // spawn telegraph
    this.effects.ring(new THREE.Vector3(pos.x, 0.06, pos.z), e.def.color, 0.2, 2.4, 0.55);
    this.particles.burst(new THREE.Vector3(pos.x, 0.6, pos.z), 10, {
      color: new THREE.Color(e.def.color),
      speed: 4,
      size: 0.08,
      life: 0.45,
      gravity: 0,
    });
  }

  /* ------------------------------------------------------------------ */
  /* Combat                                                              */
  /* ------------------------------------------------------------------ */
  firePlayer() {
    const shots = this.player.tryShoot();
    if (!shots) return;

    const muzzle = this.player.muzzleWorldPosition();
    for (const s of shots) {
      const dx = Math.sin(s.angle);
      const dz = Math.cos(s.angle);
      this.bullets.spawn({
        pos: { x: muzzle.x, y: 1.1, z: muzzle.z },
        dirX: dx,
        dirZ: dz,
        speed: s.speed,
        damage: s.damage,
        size: s.size * (this.overdrive > 0 ? 1.3 : 1),
        pierce: s.pierce,
        explosive: s.explosive,
        crit: s.crit,
        life: 1.7,
        color: s.crit ? 0xffe066 : this.overdrive > 0 ? 0xffb800 : null,
      });
      // muzzle sparks
      this.particles.burst(new THREE.Vector3(muzzle.x, 1.1, muzzle.z), 3, {
        color: new THREE.Color(s.crit ? 0xffe066 : 0x9ff8ff),
        speed: 3,
        size: 0.05,
        life: 0.16,
        gravity: 0,
        up: 0.2,
      });
    }
    this.audio.shoot(this.overdrive > 0 ? 1.25 : 1);
    this.shakeAmount = Math.min(0.32, this.shakeAmount + 0.055);
  }

  damageEnemy(enemy, amount, crit, hitPos, knockDir) {
    const res = enemy.takeDamage(amount, knockDir, 6 * this.player.stats.knockback);
    this.player.damageDealt += res.damage;

    // life steal
    if (this.player.stats.lifeSteal > 0) {
      this.player.heal(res.damage * this.player.stats.lifeSteal);
    }

    this.effects.impact(hitPos, crit ? 0xffe066 : enemy.def.accent, knockDir);
    this.particles.burst(hitPos, crit ? 10 : 5, {
      color: new THREE.Color(enemy.def.accent),
      speed: crit ? 7 : 4.5,
      size: 0.07,
      life: 0.3,
      gravity: -10,
    });

    if (crit) this.audio.crit();
    else this.audio.hit();
    this.cb.onHit?.(crit);

    if (res.killed) {
      this.onEnemyKilled(enemy);
    }
  }

  onEnemyKilled(enemy) {
    this.kills++;
    const gained = Math.round(enemy.def.score * (1 + this.wave * 0.06));
    this.score += gained;
    this.addXp(enemy.def.xp);

    const pos = new THREE.Vector3(enemy.pos.x, 0.9, enemy.pos.z);
    const isBoss = enemy.isBoss;

    this.effects.explode(pos, enemy.def.color, isBoss ? 2.4 : 0.85);
    this.shakeAmount = Math.min(1.2, this.shakeAmount + (isBoss ? 1.1 : 0.14));
    this.particles.burst(pos, isBoss ? 90 : 22, {
      color: new THREE.Color(enemy.def.color),
      speed: isBoss ? 16 : 8,
      size: 0.11,
      life: isBoss ? 1.1 : 0.6,
      gravity: -7,
    });

    if (isBoss) {
      this.audio.bigExplosion();
      this.bossActive = null;
      this.cb.onBoss?.(null);
      this.cb.onToast?.('WARLORD DOWN', 'good');
      this.pickups.spawn('health', enemy.pos, 40);
      this.pickups.spawn('overdrive', enemy.pos, 1);
      this.player.heal(this.player.stats.maxHp * 0.25);
    } else {
      this.audio.kill();
      // drop chance
      const drop = this.pickups.rollDrop();
      if (drop) {
        this.pickups.spawn(
          drop,
          enemy.pos,
          drop === 'health' ? Math.round(12 + this.wave) : 1,
        );
      }
    }
  }

  addXp(amount) {
    this.xp += amount;
    while (this.xp >= this.xpNeeded) {
      this.xp -= this.xpNeeded;
      this.level++;
      this.xpNeeded = Math.round(26 * Math.pow(1.32, this.level - 1));
      this.pendingLevelUps++;
    }
  }

  openUpgrade() {
    if (this.state !== 'playing') return; // never interrupt death/pause
    this.state = 'upgrade';
    this.upgradeChoices = rollUpgrades(3, this.upgradeTaken, this.player);
    this.audio.levelUp();
    this.cb.onLevelUp?.(this.upgradeChoices, this.level);
  }

  chooseUpgrade(index) {
    const up = this.upgradeChoices[index];
    if (!up) return;
    up.apply(this.player);
    this.upgradeTaken[up.id] = (this.upgradeTaken[up.id] ?? 0) + 1;
    this.upgradeChoices = [];
    this.pendingLevelUps = Math.max(0, this.pendingLevelUps - 1);
    this.cb.onUpgradeClose?.();
    this.audio.uiClick();
    this.score += 15;

    // Always hand control back; the update loop re-opens the screen if more
    // levels are queued. No timers, so dying mid-chain can't resurrect it.
    this.state = 'playing';
    this.pushHud();
  }

  hurtPlayer(amount, sourcePos) {
    if (this.shield > 0) {
      this.shield = Math.max(0, this.shield - amount);
      this.effects.ring(this.player.pos, 0x00f0ff, 0.6, 2.6, 0.35);
      this.audio.uiClick();
      return;
    }
    const applied = this.player.takeDamage(amount, sourcePos);
    if (!applied) return;
    if (this.player.hp <= 0) {
      this.gameOver();
      return;
    }
    this.shakeAmount = Math.min(1, this.shakeAmount + 0.45);
    this.audio.playerHurt();
    this.cb.onDamage?.(this.player.hp / this.player.stats.maxHp);
  }

  gameOver() {
    if (this.state === 'dead') return;
    this.state = 'dead';
    this.player.alive = false;
    this.audio.gameOver();
    this.audio.stopMusic();
    this.shakeAmount = 1.4;

    const pos = new THREE.Vector3(this.player.pos.x, 0.9, this.player.pos.z);
    this.effects.explode(pos, 0xff2f6d, 1.6);

    const isBest = this.score > (this.save.data.best || 0);
    if (isBest) this.save.set('best', this.score);
    if (this.wave > (this.save.data.bestWave || 0)) this.save.set('bestWave', this.wave);
    this.save.set('totalKills', (this.save.data.totalKills || 0) + this.kills);
    this.save.set('plays', (this.save.data.plays || 0) + 1);

    setTimeout(() => {
      this.cb.onGameOver?.({
        score: this.score,
        best: this.save.data.best,
        isBest,
        wave: this.wave,
        kills: this.kills,
        time: this.runTime,
        accuracy: this.player.shotsFired ? this.player.shotsHit / this.player.shotsFired : 0,
        level: this.level,
      });
    }, 700);
  }

  /* ------------------------------------------------------------------ */
  /* Per-frame                                                           */
  /* ------------------------------------------------------------------ */
  /** Nearest living enemy to a point (used for touch auto-aim). */
  nearestEnemy(from, maxDist = 26) {
    let best = null;
    let bestD = maxDist;
    for (const e of this.enemies) {
      if (!e.alive || e.spawnTimer > 0) continue;
      const d = Math.hypot(e.pos.x - from.x, e.pos.z - from.z);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }

  updateAim(input) {
    // Touch players get soft auto-aim: a joystick plus a free-aim thumb is
    // miserable on a phone, so we lock on to the closest threat.
    if (input.touchAim) {
      const target = this.nearestEnemy(this.player.pos, 30);
      if (target) {
        this.aimPoint.set(target.pos.x, 0, target.pos.z);
        return this.aimPoint;
      }
    }

    // Raycast from the camera through the mouse/crosshair onto the ground.
    this.raycaster.setFromCamera(new THREE.Vector2(input.mouse.ndcX, input.mouse.ndcY), this.camera);
    const hit = this.raycaster.ray.intersectPlane(this.groundPlane, this.tmpVec);
    if (hit) {
      this.aimPoint.copy(hit);
      this.aimPoint.x = clamp(this.aimPoint.x, -34, 34);
      this.aimPoint.z = clamp(this.aimPoint.z, -34, 34);
    } else {
      this.aimPoint.set(this.player.pos.x, 0, this.player.pos.z - 10);
    }
    return this.aimPoint;
  }

  updateAimVisuals(dt) {
    const p = this.player.pos;
    const dx = this.aimPoint.x - p.x;
    const dz = this.aimPoint.z - p.z;
    const dist = Math.hypot(dx, dz);

    // laser sight from the muzzle toward the reticle
    if (dist > 0.4) {
      const len = Math.min(dist, 30);
      this.aimLine.visible = true;
      this.aimLine.scale.y = len;
      this.aimLine.position.set(
        p.x + (dx / dist) * (len / 2),
        0.06,
        p.z + (dz / dist) * (len / 2),
      );
      this.aimLine.rotation.z = -Math.atan2(dx, dz) + Math.PI / 2;
      this.aimLine.material.opacity = 0.18 + Math.sin(this.time * 6) * 0.06;
    } else {
      this.aimLine.visible = false;
    }

    // ground reticle snaps to the aim point
    this.reticle.position.set(this.aimPoint.x, 0.07, this.aimPoint.z);
    const pulse = 1 + Math.sin(this.time * 5) * 0.08;
    this.reticle.scale.setScalar(pulse * (this.overdrive > 0 ? 1.25 : 1));
    this.reticle.material.color.set(this.overdrive > 0 ? 0xffb800 : 0x00f0ff);
    this.reticle.rotation.z += dt * 1.4;
  }

  updateBulletCollisions() {
    // player bullets vs enemies
    for (const b of this.bullets.bullets) {
      if (!b.active) continue;
      for (const e of this.enemies) {
        if (!e.alive || b.hitIds.has(e.id)) continue;
        if (
          BulletPool.segmentHitsCircle(
            b.prev.x,
            b.prev.z,
            b.pos.x,
            b.pos.z,
            e.pos.x,
            e.pos.z,
            e.radius + b.size,
          )
        ) {
          b.hitIds.add(e.id);
          this.player.shotsHit++;
          const dx = b.vel.x;
          const dz = b.vel.z;
          const d = Math.hypot(dx, dz) || 1;
          this.damageEnemy(
            e,
            b.damage,
            b.crit,
            new THREE.Vector3(b.pos.x, b.pos.y, b.pos.z),
            { x: dx / d, z: dz / d },
          );

          if (b.explosive > 0) {
            const dmg = b.damage * b.explosive;
            for (const other of this.enemies) {
              if (other === e || !other.alive) continue;
              const dd = Math.hypot(other.pos.x - b.pos.x, other.pos.z - b.pos.z);
              if (dd < 3.4) {
                const falloff = 1 - dd / 3.4;
                this.damageEnemy(
                  other,
                  dmg * falloff,
                  false,
                  new THREE.Vector3(other.pos.x, 0.9, other.pos.z),
                  { x: (other.pos.x - b.pos.x) / (dd || 1), z: (other.pos.z - b.pos.z) / (dd || 1) },
                );
              }
            }
            this.effects.explode(new THREE.Vector3(b.pos.x, 0.6, b.pos.z), 0xffb800, 0.7);
          }

          if (b.pierce > 0) {
            b.pierce--;
          } else {
            this.bullets.kill(b);
            break;
          }
        }
      }
    }

    // enemy bullets vs player
    for (const b of this.enemyBullets.bullets) {
      if (!b.active) continue;
      if (
        BulletPool.segmentHitsCircle(
          b.prev.x,
          b.prev.z,
          b.pos.x,
          b.pos.z,
          this.player.pos.x,
          this.player.pos.z,
          this.player.radius + b.size,
        )
      ) {
        this.enemyBullets.kill(b);
        if (this.player.invuln <= 0) {
          this.hurtPlayer(b.damage, b.pos.clone());
        }
        this.effects.impact(new THREE.Vector3(b.pos.x, 0.8, b.pos.z), 0xff8a3c);
      }
    }
  }

  separateEnemies(dt) {
    const list = this.enemies;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (!b.alive) continue;
        const dx = b.pos.x - a.pos.x;
        const dz = b.pos.z - a.pos.z;
        const d = Math.hypot(dx, dz);
        const min = a.radius + b.radius;
        if (d < min && d > 0.0001) {
          const push = ((min - d) / d) * 0.5;
          const ax = dx * push;
          const az = dz * push;
          const wA = b.radius / (a.radius + b.radius);
          const wB = a.radius / (a.radius + b.radius);
          a.pos.x -= ax * wA * 2;
          a.pos.z -= az * wA * 2;
          b.pos.x += ax * wB * 2;
          b.pos.z += az * wB * 2;
        }
      }
    }
  }

  handleEnemyAttacks() {
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const atk = e.pendingAttack;
      if (!atk) continue;
      e.pendingAttack = null;

      if (atk.kind === 'melee') {
        const d = Math.hypot(
          this.player.pos.x - e.pos.x,
          this.player.pos.z - e.pos.z,
        );
        if (d < e.def.attackRange + this.player.radius + 0.35) {
          this.hurtPlayer(atk.damage, e.pos);
        }
      } else if (atk.kind === 'projectile') {
        this.enemyBullets.spawn({
          pos: { x: e.pos.x, y: 0.9, z: e.pos.z },
          dirX: atk.dirX,
          dirZ: atk.dirZ,
          speed: atk.speed || 15,
          damage: atk.damage,
          size: 0.2,
          life: 2.4,
          color: e.def.color,
          isEnemy: true,
        });
      } else if (atk.kind === 'volley') {
        for (let k = -1; k <= 1; k++) {
          const a = Math.atan2(atk.dirX, atk.dirZ) + k * 0.18;
          this.enemyBullets.spawn({
            pos: { x: e.pos.x, y: 1.4, z: e.pos.z },
            dirX: Math.sin(a),
            dirZ: Math.cos(a),
            speed: atk.speed || 13,
            damage: atk.damage,
            size: 0.24,
            life: 3,
            color: 0xffb800,
            isEnemy: true,
          });
        }
      }
    }
  }

  updateCamera(dt) {
    const p = this.player.pos;
    this.shakeAmount = Math.max(0, this.shakeAmount - dt * 2.6);

    // Compute the offset, then keep it steady but slightly leading in the movement direction.
    const targetX = p.x + CAMERA_OFFSET.x - this.player.vel.x * 0.12;
    const targetZ = p.z + CAMERA_OFFSET.z - this.player.vel.z * 0.12;
    const targetY = CAMERA_OFFSET.y;

    const k = damp(dt, 4.2);
    this._camPos.x = lerp(this._camPos.x, targetX, k);
    this._camPos.z = lerp(this._camPos.z, targetZ, k);
    this._camPos.y = lerp(this._camPos.y, targetY, damp(dt, 3));

    // Camera shake (decayed once per frame, before sampling)
    let sx = 0;
    let sy = 0;
    if (this.shakeAmount > 0.002) {
      const s = this.shakeAmount;
      sx = (Math.random() - 0.5) * s * 1.3;
      sy = (Math.random() - 0.5) * s * 0.9;
    }

    this.camera.position.set(
      this._camPos.x + sx,
      this._camPos.y + sy,
      this._camPos.z,
    );

    this._camLook.x = lerp(this._camLook.x, p.x, damp(dt, 7));
    this._camLook.z = lerp(this._camLook.z, p.z, damp(dt, 7));
    this._camLook.y = lerp(this._camLook.y, 1.1, damp(dt, 5));

    this.camera.lookAt(this._camLook);

    // aim assist: if pointer is near the player's screen position, extend aim outward
    const minAimDist = 2.2;
    const dx = this.aimPoint.x - p.x;
    const dz = this.aimPoint.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d < minAimDist) {
      const s = minAimDist / Math.max(d, 0.001);
      this.aimPoint.x = p.x + dx * s;
      this.aimPoint.z = p.z + dz * s;
    }
  }

  update(dt) {
    this.time += dt;

    if (this.state === 'paused' || this.state === 'upgrade') {
      this.arena.update(dt * 0.15, this.time);
      this.updateCamera(dt);
      this.particles.update(dt * 0.25);
      if (this.state === 'upgrade') {
        // enemy idle animation continues so the frozen frame still looks alive
        for (const e of this.enemies) e.animate(dt * 0.2, this.time, this.camera);
        this._hudTick += dt;
        if (this._hudTick > 0.1) {
          this._hudTick = 0;
          this.pushHud();
        }
      }
      return;
    }

    if (this.state === 'menu' || this.state === 'dead') {
      this.arena.update(dt, this.time);
      // slow orbit of the camera when idle on the menu
      if (this.state === 'menu') {
        const t2 = this.time * 0.13;
        this.camera.position.set(Math.sin(t2) * 27, 15.5, Math.cos(t2) * 27);
        this.camera.lookAt(0, 1.2, 0);
        this.player.mesh.rotation.y = t2 * 2.2;
      } else {
        this.updateCamera(dt);
        const alive = this.enemies.filter((e) => e.alive);
        for (const e of alive) e.animate(dt, this.time, this.camera);
        this.particles.update(dt);
        this.effects.update(dt);
      }
      this.bullets.update(dt);
      this.enemyBullets.update(dt);
      this.aimLine.visible = false;
      this.reticle.visible = false;
      return;
    }
    this.reticle.visible = true;

    // Opening beat: brief intro, then the first wave begins.
    if (this.state === 'waveIntro') {
      this.waveTimer -= dt;
      this.arena.update(dt, this.time);
      this.updateCamera(dt);
      this.player.update(dt, this._input?.axis?.() ?? { x: 0, y: 0 }, this.aimPoint, this.time);
      this.particles.update(dt);
      if (this.waveTimer <= 0) {
        this.state = 'playing';
        this.startWave(1);
      }
      return;
    }

    // run-time only advances while alive
    this.runTime += dt;
    this.hitStop = Math.max(0, this.hitStop - dt);

    const input = this._input;
    if (!input) return;

    // aim from pointer
    this.updateAim(input);
    this.updateAimVisuals(dt);
    this.updateCamera(dt);

    // shooting
    const clicked = input.consumePressed();
    const wantFire = input.mouse.down || input.touchFire || clicked || this.save.data.autofire;
    if (wantFire) this.firePlayer();

    // dash
    const wantDash =
      input.keys.has('Space') || input.keys.has('ShiftLeft') || input.touchDash;
    if (wantDash && this.player.dashCooldown <= 0) {
      if (this.player.tryDash(input.axis())) {
        this.audio.dash();
        this.effects.ring(this.player.pos, 0x00f0ff, 0.4, 3.4, 0.4);
        this.particles.burst(new THREE.Vector3(this.player.pos.x, 0.6, this.player.pos.z), 14, {
          color: new THREE.Color(0x00f0ff),
          speed: 5,
          size: 0.08,
          life: 0.4,
          gravity: 0,
        });
      }
    }
    input.touchDash = false;

    // player
    this.player.update(dt, input.axis(), this.aimPoint, this.time);

    // wave logic
    this.updateWave(dt);

    // enemies
    for (const e of this.enemies) {
      if (e.alive) {
        const res = e.update(dt, this.player, this.arena, this.time);
        if (res.attack) e.pendingAttack = res.attack;
      } else {
        e.update(dt, this.player, this.arena, this.time);
      }
      e.animate(dt, this.time, this.camera);
    }

    // remove fully-dead enemies
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (!e.alive && e.deathTimer > 0.55) {
        e.dispose();
        this.enemies.splice(i, 1);
      }
    }

    this.separateEnemies(dt);
    this.handleEnemyAttacks();

    // projectiles
    this.bullets.update(dt, (b) => {
      this.particles.burst(new THREE.Vector3(b.pos.x, b.pos.y, b.pos.z), 3, {
        color: new THREE.Color(0x00f0ff),
        speed: 2,
        size: 0.05,
        life: 0.2,
        gravity: -4,
      });
    });
    this.enemyBullets.update(dt);

    this.updateBulletCollisions();

    // pickups
    const collected = this.pickups.update(dt, this.player, this.time);
    for (const c of collected) {
      if (c.type === 'health') {
        this.player.heal(c.value);
        this.audio.pickup();
        this.cb.onToast?.(`+${c.value} HP`, 'good');
      } else if (c.type === 'overdrive') {
        this.overdrive = 8;
        this.audio.pickup();
        this.cb.onToast?.('OVERDRIVE 8s', 'good');
      } else if (c.type === 'shield') {
        this.shield = 30;
        this.audio.pickup();
        this.cb.onToast?.('SHIELD 30', 'good');
      }
      this.particles.burst(new THREE.Vector3(this.player.pos.x, 1, this.player.pos.z), 8, {
        color: new THREE.Color(0xb6ff3c),
        speed: 3,
        size: 0.06,
        life: 0.35,
        gravity: -3,
      });
    }

    // buffs tick
    if (this.overdrive > 0) this.overdrive -= dt;
    if (this.shield > 0) {
      this.shield = Math.max(0, this.shield - dt * 2.2);
    }

    this.arena.update(dt, this.time);
    this.particles.update(dt);
    this.effects.update(dt);

    // level up check (never interrupt the death sequence)
    if (this.pendingLevelUps > 0 && this.state === 'playing') {
      this.pushHud();
      this.openUpgrade();
    }

    // HUD throttled
    this._hudTick += dt;
    if (this._hudTick > 0.08) {
      this._hudTick = 0;
      this.pushHud();
    }

    if (this.bossActive && this.bossActive.alive) {
      this.cb.onBoss?.({ name: 'WARLORD', hp: this.bossActive.hp / this.bossActive.maxHp });
    }
  }

  pushHud() {
    this.cb.onHud?.({
      hp: this.player.hp,
      maxHp: this.player.stats.maxHp,
      level: this.level,
      xp: this.xp / this.xpNeeded,
      wave: Math.max(1, this.wave),
      enemies: this.enemies.filter((e) => e.alive).length + this.spawnQueue.length,
      score: this.score,
      time: this.runTime,
      dashReady: this.player.dashCooldown <= 0,
      dashProgress: 1 - this.player.dashCooldown / this.player.dashMaxCooldown,
      overdrive: this.overdrive,
      shield: this.shield,
    });
  }

  setInput(input) {
    this._input = input;
  }

  loop() {
    requestAnimationFrame(this._boundLoop);
    const now = performance.now();
    let dt = (now - this._lastTime) / 1000;
    this._lastTime = now;
    // clamp so tab-switches don't teleport enemies
    dt = Math.min(dt, 0.05);

    this.update(dt);
    this.renderer.render(this.scene, this.camera);
  }

  startLoop() {
    this._lastTime = performance.now();
    requestAnimationFrame(this._boundLoop);
  }

  dispose() {
    cancelAnimationFrame(this._boundLoop);
    this.renderer.dispose();
  }
}
