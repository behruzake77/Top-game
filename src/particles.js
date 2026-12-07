import * as THREE from 'three';

/**
 * GPU-friendly particle pool built on a single Points object.
 * Everything (sparks, debris, blood, muzzle flashes, explosions) goes
 * through one draw call.
 */
export class Particles {
  constructor(scene, max = 2400) {
    this.max = max;
    this.positions = new Float32Array(max * 3);
    this.colors = new Float32Array(max * 3);
    this.sizes = new Float32Array(max);
    this.alphas = new Float32Array(max);

    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.gravity = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.size0 = new Float32Array(max);
    this.cursor = 0;
    this.active = 0;
    this.throttle = 1; // < 1 drops a share of requested particles

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    geo.setAttribute('size', new THREE.BufferAttribute(this.sizes, 1));
    geo.setAttribute('alpha', new THREE.BufferAttribute(this.alphas, 1));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float size;
        attribute float alpha;
        attribute vec3 color;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = color;
          vAlpha = alpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * (300.0 / -mv.z);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = length(d);
          if (r > 0.5) discard;
          float glow = smoothstep(0.5, 0.0, r);
          gl_FragColor = vec4(vColor, vAlpha * glow);
        }
      `,
    });

    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    scene.add(this.points);
    this.geo = geo;
  }

  _spawn(x, y, z, vx, vy, vz, color, size, life, gravity = 0, drag = 1) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;

    const i3 = i * 3;
    this.positions[i3] = x;
    this.positions[i3 + 1] = y;
    this.positions[i3 + 2] = z;
    this.vel[i3] = vx;
    this.vel[i3 + 1] = vy;
    this.vel[i3 + 2] = vz;

    this.colors[i3] = color.r;
    this.colors[i3 + 1] = color.g;
    this.colors[i3 + 2] = color.b;

    this.life[i] = life;
    this.maxLife[i] = life;
    this.gravity[i] = gravity;
    this.drag[i] = drag;
    this.size0[i] = size;
    this.sizes[i] = size;
    this.alphas[i] = 1;
    return i;
  }

  burst(pos, count, opts = {}) {
    count = Math.max(1, Math.round(count * this.throttle));
    const {
      color = new THREE.Color(0x00f0ff),
      speed = 6,
      spread = 1,
      size = 0.09,
      life = 0.6,
      gravity = -6,
      drag = 2.2,
      up = 0.6,
      colorJitter = 0.25,
    } = opts;

    const c = new THREE.Color();
    for (let k = 0; k < count; k++) {
      c.copy(color);
      const j = 1 + (Math.random() - 0.5) * colorJitter;
      c.multiplyScalar(j);
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(Math.random() * 2 - 1);
      const s = speed * (0.35 + Math.random() * 0.75);
      this._spawn(
        pos.x + (Math.random() - 0.5) * spread,
        pos.y + (Math.random() - 0.5) * spread,
        pos.z + (Math.random() - 0.5) * spread,
        Math.sin(phi) * Math.cos(theta) * s,
        Math.abs(Math.cos(phi)) * s * up + up * 1.5,
        Math.sin(phi) * Math.sin(theta) * s,
        c,
        size * (0.6 + Math.random() * 0.9),
        life * (0.65 + Math.random() * 0.7),
        gravity,
        drag,
      );
    }
  }

  trail(pos, dir, color) {
    const c = color.clone().multiplyScalar(0.8 + Math.random() * 0.4);
    this._spawn(
      pos.x,
      pos.y,
      pos.z,
      -dir.x * 1.5 + (Math.random() - 0.5) * 1.2,
      -dir.y * 1.5 + (Math.random() - 0.5) * 1.2,
      -dir.z * 1.5 + (Math.random() - 0.5) * 1.2,
      c,
      0.07,
      0.22,
      0,
      3,
    );
  }

  ring(pos, count, radius, color, opts = {}) {
    const { life = 0.5, size = 0.08, speed = 7 } = opts;
    for (let k = 0; k < count; k++) {
      const a = (k / count) * Math.PI * 2;
      this._spawn(
        pos.x + Math.cos(a) * radius,
        pos.y + (Math.random() - 0.5) * 0.1,
        pos.z + Math.sin(a) * radius,
        Math.cos(a) * speed,
        1.4,
        Math.sin(a) * speed,
        color,
        size,
        life,
        -2,
        2.4,
      );
    }
  }

  update(dt) {
    const p = this.positions;
    const v = this.vel;
    let alive = 0;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) {
        this.alphas[i] = 0;
        this.sizes[i] = 0;
        continue;
      }
      alive++;
      const i3 = i * 3;
      this.life[i] -= dt;
      const lr = Math.max(0, this.life[i] / this.maxLife[i]);

      const d = Math.max(0, 1 - this.drag[i] * dt);
      v[i3] *= d;
      v[i3 + 2] *= d;
      v[i3 + 1] = v[i3 + 1] * d + this.gravity[i] * dt;

      p[i3] += v[i3] * dt;
      p[i3 + 1] += v[i3 + 1] * dt;
      p[i3 + 2] += v[i3 + 2] * dt;

      if (p[i3 + 1] < 0.02) {
        p[i3 + 1] = 0.02;
        v[i3 + 1] *= -0.35;
        v[i3] *= 0.75;
        v[i3 + 2] *= 0.75;
      }

      this.alphas[i] = lr * lr;
      this.sizes[i] = this.size0[i] * (0.35 + lr * 0.9);
    }
    this.active = alive;
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
    this.geo.attributes.size.needsUpdate = true;
    this.geo.attributes.alpha.needsUpdate = true;
  }

  reset() {
    this.life.fill(0);
    this.alphas.fill(0);
    this.sizes.fill(0);
    this.geo.attributes.size.needsUpdate = true;
    this.geo.attributes.alpha.needsUpdate = true;
  }
}
