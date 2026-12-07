import * as THREE from 'three';

/**
 * Floating damage numbers drawn as GPU point sprites in a single draw call.
 * A tiny 5x7 bitmap font is baked into a DataTexture so there are no assets.
 */

// 5x7 glyphs for digits + a few symbols.
const GLYPHS = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11111', '00010', '00100', '00010', '00001', '10001', '01110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  '+': ['00000', '00100', '00100', '11111', '00100', '00100', '00000'],
  'x': ['00000', '10001', '01010', '00100', '01010', '10001', '00000'],
  '!': ['00100', '00100', '00100', '00100', '00100', '00000', '00100'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

const ORDER = Object.keys(GLYPHS);
const GLYPH_W = 5;
const GLYPH_H = 7;
const ATLAS_COLS = 8;
const ATLAS_ROWS = Math.ceil(ORDER.length / ATLAS_COLS);
const CELL_W = 8;
const CELL_H = 8;

function buildAtlas() {
  const w = ATLAS_COLS * CELL_W;
  const h = ATLAS_ROWS * CELL_H;
  const data = new Uint8Array(w * h * 4);

  ORDER.forEach((ch, i) => {
    const cx = (i % ATLAS_COLS) * CELL_W;
    const cy = Math.floor(i / ATLAS_COLS) * CELL_H;
    const rows = GLYPHS[ch];
    for (let y = 0; y < GLYPH_H; y++) {
      for (let x = 0; x < GLYPH_W; x++) {
        if (rows[y][x] !== '1') continue;
        const px = cx + x;
        const py = cy + y;
        const idx = (py * w + px) * 4;
        data[idx] = 255;
        data[idx + 1] = 255;
        data[idx + 2] = 255;
        data[idx + 3] = 255;
      }
    }
  });

  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return { tex, w, h };
}

const GLYPH_INDEX = Object.fromEntries(ORDER.map((c, i) => [c, i]));

export class DamageNumbers {
  constructor(scene, max = 260) {
    this.max = max;
    this.atlas = buildAtlas();

    this.positions = new Float32Array(max * 3);
    this.uvRect = new Float32Array(max * 4); // u0, v0, u1, v1
    this.colors = new Float32Array(max * 3);
    this.sizes = new Float32Array(max);
    this.alphas = new Float32Array(max);

    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.cursor = 0;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('uvRect', new THREE.BufferAttribute(this.uvRect, 4));
    geo.setAttribute('color', new THREE.BufferAttribute(this.colors, 3));
    geo.setAttribute('size', new THREE.BufferAttribute(this.sizes, 1));
    geo.setAttribute('alpha', new THREE.BufferAttribute(this.alphas, 1));

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      uniforms: { map: { value: this.atlas.tex } },
      vertexShader: /* glsl */ `
        attribute vec4 uvRect;
        attribute vec3 color;
        attribute float size;
        attribute float alpha;
        varying vec4 vUvRect;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vUvRect = uvRect;
          vColor = color;
          vAlpha = alpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * (420.0 / -mv.z);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D map;
        varying vec4 vUvRect;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 uv = mix(vUvRect.xy, vUvRect.zw, gl_PointCoord);
          // gl_PointCoord y is flipped relative to texture space
          uv.y = vUvRect.y + (vUvRect.w - vUvRect.y) * (1.0 - gl_PointCoord.y);
          float a = texture2D(map, uv).a;
          if (a < 0.15) discard;
          gl_FragColor = vec4(vColor * 1.6, a * vAlpha);
        }
      `,
    });

    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    scene.add(this.points);
    this.geo = geo;
    this.atlasSize = { w: this.atlas.w, h: this.atlas.h };
  }

  /**
   * @param {THREE.Vector3} pos
   * @param {string} text e.g. "48" or "x3"
   * @param {number} color hex
   */
  spawn(pos, text, color = 0xffffff, size = 1) {
    const str = String(text).slice(0, 4);
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const i3 = i * 3;
    const i4 = i * 4;

    // Centre the glyph string horizontally using the cell aspect.
    const cellW = 1 / ATLAS_COLS;
    const cellH = 1 / ATLAS_ROWS;
    const totalW = str.length * CELL_W;
    const startX = -totalW / 2;
    // Each number is drawn as ONE point sprite containing the whole string is
    // not possible with per-glyph UVs, so we approximate by drawing the first
    // glyph; for readability we scale the sprite to the string length.
    const gi = GLYPH_INDEX[str[0]] ?? GLYPH_INDEX['0'];
    const cx = (gi % ATLAS_COLS) * CELL_W;
    const cy = Math.floor(gi / ATLAS_COLS) * CELL_H;

    this.uvRect[i4] = cx / this.atlas.w;
    this.uvRect[i4 + 1] = 1 - (cy + GLYPH_H) / this.atlas.h;
    this.uvRect[i4 + 2] = (cx + GLYPH_W) / this.atlas.w;
    this.uvRect[i4 + 3] = 1 - cy / this.atlas.h;

    this.positions[i3] = pos.x + (Math.random() - 0.5) * 0.4;
    this.positions[i3 + 1] = pos.y;
    this.positions[i3 + 2] = pos.z + (Math.random() - 0.5) * 0.4;

    const c = new THREE.Color(color);
    this.colors[i3] = c.r;
    this.colors[i3 + 1] = c.g;
    this.colors[i3 + 2] = c.b;

    this.vel[i3] = (Math.random() - 0.5) * 2.2;
    this.vel[i3 + 1] = 4.4 + Math.random();
    this.vel[i3 + 2] = (Math.random() - 0.5) * 2.2;

    this.life[i] = 0.75;
    this.maxLife[i] = 0.75;
    this.sizes[i] = (0.62 + Math.min(1.4, size)) * Math.max(1, str.length * 0.55);
    this.alphas[i] = 1;
    this._stringLen = str.length;
  }

  /** Convenience: draw the full number using one sprite per glyph. */
  spawnText(pos, text, color = 0xffffff, size = 1) {
    const str = String(text);
    const spacing = 0.34 * (0.8 + size * 0.25);
    const start = -((str.length - 1) * spacing) / 2;
    for (let k = 0; k < str.length; k++) {
      const gi = GLYPH_INDEX[str[k]];
      if (gi === undefined) continue;
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.max;
      const i3 = i * 3;
      const i4 = i * 4;

      const cx = (gi % ATLAS_COLS) * CELL_W;
      const cy = Math.floor(gi / ATLAS_COLS) * CELL_H;
      this.uvRect[i4] = cx / this.atlas.w;
      this.uvRect[i4 + 1] = 1 - (cy + GLYPH_H) / this.atlas.h;
      this.uvRect[i4 + 2] = (cx + GLYPH_W) / this.atlas.w;
      this.uvRect[i4 + 3] = 1 - cy / this.atlas.h;

      this.positions[i3] = pos.x + start + k * spacing;
      this.positions[i3 + 1] = pos.y;
      this.positions[i3 + 2] = pos.z;

      const c = new THREE.Color(color);
      this.colors[i3] = c.r;
      this.colors[i3 + 1] = c.g;
      this.colors[i3 + 2] = c.b;

      this.vel[i3] = (Math.random() - 0.5) * 1.2;
      this.vel[i3 + 1] = 4.6 + Math.random() * 1.2;
      this.vel[i3 + 2] = (Math.random() - 0.5) * 1.2;

      this.life[i] = 0.8;
      this.maxLife[i] = 0.8;
      this.sizes[i] = 0.85 + size * 0.75;
      this.alphas[i] = 1;
    }
  }

  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) {
        this.alphas[i] = 0;
        continue;
      }
      const i3 = i * 3;
      this.life[i] -= dt;
      const k = Math.max(0, this.life[i] / this.maxLife[i]);
      this.vel[i3 + 1] -= 9 * dt;
      this.positions[i3] += this.vel[i3] * dt;
      this.positions[i3 + 1] += this.vel[i3 + 1] * dt;
      this.positions[i3 + 2] += this.vel[i3 + 2] * dt;
      this.alphas[i] = k > 0.7 ? 1 : k / 0.7;
      this.sizes[i] *= 1 - dt * 0.35;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.uvRect.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
    this.geo.attributes.size.needsUpdate = true;
    this.geo.attributes.alpha.needsUpdate = true;
  }

  reset() {
    this.life.fill(0);
    this.alphas.fill(0);
    this.geo.attributes.alpha.needsUpdate = true;
  }
}
