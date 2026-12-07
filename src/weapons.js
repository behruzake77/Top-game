import * as THREE from 'three';

/**
 * Weapon system.
 *
 * Each weapon describes BASE values. The player's upgraded stats act as
 * multipliers on top (see `resolve`), so progression still matters no matter
 * which gun you hold.
 */
export const BASELINE = {
  damage: 12,
  fireRate: 6.2,
  bulletSpeed: 46,
  bulletSize: 0.16,
};

export const WEAPONS = [
  {
    id: 'rifle',
    name: { uz: 'PULS RIFLE', en: 'PULSE RIFLE' },
    short: 'RIFLE',
    desc: { uz: "Balanslangan, tez otadi", en: 'Balanced, rapid fire' },
    color: 0x00f0ff,
    auto: true,
    damage: 12,
    fireRate: 6.2,
    speed: 46,
    size: 0.16,
    pellets: 1,
    spread: 0.035,
    pierce: 0,
    knockback: 1,
    scaleDamage: 1,
    scaleFireRate: 1,
    scaleSpeed: 1,
    action: 'projectile',
    heatPerShot: 3.2,
    coolRate: 26,
    maxHeat: 100,
  },
  {
    id: 'scatter',
    name: { uz: 'SOCHILUVCHI', en: 'SCATTERGUN' },
    short: 'SCATTER',
    desc: { uz: "6 ta o'q, kuchli itarish", en: '6 pellets, heavy knockback' },
    color: 0xffb800,
    auto: true,
    damage: 6.5,
    fireRate: 2.1,
    speed: 38,
    size: 0.15,
    pellets: 6,
    spread: 0.34,
    pierce: 0,
    knockback: 2.6,
    life: 0.42,
    heatPerShot: 14,
    coolRate: 22,
    maxHeat: 100,
    scaleDamage: 1,
    scaleFireRate: 1,
    scaleSpeed: 1,
    action: 'projectile',
  },
  {
    id: 'lance',
    name: { uz: 'NAYZA', en: 'LANCE RAILGUN' },
    short: 'LANCE',
    desc: { uz: "Qatorni teshib o'tadi", en: 'Pierces the whole line' },
    color: 0x8a5cff,
    auto: false,
    damage: 68,
    fireRate: 0.95,
    speed: 120,
    size: 0.13,
    pellets: 1,
    spread: 0.006,
    pierce: 6,
    knockback: 2.2,
    life: 1.2,
    scaleDamage: 1,
    scaleFireRate: 1.25,
    scaleSpeed: 1,
    action: 'rail',
    heatPerShot: 30,
    coolRate: 16,
    maxHeat: 100,
  },
  {
    id: 'swarm',
    name: { uz: 'RAKETA UYASI', en: 'ROCKET POD' },
    short: 'ROCKET',
    desc: { uz: 'Portlash bilan hududiy zarar', en: 'Splash damage rockets' },
    color: 0xff2f6d,
    auto: true,
    damage: 30,
    fireRate: 1.55,
    speed: 30,
    size: 0.26,
    pellets: 1,
    spread: 0.02,
    pierce: 0,
    knockback: 1.6,
    explosive: 1.0,
    splash: 4.2,
    scaleDamage: 1,
    scaleFireRate: 1.15,
    scaleSpeed: 0.9,
    action: 'rocket',
    heatPerShot: 22,
    coolRate: 18,
    maxHeat: 100,
  },
];

/** Turn a weapon definition + player stats into concrete shot numbers. */
export function resolve(weapon, stats) {
  const dmgMult = stats.damage / BASELINE.damage;
  const rateMult = stats.fireRate / BASELINE.fireRate;
  const speedMult = stats.bulletSpeed / BASELINE.bulletSpeed;

  return {
    damage: weapon.damage * dmgMult,
    // rockets/scatter already have low base rates; damping keeps them usable
    fireRate: Math.max(0.5, weapon.fireRate * rateMult * (weapon.scaleFireRate ?? 1)),
    speed: weapon.speed * speedMult * (weapon.scaleSpeed ?? 1),
    size: Math.max(0.06, weapon.size + (stats.bulletSize - BASELINE.bulletSize) * 0.6),
    pellets: weapon.pellets,
    spread: weapon.spread,
    pierce: weapon.pierce + stats.pierce,
    knockback: weapon.knockback * stats.knockback,
    explosive: (weapon.explosive ?? 0) + stats.explosiveness,
    splash: weapon.splash ?? 3.2,
    life: weapon.life ?? 1.7,
    color: weapon.color,
    critChance: stats.critChance,
    critMult: stats.critMult,
    action: weapon.action,
    auto: weapon.auto,
  };
}

/* ---------------------------------------------------------------------- */
/* Weapon visuals                                                          */
/* ---------------------------------------------------------------------- */
function buildRifle(accent) {
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: 0x0a0f1c, metalness: 0.9, roughness: 0.35 });
  const glow = new THREE.MeshBasicMaterial({ color: accent });

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.15, 0.62), dark);
  body.position.z = 0.46;
  body.castShadow = true;
  g.add(body);

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.34, 10), dark);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.015, 0.86);
  g.add(barrel);

  const strip = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.04, 0.4), glow);
  strip.position.set(0.07, 0, 0.5);
  g.add(strip);
  return g;
}

function buildScatter(accent) {
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: 0x181008, metalness: 0.85, roughness: 0.4 });
  const glow = new THREE.MeshBasicMaterial({ color: accent });

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.18, 0.5), dark);
  body.position.z = 0.4;
  body.castShadow = true;
  g.add(body);

  for (const sx of [-1, 1]) {
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.44, 8), dark);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(sx * 0.055, 0.02, 0.8);
    g.add(barrel);
  }
  const muzzle = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.05), glow);
  muzzle.position.set(0, 0.02, 1.0);
  g.add(muzzle);
  return g;
}

function buildLance(accent) {
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: 0x0c0a1c, metalness: 0.92, roughness: 0.3 });
  const glow = new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.9 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.12, 0.7), dark);
  body.position.z = 0.5;
  g.add(body);

  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.9), glow);
  rail.position.set(0, 0.06, 0.7);
  g.add(rail);

  // energy coils
  for (let i = 0; i < 3; i++) {
    const coil = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.018, 6, 12), glow);
    coil.rotation.y = Math.PI / 2;
    coil.position.set(0, 0.02, 0.35 + i * 0.2);
    g.add(coil);
  }
  return g;
}

function buildSwarm(accent) {
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c0a12, metalness: 0.88, roughness: 0.36 });
  const glow = new THREE.MeshBasicMaterial({ color: accent });

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.1, 0.55, 8), dark);
  body.rotation.x = Math.PI / 2;
  body.position.z = 0.45;
  g.add(body);

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.3, 6), dark);
    tube.rotation.x = Math.PI / 2;
    tube.position.set(Math.cos(a) * 0.075, Math.sin(a) * 0.075, 0.72);
    g.add(tube);

    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 5), glow);
    tip.position.set(Math.cos(a) * 0.075, Math.sin(a) * 0.075, 0.88);
    g.add(tip);
  }
  return g;
}

const BUILDERS = { rifle: buildRifle, scatter: buildScatter, lance: buildLance, swarm: buildSwarm };

export class WeaponSystem {
  constructor(player) {
    this.player = player;
    this.index = 0;
    this.models = {};
    this.switchTimer = 0;
    this.recoilKick = 0;

    // Weapon heat: sustained fire overheats the gun and forces a cooldown,
    // which turns "hold fire forever" into a real resource decision.
    this.heat = 0;
    this.overheated = false;
    this.overheatTimer = 0;

    for (const w of WEAPONS) {
      const model = BUILDERS[w.id](w.color);
      model.visible = false;
      player.gunPivot.add(model);
      this.models[w.id] = model;
    }
    this.models[WEAPONS[0].id].visible = true;

    // muzzle marker lives inside the active model
    this._syncMuzzle();
  }

  get weapon() {
    return WEAPONS[this.index];
  }

  get id() {
    return this.weapon.id;
  }

  _syncMuzzle() {
    const model = this.models[this.weapon.id];
    if (!model) return;
    if (this.player.muzzle.parent) this.player.muzzle.parent.remove(this.player.muzzle);
    const forward = { rifle: 1.05, scatter: 1.06, lance: 1.15, swarm: 0.95 }[this.weapon.id] ?? 1;
    this.player.muzzle.position.set(0, 0.02, forward);
    model.add(this.player.muzzle);
  }

  select(index) {
    if (index === this.index || index < 0 || index >= WEAPONS.length) return false;
    this.models[this.weapon.id].visible = false;
    this.index = index;
    this.models[this.weapon.id].visible = true;
    this.player.fireCooldown = Math.max(this.player.fireCooldown, 0.16);
    this._syncMuzzle();
    this.switchTimer = 0.22;
    return true;
  }

  cycle(dir = 1) {
    return this.select((this.index + dir + WEAPONS.length) % WEAPONS.length);
  }

  /** Resolved numbers for the equipped weapon. */
  current() {
    return resolve(this.weapon, this.player.stats);
  }

  addHeat(w) {
    const per = (w.heatPerShot ?? 4) * (this.player.stats.fireRate / BASELINE.fireRate) * 0.6;
    this.heat = Math.min(100, this.heat + per);
    if (this.heat >= 100 && !this.overheated) {
      this.overheated = true;
      this.overheatTimer = 1.6;
      return true;
    }
    return false;
  }

  update(dt) {
    // cooling (faster when not firing)
    const w = this.weapon;
    if (this.overheated) {
      this.overheatTimer -= dt;
      this.heat = Math.max(0, this.heat - dt * 55);
      if (this.overheatTimer <= 0) {
        this.overheated = false;
        this.heat = 0;
      }
    } else {
      this.heat = Math.max(0, this.heat - dt * (w.coolRate ?? 24));
    }
    this.switchTimer = Math.max(0, this.switchTimer - dt);
    this.recoilKick = Math.max(0, this.recoilKick - dt * 6);
    // gun dips while switching: reads as a reload
    const dip = this.switchTimer > 0 ? Math.sin((this.switchTimer / 0.22) * Math.PI) * 0.5 : 0;
    this.player.gunPivot.rotation.z = -dip * 0.7;
  }
}
