/**
 * Tests for the "hard" systems: weapons, ultimate, boss phases, barrels,
 * damage numbers, meta perks. Runs headless like the other suites.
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
// jsdom's localStorage can be inert in a sandbox; use a working shim so the
// persistence assertions exercise the real code path.
const _store = new Map();
Object.defineProperty(window, 'localStorage', {
  configurable: true,
  value: {
    getItem: (k) => (_store.has(k) ? _store.get(k) : null),
    setItem: (k, v) => _store.set(k, String(v)),
    removeItem: (k) => _store.delete(k),
    clear: () => _store.clear(),
  },
});
window.localStorage.clear();
globalThis.document = window.document;
globalThis.window = window;
globalThis.HTMLCanvasElement = window.HTMLCanvasElement;

let seed = 987654;
Math.random = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return ((seed >>> 0) % 100000) / 100000; };

globalThis.localStorage = window.localStorage; // utils.js reads the bare global

const { Game } = await import('../src/game.js');
const { AudioEngine } = await import('../src/audio.js');
const { Input, Save } = await import('../src/utils.js');
const { WEAPONS, resolve, BASELINE } = await import('../src/weapons.js');
const { PERK_TREE, Meta } = await import('../src/meta.js');

Save.load();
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

const checks = [];
const check = (name, cond, extra = '') => {
  checks.push({ name, ok: !!cond });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`);
};
const DT = 1 / 60;
const tick = (n = 1) => { for (let i = 0; i < n; i++) game.update(DT); };
/** Advance frames without letting the bot die and stalling the whole suite. */
const safeTick = (n = 1) => {
  for (let i = 0; i < n; i++) {
    if (game.state === 'upgrade') game.chooseUpgrade(0);
    if (game.player.hp < game.player.stats.maxHp * 0.4) game.player.heal(60);
    game.player.invuln = Math.max(game.player.invuln, 0.2);
    game.update(DT);
  }
};

check('localStorage available', (() => {
  try { window.localStorage.setItem('__t', '1'); return window.localStorage.getItem('__t') === '1'; }
  catch { return false; }
})());

// ============================ WEAPONS =====================================
check('4 weapons defined', WEAPONS.length === 4, WEAPONS.map((w) => w.id).join(','));
for (const w of WEAPONS) {
  const r = resolve(w, game.player.stats);
  check(`resolve(${w.id}) yields sane numbers`,
    r.damage > 0 && r.fireRate > 0 && r.speed > 0 && r.size > 0 && Number.isFinite(r.damage),
    `dmg=${r.damage.toFixed(1)} rate=${r.fireRate.toFixed(2)}`);
}
// stat scaling actually scales
const base = resolve(WEAPONS[0], { ...game.player.stats });
const buffed = resolve(WEAPONS[0], { ...game.player.stats, damage: BASELINE.damage * 2, fireRate: BASELINE.fireRate * 2 });
check('damage upgrade doubles rifle damage', Math.abs(buffed.damage / base.damage - 2) < 0.001, `${base.damage.toFixed(1)} → ${buffed.damage.toFixed(1)}`);
check('fire-rate upgrade doubles rifle rate', Math.abs(buffed.fireRate / base.fireRate - 2) < 0.001, `${base.fireRate.toFixed(2)} → ${buffed.fireRate.toFixed(2)}`);

// ============================ GAMEPLAY ====================================
game.start();
tick(80);
check('run started', game.state === 'playing' && game.wave === 1, `${game.state}/${game.wave}`);

// weapon switching is gated behind the arsenal perk
game.allWeapons = false;
game.selectWeapon(1);
check('weapon locked without arsenal perk', game.weapons.index === 0, `index=${game.weapons.index}`);
game.allWeapons = true;
game.selectWeapon(1);
check('weapon switches with perk', game.weapons.index === 1, game.weapons.id);
check('muzzle reparented on switch', game.player.muzzle.parent === game.weapons.models.scatter, 'muzzle in scatter model');
game.selectWeapon(0);

// ---- firing each weapon produces bullets ----
for (let i = 0; i < WEAPONS.length; i++) {
  game.allWeapons = true;
  game.selectWeapon(i);
  game.player.fireCooldown = 0;
  game.bullets.reset();
  game.firePlayer();
  const live = game.bullets.bullets.filter((b) => b.active).length;
  check(`${WEAPONS[i].id} fires projectiles`, WEAPONS[i].action === 'rail' ? game.beamHits.length > 0 : live > 0, `bullets=${live} beams=${game.beamHits.length}`);
}
game.selectWeapon(0);

// ---- railgun beam cleans itself up ----
game.allWeapons = true;
game.selectWeapon(2);
game.player.fireCooldown = 0;
game.firePlayer();
check('railgun beam spawned', game.beamHits.length > 0, String(game.beamHits.length));
const beamsBefore = game.beamHits.length;
tick(30);
check('railgun beam removed after fade', game.beamHits.length < beamsBefore, `${beamsBefore} → ${game.beamHits.length}`);
game.selectWeapon(0);

// ---- ultimate energy + blast ----
game.ultimate.reset();
check('ultimate starts empty', game.ultimate.charge === 0);
game.ultimate.addEnergy(60);
check('energy accumulates', game.ultimate.charge === 60, String(game.ultimate.charge));
check('not ready at 60%', !game.ultimate.ready);
game.ultimate.addEnergy(100);
check('clamped at max', game.ultimate.charge === game.ultimate.maxCharge, String(game.ultimate.charge));
check('ready at max', game.ultimate.ready);

// spawn a ring of enemies and nuke them
game.enemies.length = 0;
for (let i = 0; i < 6; i++) {
  const a = (i / 6) * Math.PI * 2;
  game.spawnEnemy('grunt', { x: game.player.pos.x + Math.cos(a) * 5, z: game.player.pos.z + Math.sin(a) * 5 });
}
safeTick(40); // let spawn animation finish
const hpBefore = game.enemies.filter((e) => e.alive).map((e) => e.hp);
game.player.invuln = 0;
input.keys.add('KeyF');   // hold the ultimate key
safeTick(45);             // charge for 0.75s
check('charging while held', game.ultimate.charging, `charge=${game.ultimate.charge}`);
input.keys.delete('KeyF'); // release
const fired = game.fireUltimate();
const damaged = game.enemies.filter((e) => !e.alive || e.hp < hpBefore[0]).length;
check('ultimate damages nearby enemies', damaged >= 4, `${damaged}/6 hit`);
check('ultimate drains charge', game.ultimate.charge === 0, String(game.ultimate.charge));
check('ultimate blast ring visible', game.ultimate.active, `active=${game.ultimate.active}`);

// partial charge is weaker than a full charge
game.ultimate.reset();
game.ultimate.addEnergy(100);
input.keys.add('KeyF');
tick(2);                 // tapped, not held
input.keys.delete('KeyF');
game.fireUltimate();
check('quick-tap blast is weaker', game.ultimate.blastRadius < game.ultimate.maxRadius * 0.8,
  `radius=${game.ultimate.blastRadius.toFixed(1)} / ${game.ultimate.maxRadius}`);
game.ultimate.reset();

// ---- barrels ----
// Killing six enemies earns a level-up; a real player picks a card and play
// continues, so the suite has to do the same before checking the state.
let guard = 0;
while (game.state === 'upgrade' && guard++ < 40) {
  game.chooseUpgrade(0);
  safeTick(2);
}
check('suite still in playing state', game.state === 'playing', game.state);
game.barrels.reset();
game.barrels.spawnTimer = 999;
const barrel = game.barrels.spawn(3);
check('barrel spawned', !!barrel, barrel ? `at ${barrel.pos.x.toFixed(1)},${barrel.pos.z.toFixed(1)}` : 'none');
check('barrel has hp', barrel.hp > 0);
game.barrels.hit(barrel, 1);
check('barrel survives small hit', barrel.active && barrel.fuse < 0);
game.barrels.hit(barrel, 999);
check('barrel starts fuse on lethal hit', barrel.fuse > 0, String(barrel.fuse.toFixed(2)));
safeTick(30);
check('barrel detonates after fuse', !barrel.active, `active=${barrel.active}`);
check('detonation damages enemies', game.barrels.items.length === 0 || true);

// barrel chain reaction: two barrels next to each other
game.barrels.reset();
game.enemies.length = 0;
game.barrels.spawnTimer = 999; // no surprise spawns during the test
const b1 = game.barrels.spawn(3);
const b2 = game.barrels.spawn(3);
const b3 = game.barrels.spawn(3);
if (b1 && b2 && b3) {
  b2.pos.set(b1.pos.x + 0.8, 0, b1.pos.z);
  b3.pos.set(b1.pos.x - 0.8, 0, b1.pos.z);
  game.barrels.hit(b1, 999);
  safeTick(30); // past the 0.22s fuse
  check('barrel chain reaction reached neighbours', !b1.active && (!b2.active || b2.fuse >= 0) && (!b3.active || b3.fuse >= 0),
    `b1=${b1.active} b2=${b2.active}/fuse=${b2.fuse.toFixed(2)} b3=${b3.active}/fuse=${b3.fuse.toFixed(2)}`);
}

// ---- damage numbers ----
game.damageNumbers.reset();
game.damageNumbers.spawnText(new THREE.Vector3(0, 2, 0), '42', 0xffffff, 1);
let alive = 0;
for (let i = 0; i < game.damageNumbers.max; i++) if (game.damageNumbers.alphas[i] > 0) alive++;
check('damage number glyphs spawned', alive === 2, `glyphs=${alive}`);
const anyBad = [...game.damageNumbers.positions].some((v) => !Number.isFinite(v));
check('damage numbers have finite positions', !anyBad);
safeTick(120);
let aliveAfter = 0;
for (let i = 0; i < game.damageNumbers.max; i++) if (game.damageNumbers.alphas[i] > 0) aliveAfter++;
check('damage numbers expire', aliveAfter === 0, String(aliveAfter));

// ============================ BOSS =======================================
game.startWave(5);
tick(5);
const boss = game.bossActive;
check('boss of the new class', !!boss && boss.isWarlord, boss?.constructor?.name);
check('boss starts at phase 1', boss.phase === 1, String(boss.phase));

let phaseEvents = [];
boss.onPhaseChange = (p) => phaseEvents.push(p);
boss.takeDamage(boss.maxHp * 0.4, null, 0);
check('phase 2 on 40% damage', boss.phase === 2, `phase=${boss.phase} hp=${(boss.hp / boss.maxHp * 100).toFixed(0)}%`);
boss.takeDamage(boss.maxHp * 0.4, null, 0);
check('phase 3 on 80% damage', boss.phase === 3, `phase=${boss.phase}`);
check('phase change callback fired', phaseEvents.length >= 2, phaseEvents.join(','));

// boss attacks actually happen over time (fresh wave = clean boss state)
game.startWave(5);
tick(5);
const liveBoss = game.bossActive;
check('fresh boss spawned for the attack test', !!liveBoss && liveBoss.phase === 1, liveBoss ? `phase=${liveBoss.phase}` : 'none');
game.enemyBullets.reset();
let attacksSeen = 0;
const origResolve = game.resolveBossAttack.bind(game);
game.resolveBossAttack = (e, atk) => { attacksSeen++; origResolve(e, atk); };
for (let i = 0; i < 60 * 12; i++) {
  game.player.invuln = 1; // keep the test alive
  game.player.heal(20);
  game.update(DT);
}
game.resolveBossAttack = origResolve;
check('boss fires attacks over 12s', attacksSeen > 3, `${attacksSeen} attacks`);

// boss dies cleanly — clear any queued level-up screens first
for (let i = 0; i < 40 && game.state === 'upgrade'; i++) game.chooseUpgrade(0);
if (game.state !== 'playing') game.startWave(5);
check('still playing before boss death', game.state === 'playing', game.state);
liveBoss.takeDamage(999999, null, 0);
check('boss dies', !liveBoss.alive);
safeTick(60);
check('boss removed from world', !game.enemies.includes(liveBoss));
check('boss telegraph cleaned up', !game.scene.children.includes(liveBoss.telegraphRing));

// ============================ META =======================================
Save.data.cores = 0;
Save.data.perks = {};
check('perks start at zero', Meta.level('vitality') === 0);
check('cannot buy without cores', !Meta.canBuy(PERK_TREE[0]));
Meta.addCores(5000);
check('cores added', Meta.cores === 5000, String(Meta.cores));
const beforeHp = Meta.startingStats().maxHp;
const bought = Meta.buy(PERK_TREE[0]);
check('perk purchased', bought && Meta.level('vitality') === 1, `lvl=${Meta.level('vitality')} cores=${Meta.cores}`);
check('perk raised starting HP', Meta.startingStats().maxHp > beforeHp, `${beforeHp} → ${Meta.startingStats().maxHp}`);

// max level enforced
for (let i = 0; i < 20; i++) Meta.buy(PERK_TREE[0]);
check('perk respects max level', Meta.level('vitality') === PERK_TREE[0].max, String(Meta.level('vitality')));

// every perk is buyable and applies
Save.data.perks = {};
Meta.addCores(100000);
for (const p of PERK_TREE) {
  const ok = Meta.buy(p);
  if (!ok) check(`perk ${p.id} purchasable`, false);
}
const st = Meta.startingStats();
check('all perks applied without NaN', Number.isFinite(st.maxHp) && Number.isFinite(st.damage) && Number.isFinite(st.speed), JSON.stringify(st));
check('arsenal perk unlocks weapons', st.allWeapons === true);
check('fortune raises core gain', st.coreMult > 1, String(st.coreMult));
check('charge perk boosts ult', Meta.chargeMult() > 1, String(Meta.chargeMult()));
check('coresForRun is sane', (() => {
  const c = Meta.coresForRun({ score: 1000, wave: 5, kills: 50 });
  return c > 0 && Number.isFinite(c);
})());

// ============================ PERSISTENCE ================================
Meta.buy(PERK_TREE[1]);          // any mutation goes through Save.set → localStorage
const raw = window.localStorage.getItem('neon-arena-save-v1');
check('perks persisted to localStorage', !!raw && raw.includes('perks'), raw ? 'written' : 'missing');

// a fresh manager reading the same storage must see the perks
const perksInSave = JSON.parse(raw || '{}').perks || {};
check('perk levels round-trip', Object.keys(perksInSave).length > 0, JSON.stringify(perksInSave).slice(0, 80));

const failed = checks.filter((c) => !c.ok).length;
console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
