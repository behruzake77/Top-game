/**
 * Scene sanity: catches the classic "everything is invisible" failure modes —
 * NaNs in transforms, camera pointing the wrong way, player off-screen,
 * degenerate scales, missing lights.
 */
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import * as THREE from 'three';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const dom = new JSDOM(html, { pretendToBeVisual: true, url: 'http://localhost/' });
const { window } = dom;
// ---- minimal 2D canvas stub (jsdom has no canvas backend) ----
const _ctxStub = {
  canvas: null, fillStyle: '', strokeStyle: '', lineWidth: 1, globalCompositeOperation: 'source-over',
  fillRect() {}, clearRect() {}, strokeRect() {}, beginPath() {}, arc() {}, moveTo() {}, lineTo() {},
  stroke() {}, fill() {}, save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
  createRadialGradient: () => ({ addColorStop() {} }),
  createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
  createLinearGradient: () => ({ addColorStop() {} }),
  getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
  putImageData() {}, drawImage() {}, fillText() {}, measureText: () => ({ width: 10 }),
};
window.HTMLCanvasElement.prototype.getContext = function (type) {
  if (type === '2d') return { ..._ctxStub, canvas: this };
  return null;
};
window.matchMedia = () => ({ matches: false });
globalThis.document = window.document;
globalThis.window = window;
globalThis.HTMLCanvasElement = window.HTMLCanvasElement;
globalThis.localStorage = window.localStorage;

const { Game } = await import('../src/game.js');
const { AudioEngine } = await import('../src/audio.js');
const { Input, Save } = await import('../src/utils.js');

Save.load();
const game = new Game({
  canvas: window.document.getElementById('scene'),
  audio: new AudioEngine(),
  save: Save,
  callbacks: {},
  createRenderer: () => ({
      setPixelRatio() {}, setSize() {}, render() {}, dispose() {},
      shadowMap: { enabled: false, type: 0 }, toneMapping: 0, toneMappingExposure: 1,
      getPixelRatio: () => 1,
      getSize: (v) => v.set(800, 600),
      getContext: () => ({ getExtension: () => null, getParameter: () => 0 }),
      domElement: window.document.getElementById('scene'),
      capabilities: { isWebGL2: false, maxTextureSize: 2048 },
      outputColorSpace: 'srgb',
    }),
});
const input = new Input(window.document.getElementById('scene'));
game.setInput(input);
game.resize();

const checks = [];
const check = (name, cond, extra = '') => {
  checks.push({ name, ok: !!cond });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`);
};

// ---------------------------------------------------------------- menu camera
game.state = 'menu';
for (let i = 0; i < 120; i++) game.update(1 / 60);
const camDist = game.camera.position.distanceTo(new THREE.Vector3(0, 1.2, 0));
check('menu camera orbits at a sane distance', camDist > 20 && camDist < 40, camDist.toFixed(1));
check('menu camera above the floor', game.camera.position.y > 8, game.camera.position.y.toFixed(1));

// ---------------------------------------------------------------- gameplay
game.start();
for (let i = 0; i < 150; i++) {
  input.touchAim = true;
  input.mouse.down = true;
  game.update(1 / 60);
}
game.camera.updateMatrixWorld(true);

const p = game.player.pos.clone();
p.y = 1;
const ndc = p.clone().project(game.camera);
check(
  'player is on screen',
  Math.abs(ndc.x) < 0.9 && Math.abs(ndc.y) < 0.95 && ndc.z > 0 && ndc.z < 1,
  `ndc=${ndc.x.toFixed(2)},${ndc.y.toFixed(2)},${ndc.z.toFixed(3)}`,
);
check('camera is close enough to read the character', game.camera.position.distanceTo(p) < 12, game.camera.position.distanceTo(p).toFixed(1));
check('camera sits above and behind the player', game.camera.position.y > 3.5 && game.camera.position.y < 12, game.camera.position.y.toFixed(1));
// the character should occupy a meaningful share of the screen (close-up view)
const headOnScreen = new THREE.Vector3(game.player.pos.x, 1.7, game.player.pos.z).project(game.camera);
const feetOnScreen = new THREE.Vector3(game.player.pos.x, 0.1, game.player.pos.z).project(game.camera);
const screenHeight = Math.abs(headOnScreen.y - feetOnScreen.y); // 0..2 across NDC
check('character is large on screen', screenHeight > 0.1, `occupies ${(screenHeight * 50).toFixed(0)}% of height`);

// camera modes switch without breaking framing
for (const mode of ['mid', 'far', 'close']) {
  game.setCameraMode(mode);
  for (let i = 0; i < 30; i++) game.update(1 / 60);
  const d = game.camera.position.distanceTo(p);
  check(`camera mode '${mode}' frames correctly`, d > 5 && d < 24, `${d.toFixed(1)} units`);
}
check('camera looks toward the player', (() => {
  const fwd = new THREE.Vector3();
  game.camera.getWorldDirection(fwd);
  const toPlayer = p.clone().sub(game.camera.position).normalize();
  return fwd.dot(toPlayer) > 0.9;
})());

// ---------------------------------------------------------------- scene graph
let meshes = 0;
let lights = 0;
let bad = [];
game.scene.updateMatrixWorld(true);
game.scene.traverse((o) => {
  if (o.isMesh || o.isPoints || o.isLineSegments) meshes++;
  if (o.isLight) lights++;
  const pos = o.position;
  if (!Number.isFinite(pos.x) || !Number.isFinite(pos.y) || !Number.isFinite(pos.z)) {
    bad.push(`NaN position on ${o.type}`);
  }
  if (o.isMesh && o.visible) {
    const s = o.scale;
    if (!o.isPoints && (!Number.isFinite(s.x) || s.x <= 0) && o.name !== '') bad.push(`bad scale on ${o.type}`);
  }
  if (o.geometry?.attributes?.position) {
    const arr = o.geometry.attributes.position.array;
    for (let i = 0; i < Math.min(arr.length, 30); i++) {
      if (!Number.isFinite(arr[i])) { bad.push(`NaN vertex in ${o.type}`); break; }
    }
  }
});
check('scene has geometry', meshes > 60, `${meshes} drawables`);
check('scene has lights', lights >= 4, `${lights} lights`);
check('no NaN transforms', bad.length === 0, bad.slice(0, 4).join(' | '));

// player body parts all present
let playerParts = 0;
game.player.mesh.traverse(() => playerParts++);
check('player model built', playerParts >= 12, `${playerParts} nodes`);

// enemies all renderable
const enemyMeshes = game.enemies.filter((e) => e.alive).map((e) => {
  let n = 0;
  e.mesh.traverse(() => n++);
  return n;
});
check('enemies have models', enemyMeshes.every((n) => n >= 3), `counts=${enemyMeshes.join(',')}`);

// arena bounds vs camera far plane
check('camera far plane covers the arena', game.camera.far > 250, String(game.camera.far));
check('arena size is playable', game.arena.size >= 28 && game.arena.size <= 44, String(game.arena.size));
check('obstacles registered', game.arena.obstacles.length >= 8, String(game.arena.obstacles.length));
check('fog does not swallow the play field', game.scene.fog && game.scene.fog.density < 0.02, String(game.scene.fog?.density));

// project the arena corners: at least the near ones must be in front of the camera
const corners = [[34, 0, 34], [-34, 0, 34], [34, 0, -34], [-34, 0, -34]];
const inFront = corners.filter(([x, , z]) => {
  const v = new THREE.Vector3(x, 0, z).project(game.camera);
  return v.z > 0 && v.z < 1;
});
check('some arena corners in front of camera', inFront.length >= 1, `${inFront.length}/4`);

// gun muzzle aligns with the aim direction
const muzzle = game.player.muzzleWorldPosition();
check('muzzle near the player', muzzle.distanceTo(new THREE.Vector3(game.player.pos.x, 1, game.player.pos.z)) < 2, muzzle.distanceTo(game.player.pos).toFixed(2));

const failed = checks.filter((c) => !c.ok).length;
console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
