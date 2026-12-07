import * as THREE from 'three';
import { Enemy } from './enemies.js';
import { clamp, damp, lerp, rand, TAU } from './utils.js';

/**
 * WARLORD boss with three phases and telegraphed attack patterns.
 *
 *  Phase 1 (>65% HP): cannon volleys + slow charge
 *  Phase 2 (35-65%):  adds radial bullet rings + summons adds
 *  Phase 3 (<35%):    enraged — faster, spiral barrage, ground slams
 *
 * Every attack telegraphs with a glowing ring / colour flash so the fight is
 * fair rather than a damage sponge.
 */
export class Boss extends Enemy {
  constructor(scene, pos, waveScale = 1, wave = 5) {
    super(scene, 'boss', pos, waveScale);
    this.isWarlord = true;
    this.phase = 1;
    this.wave = wave;

    this.patternTimer = 2.2;
    this.pattern = 'idle';
    this.patternTime = 0;
    this.enrage = 0;
    this.telegraphRing = null;

    this.maxHp = Math.round(950 * Math.pow(1.35, wave / 5 - 1));
    this.hp = this.maxHp;

    this._buildTelegraph();
  }

  _buildTelegraph() {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xff2f6d,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.telegraphRing = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 64), mat);
    this.telegraphRing.rotation.x = -Math.PI / 2;
    this.telegraphRing.position.y = 0.06;
    this.telegraphRing.visible = false;
    this.scene.add(this.telegraphRing);

    // phase aura
    this.aura = new THREE.PointLight(0xff2f6d, 0, 26, 2);
    this.aura.position.y = 3;
    this.mesh.add(this.aura);
  }

  takeDamage(amount, knockDir, knockPower) {
    const res = super.takeDamage(amount, knockDir, knockPower);
    if (!this.alive) return res;

    const pct = this.hp / this.maxHp;
    const nextPhase = pct > 0.65 ? 1 : pct > 0.35 ? 2 : 3;
    if (nextPhase > this.phase) {
      this.phase = nextPhase;
      this.onPhaseChange?.(this.phase);
      // phase change wipes the arena with a ring and clears incoming fire
      this.pendingAttack = { kind: 'ring', count: 18, speed: 11, damage: this.damage * 0.5 };
      this.patternTimer = 1.2;
      this.stagger = 0;
    }
    return res;
  }

  /** Called each frame by the game; returns attacks to resolve. */
  think(dt, player, arena, time) {
    const attacks = [];
    if (!this.alive) return attacks;

    this.patternTimer -= dt;
    this.patternTime += dt;

    const speedBoost = this.phase === 3 ? 1.45 : this.phase === 2 ? 1.15 : 1;
    this.speed = this.def.speed * speedBoost;

    const dx = player.pos.x - this.pos.x;
    const dz = player.pos.z - this.pos.z;
    const dist = Math.hypot(dx, dz) || 0.001;
    const dirX = dx / dist;
    const dirZ = dz / dist;

    // If the player kites far away, the boss advances instead of waiting.
    if (dist > 14 && this.pattern !== 'charge') {
      this.vel.x = lerp(this.vel.x, dirX * this.speed * 1.35, damp(dt, 2));
      this.vel.z = lerp(this.vel.z, dirZ * this.speed * 1.35, damp(dt, 2));
    }

    // ---------------- telegraph ring fades each frame ----------------
    if (this.telegraphRing.visible) {
      this.telegraphRing.material.opacity = Math.max(0, this.telegraphRing.material.opacity - dt * 1.8);
      if (this.telegraphRing.material.opacity <= 0.01) this.telegraphRing.visible = false;
    }

    // ---------------- pick the next pattern ----------------
    if (this.patternTimer <= 0 && this.pattern === 'idle') {
      const pool =
        this.phase === 1
          ? ['volley', 'charge']
          : this.phase === 2
            ? ['volley', 'charge', 'radial', 'summon']
            : ['radial', 'spiral', 'slam', 'summon', 'charge'];
      this.pattern = pool[Math.floor(Math.random() * pool.length)];
      this.patternTime = 0;
      // Tighter cadence than the v3 balance, especially in phase 1 where the
      // old 2.2 s gap let a kiting player take almost no damage.
      this.patternTimer = this.phase === 3 ? 1.15 : this.phase === 2 ? 1.5 : 1.8;
      this._telegraph();
    }

    switch (this.pattern) {
      case 'volley': {
        // three fans of 3 shots, 0.22s apart
        if (this.patternTime > 0.35 && !this._volleyFired) {
          for (let k = -1; k <= 1; k++) {
            const a = Math.atan2(dirX, dirZ) + k * 0.16;
            attacks.push({
              kind: 'projectile',
              dirX: Math.sin(a),
              dirZ: Math.cos(a),
              speed: 13.5, // slow enough to sidestep at 9.2 move speed
              damage: this.damage * 0.42,
              size: 0.26,
            });
          }
          this._volleyFired = true;
          this._volleyShot = (this._volleyShot ?? 0) + 1;
        }
        if (this.patternTime > 0.6 && this._volleyShot < 3) {
          this._volleyFired = false;
          this.patternTime = 0.35;
        }
        if (this.patternTime > 0.7) this._endPattern();
        break;
      }

      case 'charge': {
        // wind-up then a fast lunge. The wind-up is generous (0.75 s) and the
        // hitbox is narrower than the visual so it reads as a skill check.
        if (this.patternTime < 0.75) {
          this.vel.x = lerp(this.vel.x, -dirX * 1.2, damp(dt, 5));
          this.vel.z = lerp(this.vel.z, -dirZ * 1.2, damp(dt, 5));
        } else if (this.patternTime < 1.35) {
          this.vel.x = dirX * 20;
          this.vel.z = dirZ * 20;
          if (dist < 2.6 && !this._chargeHit) {
            attacks.push({ kind: 'melee', damage: this.damage * 1.2 });
            this._chargeHit = true;
          }
        } else {
          this.vel.x *= 0.86;
          this.vel.z *= 0.86;
        }
        if (this.patternTime > 1.6) this._endPattern();
        break;
      }

      case 'radial': {
        // bullet ring — dodge by dashing through a gap
        if (this.patternTime > 0.75 && !this._radialFired) {
          const count = this.phase === 3 ? 20 : 14;
          attacks.push({
            kind: 'ring',
            count,
            speed: this.phase === 3 ? 13 : 10.5,
            damage: this.damage * 0.45,
          });
          this._radialFired = true;
        }
        if (this.patternTime > 1.0) this._endPattern();
        break;
      }

      case 'spiral': {
        // continuous rotating stream for ~1.6s
        this._spiralTick = (this._spiralTick ?? 0) - dt;
        if (this.patternTime > 0.4 && this._spiralTick <= 0) {
          this._spiralTick = 0.085;
          const base = this.patternTime * 7;
          for (let k = 0; k < 2; k++) {
            const a = base + (k * Math.PI);
            attacks.push({
              kind: 'projectile',
              dirX: Math.sin(a),
              dirZ: Math.cos(a),
              speed: 11,
              damage: this.damage * 0.34,
              size: 0.2,
              color: 0xffb800,
            });
          }
        }
        if (this.patternTime > 2.0) this._endPattern();
        break;
      }

      case 'slam': {
        // ground slam → radial explosion right around the boss
        if (this.patternTime > 0.8 && !this._slamFired) {
          attacks.push({ kind: 'slam', radius: 6.5, damage: this.damage * 1.1 });
          this._slamFired = true;
        }
        if (this.patternTime > 1.2) this._endPattern();
        break;
      }

      case 'summon': {
        if (this.patternTime > 0.5 && !this._summoned) {
          const n = this.phase === 3 ? 3 : 2;
          attacks.push({ kind: 'summon', count: n });
          this._summoned = true;
        }
        if (this.patternTime > 0.9) this._endPattern();
        break;
      }

      default:
        break;
    }

    // continuous movement toward the player outside of committed patterns
    if (this.pattern === 'idle' || this.pattern === 'volley' || this.pattern === 'radial') {
      const ideal = 7;
      let tx = 0;
      let tz = 0;
      if (dist > ideal + 1.5) {
        tx = dirX;
        tz = dirZ;
      } else if (dist < ideal - 2) {
        tx = -dirX;
        tz = -dirZ;
      } else {
        const s = Math.sin(time * 0.8) > 0 ? 1 : -1;
        tx = -dirZ * s * 0.7;
        tz = dirX * s * 0.7;
      }
      this.vel.x = lerp(this.vel.x, tx * this.speed, damp(dt, 3));
      this.vel.z = lerp(this.vel.z, tz * this.speed, damp(dt, 3));
    }

    // phase visuals
    const targetGlow = this.phase === 3 ? 2.6 : this.phase === 2 ? 1.6 : 0.9;
    this.bodyMat.emissiveIntensity = lerp(this.bodyMat.emissiveIntensity, targetGlow, damp(dt, 3));
    this.aura.intensity = (this.phase - 1) * 26 + Math.sin(time * 3) * 6;
    this.aura.color.set(this.phase === 3 ? 0xffb800 : 0xff2f6d);

    if (this.rings) {
      for (const r of this.rings) {
        r.mesh.rotation.z += dt * r.speed * (1 + this.phase * 0.5);
      }
    }

    return attacks;
  }

  _telegraph() {
    const t = this.telegraphRing;
    t.visible = true;
    t.material.opacity = 0.5;
    t.position.set(this.pos.x, 0.06, this.pos.z);
    t.scale.setScalar(this.pattern === 'slam' ? 6.5 : this.pattern === 'charge' ? 3 : 2.4);
    t.material.color.set(
      this.pattern === 'radial' || this.pattern === 'spiral' ? 0xffb800 : 0xff2f6d,
    );
  }

  _endPattern() {
    this.pattern = 'idle';
    this._volleyFired = false;
    this._volleyShot = 0;
    this._radialFired = false;
    this._slamFired = false;
    this._summoned = false;
    this._chargeHit = false;
  }

  dispose() {
    super.dispose();
    if (this.telegraphRing) {
      this.scene.remove(this.telegraphRing);
      this.telegraphRing.geometry.dispose();
      this.telegraphRing.material.dispose();
    }
  }
}
