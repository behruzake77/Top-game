import * as THREE from 'three';
import { clamp, damp, lerp, rand, TAU } from './utils.js';

/**
 * Enemy definitions. Each enemy is a procedurally-built low-poly creature
 * with its own movement pattern, attack style and visuals.
 */
export const ENEMY_TYPES = {
  grunt: {
    name: 'GRUNT',
    hp: 26,
    speed: 5.5,
    damage: 9,
    radius: 0.62,
    score: 10,
    xp: 4,
    color: 0xff5a3c,
    accent: 0xffc04a,
    attackRange: 1.45,
    attackCooldown: 0.85,
    behaviour: 'chase',
    weight: 100,
  },
  runner: {
    name: 'RUNNER',
    hp: 16,
    speed: 8.9,
    damage: 7,
    radius: 0.48,
    score: 14,
    xp: 4,
    color: 0xb6ff3c,
    accent: 0xf2ff9a,
    attackRange: 1.3,
    attackCooldown: 0.65,
    behaviour: 'charge',
    weight: 70,
  },
  tank: {
    name: 'TANK',
    hp: 105,
    speed: 3.1,
    damage: 18,
    radius: 1.05,
    score: 34,
    xp: 11,
    color: 0x8a5cff,
    accent: 0xd9c8ff,
    attackRange: 1.9,
    attackCooldown: 1.35,
    behaviour: 'chase',
    weight: 45,
  },
  shooter: {
    name: 'SHOOTER',
    hp: 34,
    speed: 4.2,
    damage: 11,
    radius: 0.6,
    score: 26,
    xp: 8,
    color: 0x00f0ff,
    accent: 0x9ff8ff,
    attackRange: 18,
    attackCooldown: 1.7,
    behaviour: 'ranged',
    weight: 55,
  },
  lancer: {
    name: 'LANCER',
    hp: 58,
    speed: 6.1,
    damage: 14,
    radius: 0.7,
    score: 30,
    xp: 9,
    color: 0xff2f6d,
    accent: 0xffb3c8,
    attackRange: 13,
    attackCooldown: 2.4,
    behaviour: 'lunge',
    weight: 40,
  },
  boss: {
    name: 'WARLORD',
    hp: 950,
    speed: 3.9,
    damage: 26,
    radius: 2.0,
    score: 500,
    xp: 70,
    color: 0xff2f6d,
    accent: 0xffd400,
    attackRange: 3.0,
    attackCooldown: 1.1,
    behaviour: 'boss',
    weight: 0,
  },
};

let idCounter = 0;

export class Enemy {
  constructor(scene, type, pos, waveScale = 1) {
    this.id = ++idCounter;
    this.type = type;
    this.def = ENEMY_TYPES[type];
    this.scene = scene;

    this.pos = new THREE.Vector3(pos.x, 0, pos.z);
    this.vel = new THREE.Vector3();
    this.radius = this.def.radius;

    this.maxHp = Math.round(this.def.hp * waveScale);
    this.hp = this.maxHp;
    this.damage = this.def.damage * Math.min(2.6, 0.7 + waveScale * 0.45);
    this.speed = this.def.speed * (0.92 + Math.random() * 0.16);

    this.alive = true;
    this.attackTimer = rand(0, this.def.attackCooldown);
    this.state = 'idle';
    this.stateTimer = 0;
    this.hitFlash = 0;
    this.stagger = 0;
    this.facing = Math.random() * TAU;
    this.bobPhase = Math.random() * TAU;
    // Squad roles: some enemies commit head-on, others swing wide to cut off
    // escape routes. Without this, a pack of chasers collapses into one line.
    this.role = Math.random() < 0.4 ? 'flank' : 'direct';
    this.flankDir = Math.random() < 0.5 ? 1 : -1;
    this.flankDeg = 0.55 + Math.random() * 0.5;
    // Surround slot: an angle around the player that this enemy owns, so a
    // pack spreads into a ring instead of all converging on one point.
    this.surroundOffset = (Math.random() - 0.5) * 2.6;
    // Preferred distance from the player while surrounding: gives the pack depth
    // (attackers in front, others flanking a step behind) and stops stacking.
    this.ringDist = 1.9 + Math.random() * 2.6;
    this.spawnTimer = 0.55; // materialise animation
    this.deathTimer = 0;
    this.lungeVelocity = new THREE.Vector3();
    this.chargeCooldown = 0;

    this._buildMesh();
    this.scene.add(this.mesh);
  }

  get isBoss() {
    return this.type === 'boss';
  }

  _buildMesh() {
    const g = new THREE.Group();
    const def = this.def;

    const bodyMat = new THREE.MeshStandardMaterial({
      color: def.color,
      emissive: def.color,
      emissiveIntensity: 0.34,
      metalness: 0.55,
      roughness: 0.34,
      flatShading: true,
    });
    const accentMat = new THREE.MeshBasicMaterial({ color: def.accent });
    this.bodyMat = bodyMat;

    if (this.isBoss) {
      this._buildBoss(g, bodyMat, accentMat);
    } else {
      const s = def.radius;
      // Core body: spiky icosahedron
      const body = new THREE.Mesh(new THREE.IcosahedronGeometry(s * 0.85, 0), bodyMat);
      body.position.y = s * 1.05;
      body.castShadow = true;
      body.rotation.set(Math.random(), Math.random(), Math.random());
      g.add(body);
      this.body = body;

      // Eye
      const eye = new THREE.Mesh(new THREE.SphereGeometry(s * 0.3, 12, 10), accentMat);
      eye.position.set(0, s * 1.1, s * 0.74);
      g.add(eye);
      this.eye = eye;

      // Orbiting shards
      this.orbiters = [];
      const orbitCount = this.type === 'tank' ? 5 : 3;
      for (let i = 0; i < orbitCount; i++) {
        const shard = new THREE.Mesh(new THREE.TetrahedronGeometry(s * 0.26), bodyMat);
        const pivot = new THREE.Group();
        pivot.position.y = s * 1.05;
        pivot.rotation.y = (i / orbitCount) * TAU;
        shard.position.set(s * 1.15, 0, 0);
        pivot.add(shard);
        g.add(pivot);
        this.orbiters.push({ pivot, shard, phase: (i / orbitCount) * TAU });
      }

      // Legs / tendrils
      this.tendrils = [];
      const legCount = 4;
      for (let i = 0; i < legCount; i++) {
        const a = (i / legCount) * TAU + Math.PI / 4;
        const leg = new THREE.Mesh(new THREE.ConeGeometry(s * 0.14, s * 0.9, 5), bodyMat);
        leg.position.set(Math.cos(a) * s * 0.55, s * 0.3, Math.sin(a) * s * 0.55);
        leg.rotation.z = Math.cos(a) * 0.5;
        leg.rotation.x = Math.sin(a) * 0.5;
        g.add(leg);
        this.tendrils.push({ mesh: leg, phase: Math.random() * TAU });
      }

      // Shooter gets a cannon
      if (this.type === 'shooter' || this.type === 'lancer') {
        const cannon = new THREE.Mesh(
          new THREE.CylinderGeometry(s * 0.12, s * 0.2, s * 1.1, 8),
          new THREE.MeshStandardMaterial({ color: 0x111827, metalness: 0.9, roughness: 0.3 }),
        );
        cannon.rotation.x = Math.PI / 2;
        cannon.position.set(0, s * 1.05, s * 0.95);
        g.add(cannon);
        this.cannon = cannon;
      }
    }

    // ground shadow blob
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(this.radius * 1.05, 18),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.34, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.025;
    g.add(shadow);

    // Health bar (billboard) — only shown once damaged
    this.hpBar = this._makeHpBar();
    this.hpBarHeight = this.isBoss ? 4.6 : this.def.radius * 2.4;
    this.hpBar.visible = false;
    // Parented to the scene (not to the rotating body) so it always faces the camera.
    this.scene.add(this.hpBar);

    this.mesh = g;
    this.mesh.position.copy(this.pos);
    // start hidden for spawn animation
    this.mesh.scale.setScalar(0.01);
  }

  _makeHpBar() {
    const group = new THREE.Group();
    const w = this.isBoss ? 2.4 : 1.1;
    const h = this.isBoss ? 0.16 : 0.09;

    const bg = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: 0x101828, transparent: true, opacity: 0.85, depthWrite: false }),
    );
    group.add(bg);

    const fill = new THREE.Mesh(
      new THREE.PlaneGeometry(w * 0.96, h * 0.66),
      new THREE.MeshBasicMaterial({ color: this.def.accent, depthWrite: false }),
    );
    fill.position.z = 0.002;
    group.add(fill);
    this.hpFill = fill;
    this.hpBarW = w * 0.96;
    return group;
  }

  _buildBoss(g, bodyMat, accentMat) {
    const s = 2.0;
    const body = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 1), bodyMat);
    body.position.y = s * 1.25;
    body.castShadow = true;
    g.add(body);
    this.body = body;

    // Armour plates
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      const plate = new THREE.Mesh(new THREE.BoxGeometry(s * 0.7, s * 0.28, s * 0.12), bodyMat);
      plate.position.set(Math.cos(a) * s * 0.95, s * 1.25 + Math.sin(i * 2) * 0.3, Math.sin(a) * s * 0.95);
      plate.rotation.y = -a;
      plate.castShadow = true;
      g.add(plate);
    }

    // Head crown
    const head = new THREE.Mesh(new THREE.OctahedronGeometry(s * 0.55, 0), bodyMat);
    head.position.y = s * 2.15;
    g.add(head);
    this.head = head;

    // Glowing eyes
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), accentMat);
      eye.position.set(sx * 0.32, s * 2.12, 0.42);
      g.add(eye);
    }

    // Shoulder cannons
    this.cannons = [];
    for (const sx of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx * s * 0.9, s * 1.7, 0);
      const barrel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.3, 1.5, 10),
        new THREE.MeshStandardMaterial({ color: 0x14192b, metalness: 0.95, roughness: 0.28 }),
      );
      barrel.rotation.x = Math.PI / 2;
      barrel.position.z = 0.6;
      pivot.add(barrel);

      const glow = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 0.14, 8), accentMat);
      glow.rotation.x = Math.PI / 2;
      glow.position.z = 1.35;
      pivot.add(glow);
      g.add(pivot);
      this.cannons.push(pivot);
    }

    // Orbiting rings
    this.rings = [];
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(s * (1.3 + i * 0.22), 0.05, 6, 40),
        new THREE.MeshBasicMaterial({ color: accentMat.color, transparent: true, opacity: 0.55 }),
      );
      ring.position.y = s * 1.25;
      ring.rotation.x = Math.PI / 2 + i * 0.4;
      g.add(ring);
      this.rings.push({ mesh: ring, speed: (i % 2 ? -1 : 1) * (0.6 + i * 0.4) });
    }
  }

  setHpBarCamera(camera) {
    if (!this.hpBar.visible) return;
    this.hpBar.position.set(this.pos.x, this.hpBarHeight, this.pos.z);
    this.hpBar.quaternion.copy(camera.quaternion);
  }

  takeDamage(amount, knockDir = null, knockPower = 0) {
    if (!this.alive) return { killed: false, damage: 0 };
    this.hp -= amount;
    this.hitFlash = 1;
    this.hpBar.visible = true;

    if (knockDir) {
      this.vel.x += knockDir.x * knockPower;
      this.vel.z += knockDir.z * knockPower;
      if (!this.isBoss) this.stagger = Math.min(0.28, knockPower * 0.03);
    }

    const pct = clamp(this.hp / this.maxHp, 0, 1);
    this.hpFill.scale.x = Math.max(0.001, pct);
    this.hpFill.position.x = -(this.hpBarW * (1 - pct)) / 2;

    if (this.hp <= 0) {
      this.hp = 0;
      this.alive = false;
      this.deathTimer = 0;
      return { killed: true, damage: amount };
    }
    return { killed: false, damage: amount };
  }

  /**
   * @returns {{ move: {x:number,z:number}, attack: object|null }}
   */
  update(dt, player, arena, time) {
    if (!this.alive) {
      // death animation: shrink + spin
      this.deathTimer += dt;
      const k = clamp(this.deathTimer / 0.45, 0, 1);
      this.mesh.scale.setScalar(Math.max(0.001, 1 - k));
      this.mesh.rotation.y += dt * 9;
      this.mesh.position.y = Math.sin(k * Math.PI) * 0.8;
      if (this.deathTimer > 0.5) this.mesh.visible = false;
      return { move: { x: 0, z: 0 }, attack: null, done: true };
    }

    const result = { move: { x: 0, z: 0 }, attack: null, done: false };

    // spawn-in animation
    if (this.spawnTimer > 0) {
      this.spawnTimer -= dt;
      const k = 1 - clamp(this.spawnTimer / 0.55, 0, 1);
      const e = 1 - Math.pow(1 - k, 3);
      this.mesh.scale.setScalar(e * (1 + Math.sin(k * Math.PI) * 0.18));
      this.mesh.position.copy(this.pos);
      return result;
    }
    this.mesh.scale.setScalar(1);

    this.attackTimer -= dt;
    this.hitFlash = Math.max(0, this.hitFlash - dt * 4);
    this.stagger = Math.max(0, this.stagger - dt);
    this.chargeCooldown = Math.max(0, this.chargeCooldown - dt);

    const dx = player.pos.x - this.pos.x;
    const dz = player.pos.z - this.pos.z;
    const dist = Math.hypot(dx, dz) || 0.001;
    const dirX = dx / dist;
    const dirZ = dz / dist;

    const def = this.def;
    let desiredX = 0;
    let desiredZ = 0;
    let moveSpeed = this.speed;

    if (this.stagger <= 0) {
      switch (def.behaviour) {
        case 'chase': {
          // Head for this enemy's own slot on a ring around the player rather
          // than for the player's centre. Weighted by distance so far-away
          // enemies still close in, and near ones fan out.
          const baseAngle = Math.atan2(dirX, dirZ);
          // Spread kicks in as soon as the enemy is closer than 12 units and is
          // at full strength inside 6 — that is where clumping used to happen.
          const spreadWeight = clamp((26 - dist) / 14, 0, 1);
          const slotAngle = baseAngle + this.surroundOffset * spreadWeight;
          const slotX = Math.sin(slotAngle);
          const slotZ = Math.cos(slotAngle);

          if (dist > this.radius + player.radius + 0.05) {
            if (this.role === 'flank' && dist > 4) {
              const a = slotAngle + this.flankDir * this.flankDeg * Math.min(1, dist / 9);
              desiredX = Math.sin(a);
              desiredZ = Math.cos(a);
            } else {
              desiredX = slotX;
              desiredZ = slotZ;
            }
          }
          // very close: commit to the ring position instead of piling in
          if (dist < 7) {
            // Hold the ring distance: approach when too far, back off when too
            // close, and always slide sideways toward this enemy's slot.
            const radial = clamp((dist - this.ringDist) * 0.8, -1, 1);
            const wantX = dirX * radial + slotX * 1.05;
            const wantZ = dirZ * radial + slotZ * 1.05;
            const l = Math.hypot(wantX, wantZ) || 1;
            desiredX = wantX / l;
            desiredZ = wantZ / l;
          }
          if (dist < def.attackRange && this.attackTimer <= 0) {
            result.attack = { kind: 'melee', damage: this.damage };
            this.attackTimer = def.attackCooldown;
          }
          break;
        }

        case 'charge': {
          // strafing advance, then a burst of speed
          if (this.chargeCooldown <= 0 && dist < 9 && dist > 2.5 && this.state !== 'charging') {
            this.state = 'charging';
            this.stateTimer = 0.42;
            this.chargeCooldown = 2.6;
          }
          if (this.state === 'charging') {
            this.stateTimer -= dt;
            moveSpeed *= 2.35;
            if (this.stateTimer <= 0) this.state = 'idle';
          } else {
            const wobble = Math.sin(time * 3 + this.bobPhase) * 0.5;
            desiredX = dirX * 0.9 + -dirZ * wobble;
            desiredZ = dirZ * 0.9 + dirX * wobble;
          }
          if (this.state === 'charging') {
            desiredX = dirX;
            desiredZ = dirZ;
          }
          if (dist < def.attackRange && this.attackTimer <= 0) {
            result.attack = { kind: 'melee', damage: this.damage };
            this.attackTimer = def.attackCooldown;
          }
          break;
        }

        case 'ranged': {
          const ideal = 11;
          // reposition along a wider arc so they don't clump behind cover
          this.flankDir = this.flankDir || 1;
          if (dist > ideal + 2) {
            desiredX = dirX;
            desiredZ = dirZ;
          } else if (dist < ideal - 3) {
            desiredX = -dirX;
            desiredZ = -dirZ;
          } else {
            // strafe around the player
            const s = Math.sin(time * 1.1 + this.bobPhase) > 0 ? 1 : -1;
            desiredX = -dirZ * s * 0.85;
            desiredZ = dirX * s * 0.85;
          }
          const blocked = arena.lineBlocked(this.pos.x, this.pos.z, player.pos.x, player.pos.z);
          if (!blocked && dist < def.attackRange && this.attackTimer <= 0) {
            result.attack = { kind: 'projectile', damage: this.damage, speed: 15, dirX, dirZ };
            this.attackTimer = def.attackCooldown * (0.85 + Math.random() * 0.3);
          }
          break;
        }

        case 'lunge': {
          if (this.state === 'windup') {
            this.stateTimer -= dt;
            if (this.stateTimer <= 0) {
              this.state = 'lunge';
              this.stateTimer = 0.34;
              this.lungeVelocity.set(dirX * 20, 0, dirZ * 20);
            }
          } else if (this.state === 'lunge') {
            this.stateTimer -= dt;
            desiredX = dirX;
            desiredZ = dirZ;
            moveSpeed = 20;
            if (dist < def.attackRange * 0.6 && this.attackTimer <= 0) {
              result.attack = { kind: 'melee', damage: this.damage };
              this.attackTimer = 1.0;
            }
            if (this.stateTimer <= 0) {
              this.state = 'cooldown';
              this.stateTimer = 0.7;
            }
          } else if (this.state === 'cooldown') {
            this.stateTimer -= dt;
            desiredX = -dirX * 0.4;
            desiredZ = -dirZ * 0.4;
            if (this.stateTimer <= 0) this.state = 'idle';
          } else {
            if (dist > 8) {
              desiredX = dirX;
              desiredZ = dirZ;
            } else if (dist < 4) {
              desiredX = -dirX;
              desiredZ = -dirZ;
            } else {
              const s = Math.sin(time * 1.6 + this.bobPhase) > 0 ? 1 : -1;
              desiredX = -dirZ * s * 0.7;
              desiredZ = dirX * s * 0.7;
            }
            if (dist < def.attackRange && this.attackTimer <= 0) {
              this.state = 'windup';
              this.stateTimer = 0.32;
              this.attackTimer = def.attackCooldown;
            }
          }
          break;
        }

        case 'boss': {
          if (dist > 4.5) {
            desiredX = dirX * 0.9;
            desiredZ = dirZ * 0.9;
          } else {
            const s = Math.sin(time * 0.9) > 0 ? 1 : -1;
            desiredX = -dirZ * s * 0.6;
            desiredZ = dirX * s * 0.6;
          }
          if (dist < def.attackRange && this.attackTimer <= 0) {
            result.attack = { kind: 'melee', damage: this.damage };
            this.attackTimer = def.attackCooldown;
          }
          // Cannon volley on its own cadence, independent of the melee swing.
          this.volleyTimer = (this.volleyTimer ?? 2.2) - dt;
          if (this.volleyTimer <= 0 && !arena.lineBlocked(this.pos.x, this.pos.z, player.pos.x, player.pos.z)) {
            this.volleyTimer = 2.4 + Math.random() * 0.8;
            result.attack = { kind: 'volley', damage: this.damage * 0.55, speed: 13, dirX, dirZ };
          }
          break;
        }
      }
    }

    // steer + avoid obstacles
    if (this.stagger <= 0 && (desiredX !== 0 || desiredZ !== 0)) {
      const dl = Math.hypot(desiredX, desiredZ) || 1;
      const nvx = (desiredX / dl) * moveSpeed;
      const nvz = (desiredZ / dl) * moveSpeed;
      this.vel.x = lerp(this.vel.x, nvx, damp(dt, 8));
      this.vel.z = lerp(this.vel.z, nvz, damp(dt, 8));
    } else {
      this.vel.x = lerp(this.vel.x, 0, damp(dt, this.stagger > 0 ? 5 : 9));
      this.vel.z = lerp(this.vel.z, 0, damp(dt, this.stagger > 0 ? 5 : 9));
    }

    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;

    // separation from other enemies handled by Game (soft push)
    arena.resolveCollisions(this.pos, this.radius * 0.8);

    // face movement / player
    const faceTarget = Math.atan2(dist > 0 ? dx : dirX, dist > 0 ? dz : dirZ);
    let diff = ((faceTarget - this.facing + Math.PI * 3) % TAU) - Math.PI;
    this.facing += diff * damp(dt, this.isBoss ? 3 : 7);

    result.move.x = this.vel.x;
    result.move.z = this.vel.z;
    return result;
  }

  animate(dt, time, camera) {
    this.mesh.position.set(this.pos.x, 0, this.pos.z);
    this.mesh.rotation.y = this.facing;

    if (!this.alive || this.spawnTimer > 0) return;

    // hit flash
    if (this.bodyMat) {
      const f = this.hitFlash;
      this.bodyMat.emissiveIntensity = 0.34 + f * 2.4;
      this.bodyMat.emissive.setRGB(
        (f > 0 ? 1 : 0.4) * (this.def.color >> 16 & 255) / 255,
        (f > 0 ? 1 : 0.4) * (this.def.color >> 8 & 255) / 255,
        (f > 0 ? 1 : 0.4) * (this.def.color & 255) / 255,
      );
    }

    if (this.isBoss) {
      if (this.body) {
        this.body.rotation.y += dt * 0.4;
        this.body.rotation.x = Math.sin(time * 0.9) * 0.06;
      }
      if (this.head) this.head.rotation.y += dt * 0.9;
      if (this.rings) {
        for (const r of this.rings) {
          r.mesh.rotation.z += dt * r.speed;
          r.mesh.rotation.x += dt * r.speed * 0.4;
        }
      }
      if (this.cannons) {
        this.cannons.forEach((c, i) => {
          c.rotation.y = Math.sin(time * 0.7 + i) * 0.16;
        });
      }
    } else {
      const moving = Math.hypot(this.vel.x, this.vel.z);
      if (this.body) {
        this.body.rotation.y += dt * 0.55;
        this.body.rotation.x += dt * 0.28;
        this.body.position.y = this.def.radius * 1.05 + Math.sin(time * 3.4 + this.bobPhase) * 0.09;
      }
      if (this.eye) {
        const f = this.hitFlash;
        this.eye.scale.setScalar(1 + f * 0.7 + Math.sin(time * 6 + this.bobPhase) * 0.06);
      }
      if (this.orbiters) {
        for (const o of this.orbiters) {
          o.pivot.rotation.y += dt * (1.8 + moving * 0.08);
          o.shard.rotation.x += dt * 3;
          o.shard.rotation.z += dt * 2;
        }
      }
      if (this.tendrils) {
        for (const t of this.tendrils) {
          t.mesh.rotation.y = Math.sin(time * 4 + t.phase) * 0.2;
        }
      }
      if (this.cannon) {
        this.cannon.position.z = this.def.radius * 0.95 + Math.sin(time * 5) * 0.04;
        this.cannon.material.emissiveIntensity = 0.5 + Math.sin(time * 8) * 0.3;
      }
    }

    this.setHpBarCamera(camera);
  }

  dispose() {
    this.scene.remove(this.mesh);
    this.scene.remove(this.hpBar);
    this.hpBar.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
    this.mesh.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
        else o.material.dispose();
      }
    });
  }
}
