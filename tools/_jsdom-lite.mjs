/**
 * Minimal browser shim shared by the headless test harnesses.
 * Just enough DOM + canvas for three.js WebGLRenderer-free code paths.
 */
const ctxStub = {
  fillStyle: '',
  strokeStyle: '',
  lineWidth: 1,
  globalAlpha: 1,
  globalCompositeOperation: 'source-over',
  font: '',
  textAlign: 'left',
  textBaseline: 'alphabetic',
  shadowBlur: 0,
  shadowColor: '',
  fillRect() {},
  clearRect() {},
  strokeRect() {},
  beginPath() {},
  closePath() {},
  arc() {},
  ellipse() {},
  rect() {},
  moveTo() {},
  lineTo() {},
  quadraticCurveTo() {},
  bezierCurveTo() {},
  stroke() {},
  fill() {},
  clip() {},
  save() {},
  restore() {},
  translate() {},
  rotate() {},
  scale() {},
  setTransform() {},
  drawImage() {},
  fillText() {},
  strokeText() {},
  measureText: () => ({ width: 10, actualBoundingBoxAscent: 8 }),
  createRadialGradient: () => ({ addColorStop() {} }),
  createLinearGradient: () => ({ addColorStop() {} }),
  createPattern: () => ({}),
  createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
  getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
  putImageData() {},
};

const makeCanvas = (w = 256, h = 256) => {
  const c = { width: w, height: h, style: {}, nodeType: 1, addEventListener() {}, removeEventListener() {} };
  c.getContext = () => ({ ...ctxStub, canvas: c });
  return c;
};

if (!globalThis.document) {
  globalThis.document = {
    createElement: (tag) => (tag === 'canvas' ? makeCanvas() : { style: {}, appendChild() {}, addEventListener() {} }),
    createElementNS: () => makeCanvas(),
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    body: { appendChild() {}, classList: { add() {}, remove() {}, toggle() {} } },
    addEventListener() {},
    removeEventListener() {},
    hidden: false,
    documentElement: { style: {}, classList: { add() {}, remove() {} } },
  };
}

if (!globalThis.window) globalThis.window = globalThis;
if (typeof window.addEventListener !== 'function') {
  window.addEventListener = () => {};
  window.removeEventListener = () => {};
}
if (!globalThis.navigator) globalThis.navigator = { userAgent: 'node', vibrate() {}, maxTouchPoints: 0 };
if (!globalThis.matchMedia) globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, addListener() {} });
if (!globalThis.performance) globalThis.performance = { now: () => Date.now() };
if (!globalThis.requestAnimationFrame) globalThis.requestAnimationFrame = (fn) => setTimeout(() => fn(performance.now()), 16);
if (!globalThis.cancelAnimationFrame) globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
if (!globalThis.innerWidth) globalThis.innerWidth = 1280;
if (!globalThis.innerHeight) globalThis.innerHeight = 720;
if (!globalThis.devicePixelRatio) globalThis.devicePixelRatio = 1;
if (!globalThis.Image) globalThis.Image = class { constructor() { this.width = 1; this.height = 1; } };

export { makeCanvas, ctxStub };
