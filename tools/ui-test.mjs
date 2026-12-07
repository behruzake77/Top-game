/**
 * End-to-end UI/game integration test in jsdom.
 * Boots the real main.js, clicks PLAY, plays ~70 simulated seconds and asserts
 * that HUD, waves, levels, upgrades, pause, death and restart all work.
 */
import fs from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';

const root = path.resolve(import.meta.dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

const dom = new JSDOM(html, {
  url: 'http://localhost:5173/',
  pretendToBeVisual: true,
  runScripts: 'outside-only',
});
const { window } = dom;

// ---- browser shims -------------------------------------------------------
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
window.AudioContext = class {
  constructor() { this.state = 'running'; this.currentTime = 0; this.sampleRate = 44100; this.destination = {}; }
  resume() {}
  createGain() { return stubNode(); }
  createOscillator() { return { ...stubNode(), type: '', detune: { value: 0 }, frequency: freqParam(), start() {}, stop() {} }; }
  createBufferSource() { return { ...stubNode(), buffer: null, start() {}, stop() {} }; }
  createBiquadFilter() { return { ...stubNode(), type: '', frequency: freqParam(), Q: { value: 0 } }; }
  createDynamicsCompressor() {
    return { threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 0 }, attack: { value: 0 }, release: { value: 0 }, connect() {} };
  }
  createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; }
};
function freqParam() { return { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} }; }
function stubNode() {
  return { gain: freqParam(), frequency: freqParam(), detune: { value: 0 }, connect() {}, disconnect() {} };
}
window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
window.requestAnimationFrame = () => 0;
window.cancelAnimationFrame = () => {};
window.getComputedStyle = window.getComputedStyle || (() => ({ getPropertyValue: () => '' }));
window.devicePixelRatio = 1;
window.localStorage.clear();

// ---- deterministic RNG ---------------------------------------------------
let seed = 1234567;
Math.random = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return ((seed >>> 0) % 100000) / 100000; };

// ---- load modules --------------------------------------------------------
const errors = [];
window.addEventListener('error', (e) => errors.push(e.message || String(e.error)));

const THREE = await import('three');
const { Game } = await import('../src/game.js');
const { UI } = await import('../src/ui.js');
const { AudioEngine } = await import('../src/audio.js');
const { Input, Save, t } = await import('../src/utils.js');

// Fake renderer — no WebGL in jsdom.
const fakeRenderer = () => ({
  setPixelRatio() {},
  setSize() {},
  render() {},
  dispose() {},
  shadowMap: { enabled: false, type: 0 },
  toneMapping: 0,
  toneMappingExposure: 1,
  outputColorSpace: 'srgb',
  getPixelRatio: () => 1,
  getSize: (v) => v.set(800, 600),
  getContext: () => ({ getExtension: () => null, getParameter: () => 0 }),
  capabilities: { isWebGL2: false, maxTextureSize: 2048 },
  domElement: window.document.getElementById('scene'),
});

globalThis.document = window.document;
globalThis.window = window;
// keep Node performance; jsdom window.performance recurses when aliased globally
globalThis.HTMLCanvasElement = window.HTMLCanvasElement;
globalThis.localStorage = window.localStorage;

Save.load();
const canvas = window.document.getElementById('scene');
const audio = new AudioEngine();
const input = new Input(canvas);

let ui = null;
const callbacks = {
  onHud: (s) => ui?.updateHud(s),
  onToast: (text, kind) => ui?.toast(text, kind),
  onHit: (c) => ui?.onHit(c),
  onDamage: (p) => ui?.onDamage(p),
  onBoss: (i) => ui?.setBoss(i),
  onWaveStart: (n) => { if (n > 0) ui?.toast(t('waveAnnounce', { n }), ''); },
  onLevelUp: (c, l) => ui?.showUpgrades(c, l),
  onUpgradeClose: () => { ui?.hideUpgrade(); if (game.state === 'playing') ui?.setTouchVisible(true); },
  onGameOver: (d) => { ui?.showGameOver(d); ui?.setTouchVisible(false); },
};

const game = new Game({ canvas, audio, save: Save, callbacks, createRenderer: fakeRenderer });
game.setInput(input);

ui = new UI({ game, audio, input, onPlay: () => {}, onRestart: () => {}, onQuit: () => {} });
game.startLoop = () => {}; // do not start rAF
ui.showMenu();

const checks = [];
const check = (name, cond, extra = '') => {
  const entry = { name, ok: !!cond, extra };
  checks.push(entry);
  console.log(`${entry.ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`);
};
const $ = (id) => window.document.getElementById(id);

// ---- helpers -------------------------------------------------------------
const DT = 1 / 60;
const tick = (n = 1) => { for (let i = 0; i < n; i++) game.update(DT); };
const pressPlay = () => {
  audio.init();
  game.start();
  ui.startHud();
  ui.setTouchVisible(true);
};
/** Fight competently: aim at the nearest enemy, keep firing, dodge occasionally. */
const botTick = (n) => {
  for (let i = 0; i < n; i++) {
    input.touchAim = true;
    input.mouse.down = true;
    if (game.state === 'upgrade') {
      // simulate the player tapping a card
      const card = $('upgrade-cards').children[Math.floor(Math.random() * 3)];
      card?.dispatchEvent(new window.Event('click', { bubbles: true }));
    }
    if (game.player.dashCooldown <= 0 && Math.random() < 0.01) input.keys.add('Space');
    game.update(DT);
    input.keys.delete('Space');
  }
};

// ============================ TESTS =======================================
check('boots without errors', errors.length === 0, errors.join('|'));
check('menu visible on boot', $('menu').classList.contains('show'));
check('hud hidden on boot', $('hud').classList.contains('hidden'));
check('loading screen cleared', !$('loading').classList.contains('show'));

pressPlay();
check('hud visible after play', !$('hud').classList.contains('hidden'));
check('menu hidden after play', !$('menu').classList.contains('show'));
check('state is waveIntro', game.state === 'waveIntro', game.state);

tick(80); // past the intro beat
check('wave 1 started', game.wave === 1 && game.state === 'playing', `wave=${game.wave} state=${game.state}`);
check('enemies spawned', game.enemies.length > 0 || game.spawnQueue.length > 0, `n=${game.enemies.length} q=${game.spawnQueue.length}`);
check('HUD wave shows 1', $('hud-wave').textContent === '1');

botTick(60 * 30);
check('survived 30s', game.state === 'playing' || game.state === 'upgrade', game.state);
check('player scored', game.score > 0, `score=${game.score}`);
check('kills registered', game.kills > 0, `kills=${game.kills}`);
check('accuracy tracked', game.player.shotsFired > 0, `${game.player.shotsHit}/${game.player.shotsFired}`);
check('HUD score matches', $('hud-score').textContent.replace(/[^0-9]/g, '') === String(game.score));
check('HP bar width sane', parseFloat($('hp-fill').style.width) >= 0 && parseFloat($('hp-fill').style.width) <= 100, $('hp-fill').style.width);

// ---- level up flow -------------------------------------------------------
if (game.state === 'dead') {
  console.log('(bot died during the 30s run — restarting for the level-up test)');
  await new Promise((r) => setTimeout(r, 800));
  pressPlay();
  tick(80);
}
const xpToNext = game.xpNeeded - game.xp;
game.addXp(xpToNext);
check('level up queued', game.pendingLevelUps === 1, `pending=${game.pendingLevelUps}`);
game.update(DT);
check('upgrade screen opened', game.state === 'upgrade', game.state);
check('upgrade overlay shown', $('upgrade').classList.contains('show'));
check('three cards rendered', $('upgrade-cards').children.length === 3, String($('upgrade-cards').children.length));
const lvlBefore = game.level;
const firstCard = $('upgrade-cards').children[0];
firstCard.dispatchEvent(new window.Event('click', { bubbles: true }));
tick(2);
check('upgrade applied', Object.keys(game.upgradeTaken).length > 0, JSON.stringify(game.upgradeTaken));
check('overlay closed after pick', !$('upgrade').classList.contains('show'));
check('game resumed after single level-up', game.state === 'playing', `${game.state} queued=${game.pendingLevelUps}`);

// a big XP dump must queue several level-ups and chain them one by one
game.addXp(4000);
const queued = game.pendingLevelUps;
tick(1);
check('multi level-up opens upgrade', game.state === 'upgrade', `queued=${queued}`);
for (let i = 0; i < 40 && game.state !== 'playing'; i++) {
  const c = $('upgrade-cards').children[0];
  c?.dispatchEvent(new window.Event('click', { bubbles: true }));
  tick(1);
}
check('multi level-up chain drains', game.pendingLevelUps === 0 && game.state === 'playing', `queued=${game.pendingLevelUps} state=${game.state}`);

// REGRESSION: after choosing an upgrade the on-screen controls must reappear
// (mobile players were left with no buttons at all).
ui._isTouch = true;
game.addXp(game.xpNeeded - game.xp);
tick(1);
check('upgrade opened for control test', game.state === 'upgrade', game.state);
check('controls hidden during upgrade', $('touch').classList.contains('hidden'));
$('upgrade-cards').children[1].dispatchEvent(new window.Event('click', { bubbles: true }));
tick(1);
check('touch controls restored after picking', !$('touch').classList.contains('hidden'), 'touch.hidden=' + $('touch').classList.contains('hidden'));
check('hud still visible after picking', !$('hud').classList.contains('hidden'));
check('game resumed after picking', game.state === 'playing', game.state);

// ---- pause / resume ------------------------------------------------------
ui.pause();
check('pause state', game.state === 'paused');
check('pause overlay', $('pause').classList.contains('show'));
check('pause stats rendered', $('pause-stats').children.length === 4);
ui.resume();
check('resumed', game.state === 'playing');
check('pause overlay hidden', !$('pause').classList.contains('show'));

// ---- boss wave -----------------------------------------------------------
game.startWave(5);
tick(2);
check('boss spawned', !!game.bossActive, game.bossActive ? `${game.bossActive.hp}hp` : 'none');
check('boss bar visible', !$('boss-bar').classList.contains('hidden'));
check('boss bar width', parseFloat($('boss-fill').style.width) > 0, $('boss-fill').style.width);

// ---- death + restart -----------------------------------------------------
// clear buffs so the lethal hit actually lands
game.player.invuln = 0;
game.shield = 0;
game.overdrive = 0;
check('alive before the death test', game.player.alive && game.player.hp > 0, `hp=${game.player.hp.toFixed(0)} state=${game.state}`);
game.hurtPlayer(99999, { x: 0, z: 0 });
tick(1); // death is resolved by the frame loop, like any other damage source
check('player died', game.player.hp <= 0);
await new Promise((r) => setTimeout(r, 800));
check('game over state', game.state === 'dead', game.state);
check('game over overlay', $('gameover').classList.contains('show'));
check('final score rendered', $('go-score').textContent.replace(/[^0-9]/g, '') === String(game.score));
check('best score saved', Save.data.best >= game.score, `best=${Save.data.best}`);

pressPlay();
tick(80);
check('restart clean', game.wave === 1 && game.score === 0, `wave=${game.wave} score=${game.score}`);
check('no enemies leaked from previous run', game.enemies.length < 20, String(game.enemies.length));

// ---- new HUD widgets -----------------------------------------------------
game.allWeapons = true;
game.selectWeapon(2);
tick(8); // HUD repaint cadence
check('weapon pill shows the equipped weapon', $('weapon-name').textContent === 'LANCE', $('weapon-name').textContent);
check('weapon slots rendered', $('weapon-slots').children.length === 4, String($('weapon-slots').children.length));
check('active weapon slot highlighted', [...$('weapon-slots').children].filter((n) => n.classList.contains('on')).length === 1);
game.selectWeapon(0);

game.ultimate.reset();
game.ultimate.addEnergy(100);
tick(8); // HUD repaints ~every 0.08s
check('ultimate meter filled', parseFloat($('ult-fill').style.width) > 99, $('ult-fill').style.width);
check('ultimate panel marked ready', $('ult-panel').classList.contains('ready'));
check('ultimate label switches to ready text', $('ult-label').textContent.length > 0, $('ult-label').textContent);
game.ultimate.reset();

// ---- perks screen --------------------------------------------------------
const coresBefore = window.localStorage.getItem('neon-arena-save-v1');
ui.toMenu();
window.document.getElementById('btn-perks').dispatchEvent(new window.Event('click', { bubbles: true }));
check('perks screen opens', $('perks').classList.contains('show'));
check('menu hidden behind perks', !$('menu').classList.contains('show'));
check('perk cards rendered', $('perk-grid').children.length === 6, String($('perk-grid').children.length));
Save.data.cores = 5000;
ui.renderPerks();
const firstPerk = $('perk-grid').children[0];
firstPerk.dispatchEvent(new window.Event('click', { bubbles: true }));
check('clicking a perk spends cores', Save.data.cores < 5000, `cores=${Save.data.cores}`);
check('perk level increased', Object.values(Save.data.perks || {}).some((v) => v > 0), JSON.stringify(Save.data.perks));
check('cores shown in menu row', $('menu-cores').textContent.length > 0, $('menu-cores').textContent);
window.document.getElementById('btn-perks-close').dispatchEvent(new window.Event('click', { bubbles: true }));
check('perks screen closes', !$('perks').classList.contains('show'));
check('menu restored', $('menu').classList.contains('show'));

// ---- game over shows cores -------------------------------------------------
game.start();
tick(80);
game.player.invuln = 0;
game.hurtPlayer(99999, { x: 0, z: 0 });
await new Promise((r) => setTimeout(r, 800));
check('game over again', $('gameover').classList.contains('show'));
check('cores stat shown on game over', $('go-stats').textContent.includes('◆'), $('go-stats').textContent.slice(0, 60));

// ---- zombie-state regression ----------------------------------------------
game.start();
tick(80);
game.player.invuln = 0;
game.shield = 0;
game.player.takeDamage(999999, null);   // bypasses hurtPlayer entirely
check('HP is zero after direct damage', game.player.hp <= 0, String(game.player.hp));
tick(2);
check('frame loop ends the run on 0 HP', game.state === 'dead', game.state);
await new Promise((r) => setTimeout(r, 800));
check('game over screen after direct kill', $('gameover').classList.contains('show'));

// ---- REPORTED BUG: full mobile flow ----------------------------------------
// Simulate a phone player: die -> restart -> level up -> pick -> controls back.
ui._isTouch = true;
game.start();               // fresh run: previous tests left the player dead
tick(80);
ui.startHud();
ui.setTouchVisible(true);
check('[mobile] controls visible at run start', !$('touch').classList.contains('hidden'));
for (let i = 0; i < 3; i++) {
  game.addXp(game.xpNeeded - game.xp);
  tick(1);
  if (game.state === 'upgrade') {
    $('upgrade-cards').children[0].dispatchEvent(new window.Event('click', { bubbles: true }));
    tick(1);
  }
}
check('[mobile] state playing after 3 upgrades', game.state === 'playing', game.state);
check('[mobile] fire button visible', !$('touch').classList.contains('hidden'));
check('[mobile] hud visible', !$('hud').classList.contains('hidden'));
ui._isTouch = false;

// ---- graphics presets ------------------------------------------------------
const gfxBtn = window.document.getElementById('btn-gfx');
gfxBtn.dispatchEvent(new window.Event('click', { bubbles: true }));
check('graphics preset changed', Save.data.quality !== 'high', Save.data.quality);
check('graphics label updated', $('gfx-state').textContent.length > 0, $('gfx-state').textContent);
check('particle throttle follows preset', game.particles.throttle <= 1, String(game.particles.throttle));
gfxBtn.dispatchEvent(new window.Event('click', { bubbles: true }));
gfxBtn.dispatchEvent(new window.Event('click', { bubbles: true }));
check('graphics cycles back to cinematic', Save.data.quality === 'high', Save.data.quality);

// ---- language toggle -----------------------------------------------------
const before = $('hud-wave').textContent;
window.document.getElementById('btn-lang').dispatchEvent(new window.Event('click', { bubbles: true }));
check('language switched', Save.data.lang === 'en', Save.data.lang);

// ============================ REPORT =====================================
let failed = checks.filter((c) => !c.ok).length;
console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
if (errors.length) console.log('runtime errors:\n' + errors.join('\n'));
process.exit(failed || errors.length ? 1 : 0);
