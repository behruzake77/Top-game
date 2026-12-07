import * as THREE from 'three';
import { clamp, damp, lerp, TAU } from './utils.js';
import { makeMetalTextures } from './textures.js';

/**
 * Third-person player character.
 *
 * Built as a small articulated rig (hips → torso → head/arms, hips → legs) so
 * movement reads as a real body: run cycle with arm counter-swing, lean into
 * acceleration, turn banking, landing squash and a ragdoll-ish death. All of
 * it is procedural — no animation assets.
 */

const UNIT_SCALE = new THREE.Vector3(1, 1, 1);

export class Player {
  constructor(scene, arena) {
    this.scene = scene;
    this.arena = arena;

    this.pos = new THREE.Vector3(0, 0, 0);
    this.vel = new THREE.Vector3();
    this.facing = 0;
    this.aimPoint = new THREE.Vector3(0, 0, 0);

    this.radius = 0.55;
    this.height = 1.75;

    this.stats = {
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
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.damageDealt = 0;

    // animation state
    this.cycle = 0; // run-cycle phase
    this.landTimer = 0;
    this.deathTimer = 0;
    this.lean = 0;
    this.bank = 0;
    this.breath = Math.random() * TAU;

    this._buildMesh();
    this._buildShadow();
    this._buildMuzzleFlash();
  }

  /* ------------------------------------------------------------------ */
  /* Model                                                               */
  /* ------------------------------------------------------------------ */
  _buildMesh() {
    const tex = makeMetalTextures();
    const suit = new THREE.MeshStandardMaterial({
      color: 0x2a3550,
      map: tex.map,
      normalMap: tex.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      metalness: 0.72,
      roughness: 0.42,
      emissive: 0x0b2138,
      emissiveIntensity: 0.55,
    });
    const dark = new THREE.MeshStandardMaterial({ color: 0x0d1424, metalness: 0.9, roughness: 0.34 });
    const accent = new THREE.MeshStandardMaterial({
      color: 0x00f0ff,
      emissive: 0x00f0ff,
      emissiveIntensity: 2.2,
      metalness: 0.3,
      roughness: 0.2,
    });
    this.suit = suit;
    this.accentMat = accent;

    this.root = new THREE.Group();
    this.root.position.copy(this.pos);
    this.scene.add(this.root);

    // hips act as the animation root (bob / squash happen here)
    this.hips = new THREE.Group();
    this.hips.position.y = 0.92;
    this.root.add(this.hips);

    const pelvis = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.16, 4, 10), dark);
    pelvis.position.y = 0.02;
    pelvis.scale.set(1.15, 1, 0.9);
    pelvis.castShadow = true;
    this.hips.add(pelvis);

    // ---------------- torso ----------------
    this.torso = new THREE.Group();
    this.hips.add(this.torso);

    const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.245, 0.34, 6, 14), suit);
    chest.position.y = 0.33;
    chest.scale.set(1.12, 1, 0.86);
    chest.castShadow = true;
    this.torso.add(chest);

    // chest core
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 10), accent);
    core.position.set(0, 0.36, 0.2);
    this.torso.add(core);
    this.core = core;

    // back-plate fins
    for (const sx of [-1, 1]) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.28, 0.12), dark);
      fin.position.set(sx * 0.14, 0.36, -0.2);
      fin.rotation.x = 0.22;
      this.torso.add(fin);
    }

    // ---------------- head ----------------
    this.neck = new THREE.Group();
    this.neck.position.y = 0.62;
    this.torso.add(this.neck);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.155, 18, 14), suit);
    head.scale.set(0.95, 1.05, 0.95);
    head.position.y = 0.1;
    head.castShadow = true;
    this.neck.add(head);

    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.06, 0.04),
      new THREE.MeshBasicMaterial({ color: 0x00f0ff }),
    );
    visor.position.set(0, 0.11, 0.14);
    this.neck.add(visor);
    this.visor = visor;

    // antenna
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.012, 0.26, 5), dark);
    ant.position.set(-0.08, 0.3, -0.04);
    ant.rotation.z = 0.25;
    this.neck.add(ant);

    // ---------------- shoulders / arms ----------------
    this.arms = [];
    for (const side of [-1, 1]) {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.28, 0.5, 0);
      this.torso.add(shoulder);

      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.15, 0.22), dark);
      pad.position.y = 0.02;
      pad.rotation.z = side * 0.2;
      pad.castShadow = true;
      shoulder.add(pad);

      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.03, 0.18), accent);
      strip.position.set(side * 0.09, 0.06, 0);
      shoulder.add(strip);

      // upper arm + elbow so the arm can bend
      const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.2, 4, 8), suit);
      upper.position.y = -0.16;
      shoulder.add(upper);

      const elbow = new THREE.Group();
      elbow.position.y = -0.3;
      shoulder.add(elbow);

      const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.18, 4, 8), suit);
      fore.position.y = -0.12;
      elbow.add(fore);

      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.1, 0.09), dark);
      hand.position.y = -0.25;
      elbow.add(hand);

      this.arms.push({ side, shoulder, elbow, hand });
    }

    // ---------------- legs ----------------
    this.legs = [];
    for (const side of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(side * 0.13, -0.04, 0);
      this.hips.add(hip);

      const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.26, 4, 8), suit);
      thigh.position.y = -0.19;
      thigh.castShadow = true;
      hip.add(thigh);

      const knee = new THREE.Group();
      knee.position.y = -0.4;
      hip.add(knee);

      const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.24, 4, 8), suit);
      shin.position.y = -0.17;
      shin.castShadow = true;
      knee.add(shin);

      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.09, 0.24), dark);
      boot.position.set(0, -0.34, 0.04);
      knee.add(boot);

      this.legs.push({ side, hip, knee, boot });
    }

    // ---------------- weapon mount (top of right forearm) ----------------
    this.gunPivot = new THREE.Group();
    this.gunPivot.position.set(0, -0.24, 0.1);
    this.arms[1].elbow.add(this.gunPivot);

    // placeholder so muzzle exists before the weapon system attaches a model
    this.muzzle = new THREE.Object3D();
    this.muzzle.position.set(0, 0, 0.9);
    this.gunPivot.add(this.muzzle);

    // legacy alias used by older systems / tests
    this.mesh = this.root;
  }

  _buildShadow() {
    const geo = new THREE.CircleGeometry(0.52, 26);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    this.shadow = new THREE.Mesh(geo, mat);
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.03;
    this.scene.add(this.shadow);
  }

  _buildMuzzleFlash() {
    const geo = new THREE.PlaneGeometry(0.5, 0.5);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x9ff8ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.flash = new THREE.Mesh(geo, mat);
    this.flash.visible = false;
    this.scene.add(this.flash);
    this.flashTime = 0;

    this.flashLight = new THREE.PointLight(0x9ff8ff, 0, 9, 2);
    this.scene.add(this.flashLight);
  }

  /** Trigger the muzzle flash at the current barrel position. */
  popMuzzle(color = 0x9ff8ff, scale = 1) {
    this.flashTime = 0.06;
    this.flash.visible = true;
    this.flash.material.color.set(color);
    this.flash.scale.setScalar(scale * (0.8 + Math.random() * 0.5));
    this.flash.material.opacity = 0.9;
    this.flashLight.color.set(color);
    this.flashLight.intensity = 6 * scale;
  }

  /* ------------------------------------------------------------------ */
  /* State                                                               */
  /* ------------------------------------------------------------------ */
  get maxHp() {
    return this.stats.maxHp;
  }

  get dashMaxCooldown() {
    return 1.45 * (this.stats.dashCooldownMult ?? 1);
  }

  get isDead() {
    return this.hp <= 0 || !this.alive;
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
    this.deathTimer = 0;
    this.landTimer = 0;
    this.cycle = 0;
    this.lean = 0;
    this.bank = 0;

    this.root.position.set(this.pos.x, 0, this.pos.z);
    this.root.rotation.set(0, this.facing, 0);
    this.hips.position.y = 0.92;
    this.hips.rotation.set(0, 0, 0);
    this.hips.scale.set(1, 1, 1);
    this.torso.rotation.set(0, 0, 0);
    this.root.visible = true;
    this.shadow.visible = true;
    this.flash.visible = false;
    this.flashLight.intensity = 0;
  }

  heal(amount) {
    this.hp = Math.min(this.stats.maxHp, this.hp + amount);
  }

  takeDamage(amount, sourcePos) {
    if (!this.alive || this.invuln > 0) return false;
    this.hp -= amount;
    this.hurtFlash = 1;
    this.invuln = 0.45;
    this.landTimer = Math.max(this.landTimer, 0.12);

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
      this.deathTimer = 0;
    }
    return true;
  }

  /**
   * Snap part of the way toward an aim angle. Used by the weapon system so the
   * model visibly points where the bullets actually go.
   */
  faceTowards(angle, strength = 0.5) {
    const diff = ((angle - this.facing + Math.PI * 3) % TAU) - Math.PI;
    this.facing += diff * clamp(strength, 0, 1);
    this.facing = ((this.facing + Math.PI) % TAU + TAU) % TAU - Math.PI;
  }

  /** Queue a dash press; it fires the moment the cooldown ends (input buffer). */
  queueDash() {
    this.dashQueuedFor = 0.18;
  }

  tryDash(input) {
    if (this.dashCooldown > 0 || !this.alive) return false;
    this.dashQueuedFor = 0;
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
    this.bank = this.dashDir.x * 0.5;
    return true;
  }

  tryShoot() {
    if (this.fireCooldown > 0 || !this.alive) return null;
    this.fireCooldown = 1 / this.stats.fireRate;
    const shots = [];
    const n = this.stats.multishot;
    for (let i = 0; i < n; i++) {
      let angle = this.facing;
      if (n > 1) {
        const t = i / (n - 1) - 0.5;
        angle += t * 0.16 * n;
      }
      angle += (Math.random() - 0.5) * this.stats.spread * 2;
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

  /* ------------------------------------------------------------------ */
  /* Update                                                              */
  /* ------------------------------------------------------------------ */
  update(dt, input, aimPoint, time) {
    this.fireCooldown -= dt;
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.invuln = Math.max(0, this.invuln - dt);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 3);
    this.recoil = Math.max(0, this.recoil - dt * 7);
    this.landTimer = Math.max(0, this.landTimer - dt);
    this.breath += dt * 1.6;

    // buffered dash: pressing slightly early still registers
    this.dashQueuedFor = Math.max(0, (this.dashQueuedFor ?? 0) - dt);
    if (this.dashQueuedFor > 0 && this.dashCooldown <= 0 && this.alive) {
      this.tryDash(input);
    }

    // muzzle flash decay
    if (this.flashTime > 0) {
      this.flashTime -= dt;
      const k = Math.max(0, this.flashTime / 0.06);
      this.flash.material.opacity = 0.9 * k;
      this.flashLight.intensity = 6 * k;
      if (this.flashTime <= 0) {
        this.flash.visible = false;
        this.flashLight.intensity = 0;
      }
    }

    if (!this.alive) {
      this._animateDeath(dt);
      return;
    }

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
    const adx = aimPoint.x - this.pos.x;
    const adz = aimPoint.z - this.pos.z;
    if (Math.hypot(adx, adz) > 0.35) {
      const target = Math.atan2(adx, adz);
      let diff = ((target - this.facing + Math.PI * 3) % TAU) - Math.PI;
      this.facing += diff * damp(dt, 16);
      // bank slightly into the turn
      this.bank = lerp(this.bank, clamp(diff, -0.6, 0.6) * 0.35, damp(dt, 8));
    }

    this._animate(dt, time);
  }

  _animate(dt, time) {
    const speed = Math.hypot(this.vel.x, this.vel.z);
    const norm = clamp(speed / Math.max(0.001, this.stats.speed), 0, 1.4);

    // run cycle advances with distance, so the feet don't slide
    this.cycle += dt * (3.2 + norm * 9.5);

    const radius = 1;
    this.root.position.set(this.pos.x, 0, this.pos.z);
    this.root.rotation.y = this.facing;
    this.root.rotation.z = this.bank * 0.35;

    // lean into acceleration (real bodies do this)
    this.lean = lerp(this.lean, -norm * 0.16, damp(dt, 6));
    this.torso.rotation.x = this.lean + Math.sin(this.breath) * 0.012;

    // vertical bob: two bounces per stride
    const bob = Math.abs(Math.sin(this.cycle)) * 0.055 * norm;
    let squash = 1;
    if (this.landTimer > 0) {
      const k = this.landTimer / 0.12;
      squash = 1 - Math.sin(k * Math.PI) * 0.14;
      this.hips.position.y = 0.92 - Math.sin(k * Math.PI) * 0.09;
    } else {
      this.hips.position.y = 0.92 + bob;
    }
    this.hips.scale.set(1 + (1 - squash) * 0.5, squash, 1 + (1 - squash) * 0.5);

    // ---- legs: hip swing + knee bend ----
    for (const leg of this.legs) {
      const phase = this.cycle + (leg.side > 0 ? Math.PI : 0);
      const swing = Math.sin(phase);
      leg.hip.rotation.x = swing * 0.72 * norm;
      // knees only bend backwards, more on the recovery half of the stride
      const bend = Math.max(0, -swing) * 0.9 * norm + 0.06;
      leg.knee.rotation.x = bend;
      leg.boot.rotation.x = -bend * 0.4;
    }

    // ---- arms: counter-swing; the weapon arm stays aimed ----
    const [leftArm, rightArm] = this.arms;
    leftArm.shoulder.rotation.x = -Math.sin(this.cycle) * 0.55 * norm;
    leftArm.elbow.rotation.x = -0.35 - norm * 0.45;
    leftArm.shoulder.rotation.z = 0.12;

    // right arm points the gun forward, with recoil kick
    rightArm.shoulder.rotation.x = lerp(-1.15, -0.9, norm) + this.recoil * 0.22;
    rightArm.shoulder.rotation.z = -0.34;
    rightArm.elbow.rotation.x = 0.5 + this.recoil * 0.25;

    // ---------------- gun / muzzle flash placement ----------------
    this.root.updateMatrixWorld(true);
    const muzzlePos = this.muzzle.getWorldPosition(new THREE.Vector3());
    this.flash.position.copy(muzzlePos);
    // billboard the flash along the barrel so it faces the camera-ish direction
    this.flash.rotation.set(0, this.facing, Math.random() * TAU);
    this.flashLight.position.copy(muzzlePos);

    // idle sway on the head, plus look up slightly when aiming far
    this.neck.rotation.y = Math.sin(this.breath * 0.5) * 0.05;
    this.neck.rotation.x = -0.05 + Math.sin(this.breath * 0.8) * 0.02;

    // glow pulse
    const hurt = this.hurtFlash;
    this.core.material.emissiveIntensity = 1.6 + Math.sin(time * 4) * 0.35 + hurt * 3;
    this.visor.material.color.setRGB(
      0.0 + hurt,
      0.85 + Math.sin(time * 3) * 0.1,
      1.0,
    );

    // invulnerability flicker
    const flick = this.invuln > 0 ? 0.55 + Math.sin(time * 42) * 0.45 : 1;
    this.accentMat.opacity = flick;
    this.suit.emissive.setRGB(0.03 + hurt * 0.9, 0.12 * (1 - hurt * 0.7), 0.2 * (1 - hurt * 0.8));

    // dash stretch
    if (this.dashTime > 0) {
      this.root.scale.set(1.06, 0.96, 1.06);
    } else {
      this.root.scale.lerp(UNIT_SCALE, damp(dt, 12));
    }

    // shadow follows and shrinks when airborne (dash)
    this.shadow.position.set(this.pos.x, 0.03, this.pos.z);
    this.shadow.material.opacity = 0.45 - (this.hips.position.y - 0.92) * 1.2;
    this.shadow.scale.setScalar(1 + (this.hips.position.y - 0.92) * 0.6);
  }

  _animateDeath(dt) {
    this.deathTimer += dt;
    const k = clamp(this.deathTimer / 0.9, 0, 1);
    const ease = 1 - Math.pow(1 - k, 3);

    // topple backwards, limbs going limp
    this.root.rotation.x = -ease * 1.45;
    this.root.position.y = ease * 0.18;
    this.hips.position.y = 0.92 - ease * 0.18;

    const limp = Math.sin(this.deathTimer * 9) * 0.25 * (1 - ease);
    for (const leg of this.legs) {
      leg.hip.rotation.x = lerp(leg.hip.rotation.x, 0.35 + limp, damp(dt, 6));
      leg.knee.rotation.x = lerp(leg.knee.rotation.x, 0.75, damp(dt, 6));
    }
    for (const arm of this.arms) {
      arm.shoulder.rotation.x = lerp(arm.shoulder.rotation.x, -0.6, damp(dt, 5));
      arm.shoulder.rotation.z = lerp(arm.shoulder.rotation.z, arm.side * 0.9, damp(dt, 5));
    }
    this.torso.rotation.x = lerp(this.torso.rotation.x, 0.25, damp(dt, 4));
    this.shadow.material.opacity = 0.45 * (1 - ease * 0.6);
    this.shadow.scale.set(1 + ease * 0.5, 1, 1 + ease * 0.5);
  }

  get cameraTarget() {
    return new THREE.Vector3(this.pos.x, 1.5, this.pos.z);
  }
}
