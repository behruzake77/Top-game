import * as THREE from 'three';
import { clamp, damp, TAU } from './utils.js';

/**
 * OVERDRIVE ULTIMATE — a channelled shockwave nova.
 *
 * Hold to charge a ring of energy; release to fire a 360° blast that damages
 * and hurls every enemy in radius, then leaves a shockwave ring decal.
 */
export class Ultimate {
  constructor(scene, player, particles, effects) {
    this.scene = scene;
    this.player = player;
    this.particles = particles;
    this.effects = effects;

    this.charge = 0; // 0..100 energy
    this.maxCharge = 100;
    this.charging = false;
    this.chargingTime = 0;
    this.active = false;
    this.activeTime = 0;
    this.radius = 0;
    this.maxRadius = 16;
    this.damage = 140;
    this.cooldown = 0;

    // --- visuals (all hidden until used) ---
    this.group = new THREE.Group();
    scene.add(this.group);

    this.waveRing = new THREE.Mesh(
      new THREE.RingGeometry(0.92, 1, 96),
      new THREE.MeshBasicMaterial({
        color: 0x00f0ff,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.waveRing.rotation.x = -Math.PI / 2;
    this.group.add(this.waveRing);

    this.waveRing2 = this.waveRing.clone();
    this.waveRing2.material = this.waveRing.material.clone();
    this.waveRing2.material.color.set(0x8a5cff);
    this.group.add(this.waveRing2);

    this.chargeRing = new THREE.Mesh(
      new THREE.RingGeometry(1.4, 1.62, 64),
      new THREE.MeshBasicMaterial({
        color: 0x00f0ff,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.chargeRing.rotation.x = -Math.PI / 2;
    this.group.add(this.chargeRing);

    // orbiting energy motes while charging
    this.motes = [];
    const moteGeo = new THREE.OctahedronGeometry(0.1, 0);
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(
        moteGeo,
        new THREE.MeshBasicMaterial({ color: 0x9ff8ff, transparent: true, opacity: 0 }),
      );
      this.group.add(m);
      this.motes.push({ mesh: m, phase: (i / 10) * TAU, radius: 1.6 + (i % 3) * 0.35 });
    }

    this.light = new THREE.PointLight(0x00f0ff, 0, 34, 2);
    this.group.add(this.light);

    this.onReady = null; // callback when charge hits max
    this._readyNotified = false;
  }

  get ready() {
    return this.charge >= this.maxCharge && this.cooldown <= 0;
  }

  /** Add energy from damage dealt / kills. */
  addEnergy(amount) {
    if (this.charging || this.active) return;
    const before = this.charge;
    this.charge = clamp(this.charge + amount, 0, this.maxCharge);
    if (before < this.maxCharge && this.charge >= this.maxCharge && !this._readyNotified) {
      this._readyNotified = true;
      this.onReady?.();
    }
  }

  /** @returns {boolean} whether the charge started */
  startCharge() {
    if (!this.ready || this.active) return false;
    this.charging = true;
    this.chargingTime = 0;
    return true;
  }

  /**
   * Release the charge.
   * @returns {{radius:number,damage:number}|null} blast descriptor for the game
   */
  release() {
    if (!this.charging) return null;
    this.charging = false;

    // partial charge (tapped early) gives a smaller, weaker blast
    const power = clamp(0.35 + (this.chargingTime / 0.75) * 0.65, 0.35, 1);
    this.charge = 0;
    this._readyNotified = false;
    this.cooldown = 1.1;
    this.active = true;
    this.activeTime = 0;
    this.radius = 0;
    this.blastRadius = this.maxRadius * power;
    this.blastDamage = this.damage * power;

    this.waveRing.position.set(this.player.pos.x, 0.08, this.player.pos.z);
    this.waveRing2.position.copy(this.waveRing.position);
    this.waveRing.material.opacity = 0.95;
    this.waveRing2.material.opacity = 0.7;
    this.light.position.set(this.player.pos.x, 2.2, this.player.pos.z);
    this.light.intensity = 140 * power;

    this.particles.burst(new THREE.Vector3(this.player.pos.x, 1, this.player.pos.z), 40, {
      color: new THREE.Color(0x00f0ff),
      speed: 18 * power,
      size: 0.12,
      life: 0.6,
      gravity: -1,
      up: 0.35,
    });

    return { radius: this.blastRadius, damage: this.blastDamage, power };
  }

  update(dt, time) {
    this.cooldown = Math.max(0, this.cooldown - dt);

    // ---- charging visuals ----
    if (this.charging) {
      this.chargingTime += dt;
      const p = clamp(1 - this.chargingTime / 0.9, 0, 1);
      this.chargeRing.position.set(this.player.pos.x, 0.09, this.player.pos.z);
      this.chargeRing.scale.setScalar(0.55 + p * 0.8);
      this.chargeRing.material.opacity = 0.35 + Math.sin(time * 22) * 0.2 + p * 0.3;
      this.light.position.set(this.player.pos.x, 1.6, this.player.pos.z);
      this.light.intensity = 20 + p * 80;

      for (const m of this.motes) {
        m.phase += dt * (3 + p * 6);
        const r = m.radius * (0.7 + p * 0.9);
        m.mesh.position.set(
          this.player.pos.x + Math.cos(m.phase) * r,
          0.7 + Math.sin(m.phase * 2) * 0.25 + p * 0.5,
          this.player.pos.z + Math.sin(m.phase) * r,
        );
        m.mesh.rotation.x += dt * 8;
        m.mesh.material.opacity = 0.4 + p * 0.6;
        m.mesh.scale.setScalar(0.7 + p * 0.9);
      }
      this.particles.burst(new THREE.Vector3(this.player.pos.x, 0.3, this.player.pos.z), 1, {
        color: new THREE.Color(0x9ff8ff),
        speed: 4,
        size: 0.06,
        life: 0.3,
        gravity: -2,
      });
    } else {
      this.chargeRing.material.opacity = damp(dt, 12) * this.chargeRing.material.opacity;
      for (const m of this.motes) m.mesh.material.opacity = Math.max(0, m.mesh.material.opacity - dt * 3);
      if (this.chargeRing.material.opacity < 0.02) this.chargeRing.material.opacity = 0;
      this.light.intensity = Math.max(0, this.light.intensity - dt * 220);
    }

    // ---- expanding shockwave ----
    if (this.active) {
      this.activeTime += dt;
      const k = clamp(this.activeTime / 0.55, 0, 1);
      this.radius = 1 + (this.blastRadius - 1) * (1 - Math.pow(1 - k, 2.4));
      this.waveRing.scale.setScalar(this.radius);
      this.waveRing2.scale.setScalar(this.radius * 0.82);
      this.waveRing.material.opacity = 0.95 * (1 - k);
      this.waveRing2.material.opacity = 0.7 * (1 - k) ** 1.5;
      this.light.intensity = Math.max(0, 140 * (1 - k) * (this.blastRadius / this.maxRadius));
      if (this.activeTime > 0.6) {
        this.active = false;
        this.waveRing.material.opacity = 0;
        this.waveRing2.material.opacity = 0;
        this.light.intensity = 0;
      }
    }
  }

  reset() {
    this.charge = 0;
    this.charging = false;
    this.active = false;
    this.cooldown = 0;
    this._readyNotified = false;
    this.waveRing.material.opacity = 0;
    this.waveRing2.material.opacity = 0;
    this.chargeRing.material.opacity = 0;
    this.light.intensity = 0;
    for (const m of this.motes) m.mesh.material.opacity = 0;
  }
}
