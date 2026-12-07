/**
 * Difficulty-curve simulation. A competent bot plays many full runs headless
 * and we report how deep it gets. This is how the wave scaling was tuned.
 */
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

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
const store = new Map();
Object.defineProperty(window, 'localStorage', {
  configurable: true,
  value: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k), clear: () => store.clear() },
});
globalThis.document = window.document;
globalThis.window = window;
globalThis.localStorage = window.localStorage;
globalThis.HTMLCanvasElement = window.HTMLCanvasElement;

const { Game } = await import('../src/game.js');
const { AudioEngine } = await import('../src/audio.js');
const { Input, Save } = await import('../src/utils.js');

const RUNS = Number(process.argv[2] ?? 6);
const MAX_SECONDS = Number(process.argv[3] ?? 240);

function makeGame(seed) {
  let s = seed;
  Math.random = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; };
  Save.data.perks = {};
  const game = new Game({
    canvas: window.document.getElementById('scene'),
    audio: new AudioEngine(),
    save: Save,
    callbacks: {},
    createRenderer: () => ({
      setPixelRatio() {}, setSize() {}, render() {}, dispose() {},
      shadowMap: { enabled: false, type: 0 }, toneMapping: 0, toneMappingExposure: 1,
      outputColorSpace: 'srgb', getPixelRatio: () => 1, getSize: (v) => v.set(800, 600),
      getContext: () => ({ getExtension: () => null, getParameter: () => 0 }),
      capabilities: { isWebGL2: false, maxTextureSize: 2048 },
      domElement: window.document.getElementById('scene'),
    }),
  });
  const input = new Input(window.document.getElementById('scene'));
  game.setInput(input);
  return { game, input };
}

const results = [];
for (let r = 0; r < RUNS; r++) {
  const { game, input } = makeGame(1000 + r * 7717);
  let ultimates = 0;
  const origFireUlt = game.fireUltimate.bind(game);
  game.fireUltimate = () => { ultimates++; origFireUlt(); };
  game.start();
  const DT = 1 / 60;
  let frames = 0;
  const maxFrames = MAX_SECONDS * 60;

  while (frames < maxFrames && game.state !== 'dead') {
    // ---- bot policy ----
    input.touchAim = true;
    input.mouse.down = true;

    // dodge: if a nearby enemy is about to hit, dash away
    const near = game.nearestEnemy(game.player.pos, 6);
    if (near && game.player.dashCooldown <= 0) input.keys.add('Space');

    // spend the ultimate when crowded: hold while charging, release, then re-hold
    const alive = game.enemies.filter((e) => e.alive).length;
    if (game.ultimate.charging) {
      game._chargeFrames = (game._chargeFrames ?? 0) + 1;
      if (game._chargeFrames > 42) { // ~0.7s: full power
        input.keys.delete('KeyF');
        game._chargeFrames = 0;
      }
    } else if (alive >= 4 && game.ultimate.ready) {
      input.keys.add('KeyF');
      game._chargeFrames = 0;
    } else {
      input.keys.delete('KeyF');
    }

    game.update(DT);
    input.keys.delete('Space');
    frames++;

    if (game.state === 'upgrade') {
      // prefer offence early, survivability when hurt
      const hurt = game.player.hp / game.player.stats.maxHp < 0.45;
      game.chooseUpgrade(indexFor(game, hurt));
    }
  }

  const wave = game.wave;
  const score = game.score;
  results.push({ wave, ultimates, score, kills: game.kills, level: game.level, time: game.runTime, died: game.state === 'dead', hp: Math.round(game.player.hp) });
}

function indexFor(game, hurt) {
  const ids = game.upgradeChoices.map((u) => u.id);
  const priority = hurt
    ? ['hp', 'regen', 'heal', 'lifesteal', 'damage', 'firerate']
    : ['damage', 'firerate', 'multishot', 'crit', 'pierce', 'explosive', 'hp', 'regen'];
  for (const p of priority) {
    const i = ids.indexOf(p);
    if (i >= 0) return i;
  }
  return 0;
}

console.log('\nrun  wave  score   kills  lvl  ult  time   died  hp');
for (const [i, x] of results.entries()) {
  console.log(
    `${String(i + 1).padEnd(4)} ${String(x.wave).padEnd(5)} ${String(x.score).padEnd(7)} ${String(x.kills).padEnd(6)} ${String(x.level).padEnd(4)} ${String(x.ultimates).padEnd(4)} ${String(Math.round(x.time)).padEnd(6)} ${String(x.died).padEnd(5)} ${x.hp}`,
  );
}

const avg = (k) => results.reduce((a, b) => a + b[k], 0) / results.length;
const waves = results.map((r) => r.wave).sort((a, b) => a - b);
const median = waves[Math.floor(waves.length / 2)];
console.log(`\navg wave ${avg('wave').toFixed(1)} | median wave ${median} | min ${waves[0]} | max ${waves.at(-1)}`);
console.log(`avg score ${avg('score').toFixed(0)} | avg kills ${avg('kills').toFixed(0)} | avg level ${avg('level').toFixed(1)} | avg survive ${avg('time').toFixed(0)}s`);

// The curve must be neither trivial nor brutal.
const failures = [];
if (median < 3) failures.push(`median wave ${median} is too easy (bot breezes through)`);
if (median > 14) failures.push(`median wave ${median} is too hard`);
if (avg('kills') < 10) failures.push('bot barely kills anything — weapons feel useless');
if (avg('level') < 3) failures.push('progression stalls — upgrades too slow');
if (results.reduce((a, b) => a + b.ultimates, 0) === 0) failures.push('ultimate never fired — charge/input wiring broken');
if (results.some((r) => !r.died && r.time >= MAX_SECONDS)) failures.push('run hit the time cap — difficulty plateaus');

if (failures.length) {
  console.log('\nBALANCE ISSUES:\n- ' + failures.join('\n- '));
  process.exit(1);
}
console.log('\nPASS  difficulty curve is in a healthy band');
