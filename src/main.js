import { Game } from './game.js';
import { UI } from './ui.js';
import { AudioEngine } from './audio.js';
import { Input, Save, t, applyLang } from './utils.js';

/* -------------------------------------------------------------------- */
/* Boot                                                                  */
/* -------------------------------------------------------------------- */
function boot() {
  Save.load();
  applyLang();

  const canvas = document.getElementById('scene');
  const audio = new AudioEngine();
  const input = new Input(canvas);

  // Wire the game with UI callbacks (declared before UI exists, hence the proxy).
  let ui = null;
  const callbacks = {
    onHud: (s) => ui?.updateHud(s),
    onToast: (text, kind) => ui?.toast(text, kind),
    onHit: (crit) => ui?.onHit(crit),
    onDamage: (pct) => ui?.onDamage(pct),
    onBoss: (info) => ui?.setBoss(info),
    onWaveStart: (n) => {
      if (n > 0) ui?.toast(t('waveAnnounce', { n }), '');
    },
    onLevelUp: (choices, level) => {
      ui?.showUpgrades(choices, level);
      ui?.setTouchVisible(false);
    },
    onUpgradeClose: () => {
      ui?.hideUpgrade();
      // Only hand control back if no further level-up is queued.
      if (game.state === 'playing') ui?.setTouchVisible(true);
    },
    onGameOver: (data) => {
      ui?.showGameOver(data);
      ui?.setTouchVisible(false);
      ui?.refreshCores();
    },
    onWeapon: () => {},
    onUltimate: (state) => {
      if (state === 'fired') ui?.setTouchVisible(true);
    },
    onUltimateReady: () => ui?.toast(t('ultimateReady'), 'good'),
  };

  const game = new Game({ canvas, audio, save: Save, callbacks });
  game.setInput(input);

  let started = false;

  ui = new UI({
    game,
    audio,
    input,
    onPlay: () => {
      started = true;
      game.start();
      ui.startHud();
      ui.setTouchVisible(true);
      audio.init();
      audio.startMusic();
    },
    onRestart: () => {
      game.start();
      ui.startHud();
      ui.setTouchVisible(true);
      audio.startMusic();
    },
    onQuit: () => {
      game.toMenu();
      ui.showMenu();
    },
  });

  // Autofire reflects the saved preference, and firing on the menu should not shoot.
  game.save = Save;

  window.addEventListener('keydown', (e) => {
    // Enter/Space on the menu starts a run
    if (!started && (e.code === 'Enter' || e.code === 'Space')) {
      started = true;
      game.start();
      ui.startHud();
      ui.setTouchVisible(true);
      audio.init();
      audio.startMusic();
    }
  });

  // Start the render loop on the menu (rotating showcase camera).
  game.startLoop();
  ui.showMenu();

  // Fade out the loading screen once the first frame is drawn.
  requestAnimationFrame(() => {
    setTimeout(() => {
      document.getElementById('loading').classList.remove('show');
    }, 260);
  });

  // Pause when the tab is hidden so the player isn't killed while away.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && game.state === 'playing') ui.pause();
  });

  // PWA: offline cache + installability (no-op in dev, where Vite serves modules)
  if ('serviceWorker' in navigator && !location.hostname.includes('localhost') && !import.meta.env.DEV) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
  }

  // expose for debugging in the console
  window.__game = game;
  window.__ui = ui;
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
