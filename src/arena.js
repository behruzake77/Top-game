import * as THREE from 'three';
import { makeFloorTextures, makeMetalTextures, makeGlowTexture } from './textures.js';

/**
 * The arena: reflective floor grid, neon walls, obstacles,
 * lighting and a scrolling star/nebula backdrop.
 */
export class Arena {
  constructor(scene, quality = 'high') {
    this.scene = scene;
    this.quality = quality;
    this.size = 34; // half-extent of the play field
    this.obstacles = [];
    this.time = 0;

    this.group = new THREE.Group();
    scene.add(this.group);

    this._buildFloor();
    this._buildWalls();
    this._buildObstacles();
    this._buildDecals();
    this._buildLights();
    this._buildBackdrop();
  }

  _buildFloor() {
    const size = this.size * 2;

    this.tex = makeFloorTextures();
    this.metalTex = makeMetalTextures();

    const floorGeo = new THREE.PlaneGeometry(size, size, 1, 1);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x9aa8bd,
      map: this.tex.map,
      roughnessMap: this.tex.roughnessMap,
      emissiveMap: this.tex.emissiveMap,
      emissive: 0x2a7fa8,
      emissiveIntensity: 0.55,
      roughness: 0.62,
      metalness: 0.72,
      envMapIntensity: 0.7,
    });
    this.floor = new THREE.Mesh(floorGeo, floorMat);
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.receiveShadow = true;
    this.group.add(this.floor);

    // Neon grid
    const grid = new THREE.GridHelper(size, 34, 0x00f0ff, 0x123045);
    grid.position.y = 0.012;
    grid.material.transparent = true;
    grid.material.opacity = 0.42;
    this.grid = grid;
    this.group.add(grid);

    // Glowing ring border
    const ringGeo = new THREE.RingGeometry(this.size - 0.35, this.size, 96, 1);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x00f0ff,
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.02;
    this.group.add(ring);

    // Faint pulsing centre glyph
    const centreGeo = new THREE.RingGeometry(2.2, 2.5, 64);
    this.centreGlow = new THREE.Mesh(
      centreGeo,
      new THREE.MeshBasicMaterial({
        color: 0x8a5cff,
        transparent: true,
        opacity: 0.35,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.centreGlow.rotation.x = -Math.PI / 2;
    this.centreGlow.position.y = 0.015;
    this.group.add(this.centreGlow);
  }

  _buildWalls() {
    const h = 2.2;
    const mat = new THREE.MeshStandardMaterial({
      color: 0x2a3550,
      map: this.metalTex.map,
      normalMap: this.metalTex.normalMap,
      normalScale: new THREE.Vector2(0.7, 0.7),
      metalness: 0.82,
      roughness: 0.48,
      emissive: 0x0a2340,
      emissiveIntensity: 0.8,
    });
    const s = this.size;

    const walls = [
      { w: s * 2, d: 0.8, x: 0, z: -s, ry: 0 },
      { w: s * 2, d: 0.8, x: 0, z: s, ry: 0 },
      { w: 0.8, d: s * 2, x: -s, z: 0, ry: 0 },
      { w: 0.8, d: s * 2, x: s, z: 0, ry: 0 },
    ];

    for (const w of walls) {
      const geo = new THREE.BoxGeometry(w.w, h, w.d);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(w.x, h / 2, w.z);
      m.receiveShadow = true;
      this.group.add(m);

      // Neon strip along the top edge of each wall
      const stripGeo = new THREE.BoxGeometry(w.w * 0.98, 0.08, 0.1);
      const stripMat = new THREE.MeshBasicMaterial({ color: 0x00f0ff });
      const strip = new THREE.Mesh(stripGeo, stripMat);
      strip.position.set(w.x, h + 0.02, w.z + (w.z > 0 ? -0.45 : 0.45) * (w.d > 1 ? 0 : 1));
      if (w.d > 1) {
        strip.rotation.y = Math.PI / 2;
        strip.position.set(w.x + (w.x > 0 ? -0.45 : 0.45), h + 0.02, w.z);
        strip.scale.x = 0.98;
      }
      this.group.add(strip);
    }
  }

  _buildObstacles() {
    // Deterministic-ish symmetric layout so the arena feels designed.
    const layout = [
      [-14, -12, 3.2, 3.2, 1.6],
      [14, -12, 3.2, 3.2, 1.6],
      [-14, 12, 3.2, 3.2, 1.6],
      [14, 12, 3.2, 3.2, 1.6],
      [0, -20, 6.5, 2.2, 1.9],
      [0, 20, 6.5, 2.2, 1.9],
      [-21, 0, 2.2, 6.5, 1.9],
      [21, 0, 2.2, 6.5, 1.9],
      [-6, 0, 1.4, 1.4, 1.1],
      [6, 0, 1.4, 1.4, 1.1],
    ];

    const mat = new THREE.MeshStandardMaterial({
      color: 0x31405e,
      map: this.metalTex.map,
      normalMap: this.metalTex.normalMap,
      normalScale: new THREE.Vector2(0.6, 0.6),
      metalness: 0.86,
      roughness: 0.36,
      emissive: 0x101a3a,
      emissiveIntensity: 0.7,
    });
    const edgeMat = new THREE.MeshBasicMaterial({ color: 0x8a5cff });

    for (const [x, z, w, d, h] of layout) {
      const geo = new THREE.BoxGeometry(w, h, d);
      const box = new THREE.Mesh(geo, mat);
      box.position.set(x, h / 2, z);
      box.castShadow = true;
      box.receiveShadow = true;
      this.group.add(box);

      // Neon rim
      const rim = new THREE.LineSegments(
        new THREE.EdgesGeometry(geo),
        new THREE.LineBasicMaterial({ color: 0x8a5cff, transparent: true, opacity: 0.85 }),
      );
      rim.position.copy(box.position);
      this.group.add(rim);

      // emissive strip along the front face — sells the panel as a real object
      const stripGeo = new THREE.BoxGeometry(w * 0.92, 0.05, 0.05);
      const strip = new THREE.Mesh(
        stripGeo,
        new THREE.MeshBasicMaterial({ color: 0x8a5cff, transparent: true, opacity: 0.9 }),
      );
      strip.position.set(x, h * 0.72, z + d / 2 + 0.03);
      this.group.add(strip);

      // collider used by gameplay (circle approximation for smooth sliding)
      this.obstacles.push({
        x,
        z,
        radius: Math.max(w, d) * 0.52,
        halfW: w / 2,
        halfD: d / 2,
        mesh: box,
      });
    }
  }

  _buildDecals() {
    // Lane markers and hazard chevrons painted on the floor.
    const glow = makeGlowTexture();
    const mat = new THREE.MeshBasicMaterial({
      color: 0x00f0ff,
      transparent: true,
      opacity: 0.13,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      map: glow,
    });

    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const lane = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 22), mat);
      lane.rotation.x = -Math.PI / 2;
      lane.rotation.z = a;
      lane.position.set(Math.cos(a) * 16, 0.03, Math.sin(a) * 16);
      this.group.add(lane);
    }

    // corner hazard discs
    const discMat = new THREE.MeshBasicMaterial({
      color: 0xff2f6d,
      transparent: true,
      opacity: 0.1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const disc = new THREE.Mesh(new THREE.RingGeometry(4.2, 5.4, 40), discMat);
      disc.rotation.x = -Math.PI / 2;
      disc.position.set(sx * 24, 0.03, sz * 24);
      this.group.add(disc);
    }
  }

  _buildLights() {
    this.hemi = new THREE.HemisphereLight(0x4a6cff, 0x05060f, 0.72);
    this.scene.add(this.hemi);

    const dir = new THREE.DirectionalLight(0xbfe4ff, 1.5);
    dir.position.set(14, 26, 10);
    dir.castShadow = this.quality === 'high';
    if (dir.castShadow) {
      dir.shadow.mapSize.set(1024, 1024);
      dir.shadow.camera.left = -30;
      dir.shadow.camera.right = 30;
      dir.shadow.camera.top = 30;
      dir.shadow.camera.bottom = -30;
      dir.shadow.camera.far = 80;
      dir.shadow.bias = -0.0009;
      dir.shadow.normalBias = 0.03;
    }
    this.scene.add(dir);
    this.dir = dir;

    // Two coloured rim lights for that cyberpunk look.
    const l1 = new THREE.PointLight(0xff2f6d, 90, 60, 2);
    l1.position.set(-20, 9, -18);
    this.scene.add(l1);

    const l2 = new THREE.PointLight(0x00f0ff, 90, 60, 2);
    l2.position.set(20, 9, 18);
    this.scene.add(l2);

    this.pointLights = [l1, l2];
  }

  _buildBackdrop() {
    // Distant city-like monoliths + stars.
    const count = 90;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x0a0f22,
      metalness: 0.6,
      roughness: 0.6,
      emissive: 0x1a2a5c,
      emissiveIntensity: 0.35,
    });
    const inst = new THREE.InstancedMesh(geo, mat, count);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 62 + Math.random() * 90;
      const h = 8 + Math.random() * 62;
      p.set(Math.cos(a) * r, h / 2 - 2, Math.sin(a) * r);
      s.set(3 + Math.random() * 9, h, 3 + Math.random() * 9);
      m.compose(p, q, s);
      inst.setMatrixAt(i, m);
    }
    this.scene.add(inst);
    this.city = inst;

    // Stars
    const starCount = 1400;
    const pos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const b = Math.acos(Math.random() * 2 - 1);
      const r = 220 + Math.random() * 90;
      pos[i * 3] = Math.sin(b) * Math.cos(a) * r;
      pos[i * 3 + 1] = Math.abs(Math.cos(b)) * r * 0.7 + 20;
      pos[i * 3 + 2] = Math.sin(b) * Math.sin(a) * r;
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const stars = new THREE.Points(
      sg,
      new THREE.PointsMaterial({
        color: 0x9fd8ff,
        size: 1.5,
        sizeAttenuation: false,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
      }),
    );
    this.scene.add(stars);
    this.stars = stars;
  }

  /** Push a circle entity out of obstacles + walls. Mutates {x,z}. */
  resolveCollisions(pos, radius = 0.5) {
    const lim = this.size - radius - 0.3;
    if (pos.x > lim) pos.x = lim;
    if (pos.x < -lim) pos.x = -lim;
    if (pos.z > lim) pos.z = lim;
    if (pos.z < -lim) pos.z = -lim;

    for (const o of this.obstacles) {
      const dx = pos.x - o.x;
      const dz = pos.z - o.z;
      const dist = Math.hypot(dx, dz);
      const minDist = o.radius + radius;
      if (dist < minDist && dist > 0.0001) {
        const push = (minDist - dist) / dist;
        pos.x += dx * push;
        pos.z += dz * push;
      } else if (dist <= 0.0001) {
        pos.x += minDist;
      }
    }
    return pos;
  }

  /** True if a straight line from a→b hits an obstacle (used for AI line of sight). */
  lineBlocked(ax, az, bx, bz) {
    for (const o of this.obstacles) {
      // closest point on segment to obstacle centre
      const dx = bx - ax;
      const dz = bz - az;
      const lenSq = dx * dx + dz * dz || 1;
      let t = ((o.x - ax) * dx + (o.z - az) * dz) / lenSq;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const cx = ax + dx * t;
      const cz = az + dz * t;
      if (Math.hypot(cx - o.x, cz - o.z) < o.radius) return true;
    }
    return false;
  }

  randomSpawnPoint(minDistFrom = null, minDist = 14) {
    const lim = this.size - 2.5;
    for (let attempt = 0; attempt < 40; attempt++) {
      const x = (Math.random() * 2 - 1) * lim;
      const z = (Math.random() * 2 - 1) * lim;
      const p = { x, z };
      // reject points inside obstacles
      let inside = false;
      for (const o of this.obstacles) {
        if (Math.hypot(x - o.x, z - o.z) < o.radius + 1.2) {
          inside = true;
          break;
        }
      }
      if (inside) continue;
      if (minDistFrom) {
        const d = Math.hypot(x - minDistFrom.x, z - minDistFrom.z);
        if (d < minDist) continue;
      }
      return p;
    }
    const a = Math.random() * Math.PI * 2;
    return { x: Math.cos(a) * lim * 0.9, z: Math.sin(a) * lim * 0.9 };
  }

  update(dt, t) {
    this.time += dt;
    // subtle grid pulse
    this.grid.material.opacity = 0.34 + Math.sin(t * 1.4) * 0.08;
    this.centreGlow.material.opacity = 0.24 + Math.sin(t * 2.1) * 0.12;
    this.centreGlow.rotation.z += dt * 0.22;
    this.stars.rotation.y += dt * 0.004;
    this.city.rotation.y += dt * 0.0009;

    // gentle light drift
    this.pointLights[0].position.x = Math.sin(t * 0.32) * 24;
    this.pointLights[0].position.z = Math.cos(t * 0.32) * 24;
    this.pointLights[1].position.x = Math.cos(t * 0.26) * 24;
    this.pointLights[1].position.z = Math.sin(t * 0.26) * 24;
  }
}
