import * as THREE from 'three';
import { Arena } from './arena.js';
import { Player } from './player.js';
import { Enemy, ENEMY_TYPES } from './enemies.js';
import { BulletPool } from './bullets.js';
import { Particles } from './particles.js';
import { Effects } from './effects.js';
import { PickupManager } from './pickups.js';
import { rollUpgrades } from './upgrades.js';
import { WeaponSystem, WEAPONS } from './weapons.js';
import { Ultimate } from './ultimate.js';
import { DamageNumbers } from './damageNumbers.js';
import { Barrels } from './props.js';
import { Boss } from './boss.js';
import { PostFX } from './postfx.js';
import { Meta } from './meta.js';
import { clamp, damp, lerp, rand, weightedPick, t } from './utils.js';

/**
 * Game modes. `survival` is the original endless run; `rush` is a fixed-length
 * score attack; `gauntlet` is a three-boss ladder with no filler waves.
 */
export const GAME_MODES = {
  survival: {
    id: 'survival',
    label: 'OMON QOLISH',
    timeLimit: 0,
    bossLadder: 0,
    enemySpeedMult: 1,
    scoreMult: 1,
    description: "Cheksiz to'lqinlar",
  },
  rush: {
    id: 'rush',
    label: 'TEZKOR',
    timeLimit: 90,
    bossLadder: 0,
    enemySpeedMult: 1.12,
    scoreMult: 1.5,
    description: "90 soniya, to'xtovsiz",
  },
  gauntlet: {
    id: 'gauntlet',
    label: 'SINOQ',
    timeLimit: 0,
    bossLadder: 3,
    enemySpeedMult: 1.08,
    scoreMult: 2,
    description: '3 ta boss ketma-ket',
  },
};

/**
 * Camera rigs. `close` is the default: the character fills a meaningful part of
 * the screen so its animation and the weapon read clearly on a phone.
 * `mid` / `far` give progressively more tactical overview.
 */
export const CAMERA_RIGS = {
  close: { z: 7.6, y: 5.6, lookY: 1.35, fov: 62, fovSpeed: 4.5 },
  mid: { z: 10.5, y: 8.4, lookY: 1.3, fov: 58, fovSpeed: 3.5 },
  far: { z: 13.5, y: 12.5, lookY: 1.25, fov: 56, fovSpeed: 3.5 },
};

const CAMERA_OFFSET = new THREE.Vector3(0, 5.6, 7.6);
const CAMERA_LOOK = new THREE.Vector3(0, 1.35, 0);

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

/**
 * Fallback input used until the real Input is attached (and after it is
 * detached). Without this, update() used to early-return and the whole
 * simulation appeared frozen — a silent hang, not a crash.
 */
const NULL_INPUT = {
  axis: () => ({ x: 0, y: 0 }),
  mouse: { ndcX: 0, ndcY: 0, moved: false, down: false },
  keys: new Set(),
  touchFire: false,
  touchDash: false,
  fire: false,
  dash: false,
  touchAim: false,
  ultimatePressed: false,
  clearPressed() {},
  wasPressed: () => false,
  consumePressed: () => false,
  consumeWeaponCycle: () => false,
};

export class Game {
  constructor({ canvas, audio, save, callbacks, createRenderer }) {
    this.canvas = canvas;
    this.audio = audio;
    this.save = save;
    this.cb = callbacks; // { onHud, onToast, onLevelUp, onGameOver, onWave, onHit }

    this.quality = save.data.quality || 'high';
    this.state = 'menu'; // menu | waveIntro | playing | paused | upgrade | dead
    this.mode = GAME_MODES[save.data.mode] ? save.data.mode : 'survival';
    this.modeTimeLeft = 0;
    this.bossLadderIndex = 0;
    this.modeComplete = false;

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
    this.weapons = new WeaponSystem(this.player);
    this.ultimate = new Ultimate(this.scene, this.player, this.particles, this.effects);
    this.damageNumbers = new DamageNumbers(this.scene, this.quality === 'high' ? 300 : 160);
    this.barrels = new Barrels(this.scene, this.arena, this.particles, this.effects);
    this.postfx = new PostFX(this.renderer, this.scene, this.camera, this.quality);
    this.hurtGlow = 0;
    this.slowmo = 0;
    this.bossPhase = 0;

    // Ultimate gets stronger with meta progression.
    this.ultimate.onReady = () => this.cb.onUltimateReady?.();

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
    // widen FOV on portrait phones so the arena stays readable; updateCamera
    // then animates around this base value.
    this.baseFov = aspect < 0.85 ? 72 : 56;
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.postfx?.setSize(w, h);
  }

  setCameraMode(mode) {
    if (!CAMERA_RIGS[mode]) return;
    this.cameraMode = mode;
    this.rig = CAMERA_RIGS[mode];
    const aspect = window.innerWidth / window.innerHeight;
    this.baseFov = aspect < 0.85 ? this.rig.fov + 10 : this.rig.fov;
    this.save.set('cameraMode', mode);
  }

  /**
   * Graphics presets that bundle several knobs at once, the way real games do:
   *   cinematic   — full bloom, shadows, 2x pixels, max particles
   *   balanced    — softer bloom, shadows, 1.5x, fewer particles
   *   performance — no bloom, no shadows, 1x, minimum particles
   */
  setQuality(q) {
    const presets = {
      high: { pixel: 2, shadows: true, bloom: 0.95, aa: true, particles: 1 },
      medium: { pixel: 1.5, shadows: true, bloom: 0.62, aa: true, particles: 0.7 },
      low: { pixel: 1, shadows: false, bloom: 0, aa: false, particles: 0.4 },
    };
    const p = presets[q] ?? presets.high;

    this.quality = q;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, p.pixel));
    this.renderer.shadowMap.enabled = p.shadows;
    this.arena.dir.castShadow = p.shadows;
    this.arena.hemi.intensity = p.shadows ? 0.72 : 0.95;
    this.postfx?.setQuality(q);
    this.particles.throttle = p.particles;
    this.pixelRatio = Math.min(window.devicePixelRatio, p.pixel);

    // resize to apply the new pixel ratio to every buffer
    this.resize();
    this.save.set('quality', q);
  }

  /** Choose one of the three modes (persisted). */
  setMode(modeId) {
    if (!GAME_MODES[modeId]) return false;
    this.mode = modeId;
    this.save.set('mode', modeId);
    return true;
  }

  get modeDef() {
    return GAME_MODES[this.mode] ?? GAME_MODES.survival;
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
    // meta-progression bonuses
    const meta = Meta.startingStats();
    this.player.stats.maxHp = meta.maxHp;
    this.player.stats.damage = meta.damage;
    this.player.stats.speed = meta.speed;
    this.coreMultiplier = meta.coreMult;
    this.allWeapons = meta.allWeapons;
    this.ultimate.chargeMult = Meta.chargeMult();

    this.player.reset();
    this.weapons.select(0);
    this.ultimate.reset();
    this.damageNumbers.reset();
    this.barrels.reset();
    this.barrels.spawn(2);
    this.hurtGlow = 0;
    this.slowmo = 0;
    this.bossPhase = 0;
    this.beamHits = [];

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
    this.coresEarned = 0;
    this.waveState = 'idle';
    this.spawnQueue.length = 0;
    this.shakeAmount = 0;

    // ---- mode reset ----
    this.modeTimeLeft = this.modeDef.timeLimit;
    this.bossLadderIndex = 0;
    this.modeComplete = false;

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
    // meta-progression bonuses
    const meta = Meta.startingStats();
    this.player.stats.maxHp = meta.maxHp;
    this.player.stats.damage = meta.damage;
    this.player.stats.speed = meta.speed;
    this.coreMultiplier = meta.coreMult;
    this.allWeapons = meta.allWeapons;
    this.ultimate.chargeMult = Meta.chargeMult();

    this.player.reset();
    this.weapons.select(0);
    this.ultimate.reset();
    this.damageNumbers.reset();
    this.barrels.reset();
    this.barrels.spawn(2);
    this.hurtGlow = 0;
    this.slowmo = 0;
    this.bossPhase = 0;
    this.beamHits = [];
    this.player.root.visible = true;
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
    // In gauntlet the bosses are the content; regular waves only add a light
    // escort so the arena never feels empty.
    const def = this.modeDef;
    this.spawnQueue = buildWave(n);
    if (def.bossLadder > 0) {
      this.spawnQueue = this.spawnQueue.slice(0, 3);
    }
    this.spawnTimer = 0;
    this.waveEnemyTotal = this.spawnQueue.length + (n % 5 === 0 ? 1 : 0);
    this.audio.waveStart();
    this.cb.onWaveStart?.(n);

    if (n % 5 === 0 && this.modeDef.bossLadder === 0) {
      // survival / rush boss wave (gauntlet spawns its own ladder)
      this.spawnBoss(n);
    }
    this.cb.onBoss?.(n % 5 === 0 ? { name: 'WARLORD', hp: 1 } : null);
  }

  spawnBoss(wave) {
    const pos = this.arena.randomSpawnPoint(this.player.pos, 16);
    const e = new Boss(this.scene, pos, 1 + (wave / 5 - 1) * 0.55, wave);
    e.onPhaseChange = (phase) => {
      this.bossPhase = phase;
      this.slowmo = 0.45;
      this.shakeAmount = 1.1;
      this.postfx.flash(0.9);
      this.audio.bossSpawn();
      this.cb.onToast?.(`PHASE ${phase}`, 'warn');
      this.effects.ring(new THREE.Vector3(e.pos.x, 0.1, e.pos.z), 0xffb800, 1, 12, 0.8);
      this.particles.burst(new THREE.Vector3(e.pos.x, 2, e.pos.z), 60, {
        color: new THREE.Color(phase === 3 ? 0xffb800 : 0xff2f6d),
        speed: 16,
        size: 0.14,
        life: 0.9,
        gravity: -4,
      });
    };
    this.enemies.push(e);
    this.bossActive = e;
    this.bossPhase = 1;
    this.audio.bossSpawn();
    this.effects.explode(new THREE.Vector3(pos.x, 1.5, pos.z), 0xff2f6d, 2.2);
    this.cb.onBoss?.({ name: 'WARLORD', hp: e.hp / e.maxHp, phase: 1 });
  }

  /* ------------------------------------------------------------------ */
  /* Game modes                                                          */
  /* ------------------------------------------------------------------ */
  updateMode(dt) {
    const def = this.modeDef;

    // Kiting is core to a twin-stick game: if the player holds the right
    // distance the boss should keep closing, not float at the edge of range.
    const boss = this.bossActive;
    if (boss && boss.alive && !boss.isWarlord) {
      // (regular enemies handle this in their own think())
    }
    if (boss && boss.alive) {
      const d = Math.hypot(boss.pos.x - this.player.pos.x, boss.pos.z - this.player.pos.z);
      if (d > 26) {
        const k = Math.min(1, (d - 26) / 30);
        boss.vel.x += ((this.player.pos.x - boss.pos.x) / d) * 26 * k * dt;
        boss.vel.z += ((this.player.pos.z - boss.pos.z) / d) * 26 * k * dt;
      }
    }

    // RUSH: a hard 90 second clock. Death is not the only way a run ends.
    if (def.timeLimit > 0) {
      this.modeTimeLeft = Math.max(0, this.modeTimeLeft - dt);
      if (this.modeTimeLeft <= 0) {
        this.completeRun('time');
        return;
      }
    }

    // GAUNTLET: three bosses back to back. The next one walks in shortly after
    // the previous one dies, so the run is a boss rush rather than a wave mode.
    if (def.bossLadder > 0) {
      const bossUp = this.bossActive && this.bossActive.alive;
      if (!bossUp) {
        // A short warm-up after the intro, then one boss at a time.
        if (this.bossLadderIndex < def.bossLadder) {
          this.bossLadderTimer = (this.bossLadderTimer ?? 0) + dt;
          const warmup = this.bossLadderIndex === 0 ? 3 : 1.8;
          if (this.bossLadderTimer >= warmup) {
            // scale from the run's own wave, not a fake one (wave 1 = 950 HP)
            const power = this.bossLadderIndex === 0 ? 0.8 : 0.95 + 0.3 * this.bossLadderIndex;
            this.spawnBoss(Math.round(5 * power));
            // a breather reward: the ladder is a marathon, not three ambushes
            if (this.bossLadderIndex > 0) {
              const heal = this.arena.randomSpawnPoint(this.player.pos, 3);
              this.pickups.spawn('health', heal, 25);
            }
            this.bossLadderIndex++;
            this.bossLadderTimer = 0;
            this.cb.onToast?.(`BOSS ${this.bossLadderIndex}/${def.bossLadder}`, 'bad');
          }
        } else if (!this.modeComplete) {
          this.completeRun('ladder');
        }
      }
    }
  }

  /** Finish a run successfully (time attack ran out, gauntlet cleared). */
  completeRun(reason = 'time') {
    if (this.state !== 'playing' && this.state !== 'waveIntro') return;
    this.modeComplete = true;
    this.state = 'dead';
    this.audio.waveCleared?.();
    this.audio.stopMusic();
    this.shakeAmount = 0.9;

    // finishing a run without dying is worth real points: harder modes pay more
    const bonus = Math.round(this.modeDef.scoreMult * 150);
    this.score += bonus;

    const cores = Meta.coresForRun({ score: this.score, wave: this.wave, kills: this.kills });
    Meta.addCores(cores);
    this.coresEarned = cores;

    const isBest = this.score > (this.save.data.best || 0);
    if (isBest) this.save.set('best', this.score);
    if (this.wave > (this.save.data.bestWave || 0)) this.save.set('bestWave', this.wave);
    this.save.set('totalKills', (this.save.data.totalKills || 0) + this.kills);
    this.save.set('plays', (this.save.data.plays || 0) + 1);

    this.cb.onToast?.(reason === 'ladder' ? 'SINOQ TUGADI' : 'VAQT TUGADI', 'good');
    setTimeout(() => {
      this.cb.onGameOver?.({
        score: this.score,
        best: this.save.data.best,
        isBest,
        wave: this.wave,
        kills: this.kills,
        time: this.runTime,
        accuracy: this.player.shotsFired ? this.player.shotsHit / this.player.shotsFired : 0,
        mode: this.mode,
        completed: true,
        reason,
        cores,
        totalCores: Meta.data?.cores ?? 0,
      });
    }, 650);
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

  spawnEnemy(type, atPos = null) {
    const pos = atPos ?? this.arena.randomSpawnPoint(this.player.pos, 15);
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
    if (this.player.fireCooldown > 0 || !this.player.alive) return;
    if (this.weapons.overheated) return; // gun locked until it cools

    const w = this.weapons.current();
    const weapon = this.weapons.weapon;
    this.player.fireCooldown = 1 / w.fireRate;

    // The character turns slowly; on touch the aim point can be well off the
    // facing angle, so the shot must be corrected toward the crosshair or the
    // player watches bullets leave sideways. This is the "shooting feels
    // broken" fix.
    let baseAngle = this.player.facing;
    const adx = this.aimPoint.x - this.player.pos.x;
    const adz = this.aimPoint.z - this.player.pos.z;
    if (Math.hypot(adx, adz) > 0.4) {
      const aimAngle = Math.atan2(adx, adz);
      let delta = aimAngle - baseAngle;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      const maxSweep = this._input?.touchAim ? Math.PI : 0.45;
      if (Math.abs(delta) <= maxSweep) {
        baseAngle = aimAngle;
        // snap the visual facing too, so the model points where it shoots
        this.player.faceTowards?.(aimAngle, 0.5);
      }
    }

    const muzzle = this.player.muzzleWorldPosition();
    const boosted = this.overdrive > 0;
    let fired = 0;

    for (let i = 0; i < w.pellets; i++) {
      // spread across pellets, plus per-pellet jitter
      let angle = baseAngle;
      if (w.pellets > 1) {
        const t2 = w.pellets === 1 ? 0 : i / (w.pellets - 1) - 0.5;
        angle += t2 * w.spread * 2;
      }
      angle += (Math.random() - 0.5) * w.spread;

      const crit = Math.random() < w.critChance;
      const damage = w.damage * (crit ? w.critMult : 1) * (boosted ? 1.35 : 1);

      this.bullets.spawn({
        pos: { x: muzzle.x, y: 1.1, z: muzzle.z },
        dirX: Math.sin(angle),
        dirZ: Math.cos(angle),
        speed: w.speed * (boosted ? 1.15 : 1),
        damage,
        size: w.size * (boosted ? 1.25 : 1),
        pierce: w.pierce,
        explosive: w.explosive,
        crit,
        life: w.life,
        color: crit ? 0xffe066 : boosted ? 0xffb800 : w.color,
        weaponId: weapon.id,
      });
      fired++;
      this.player.shotsFired++;

      this.particles.burst(new THREE.Vector3(muzzle.x, 1.1, muzzle.z), w.action === 'rail' ? 6 : 3, {
        color: new THREE.Color(crit ? 0xffe066 : w.color),
        speed: 4,
        size: 0.055,
        life: 0.18,
        gravity: 0,
        up: 0.2,
      });
    }

    // railgun leaves a visible beam
    if (w.action === 'rail') {
      this.spawnBeam(muzzle, this.player.facing, w);
      this.shakeAmount = Math.min(0.75, this.shakeAmount + 0.22);
      this.audio.shoot(1.5);
      this.audio.bigExplosion();
    } else {
      this.audio.shoot(boosted ? 1.25 : w.action === 'rocket' ? 1.35 : 1);
      this.shakeAmount = Math.min(0.42, this.shakeAmount + (w.action === 'rocket' ? 0.12 : 0.055));
    }

    this.weapons.addHeat(w);
    this.weapons.recoilKick = 1;
    if (fired) {
      this.player.recoil = 1;
      this.player.popMuzzle(w.color, w.action === 'rail' ? 1.8 : w.action === 'rocket' ? 1.4 : 1);
    }
  }

  /** Visual + instant-hit beam for the railgun. */
  spawnBeam(muzzle, facing, w) {
    const len = 46;
    const dx = Math.sin(facing);
    const dz = Math.cos(facing);
    const geo = new THREE.CylinderGeometry(0.035, 0.035, len, 6, 1, true);
    const mat = new THREE.MeshBasicMaterial({
      color: w.color,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const beam = new THREE.Mesh(geo, mat);
    beam.position.set(muzzle.x + (dx * len) / 2, 1.1, muzzle.z + (dz * len) / 2);
    beam.rotation.z = Math.PI / 2;
    beam.rotation.y = -facing + Math.PI / 2;
    this.scene.add(beam);
    this.beamHits.push({ mesh: beam, mat, life: 0.18, max: 0.18 });

    // hitscan along the beam so the railgun never "misses" visually
    const hitIds = new Set();
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const t2 = ((e.pos.x - muzzle.x) * dx + (e.pos.z - muzzle.z) * dz);
      if (t2 < 0 || t2 > len) continue;
      const px = muzzle.x + dx * t2;
      const pz = muzzle.z + dz * t2;
      if (Math.hypot(px - e.pos.x, pz - e.pos.z) < e.radius + 0.35) {
        hitIds.add(e.id);
        this.player.shotsHit++;
        this.damageEnemy(
          e,
          w.critChance && Math.random() < w.critChance ? w.damage * w.critMult : w.damage,
          false,
          new THREE.Vector3(e.pos.x, 1.1, e.pos.z),
          { x: dx, z: dz },
        );
      }
    }
    this.effects.flash(new THREE.Vector3(muzzle.x + dx * 2, 1.2, muzzle.z + dz * 2), w.color, 40, 0.16);
  }

  damageEnemy(enemy, amount, crit, hitPos, knockDir) {
    const res = enemy.takeDamage(amount, knockDir, 6 * this.player.stats.knockback);
    this.player.damageDealt += res.damage;

    // floating numbers
    this.damageNumbers.spawnText(
      new THREE.Vector3(hitPos.x, hitPos.y + 0.55, hitPos.z),
      Math.max(1, Math.round(res.damage)),
      crit ? 0xffe066 : enemy.isBoss ? 0xffb3c8 : 0xf2fbff,
      crit ? 1.9 : 1,
    );

    // ultimate energy: dealing damage fills the meter
    if (this.ultimate) {
      this.ultimate.addEnergy((res.damage * 0.16 + (crit ? 3.5 : 0)) * (this.ultimate.chargeMult ?? 1));
    }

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
    this.ultimate?.addEnergy(enemy.isBoss ? 45 : 2.2);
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
      // distant kills are quieter: keeps the mix readable in big fights
      const dist = Math.hypot(enemy.pos.x - this.player.pos.x, enemy.pos.z - this.player.pos.z);
      const att = this.audio.spatial(dist, 34);
      if (att > 0.08) this.audio.kill();
      else this.audio.audioKillSoft?.();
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
    this.audio.uiClick();
    this.score += 15;

    // Hand control back BEFORE notifying the UI: listeners check game.state to
    // decide whether to restore the touch controls, so it must already be
    // 'playing' or the buttons stay hidden forever.
    this.state = 'playing';
    this.cb.onUpgradeClose?.();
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
    if (this.player.isDead) {
      this.gameOver();
      return;
    }
    this.shakeAmount = Math.min(1, this.shakeAmount + 0.45);
    this.hurtGlow = Math.min(1, this.hurtGlow + 0.75);
    this.audio.playerHurt();
    this.cb.onDamage?.(this.player.hp / this.player.stats.maxHp);
  }

  selectWeapon(index) {
    if (!this.allWeapons && index > 0) {
      this.cb.onToast?.('ARSENAL PERK REQUIRED', 'warn');
      return;
    }
    if (this.weapons.select(index)) {
      this.audio.uiClick();
      this.cb.onWeapon?.(this.weapons.weapon);
    }
  }

  cycleWeapon(dir) {
    if (!this.allWeapons) {
      this.cb.onToast?.('ARSENAL PERK REQUIRED', 'warn');
      return;
    }
    this.weapons.cycle(dir);
    this.audio.uiClick();
    this.cb.onWeapon?.(this.weapons.weapon);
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

    const cores = Meta.coresForRun({ score: this.score, wave: this.wave, kills: this.kills });
    Meta.addCores(cores);
    this.coresEarned = cores;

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
        cores,
        totalCores: Meta.cores,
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

  /**
   * Pick the best target for auto-aim: closest is not always correct, so we
   * score by distance, whether it is already in front of the player, and how
   * dangerous it is. This is the "aim assist" a mobile shooter lives or dies by.
   */
  bestTarget(from, maxDist = 30) {
    let best = null;
    let bestScore = Infinity;
    const fx = Math.sin(this.player.facing);
    const fz = Math.cos(this.player.facing);

    for (const e of this.enemies) {
      if (!e.alive || e.spawnTimer > 0) continue;
      const dx = e.pos.x - from.x;
      const dz = e.pos.z - from.z;
      const dist = Math.hypot(dx, dz);
      if (dist > maxDist) continue;

      // prefer things in front of the barrel, then distance, then threat size
      const forward = (dx * fx + dz * fz) / (dist || 1);
      const inFrontPenalty = forward < -0.2 ? 9 : 1;
      // A boss in range is the real threat: auto-aim should not chase grunts
      // while a warlord is walking the player down.
      // The boss is the win condition: always prioritise it when it is in range,
      // otherwise players end up shooting adds while the warlord charges.
      const threat = e.isWarlord || e.isBoss ? 6 : e.type === 'tank' ? 0.8 : 1;
      const score = (dist * inFrontPenalty) / threat;
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  updateAim(input) {
    // Touch players get soft auto-aim: a joystick plus a free-aim thumb is
    // miserable on a phone, so we lock onto the best threat.
    if (input.touchAim) {
      const target = this.bestTarget(this.player.pos, 30);
      if (target) {
        // lead the target slightly so bullets meet moving enemies
        const travel = Math.hypot(target.pos.x - this.player.pos.x, target.pos.z - this.player.pos.z);
        const lead = Math.min(0.35, travel / (this.weapons.current().speed * 2));
        this.aimPoint.set(target.pos.x + target.vel.x * lead, 0, target.pos.z + target.vel.z * lead);
        return this.aimPoint;
      }
    }

    // Raycast from the camera through the mouse/crosshair onto the ground.
    const mx = input.mouse?.ndcX ?? 0;
    const my = input.mouse?.ndcY ?? 0;
    this.raycaster.setFromCamera(new THREE.Vector2(mx, my), this.camera);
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

  /** Nudge the aim point toward an enemy that is already close to the crosshair. */
  applyAimMagnet() {
    const p = this.player.pos;
    const dx = this.aimPoint.x - p.x;
    const dz = this.aimPoint.z - p.z;
    const aimLen = Math.hypot(dx, dz) || 1;
    const ax = dx / aimLen;
    const az = dz / aimLen;

    let bestDot = 0.93; // ~21 degrees tolerance
    let best = null;
    for (const e of this.enemies) {
      if (!e.alive || e.spawnTimer > 0) continue;
      const ex = e.pos.x - p.x;
      const ez = e.pos.z - p.z;
      const dist = Math.hypot(ex, ez) || 1;
      if (dist > 26) continue;
      const dot = (ex * ax + ez * az) / dist;
      const tol = 1 - Math.min(0.06, e.radius / dist); // big enemies are easier
      if (dot > tol && dot > bestDot) {
        bestDot = dot;
        best = e;
      }
    }
    if (best) {
      const strength = 0.35;
      this.aimPoint.x = lerp(this.aimPoint.x, best.pos.x, strength);
      this.aimPoint.z = lerp(this.aimPoint.z, best.pos.z, strength);
    }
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
    // player bullets vs barrels (checked first so a barrel can body-block)
    for (const b of this.bullets.bullets) {
      if (!b.active) continue;
      if (this.barrels.hitBySegment(b.prev.x, b.prev.z, b.pos.x, b.pos.z)) {
        const barrel = this.barrels.hitBySegment(b.prev.x, b.prev.z, b.pos.x, b.pos.z);
        if (barrel) {
          this.barrels.hit(barrel, b.damage);
          this.effects.impact(new THREE.Vector3(barrel.pos.x, 0.9, barrel.pos.z), 0xff8a3c);
          if (b.pierce > 0) b.pierce--;
          else this.bullets.kill(b);
          continue;
        }
      }
    }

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
            const splashR = 3.4 + (b.weaponId === 'swarm' ? 1.2 : 0);
            for (const other of this.enemies) {
              if (other === e || !other.alive) continue;
              const dd = Math.hypot(other.pos.x - b.pos.x, other.pos.z - b.pos.z);
              if (dd < splashR) {
                const falloff = 1 - dd / splashR;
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

  /** Explosion that hurts enemies *and* barrels (chain reactions). */
  explodeAt(pos, radius, damage, color = 0xffb800, source = null) {
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = Math.hypot(e.pos.x - pos.x, e.pos.z - pos.z);
      if (d > radius) continue;
      const falloff = 1 - (d / radius) * 0.75;
      this.damageEnemy(
        e,
        damage * falloff,
        false,
        new THREE.Vector3(e.pos.x, 1, e.pos.z),
        { x: (e.pos.x - pos.x) / (d || 1), z: (e.pos.z - pos.z) / (d || 1) },
      );
    }
    for (const b of this.barrels.items) {
      if (!b.active || b === source) continue;
      if (Math.hypot(b.pos.x - pos.x, b.pos.z - pos.z) < radius * 0.75) {
        this.barrels.hit(b, 999);
      }
    }
    const pd = Math.hypot(this.player.pos.x - pos.x, this.player.pos.z - pos.z);
    if (pd < radius * 0.55) {
      this.hurtPlayer(damage * 0.35, pos);
    }
    this.effects.explode(pos, color, radius / 5.6);
    this.postfx.flash(0.35);
  }

  /** Resolve one boss attack descriptor into world effects. */
  resolveBossAttack(e, atk) {
    if (!atk) return;

    if (atk.kind === 'projectile') {
      this.enemyBullets.spawn({
        pos: { x: e.pos.x, y: 1.4, z: e.pos.z },
        dirX: atk.dirX,
        dirZ: atk.dirZ,
        speed: atk.speed,
        damage: atk.damage,
        size: atk.size ?? 0.2,
        life: 3.2,
        color: atk.color ?? 0xff8a3c,
        isEnemy: true,
      });
      this.audio.shoot(0.7);
    } else if (atk.kind === 'ring') {
      for (let i = 0; i < atk.count; i++) {
        const a = (i / atk.count) * Math.PI * 2 + Math.random() * 0.08;
        this.enemyBullets.spawn({
          pos: { x: e.pos.x, y: 1.3, z: e.pos.z },
          dirX: Math.sin(a),
          dirZ: Math.cos(a),
          speed: atk.speed,
          damage: atk.damage,
          size: 0.22,
          life: 4,
          color: 0xffb800,
          isEnemy: true,
        });
      }
      this.effects.ring(new THREE.Vector3(e.pos.x, 0.1, e.pos.z), 0xffb800, 2, 14, 0.7);
      this.audio.bigExplosion();
      this.shakeAmount = Math.min(0.8, this.shakeAmount + 0.3);
    } else if (atk.kind === 'slam') {
      this.explodeAt(new THREE.Vector3(e.pos.x, 0.2, e.pos.z), atk.radius, atk.damage, 0xff2f6d);
      this.audio.bigExplosion();
      this.shakeAmount = 1;
    } else if (atk.kind === 'summon') {
      for (let i = 0; i < atk.count; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = { x: e.pos.x + Math.cos(a) * 3.2, z: e.pos.z + Math.sin(a) * 3.2 };
        this.arena.resolveCollisions(sp, 1);
        this.spawnEnemy(this.wave >= 8 ? 'runner' : 'grunt', sp);
      }
      this.cb.onToast?.('REINFORCEMENTS', 'warn');
      this.effects.ring(new THREE.Vector3(e.pos.x, 0.1, e.pos.z), 0x8a5cff, 1, 9, 0.6);
    } else if (atk.kind === 'melee') {
      const d = Math.hypot(this.player.pos.x - e.pos.x, this.player.pos.z - e.pos.z);
      if (d < e.def.attackRange + this.player.radius + 1.2) {
        // the dodge window: a dash in the last 0.25 s avoids the swing entirely
        if (this.player.dashTime > 0) {
          this.cb.onToast?.('DODGED', 'good');
          this.effects.ring(this.player.pos.clone(), 0x00f0ff, 0.3, 2, 0.3);
        } else {
          this.hurtPlayer(atk.damage, e.pos);
        }
      }
    }
  }

  /** Fire the ultimate and resolve its damage. */
  fireUltimate() {
    const blast = this.ultimate.release();
    if (!blast) return;
    this.postfx.flash(1.4);
    this.shakeAmount = 1.2;
    this.slowmo = 0.28;
    this.audio.bigExplosion();
    this.audio.levelUp();
    this.player.invuln = Math.max(this.player.invuln, 0.5);

    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = Math.hypot(e.pos.x - this.player.pos.x, e.pos.z - this.player.pos.z);
      if (d > blast.radius) continue;
      const falloff = 1 - (d / blast.radius) * 0.6;
      this.damageEnemy(
        e,
        blast.damage * falloff,
        true,
        new THREE.Vector3(e.pos.x, 1.2, e.pos.z),
        { x: (e.pos.x - this.player.pos.x) / (d || 1), z: (e.pos.z - this.player.pos.z) / (d || 1) },
      );
    }
    for (const b of this.barrels.items) {
      if (b.active && Math.hypot(b.pos.x - this.player.pos.x, b.pos.z - this.player.pos.z) < blast.radius) {
        this.barrels.hit(b, 999);
      }
    }
    // the ultimate wipes nearby incoming fire (correct pool!)
    for (const b of this.enemyBullets.bullets) {
      if (!b.active) continue;
      if (Math.hypot(b.pos.x - this.player.pos.x, b.pos.z - this.player.pos.z) < blast.radius) {
        this.enemyBullets.kill(b);
        this.effects.impact(new THREE.Vector3(b.pos.x, b.pos.y, b.pos.z), 0x00f0ff);
      }
    }
    this.cb.onToast?.('OVERDRIVE!', 'good');
  }

  handleEnemyAttacks() {
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const atk = e.pendingAttack;
      if (!atk) continue;
      e.pendingAttack = null;

      if (e.isWarlord) {
        this.resolveBossAttack(e, atk);
        continue;
      }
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

    const speed = Math.hypot(this.player.vel.x, this.player.vel.z);

    // Pull the camera back and up with speed, tuck it in when standing still:
    // this is what makes movement feel fast rather than floaty.
    const rig = this.rig ?? CAMERA_RIGS.close;
    const speedShift = clamp(speed / 12, 0, 1);
    const build = clamp(this.wave / 12, 0, 1);

    // Shoulder offset: the camera sits slightly to the side of the aim axis so
    // the character never covers the crosshair.
    const aimDX = this.aimPoint.x - p.x;
    const aimDZ = this.aimPoint.z - p.z;
    const aimLen = Math.hypot(aimDX, aimDZ) || 1;
    const rightX = aimDZ / aimLen;
    const rightZ = -aimDX / aimLen;
    const shoulder = 0.8;

    const targetX = p.x + rightX * shoulder - this.player.vel.x * 0.16;
    const targetZ = p.z + rig.z * (1 + speedShift * 0.14 + build * 0.08) + rightZ * shoulder;
    const targetY = rig.y * (1 + speedShift * 0.05 + build * 0.07);

    // different smoothing per axis: vertical lag creates weight
    this._camPos.x = lerp(this._camPos.x, targetX, damp(dt, 5.5));
    this._camPos.z = lerp(this._camPos.z, targetZ, damp(dt, 3.6));
    this._camPos.y = lerp(this._camPos.y, targetY, damp(dt, 2.4));

    // ---- trauma-based shake (Perlin-ish: sum of decaying sines) ----
    this._shakeTime = (this._shakeTime ?? 0) + dt * 34;
    const s = this.shakeAmount;
    const shakeX = s * (Math.sin(this._shakeTime * 1.7) * 0.6 + Math.sin(this._shakeTime * 3.1) * 0.4);
    const shakeY = s * (Math.sin(this._shakeTime * 2.3) * 0.5 + Math.cos(this._shakeTime * 4.7) * 0.5);
    const roll = s * Math.sin(this._shakeTime * 1.3) * 0.045;

    // head bob while running (subtle, disabled during dash so it doesn't fight)
    const bobSpeed = this.player.dashTime > 0 ? 0 : speed;
    const bobScale = clamp(bobSpeed / 9, 0, 1);
    const bobY = Math.sin(this.player.cycle * 2) * 0.045 * bobScale;
    const bobX = Math.cos(this.player.cycle) * 0.026 * bobScale;
    // subtle Dutch angle while strafing
    const strafeRoll =
      clamp((this.player.vel.x * rightX + this.player.vel.z * rightZ) / 9, -1, 1) * 0.022;

    this.camera.position.set(
      this._camPos.x + shakeX + bobX,
      this._camPos.y + shakeY + bobY,
      this._camPos.z,
    );

    // aim lead: look slightly toward where the player is aiming
    const aimLeadX = (this.aimPoint.x - p.x) * 0.12;
    const aimLeadZ = (this.aimPoint.z - p.z) * 0.12;

    this._camLook.x = lerp(this._camLook.x, p.x + aimLeadX, damp(dt, 6));
    this._camLook.z = lerp(this._camLook.z, p.z + aimLeadZ, damp(dt, 6));
    this._camLook.y = lerp(this._camLook.y, rig.lookY, damp(dt, 4));

    this.camera.lookAt(this._camLook);
    this.camera.rotation.z += roll + strafeRoll;

    // FOV widens at speed and during dashes — cheap, very effective speed feel
    const base = this.baseFov ?? rig.fov;
    const targetFov = base + speedShift * rig.fovSpeed + (this.player.dashTime > 0 ? 6 : 0);
    this.camera.fov = lerp(this.camera.fov, targetFov, damp(dt, 5));
    this.camera.updateProjectionMatrix();

    // soft magnet: if a bullet would pass very close to an enemy, nudge the
    // aim onto it. This makes the close third-person camera feel fair.
    if (!(this._input ?? NULL_INPUT).touchAim) this.applyAimMagnet();

    // aim assist: if pointer is near the player's screen position, extend aim outward
    const minAimDist = 1.7;
    const dx = this.aimPoint.x - p.x;
    const dz = this.aimPoint.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d < minAimDist) {
      const s = minAimDist / Math.max(d, 0.001);
      this.aimPoint.x = p.x + dx * s;
      this.aimPoint.z = p.z + dz * s;
    }
  }

  /** Attach the live input device (called once by main.js). */
  setInput(input) {
    this._input = input;
    return this;
  }

  /**
   * Advance one frame.
   * @param {number} dt seconds
   * @param {object} [inputOverride] optional input source for this frame; when
   *   omitted the device attached with setInput() is used, and when neither is
   *   present a neutral "no input" object is used instead of freezing.
   */
  update(dt, inputOverride) {
    if (inputOverride) this._input = inputOverride;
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
        this.player.root.rotation.y = t2 * 2.2;
      } else {
        this.updateCamera(dt);
        const alive = this.enemies.filter((e) => e.alive);
        for (const e of alive) e.animate(dt, this.time, this.camera);
        this.particles.update(dt);
        this.effects.update(dt);
      }
      this.bullets.update(dt);
      this.enemyBullets.update(dt);
      this.damageNumbers.update(dt);
      this.postfx.update(dt, this.time, 0);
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
      this.player.update(dt, (this._input ?? NULL_INPUT).axis(), this.aimPoint, this.time);
      this.particles.update(dt);
      if (this.waveTimer <= 0) {
        this.state = 'playing';
        this.startWave(1);
      }
      return;
    }

    // A tab that was backgrounded for 30 s must not fast-forward the whole
    // simulation in one frame: clamp the step so physics stays stable.
    dt = Math.min(dt, 1 / 20);

    // run-time only advances while alive
    this.runTime += dt;
    this.hitStop = Math.max(0, this.hitStop - dt);

    // Never bail out of update(): a missing input must mean "no input", not a
    // frozen game. This is the fix for the "o'yin qotib qoladi" reports.
    const input = this._input ?? NULL_INPUT;

    // aim from pointer
    this.updateAim(input);
    this.updateAimVisuals(dt);
    this.updateCamera(dt);

    // ---------------- weapon switching ----------------
    const pressed = (code) => input.wasPressed?.(code) ?? false;
    if (pressed('Digit1')) this.selectWeapon(0);
    if (pressed('Digit2')) this.selectWeapon(1);
    if (pressed('Digit3')) this.selectWeapon(2);
    if (pressed('Digit4')) this.selectWeapon(3);
    if (pressed('KeyQ')) this.cycleWeapon(-1);
    if (input.consumeWeaponCycle?.()) this.cycleWeapon(1);

    // ---------------- ultimate ----------------
    const keys = input.keys ?? NULL_INPUT.keys;
    const wantUlt = keys.has('KeyF') || keys.has('KeyR') || input.ultimatePressed;
    if (wantUlt && !this.ultimate.charging && this.ultimate.ready) {
      this.ultimate.startCharge();
      this.audio.uiClick();
      this.cb.onUltimate?.('charging');
    }
    if (this.ultimate.charging && !wantUlt) {
      this.fireUltimate();
      this.cb.onUltimate?.('fired');
    }
    input.ultimatePressed = false;
    if (input.ultimateChargePressed) {
      this.ultimate.startCharge();
      input.ultimateChargePressed = false;
    }
    this.ultimate.update(dt, this.time);

    // ---------------- shooting ----------------
    const clicked = input.consumePressed?.() ?? false;
    const wantFire = input.mouse?.down || input.touchFire || clicked || this.save.data.autofire;
    if (wantFire) this.firePlayer();
    this.weapons.update(dt);

    // dash
    const wantDash = keys.has('Space') || keys.has('ShiftLeft') || input.touchDash;
    if (wantDash) {
      // buffer the press so an early tap still dashes when the cooldown ends
      if (this.player.dashCooldown > 0) this.player.queueDash();
      if (this.player.dashCooldown <= 0 && this.player.tryDash(input.axis())) {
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

    // Death is authoritative here, not in hurtPlayer(): any damage source
    // (barrel splash, boss slam, direct takeDamage) must end the run, otherwise
    // the player can sit at 0 HP in a "zombie" state forever.
    if (this.player.isDead && this.state === 'playing') {
      this.gameOver();
      return;
    }

    // wave logic
    // edge-triggered keys are consumed per frame
    (this._input ?? NULL_INPUT).clearPressed?.();

    this.updateMode(dt);
    if (this.state !== 'playing') return; // mode may have ended the run
    this.updateWave(dt);

    // enemies
    for (const e of this.enemies) {
      if (e.isWarlord && e.alive) {
        const attacks = e.think(dt, this.player, this.arena, this.time);
        for (const atk of attacks) this.resolveBossAttack(e, atk);
        // think() only sets velocity — integrate movement here
        e.pos.x += e.vel.x * dt;
        e.pos.z += e.vel.z * dt;
        this.arena.resolveCollisions(e.pos, e.radius * 0.8);
        e.facing = Math.atan2(this.player.pos.x - e.pos.x, this.player.pos.z - e.pos.z);
      } else if (e.alive) {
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
      // Boss overrides update(), so its death animation never advances —
      // remove it directly instead of waiting for a timer that never runs.
      if (!e.alive && (e.isWarlord || e.deathTimer > 0.55)) {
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

    // barrels
    const detonations = this.barrels.update(dt, this.time, this.player.pos);
    for (const d of detonations) {
      this.explodeAt(d.pos, d.radius, d.damage, 0xff6a1e, d.source);
      this.shakeAmount = Math.min(1.1, this.shakeAmount + 0.6);
    }

    // railgun beams fade
    for (let i = this.beamHits.length - 1; i >= 0; i--) {
      const bm = this.beamHits[i];
      bm.life -= dt;
      bm.mat.opacity = Math.max(0, bm.life / bm.max) * 0.95;
      bm.mesh.scale.x = 1 + (1 - bm.life / bm.max) * 2.5;
      if (bm.life <= 0) {
        this.scene.remove(bm.mesh);
        bm.mesh.geometry.dispose();
        bm.mat.dispose();
        this.beamHits.splice(i, 1);
      }
    }

    // post-processing reaction to damage
    this.hurtGlow = Math.max(0, this.hurtGlow - dt * 2.2);
    this.postfx.update(dt, this.time, this.hurtGlow);
    this.damageNumbers.update(dt);

    this.arena.update(dt, this.time);
    this.particles.update(dt);
    this.effects.update(dt);

    // gauntlet pace: every boss kill heals a slice so the ladder is beatable
    if (this.modeDef.bossLadder > 0) {
      const boss = this.bossActive;
      if (boss && !boss.alive && !boss._rewarded) {
        boss._rewarded = true;
        this.player.heal?.(18);
        this.cb.onToast?.('BOSS DOWN', 'good');
      }
    }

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
      this.cb.onBoss?.({
        name: 'WARLORD',
        hp: this.bossActive.hp / this.bossActive.maxHp,
        phase: this.bossActive.phase ?? 1,
      });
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
      ultimateCharge: this.ultimate.charge / this.ultimate.maxCharge,
      ultimateReady: this.ultimate.ready,
      ultimateCharging: this.ultimate.charging,
      weapon: this.weapons.weapon,
      heat: this.weapons.heat,
      overheated: this.weapons.overheated,
      bossPhase: this.bossActive?.phase ?? 1,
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

    // brief slow-motion on boss phase changes / ultimates
    let scaled = dt;
    if (this.slowmo > 0) {
      this.slowmo = Math.max(0, this.slowmo - dt);
      scaled = dt * 0.35;
    }

    this.update(scaled);
    this.postfx.render();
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
