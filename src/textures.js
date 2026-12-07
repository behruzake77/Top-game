import * as THREE from 'three';

/**
 * Procedural texture kit — every map is generated into a DataTexture at boot
 * so the game ships with zero image files but still has real surface detail:
 * albedo variation, roughness break-up, emissive masks and normal maps
 * derived from a height field.
 */

function canvas2d(size) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  return { c, ctx: c.getContext('2d') };
}

function toTexture(canvas, repeat = 1, srgb = false) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = 4;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Build a tangent-space normal map from a greyscale height canvas. */
function heightToNormal(heightCanvas, strength = 2.2) {
  const size = heightCanvas.width;
  const src = heightCanvas.getContext('2d').getImageData(0, 0, size, size).data;
  const { c, ctx } = canvas2d(size);
  const out = ctx.createImageData(size, size);

  const h = (x, y) => {
    const xx = (x + size) % size;
    const yy = (y + size) % size;
    return src[(yy * size + xx) * 4] / 255;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (h(x + 1, y) - h(x - 1, y)) * strength;
      const dy = (h(x, y + 1) - h(x, y - 1)) * strength;
      // normal = normalize(-dx, -dy, 1)
      const nx = -dx;
      const ny = -dy;
      const nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      const i = (y * size + x) * 4;
      out.data[i] = ((nx / len) * 0.5 + 0.5) * 255;
      out.data[i + 1] = ((ny / len) * 0.5 + 0.5) * 255;
      out.data[i + 2] = ((nz / len) * 0.5 + 0.5) * 255;
      out.data[i + 3] = 255;
    }
  }
  ctx.putImageData(out, 0, 0);
  return c;
}

/** Random value noise via layered blobs — cheap and organic. */
function noiseFill(ctx, size, { base = [10, 14, 24], blobs = 900, radius = [2, 26], tint = [30, 60, 110], alpha = [0.02, 0.09] } = {}) {
  ctx.fillStyle = `rgb(${base[0]},${base[1]},${base[2]})`;
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < blobs; i++) {
    const r = radius[0] + Math.random() * (radius[1] - radius[0]);
    const x = Math.random() * size;
    const y = Math.random() * size;
    const a = alpha[0] + Math.random() * (alpha[1] - alpha[0]);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${tint[0]},${tint[1]},${tint[2]},${a})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

/* ---------------------------------------------------------------------- */
/* Floor: dark tech concrete with panel seams + glowing grid               */
/* ---------------------------------------------------------------------- */
export function makeFloorTextures() {
  const size = 512;
  const { c, ctx } = canvas2d(size);
  noiseFill(ctx, size, { base: [9, 13, 22], blobs: 1400, radius: [3, 40], tint: [40, 80, 140], alpha: [0.02, 0.07] });

  // large panel seams
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 3;
  for (let i = 0; i <= 4; i++) {
    const p = (i / 4) * size;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }
  // rivets
  ctx.fillStyle = 'rgba(120,160,210,0.14)';
  for (let i = 0; i <= 4; i++) {
    for (let j = 0; j <= 4; j++) {
      const x = (i / 4) * size;
      const y = (j / 4) * size;
      for (const [ox, oy] of [[10, 10], [-10, 10], [10, -10], [-10, -10]]) {
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  // scratches
  ctx.strokeStyle = 'rgba(150,190,240,0.05)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 60; i++) {
    ctx.beginPath();
    const x = Math.random() * size;
    const y = Math.random() * size;
    ctx.moveTo(x, y);
    ctx.lineTo(x + (Math.random() - 0.5) * 90, y + (Math.random() - 0.5) * 90);
    ctx.stroke();
  }

  const map = toTexture(c, 16, true);

  // roughness: patchy metal
  const { c: rc, ctx: rctx } = canvas2d(256);
  rctx.fillStyle = '#6a6a6a';
  rctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 500; i++) {
    const v = 60 + Math.random() * 90;
    rctx.fillStyle = `rgba(${v},${v},${v},0.5)`;
    rctx.beginPath();
    rctx.arc(Math.random() * 256, Math.random() * 256, 4 + Math.random() * 26, 0, Math.PI * 2);
    rctx.fill();
  }
  const roughnessMap = toTexture(rc, 16);

  // emissive: faint circuit grid so the floor reads in the dark
  const { c: ec, ctx: ectx } = canvas2d(256);
  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, 256, 256);
  ectx.strokeStyle = 'rgba(20,120,160,0.55)';
  ectx.lineWidth = 1.5;
  for (let i = 0; i <= 8; i++) {
    const p = (i / 8) * 256;
    ectx.beginPath();
    ectx.moveTo(p, 0);
    ectx.lineTo(p, 256);
    ectx.moveTo(0, p);
    ectx.lineTo(256, p);
    ectx.stroke();
  }
  ectx.fillStyle = 'rgba(0,240,255,0.85)';
  for (let i = 0; i < 30; i++) ectx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  const emissiveMap = toTexture(ec, 8, true);

  return { map, roughnessMap, emissiveMap };
}

/* ---------------------------------------------------------------------- */
/* Wall / prop metal: brushed with weld lines                              */
/* ---------------------------------------------------------------------- */
export function makeMetalTextures() {
  const size = 256;
  const { c, ctx } = canvas2d(size);
  noiseFill(ctx, size, { base: [13, 18, 30], blobs: 700, radius: [2, 18], tint: [60, 90, 150], alpha: [0.02, 0.08] });

  ctx.strokeStyle = 'rgba(160,200,255,0.06)';
  for (let i = 0; i < 220; i++) {
    const y = Math.random() * size;
    ctx.lineWidth = Math.random() * 1.6;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y + (Math.random() - 0.5) * 6);
    ctx.stroke();
  }
  // weld seam
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, size / 2);
  ctx.lineTo(size, size / 2);
  ctx.stroke();

  const map = toTexture(c, 3, true);
  const normalMap = toTexture(heightToNormal(c, 1.6), 3);
  return { map, normalMap };
}

/* ---------------------------------------------------------------------- */
/* Hazard stripes for barrels                                              */
/* ---------------------------------------------------------------------- */
export function makeHazardTexture() {
  const size = 128;
  const { c, ctx } = canvas2d(size);
  ctx.fillStyle = '#1a1208';
  ctx.fillRect(0, 0, size, size);
  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.rotate(-Math.PI / 4);
  for (let i = -size; i < size; i += 26) {
    ctx.fillStyle = '#c9922a';
    ctx.fillRect(i, -size, 13, size * 2);
  }
  ctx.restore();
  // grime
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  for (let i = 0; i < 90; i++) {
    ctx.beginPath();
    ctx.arc(Math.random() * size, Math.random() * size, 1 + Math.random() * 7, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = toTexture(c, 1, true);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/* ---------------------------------------------------------------------- */
/* Soft radial sprite for particles / glows                                */
/* ---------------------------------------------------------------------- */
export function makeGlowTexture() {
  const size = 128;
  const { c, ctx } = canvas2d(size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

/* ---------------------------------------------------------------------- */
/* Smoke puff (soft, noisy)                                                */
/* ---------------------------------------------------------------------- */
export function makeSmokeTexture() {
  const size = 128;
  const { c, ctx } = canvas2d(size);
  ctx.clearRect(0, 0, size, size);
  for (let i = 0; i < 26; i++) {
    const x = size / 2 + (Math.random() - 0.5) * size * 0.5;
    const y = size / 2 + (Math.random() - 0.5) * size * 0.5;
    const r = 18 + Math.random() * 34;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.20)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // fade the edges so the sprite never shows a square
  const fade = ctx.createRadialGradient(size / 2, size / 2, size * 0.2, size / 2, size / 2, size * 0.5);
  fade.addColorStop(0, 'rgba(0,0,0,0)');
  fade.addColorStop(1, 'rgba(0,0,0,1)');
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}
