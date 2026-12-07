import * as THREE from 'three';
import { clamp, TAU } from './utils.js';

/**
 * Floating pickups dropped by enemies / granted on wave clears.
 * Types: health, ammo(overdrive), shield, magnet.
 */
export const PICKUP_TYPES = {
  health: { color: 0xff2f6d, accent: 0xffd6e0, label: '+HP', weight: 100 },
  overdrive: { color: 0xffb800, accent: 0xfff0b8, label: 'RAGE', weight: 55 },
  shield: { color: 0x00f0ff, accent: 0xd6fbff, label: 'SHLD', weight: 45 },
  xp: { color: 0xb6ff3c, accent: 0xecffcc, label: 'XP', weight: 0 },
};

export class PickupManager {
  constructor(scene, arena) {
    this.scene = scene;
    this.arena = arena;
    this.items = [];
    this.group = new THREE.Group();
    scene.add(this.group);

    this.geos = {
      health: new THREE.OctahedronGeometry(0.3, 0),
      overdrive: new THREE.TetrahedronGeometry(0.32, 0),
      shield: new THREE.IcosahedronGeometry(0.3, 0),
      xp: new THREE.SphereGeometry(0.14, 8, 6),
    };

    this.rangeRing = new THREE.Mesh(
      new THREE.RingGeometry(1.5, 1.58, 48),
      new THREE.MeshBasicMaterial({
        color: 0xff2f6d,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
      }),
    );
    this.rangeRing.rotation.x = -Math.PI / 2;
    this.rangeRing.visible = false;
    this.scene.add(this.rangeRing);
  }

  spawn(type, pos, value = 1) {
    const def = PICKUP_TYPES[type];
    if (!def) return null;

    const mat = new THREE.MeshStandardMaterial({
      color: def.color,
      emissive: def.color,
      emissiveIntensity: 1.1,
      metalness: 0.5,
      roughness: 0.25,
      flatShading: true,
    });
    const mesh = new THREE.Mesh(this.geos[type], mat);
    mesh.position.set(pos.x, 0.85, pos.z);
    mesh.castShadow = true;
    this.group.add(mesh);

    const haloMat = new THREE.MeshBasicMaterial({
      color: def.color,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const halo = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.56, 24), haloMat);
    halo.rotation.x = -Math.PI / 2;
    halo.position.set(pos.x, 0.05, pos.z);
    this.group.add(halo);

    this.items.push({
      type,
      value,
      mesh,
      halo,
      pos: new THREE.Vector3(pos.x, 0, pos.z),
      phase: Math.random() * TAU,
      life: 22,
      active: true,
    });
    return this.items[this.items.length - 1];
  }

  /** Chance-based roll used by the game after a kill. */
  rollDrop(forcedType = null) {
    if (forcedType) return forcedType;
    const r = Math.random();
    if (r < 0.1) return 'health';
    if (r < 0.16) return 'overdrive';
    if (r < 0.21) return 'shield';
    return null;
  }

  /**
   * @returns {Array<{type:string,value:number}>} collected items
   */
  update(dt, player, time) {
    const collected = [];

    for (const it of this.items) {
      if (!it.active) continue;
      it.life -= dt;
      it.phase += dt * 2.4;

      const dx = player.pos.x - it.pos.x;
      const dz = player.pos.z - it.pos.z;
      const dist = Math.hypot(dx, dz);

      // magnet pull
      if (dist < player.stats.magnet && dist > 0.01) {
        const pull = (1 - dist / player.stats.magnet) * 9;
        it.pos.x += (dx / dist) * pull * dt;
        it.pos.z += (dz / dist) * pull * dt;
      }

      it.mesh.position.set(it.pos.x, 0.85 + Math.sin(time * 2.6 + it.phase) * 0.14, it.pos.z);
      it.mesh.rotation.y += dt * 1.7;
      it.mesh.rotation.x += dt * 0.9;
      it.halo.position.set(it.pos.x, 0.05, it.pos.z);
      it.halo.rotation.z += dt * 1.2;

      const pulse = 0.18 + Math.sin(time * 3 + it.phase) * 0.1;
      it.halo.material.opacity = pulse;

      // blink when about to expire
      if (it.life < 3) {
        it.mesh.visible = Math.sin(it.life * 16) > -0.3;
      }

      if (dist < 1.15) {
        collected.push({ type: it.type, value: it.value });
        this._remove(it);
        continue;
      }
      if (it.life <= 0) this._remove(it);
    }

    // drop faded items occasionally
    if (this.items.length > 60) {
      this.items = this.items.filter((i) => i.active);
    }
    return collected;
  }

  _remove(it) {
    it.active = false;
    this.group.remove(it.mesh);
    this.group.remove(it.halo);
    it.mesh.geometry = it.mesh.geometry; // shared geo kept alive
    it.mesh.material.dispose();
    it.halo.material.dispose();
  }

  reset() {
    for (const it of this.items) {
      if (it.active) this._remove(it);
    }
    this.items.length = 0;
  }
}
