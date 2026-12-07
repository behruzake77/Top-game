import * as THREE from 'three';

/**
 * Projectile pools for player bullets and enemy projectiles.
 * Uses instanced-ish reuse: a fixed pool of meshes toggled visible.
 */
export class BulletPool {
  constructor(scene, { count = 90, color = 0x00f0ff, size = 0.16 } = {}) {
    this.scene = scene;
    this.bullets = [];
    this.group = new THREE.Group();
    scene.add(this.group);

    const geo = new THREE.SphereGeometry(1, 10, 8);
    this.geo = geo;

    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1 });
      const core = new THREE.Mesh(geo, mat);
      core.scale.setScalar(size);

      const glowMat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.28,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const glow = new THREE.Mesh(geo, glowMat);
      glow.scale.setScalar(size * 2.9);

      // streak behind the bullet so fast movement reads clearly
      const streak = new THREE.Mesh(
        new THREE.CylinderGeometry(size * 0.55, size * 0.1, 1, 6),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.5,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );

      const holder = new THREE.Group();
      holder.add(core, glow, streak);
      holder.visible = false;
      this.group.add(holder);

        this.bullets.push({
        weaponId: null,
        mesh: holder,
        core,
        glow,
        streak,
        pos: new THREE.Vector3(),
        prev: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        active: false,
        damage: 0,
        pierce: 0,
        hitIds: new Set(),
        life: 0,
        size,
        explosive: 0,
        crit: false,
        isEnemy: false,
      });
    }
    this.activeCount = 0;
  }

  spawn({
    pos,
    dirX,
    dirZ,
    speed,
    damage,
    size = 0.16,
    pierce = 0,
    life = 1.9,
    color = null,
    explosive = 0,
    crit = false,
    isEnemy = false,
    weaponId = null,
  }) {
    const b = this.bullets.find((x) => !x.active);
    if (!b) return null;

    b.active = true;
    b.pos.set(pos.x, Math.max(0.55, pos.y), pos.z);
    b.prev.copy(b.pos);
    b.vel.set(dirX * speed, 0, dirZ * speed);
    b.damage = damage;
    b.pierce = pierce;
    b.life = life;
    b.hitIds.clear();
    b.explosive = explosive;
    b.crit = crit;
    b.isEnemy = isEnemy;
    b.weaponId = weaponId;

    b.size = size;
    b.mesh.visible = true;
    b.core.scale.setScalar(size);
    b.glow.scale.setScalar(size * 2.9);

    if (color !== null) {
      b.core.material.color.set(color);
      b.glow.material.color.set(color);
      b.streak.material.color.set(color);
    }

    b.mesh.position.copy(b.pos);
    b.mesh.rotation.y = Math.atan2(dirX, dirZ);
    // stretch the streak to match speed
    const streakLen = Math.min(3.2, speed * 0.045);
    b.streak.scale.y = streakLen;
    b.streak.position.z = -streakLen / 2;
    b.streak.rotation.x = Math.PI / 2;
    b.streak.rotation.z = 0;

    return b;
  }

  update(dt, onHitWall) {
    let n = 0;
    for (const b of this.bullets) {
      if (!b.active) continue;
      n++;
      b.prev.copy(b.pos);
      b.pos.x += b.vel.x * dt;
      b.pos.z += b.vel.z * dt;
      b.life -= dt;

      const lim = 33;
      if (
        b.life <= 0 ||
        b.pos.x > lim ||
        b.pos.x < -lim ||
        b.pos.z > lim ||
        b.pos.z < -lim
      ) {
        this.kill(b);
        onHitWall?.(b, 'wall');
        continue;
      }
      b.mesh.position.copy(b.pos);
      b.mesh.position.y = 0.55 + Math.sin(b.life * 18) * 0.03;
    }
    this.activeCount = n;
  }

  /** Segment-vs-circle test for fast bullets. */
  static segmentHitsCircle(ax, az, bx, bz, cx, cz, r) {
    const dx = bx - ax;
    const dz = bz - az;
    const lenSq = dx * dx + dz * dz;
    let t = 0;
    if (lenSq > 0.000001) t = ((cx - ax) * dx + (cz - az) * dz) / lenSq;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const px = ax + dx * t;
    const pz = az + dz * t;
    const ddx = cx - px;
    const ddz = cz - pz;
    return ddx * ddx + ddz * ddz <= r * r;
  }

  kill(b) {
    b.active = false;
    b.mesh.visible = false;
  }

  reset() {
    for (const b of this.bullets) this.kill(b);
    this.activeCount = 0;
  }
}
