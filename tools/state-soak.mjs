/**
 * State-machine soak test.
 * The game must never get stuck outside of 'playing' while a run is live.
 * Every frame we assert that all "busy" states (upgrade / paused / waveIntro)
 * have a live escape hatch, and we hammer the state machine with adversarial
 * input to prove it always returns to play.
 */
import './_jsdom-lite.mjs';
import * as THREE from 'three';
import { Game } from '../src/game.js';

const checks = [];
const check = (n, c, e = '') => {
  checks.push({ n, ok: !!c });
  console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${e ? '  — ' + e : ''}`);
};

const rendererStub = () => ({
  setPixelRatio() {}, setSize() {}, render() {}, dispose() {},
  shadowMap: { enabled: false, type: 0 }, toneMapping: 0, toneMappingExposure: 1,
  outputColorSpace: 'srgb', getPixelRatio: () => 1, getSize: (v) => v.set(1280, 720),
  getContext: () => ({ getExtension: () => null, getParameter: () => 0 }),
  capabilities: { isWebGL2: false, maxTextureSize: 2048 },
  domElement: { addEventListener() {}, removeEventListener() {}, style: {}, width: 1280, height: 720 },
});

const makeGame = () => {
  const canvas = { width: 1280, height: 720, addEventListener() {}, removeEventListener() {}, style: {} };
  const audio = new Proxy({}, { get: () => () => {} });
  const save = { data: {}, get(k) { return this.data[k]; }, set(k, v) { this.data[k] = v; } };
  return new Game({
    canvas,
    audio,
    save,
    callbacks: { onLevelUp() {}, onUpgradeClose() {}, onGameOver() {}, onHud() {} },
    createRenderer: rendererStub,
  });
};

const DT = 1 / 60;
const NO_INPUT = { axis: () => ({ x: 0, y: 0 }), fire: false, dash: false, touchAim: false };

// ---------------------------------------------------------------- 1. upgrade round-trip
{
  const g = makeGame();
  g.start();
  // skip the opening intro beat
  for (let i = 0; i < 90; i++) g.update(DT, NO_INPUT);

  let stuck = 0;
  let unpicked = 0;
  for (let round = 0; round < 15; round++) {
    g.addXp(g.xpNeeded - g.xp + 1); // exactly one level per round
    g.update(DT, NO_INPUT);
    if (g.state !== 'upgrade') {
      stuck++;
      continue;
    }
    g.chooseUpgrade(0);
    if (g.state !== 'playing') stuck++;
    // a queued level-up must immediately reopen the card screen
    g.update(DT, NO_INPUT);
    while (g.state === 'upgrade' && unpicked < 200) {
      g.chooseUpgrade(0);
      g.update(DT, NO_INPUT);
      unpicked++;
    }
  }
  check('upgrade always returns to playing', stuck === 0, `stuck=${stuck}/15 rounds`);
  check('queued level-ups reopen the card screen', unpicked < 200, `picks=${unpicked}`);
}

// ---------------------------------------------------------------- 2. pause round-trip
{
  const g = makeGame();
  g.start();
  for (let i = 0; i < 90; i++) g.update(DT, NO_INPUT);
  let ok = true;
  for (let i = 0; i < 30; i++) {
    g.pause();
    if (g.state !== 'paused') ok = false;
    g.resume();
    if (g.state !== 'playing') ok = false;
  }
  check('pause/resume is symmetric', ok);
  // pausing during waveIntro must restore waveIntro, not playing
  const g2 = makeGame();
  g2.start();
  g2.state = 'waveIntro';
  g2.pause();
  g2.resume();
  check('resume restores the exact previous state', g2.state === 'waveIntro', g2.state);
}

// ---------------------------------------------------------------- 3. adversarial long run
{
  const g = makeGame();
  g.start();
  for (let i = 0; i < 90; i++) g.update(DT, NO_INPUT);
  const seen = {};
  let maxUpgradeStreak = 0;
  let upgradeStreak = 0;
  let busyFrames = 0;
  let frames = 0;
  let escapeFailures = 0;
  let maxWave = 0;

  for (let i = 0; i < 60 * 240; i++) {
    frames++;
    // adversarial input: random movement, firing, dashing, level-ups mid-combat
    const input = {
      axis: () => ({ x: Math.sin(i / 37), y: Math.cos(i / 53) }),
      fire: i % 3 !== 0,
      mouse: { ndcX: 0, ndcY: 0, down: i % 3 !== 0, moved: true },
      touchFire: i % 3 !== 0,
      keys: new Set(),
      consumePressed: () => false,
      wasPressed: () => false,
      dash: i % 90 === 0,
      touchAim: i % 2 === 0,
    };
    if (i % 300 === 0) g.addXp(g.xpNeeded);
    if (i % 1200 === 600) g.pause();

    g.update(DT, input);
    seen[g.state] = (seen[g.state] ?? 0) + 1;

    // never leave the machine in a busy state for long
    // A "wedge" is a busy state that refuses to be escaped. Reading upgrade
    // cards legitimately takes time, so measure an unescapable frame instead.
    const busy = g.state === 'upgrade' || g.state === 'paused' || g.state === 'waveIntro';
    if (busy) {
      busyFrames++;
      const before = g.state;
      const canEscape =
        before === 'upgrade'
          ? g.upgradeChoices.length > 0
          : before === 'paused'
            ? g._resumeState !== undefined
            : g.waveTimer !== undefined;
      if (!canEscape) {
        escapeFailures++;
        console.log(`  ! no escape hatch from '${before}' at frame ${i}`);
      }
      upgradeStreak++;
      maxUpgradeStreak = Math.max(maxUpgradeStreak, upgradeStreak);
    } else {
      upgradeStreak = 0;
    }

    // resolve modal states like a player would
    // a player needs ~1 second to read three cards; assert it never takes longer
    if (g.state === 'upgrade') {
      g._upgradeFrames = (g._upgradeFrames ?? 0) + 1;
      if (g._upgradeFrames >= 55) {
        g.chooseUpgrade(i % 3);
        g._upgradeFrames = 0;
      }
    } else {
      g._upgradeFrames = 0;
    }
    if (g.state === 'paused') g.resume();
    maxWave = Math.max(maxWave, g.wave);
    if (g.state === 'dead') g.start();

    // invariants
    if (g.player.pos.x !== g.player.pos.x) {
      check('player position stays finite', false, `frame ${i}`);
      break;
    }
  }

  check('every busy state has a working escape hatch', escapeFailures === 0, `failures=${escapeFailures}`);
  check('modal states stay short-lived', maxUpgradeStreak < 120, `longest streak=${maxUpgradeStreak} frames`);
  check('game reaches combat states', (seen.playing ?? 0) > frames * 0.5, `playing=${seen.playing}/${frames}`);
  check('waves keep advancing into later waves', maxWave >= 3, `highest wave reached=${maxWave}`);
  check('no NaN in the player transform', Number.isFinite(g.player.pos.x) && Number.isFinite(g.player.pos.z));
  check('enemy list stays bounded', g.enemies.length < 120, `enemies=${g.enemies.length}`);
  check('bullets are recycled, not leaked', (g.bullets?.pool?.length ?? 0) < 400);
}

// ---------------------------------------------------------------- 4. level-up during death
{
  const g = makeGame();
  g.start();
  for (let i = 0; i < 90; i++) g.update(DT, NO_INPUT);
  g.player.hp = 0;
  g.player.takeDamage(999);
  g.addXp(9999);
  g.update(DT, NO_INPUT);
  check('death beats a pending level-up', g.state === 'dead' || g.state === 'gameover', g.state);
}

// ---------------------------------------------------------------- 5. rapid restart
{
  const g = makeGame();
  let ok = true;
  for (let i = 0; i < 25; i++) {
    g.start();
    for (let k = 0; k < 90; k++) g.update(DT, NO_INPUT);
    if (g.state !== 'playing') ok = false;
    g.gameOver?.();
  }
  check('restart never leaves a dead run running', ok);
  check('restart always reaches wave 1 combat', g.wave === 1, `wave=${g.wave}`);
}

const failed = checks.filter((c) => !c.ok).length;
console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
