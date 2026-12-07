import * as THREE from 'three';
import { clamp, rand } from './utils.js';

/**
 * Destructible explosive barrels. They start hidden and are activated on a
 * wave timer — shooting one chains damage to everything nearby, so the arena
 * becomes a tactical resource instead of a flat floor.
 */
export class Barrels {
  constructor(scene, arena, particles, effects) {
    this.scene = scene;
    this.arena = arena;
    this.particles = particles;
    this.effects = effects;
    this.items = [];
    this.group = new THREE.Group();
    scene.add(this.group);

    this.bodyGeo = new THREE.CylinderGeometry(0.55, 0.55, 1.25, 14, 1);
    this.ringGeo = new THREE.TorusGeometry(0.57, 0.055, 6, 18);

    this.spawnTimer = 0;
  }

  spawn(limit = 4, playerPos = null) {
    const live = this.items.filter((b) => b.active).length;
    if (live >= limit) return null;

    // never drop a bomb in the player's lap
    const p = this.arena.randomSpawnPoint(playerPos, 10);
    const pos = new THREE.Vector3(p.x, 0, p.z);

    const mat = new THREE.MeshStandardMaterial({
      color: 0xb02a12,
      emissive: 0xff4a1e,
      emissiveIntensity: 0.5,
      metalness: 0.7,
      roughness: 0.35,
    });
    const body = new THREE.Mesh(this.bodyGeo, mat);
    body.position.y = 0.63;
    body.castShadow = true;

    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffd400 });
    const ring1 = new THREE.Mesh(this.ringGeo, ringMat);
    ring1.rotation.x = Math.PI / 2;
    ring1.position.y = 0.35;
    const ring2 = ring1.clone();
    ring2.position.y = 0.92;

    const glowMat = new THREE.MeshBasicMaterial({
      color: 0xff8a3c,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const glow = new THREE.Mesh(new THREE.RingGeometry(0.7, 0.88, 24), glowMat);
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.04;

    const holder = new THREE.Group();
    holder.add(body, ring1, ring2, glow);
    holder.position.copy(pos);
    this.group.add(holder);

    const item = {
      mesh: holder,
      body,
      glowMat,
      pos,
      radius: 0.75,
      hp: 34,
      active: true,
      phase: Math.random() * Math.PI * 2,
      fuse: -1, // >=0 while burning before detonation
    };
    this.items.push(item);
    return item;
  }

  hit(item, damage) {
    if (!item.active || item.fuse >= 0) return false;
    item.hp -= damage;
    if (item.hp <= 0) {
      item.fuse = 0.22;
      item.body.material.emissiveIntensity = 3;
      return true;
    }
    return false;
  }

  /** @returns array of {pos, radius, damage} detonations this frame */
  update(dt, time, playerPos = null) {
    const blasts = [];

    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = rand(9, 16);
      this.spawn(3, playerPos);
    }

    for (const it of this.items) {
      if (!it.active) continue;
      it.phase += dt * 3;
      it.glowMat.opacity = 0.2 + Math.sin(it.phase) * 0.12;
      it.mesh.rotation.y = Math.sin(time * 0.6 + it.phase) * 0.05;

      if (it.fuse >= 0) {
        it.fuse -= dt;
        const blink = Math.sin(time * 60) > 0;
        it.body.material.emissiveIntensity = blink ? 4 : 0.6;
        it.mesh.scale.setScalar(1 + (1 - Math.max(0, it.fuse) / 0.22) * 0.12);
        if (it.fuse <= 0) {
          blasts.push({
            pos: new THREE.Vector3(it.pos.x, 0.8, it.pos.z),
            radius: 5.6,
            damage: 120,
            source: it, // excluded from its own chain so it can't re-trigger
          });
          this._detonate(it);
        }
      }
    }
    return blasts;
  }

  _detonate(it) {
    it.active = false;
    this.group.remove(it.mesh);
    it.body.material.dispose();
    it.glowMat.dispose();

    this.effects.explode(new THREE.Vector3(it.pos.x, 0.9, it.pos.z), 0xff6a1e, 1.5);
    this.effects.shards(new THREE.Vector3(it.pos.x, 0.8, it.pos.z), 10, 12, 0x8a2010);
    this.particles.burst(new THREE.Vector3(it.pos.x, 1, it.pos.z), 55, {
      color: new THREE.Color(0xff6a1e),
      speed: 13,
      size: 0.16,
      life: 0.9,
      gravity: -6,
    });
    this.particles.burst(new THREE.Vector3(it.pos.x, 1.4, it.pos.z), 22, {
      color: new THREE.Color(0x222222),
      speed: 6,
      size: 0.22,
      life: 1.4,
      gravity: 1.2,
      drag: 1.2,
      up: 1.1,
    });
  }

  /** Bullet test helper: returns the first barrel hit by a segment. */
  hitBySegment(ax, az, bx, bz) {
    for (const it of this.items) {
      if (!it.active) continue;
      const dx = bx - ax;
      const dz = bz - az;
      const lenSq = dx * dx + dz * dz;
      let t = 0;
      if (lenSq > 1e-6) t = ((it.pos.x - ax) * dx + (it.pos.z - az) * dz) / lenSq;
      t = clamp(t, 0, 1);
      const px = ax + dx * t;
      const pz = az + dz * t;
      if (Math.hypot(px - it.pos.x, pz - it.pos.z) < it.radius) return it;
    }
    return null;
  }

  reset() {
    for (const it of this.items) {
      if (it.active) {
        this.group.remove(it.mesh);
        it.body.material.dispose();
        it.glowMat.dispose();
      }
      it.active = false;
    }
    this.items.length = 0;
    this.spawnTimer = 6;
  }
}
