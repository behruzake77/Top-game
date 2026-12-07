/**
 * The three game modes must be distinct, complete and leak-free:
 *   survival — endless waves, never auto-ends
 *   rush     — hard 90 s clock, ends with a completed run
 *   gauntlet — three bosses, ends when the ladder is cleared
 */
import './_jsdom-lite.mjs';
import { Game, GAME_MODES } from '../src/game.js';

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

const NO_INPUT = {
  axis: () => ({ x: 0, y: 0 }),
  mouse: { ndcX: 0, ndcY: 0, down: false, moved: false },
  keys: new Set(),
  touchFire: false,
  touchDash: false,
  touchAim: true,
  consumePressed: () => false,
  wasPressed: () => false,
  consumeWeaponCycle: () => false,
  clearPressed() {},
};

const makeGame = (mode = 'survival') => {
  const over = [];
  const save = { data: {}, get(k) { return this.data[k]; }, set(k, v) { this.data[k] = v; } };
  const g = new Game({
    canvas: { addEventListener() {}, removeEventListener() {}, style: {} },
    audio: new Proxy({}, { get: () => () => {} }),
    save,
    callbacks: { onGameOver: (p) => over.push(p), onLevelUp() {}, onUpgradeClose() {}, onToast() {} },
    createRenderer: rendererStub,
  });
  g.setMode(mode);
  g.overPayloads = over;
  return g;
};

const DT = 1 / 60;
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const step = (g, frames, input = NO_INPUT) => {
  for (let i = 0; i < frames; i++) {
    g.update(DT, input);
    // resolve modals like a player would
    let guard = 0;
    while (g.state === 'upgrade' && guard++ < 20) g.chooseUpgrade(0);
  }
};

// ---------------------------------------------------------------- mode table
check('three modes are defined', Object.keys(GAME_MODES).length === 3, Object.keys(GAME_MODES).join(','));
check('every mode has a label and description', Object.values(GAME_MODES).every((m) => m.label && m.description));
check('rush has a time limit', GAME_MODES.rush.timeLimit === 90, `${GAME_MODES.rush.timeLimit}s`);
check('gauntlet has a boss ladder', GAME_MODES.gauntlet.bossLadder === 3);
check('survival is endless', GAME_MODES.survival.timeLimit === 0 && GAME_MODES.survival.bossLadder === 0);

// ---------------------------------------------------------------- persistence
{
  const g = makeGame('rush');
  check('mode is persisted', g.save.data.mode === 'rush', String(g.save.data.mode));
  check('invalid mode is rejected', g.setMode('nope') === false && g.mode === 'rush');
}

// ---------------------------------------------------------------- survival never auto-ends
{
  const g = makeGame('survival');
  g.start();
  g.player.hp = 1e6; // the point is the clock/flow, not combat survival
  step(g, 90 + 60 * 120); // 2 minutes
  check('survival does not end on its own', g.modeComplete === false && g.state !== 'dead', g.state);
}

// ---------------------------------------------------------------- rush clock
{
  const g = makeGame('rush');
  g.start();
  check('rush starts with a full clock', Math.abs(g.modeTimeLeft - 90) < 1.1, g.modeTimeLeft.toFixed(1));
  step(g, 90 + 60 * 10);
  const before = g.modeTimeLeft;
  check('rush clock counts down', before < 80, `${before.toFixed(1)}s left`);
  // fast-forward to just before the end, then let it expire
  g.modeTimeLeft = 0.5;
  g.player.hp = 1e6; // survive the clock so completion (not death) fires
  step(g, 120);
  check('rush ends when the clock expires', g.state === 'dead' && g.modeComplete === true, g.state);
  await delay(800); // the game-over callback is intentionally delayed for the death beat
  check('rush completion is reported as completed', g.overPayloads.some((p) => p.completed && p.reason === 'time'));
  // 90 s quick-completion bonus = scoreMult(1.5) * 150
  check('rush grants a completion bonus', g.score >= 225, `score=${g.score}`);
}

// ---------------------------------------------------------------- gauntlet ladder
{
  const g = makeGame('gauntlet');
  g.start();
  step(g, 90 + 60 * 5);
  check('gauntlet starts its first boss', g.bossLadderIndex >= 1, `index=${g.bossLadderIndex}`);
  check('gauntlet waves are trimmed', g.waveEnemyTotal <= 30, `wave total=${g.waveEnemyTotal}`);
  // clearing the ladder should complete the run
  g.bossLadderIndex = GAME_MODES.gauntlet.bossLadder;
  g.bossActive = null;
  for (const e of g.enemies) e.alive = false;
  g.waveState = 'fighting';
  g.player.hp = 1e6;
  step(g, 60);
  check('gauntlet completes after the ladder', g.modeComplete === true || g.state === 'dead', `${g.state}/${g.modeComplete}`);
}

// ---------------------------------------------------------------- restart resets the mode state
{
  const g = makeGame('rush');
  g.start();
  step(g, 90 + 60 * 20);
  const leftMid = g.modeTimeLeft;
  g.start();
  check('restart refills the rush clock', g.modeTimeLeft === 90 && g.modeComplete === false, `${leftMid.toFixed(0)} → ${g.modeTimeLeft}`);
  g.setMode('gauntlet');
  g.start();
  check('switching modes resets the ladder', g.bossLadderIndex === 0, `index=${g.bossLadderIndex}`);
}

// ---------------------------------------------------------------- no state leaks between modes
{
  const g = makeGame('survival');
  g.start();
  step(g, 90 + 60 * 30);
  const scoreSurvival = g.score;
  g.setMode('rush');
  g.start();
  check('new run clears the previous score', g.score === 0, `was ${scoreSurvival}, now ${g.score}`);
  check('enemies are cleared on restart', g.enemies.length <= 2, `enemies=${g.enemies.length}`);
}

const failed = checks.filter((c) => !c.ok).length;
console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
