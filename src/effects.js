import * as THREE from 'three';

/**
 * Impact / explosion effects that live on the GPU: expanding shockwave rings,
 * flying debris shards and brief flash lights. All pooled.
 */
export class Effects {
  constructor(scene, particles) {
    this.scene = scene;
    this.particles = particles;
    this.rings = [];
    this.flashes = [];
    this.debris = [];

    const ringGeo = new THREE.RingGeometry(0.85, 1, 48);
    this._ringGeo = ringGeo;

    const shardGeo = new THREE.TetrahedronGeometry(0.16);
    this._shardGeo = shardGeo;

    for (let i = 0; i < 14; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x00f0ff,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const m = new THREE.Mesh(ringGeo, mat);
      m.rotation.x = -Math.PI / 2;
      m.visible = false;
      m.frustumCulled = false;
      scene.add(m);
      this.rings.push({ mesh: m, life: 0, max: 1, from: 1, to: 1 });
    }

    for (let i = 0; i < 6; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 22, 2);
      l.visible = false;
      scene.add(l);
      this.flashes.push({ light: l, life: 0, max: 1, power: 0 });
    }

    for (let i = 0; i < 40; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0x223055,
        emissive: 0x0a1a30,
        metalness: 0.7,
        roughness: 0.4,
      });
      const m = new THREE.Mesh(shardGeo, mat);
      m.visible = false;
      m.castShadow = false;
      scene.add(m);
      this.debris.push({ mesh: m, life: 0, max: 1, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0 });
    }
  }

  ring(pos, color = 0x00f0ff, from = 0.4, to = 6, dur = 0.5, y = 0.06) {
    const r = this.rings.find((x) => x.life <= 0);
    if (!r) return;
    r.mesh.position.set(pos.x, y, pos.z);
    r.mesh.material.color.set(color);
    r.mesh.visible = true;
    r.life = dur;
    r.max = dur;
    r.from = from;
    r.to = to;
    r.mesh.scale.setScalar(from);
    r.mesh.material.opacity = 0.95;
  }

  flash(pos, color = 0xffffff, power = 30, dur = 0.18) {
    const f = this.flashes.find((x) => x.life <= 0);
    if (!f) return;
    f.light.position.set(pos.x, pos.y + 0.4, pos.z);
    f.light.color.set(color);
    f.light.visible = true;
    f.life = dur;
    f.max = dur;
    f.power = power;
    f.light.intensity = power;
  }

  shards(pos, count = 6, power = 7, color = 0x223055) {
    for (let i = 0; i < count; i++) {
      const d = this.debris.find((x) => x.life <= 0);
      if (!d) return;
      d.mesh.position.copy(pos);
      d.mesh.position.y += 0.4;
      d.mesh.material.color.set(color);
      d.mesh.visible = true;
      d.life = 0.9 + Math.random() * 0.7;
      d.max = d.life;
      const a = Math.random() * Math.PI * 2;
      const s = power * (0.4 + Math.random() * 0.8);
      d.vx = Math.cos(a) * s;
      d.vz = Math.sin(a) * s;
      d.vy = 4 + Math.random() * power * 0.7;
      d.rx = (Math.random() - 0.5) * 14;
      d.ry = (Math.random() - 0.5) * 14;
      d.rz = (Math.random() - 0.5) * 14;
      d.mesh.scale.setScalar(0.6 + Math.random() * 0.9);
    }
  }

  explode(pos, color = 0xffb800, scale = 1) {
    this.ring(pos, color, 0.5 * scale, 7 * scale, 0.5);
    this.ring(pos, 0xffffff, 0.2, 3.4 * scale, 0.28);
    this.flash(pos, color, 60 * scale, 0.22);
    this.shards(pos, Math.round(6 * scale), 8 * scale, 0x2a3550);
    this.particles.burst(pos, Math.round(34 * scale), {
      color: new THREE.Color(color),
      speed: 9 * scale,
      size: 0.13,
      life: 0.75,
      gravity: -5,
    });
    this.particles.burst(pos, Math.round(14 * scale), {
      color: new THREE.Color(0xfff4d0),
      speed: 14 * scale,
      size: 0.07,
      life: 0.35,
      gravity: 0,
    });
  }

  /** Small spark puff — used for bullet impacts. */
  impact(pos, color = 0x00f0ff, dir = null) {
    this.particles.burst(pos, 7, {
      color: new THREE.Color(color),
      speed: 5,
      size: 0.06,
      life: 0.28,
      gravity: -8,
    });
    this.ring(pos, color, 0.05, 0.85, 0.22, pos.y);
    if (dir) {
      this.particles.burst(pos, 4, {
        color: new THREE.Color(0xffffff),
        speed: 6,
        size: 0.04,
        life: 0.16,
        gravity: 0,
      });
    }
  }

  update(dt) {
    for (const r of this.rings) {
      if (r.life <= 0) continue;
      r.life -= dt;
      const k = 1 - Math.max(0, r.life) / r.max;
      const s = r.from + (r.to - r.from) * (1 - Math.pow(1 - k, 2.2));
      r.mesh.scale.setScalar(s);
      r.mesh.material.opacity = 0.95 * (1 - k) ** 1.6;
      if (r.life <= 0) r.mesh.visible = false;
    }

    for (const f of this.flashes) {
      if (f.life <= 0) continue;
      f.life -= dt;
      const k = Math.max(0, f.life / f.max);
      f.light.intensity = f.power * k * k;
      if (f.life <= 0) f.light.visible = false;
    }

    for (const d of this.debris) {
      if (d.life <= 0) continue;
      d.life -= dt;
      d.vy -= 26 * dt;
      d.mesh.position.x += d.vx * dt;
      d.mesh.position.y += d.vy * dt;
      d.mesh.position.z += d.vz * dt;
      d.mesh.rotation.x += d.rx * dt;
      d.mesh.rotation.y += d.ry * dt;
      d.mesh.rotation.z += d.rz * dt;
      if (d.mesh.position.y < 0.1) {
        d.mesh.position.y = 0.1;
        d.vy *= -0.42;
        d.vx *= 0.7;
        d.vz *= 0.7;
      }
      const k = Math.max(0, d.life / d.max);
      d.mesh.scale.setScalar(0.6 * k + 0.05);
      if (d.life <= 0) d.mesh.visible = false;
    }
  }

  reset() {
    for (const r of this.rings) {
      r.life = 0;
      r.mesh.visible = false;
    }
    for (const f of this.flashes) {
      f.life = 0;
      f.light.visible = false;
    }
    for (const d of this.debris) {
      d.life = 0;
      d.mesh.visible = false;
    }
  }
}
