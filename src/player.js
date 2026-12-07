import * as THREE from 'three';
import { clamp, damp, lerp, TAU } from './utils.js';

/**
 * Third-person player character: procedurally built from primitives,
 * with acceleration-based movement, dash, recoil and weapon heat/bob.
 */
const UNIT_SCALE = new THREE.Vector3(1, 1, 1);

export class Player {
  constructor(scene, arena) {
    this.scene = scene;
    this.arena = arena;

    // Starts at the arena centre for the menu showcase; reset() moves it to the
    // actual spawn point when a run begins.
    this.pos = new THREE.Vector3(0, 0, 0);
    this.vel = new THREE.Vector3();
    this.facing = 0; // yaw, radians
    this.aimPoint = new THREE.Vector3(0, 0, 0);

    this.radius = 0.55;
    this.height = 1.75;

    // base stats (mutated by upgrades)
    this.stats = {
      maxHp: 100,
      speed: 9.2,
      damage: 12,
      fireRate: 6.2, // shots per second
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
    };

    this.hp = this.stats.maxHp;
    this.alive = true;

    this.fireCooldown = 0;
    this.dashCooldown = 0;
    this.dashTime = 0;
    this.dashDir = new THREE.Vector3();
    this.invuln = 0;
    this.hurtFlash = 0;
    this.recoil = 0;
    this.bob = 0;
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.damageDealt = 0;

    this._buildMesh();
    this._buildShadow();
  }

  _buildMesh() {
    const group = new THREE.Group();
    group.position.copy(this.pos);

    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x18233d,
      metalness: 0.82,
      roughness: 0.3,
      emissive: 0x0d2a44,
      emissiveIntensity: 0.85,
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: 0x00f0ff,
      emissive: 0x00f0ff,
      emissiveIntensity: 1.8,
      metalness: 0.4,
      roughness: 0.25,
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: 0x0a0f1c,
      metalness: 0.9,
      roughness: 0.35,
    });
    this.bodyMat = bodyMat;
    this.accentMat = accentMat;

    // torso
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.52, 6, 12), bodyMat);
    torso.position.y = 1.02;
    torso.castShadow = true;
    group.add(torso);

    // chest core (glowing)
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 12), accentMat);
    core.position.set(0, 1.12, 0.24);
    group.add(core);
    this.core = core;

    // head + visor
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 18, 14), bodyMat);
    head.position.y = 1.55;
    head.castShadow = true;
    group.add(head);

    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.34, 0.09, 0.06),
      new THREE.MeshBasicMaterial({ color: 0x00f0ff }),
    );
    visor.position.set(0, 1.57, 0.21);
    group.add(visor);
    this.visor = visor;

    // shoulder pads
    for (const s of [-1, 1]) {
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.36), darkMat);
      pad.position.set(s * 0.4, 1.3, 0);
      pad.rotation.z = s * 0.22;
      pad.castShadow = true;
      group.add(pad);

      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.3), accentMat);
      stripe.position.set(s * 0.5, 1.36, 0);
      group.add(stripe);
    }

    // legs
    for (const s of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.5, 4, 8), bodyMat);
      leg.position.set(s * 0.17, 0.42, 0);
      leg.castShadow = true;
      group.add(leg);
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.32), darkMat);
      boot.position.set(s * 0.17, 0.09, 0.04);
      group.add(boot);
    }

    // weapon arm + gun
    this.gunPivot = new THREE.Group();
    this.gunPivot.position.set(0.34, 1.16, 0.12);
    group.add(this.gunPivot);

    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.28, 4, 8), bodyMat);
    arm.rotation.x = Math.PI / 2;
    arm.position.z = 0.12;
    this.gunPivot.add(arm);

    const gunBody = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.15, 0.62), darkMat);
    gunBody.position.z = 0.46;
    gunBody.castShadow = true;
    this.gunPivot.add(gunBody);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.34, 10), darkMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.015, 0.86);
    this.gunPivot.add(barrel);

    const gunGlow = new THREE.Mesh(
      new THREE.BoxGeometry(0.02, 0.04, 0.4),
      new THREE.MeshBasicMaterial({ color: 0x00f0ff }),
    );
    gunGlow.position.set(0.07, 0, 0.5);
    this.gunPivot.add(gunGlow);
    this.gunGlow = gunGlow;

    // muzzle marker for tracer spawn
    this.muzzle = new THREE.Object3D();
    this.muzzle.position.set(0, 0.015, 1.02);
    this.gunPivot.add(this.muzzle);

    this.mesh = group;
    this.scene.add(group);

    this.legs = [];
    group.children.forEach((c) => {
      if (c.geometry?.type === 'CapsuleGeometry' && c.position.y < 0.7) this.legs.push(c);
    });
  }

  _buildShadow() {
    const geo = new THREE.CircleGeometry(0.6, 24);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.shadow = new THREE.Mesh(geo, mat);
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.03;
    this.scene.add(this.shadow);
  }

  get maxHp() {
    return this.stats.maxHp;
  }

  get dashMaxCooldown() {
    return 1.45 * (this.stats.dashCooldownMult ?? 1);
  }

  reset() {
    this.pos.set(0, 0, 8);
    this.vel.set(0, 0, 0);
    this.facing = Math.PI;
    this.alive = true;
    this.hp = this.stats.maxHp;
    this.fireCooldown = 0;
    this.dashCooldown = 0;
    this.dashTime = 0;
    this.invuln = 1.2;
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.damageDealt = 0;
    this.mesh.position.copy(this.pos);
    this.mesh.visible = true;
    this.shadow.visible = true;
    this.mesh.scale.setScalar(1);
    this.mesh.rotation.set(0, this.facing, 0);
    this.mesh.position.set(this.pos.x, 0, this.pos.z);
  }

  heal(amount) {
    this.hp = Math.min(this.stats.maxHp, this.hp + amount);
  }

  takeDamage(amount, sourcePos) {
    if (!this.alive || this.invuln > 0) return false;
    this.hp -= amount;
    this.hurtFlash = 1;
    this.invuln = 0.45;

    // small knockback away from source
    if (sourcePos) {
      const dx = this.pos.x - sourcePos.x;
      const dz = this.pos.z - sourcePos.z;
      const d = Math.hypot(dx, dz) || 1;
      this.vel.x += (dx / d) * 5;
      this.vel.z += (dz / d) * 5;
    }

    if (this.hp <= 0) {
      this.hp = 0;
      this.alive = false;
    }
    return true;
  }

  /** True once HP has been drained (survives the 0-invuln edge case). */
  get isDead() {
    return this.hp <= 0 || !this.alive;
  }

  /** Attempt to dash in the current input direction (or facing). */
  tryDash(input) {
    if (this.dashCooldown > 0 || !this.alive) return false;
    let dx = input.x;
    let dz = input.y;
    if (Math.hypot(dx, dz) < 0.15) {
      dx = Math.sin(this.facing);
      dz = Math.cos(this.facing);
    }
    const len = Math.hypot(dx, dz) || 1;
    this.dashDir.set(dx / len, 0, dz / len);
    this.dashTime = 0.2;
    this.dashCooldown = this.dashMaxCooldown;
    this.invuln = Math.max(this.invuln, 0.26);
    return true;
  }

  /** Fire one volley. Returns array of shot descriptors, or null. */
  tryShoot() {
    if (this.fireCooldown > 0 || !this.alive) return null;
    this.fireCooldown = 1 / this.stats.fireRate;

    const shots = [];
    const n = this.stats.multishot;
    const spread = this.stats.spread;

    for (let i = 0; i < n; i++) {
      let angle = this.facing;
      if (n > 1) {
        const t = i / (n - 1) - 0.5;
        angle += t * 0.16 * n;
      }
      angle += (Math.random() - 0.5) * spread * 2;

      const crit = Math.random() < this.stats.critChance;
      shots.push({
        angle,
        damage: this.stats.damage * (crit ? this.stats.critMult : 1),
        crit,
        speed: this.stats.bulletSpeed,
        size: this.stats.bulletSize,
        pierce: this.stats.pierce,
        explosive: this.stats.explosiveness,
      });
    }

    this.shotsFired += n;
    this.recoil = 1;
    return shots;
  }

  muzzleWorldPosition() {
    return this.muzzle.getWorldPosition(new THREE.Vector3());
  }

  update(dt, input, aimPoint, time) {
    if (!this.alive) {
      this.mesh.rotation.z = lerp(this.mesh.rotation.z, 1.4, damp(dt, 6));
      this.mesh.position.y = lerp(this.mesh.position.y, 0.2, damp(dt, 6));
      return;
    }

    this.fireCooldown -= dt;
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.invuln = Math.max(0, this.invuln - dt);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 3);
    this.recoil = Math.max(0, this.recoil - dt * 7);

    // regen
    if (this.stats.regen > 0) this.hp = Math.min(this.stats.maxHp, this.hp + this.stats.regen * dt);

    // ---------------- movement ----------------
    const ax = input.x;
    const az = input.y;

    if (this.dashTime > 0) {
      this.dashTime -= dt;
      const dashSpeed = this.stats.speed * 3.4;
      this.vel.x = this.dashDir.x * dashSpeed;
      this.vel.z = this.dashDir.z * dashSpeed;
    } else {
      const targetVX = ax * this.stats.speed;
      const targetVZ = az * this.stats.speed;
      const accel = damp(dt, 13);
      this.vel.x = lerp(this.vel.x, targetVX, accel);
      this.vel.z = lerp(this.vel.z, targetVZ, accel);
    }

    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.arena.resolveCollisions(this.pos, this.radius);

    // ---------------- aim / facing ----------------
    const dx = aimPoint.x - this.pos.x;
    const dz = aimPoint.z - this.pos.z;
    if (Math.hypot(dx, dz) > 0.35) {
      const target = Math.atan2(dx, dz);
      // shortest angular path
      let diff = ((target - this.facing + Math.PI * 3) % TAU) - Math.PI;
      this.facing += diff * damp(dt, 18);
    }

    // ---------------- animation ----------------
    const moving = Math.hypot(this.vel.x, this.vel.z);
    this.bob += dt * (4 + moving * 1.5);
    const bobAmt = clamp(moving / this.stats.speed, 0, 1.4);

    this.mesh.position.set(this.pos.x, Math.abs(Math.sin(this.bob * 2)) * 0.06 * bobAmt, this.pos.z);
    this.mesh.rotation.y = this.facing;
    this.mesh.rotation.z = -this.vel.x * 0.006;

    this.gunPivot.rotation.x = -0.06 + this.recoil * 0.28;
    this.gunPivot.position.z = 0.12 - this.recoil * 0.1;

    this.legs.forEach((leg, i) => {
      leg.rotation.x = Math.sin(this.bob * 2 + i * Math.PI) * 0.5 * bobAmt;
    });

    // visor flickers when invulnerable
    const flicker = this.invuln > 0 ? 0.5 + Math.sin(time * 45) * 0.5 : 1;
    this.visor.material.color.setRGB(0, flicker, flicker);
    this.core.material.emissiveIntensity = 1.4 + Math.sin(time * 4) * 0.4 + this.hurtFlash * 2;

    // hurt tint
    this.bodyMat.emissive.setRGB(
      0.05 + this.hurtFlash * 0.9,
      0.16 * (1 - this.hurtFlash * 0.6),
      0.27 * (1 - this.hurtFlash * 0.7),
    );

    // dash trail
    if (this.dashTime > 0) {
      this.shadow.material.opacity = 0.2;
      this.mesh.scale.set(1.08, 0.94, 1.08);
    } else {
      this.shadow.material.opacity = 0.42;
      // reuse a scratch vector: no allocation inside the frame loop
      this.mesh.scale.lerp(UNIT_SCALE, damp(dt, 10));
    }

    this.shadow.position.set(this.pos.x, 0.03, this.pos.z);
  }

  /** Camera-ready anchor point (shoulder height). */
  get cameraTarget() {
    return new THREE.Vector3(this.pos.x, 1.5, this.pos.z);
  }
}
