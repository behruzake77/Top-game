import { Save, applyLang, setLang, t, formatTime, shakeEl, getLang } from './utils.js';
import { PERK_TREE, Meta } from './meta.js';
import { WEAPONS } from './weapons.js';

/**
 * All DOM wiring: HUD updates, menus, upgrade cards, touch controls.
 * `Game` only talks through callbacks declared here.
 */
export class UI {
  constructor({ game, audio, input, onPlay, onRestart, onQuit }) {
    this.game = game;
    this.audio = audio;
    this.input = input;
    this.onPlay = onPlay;
    this.onRestart = onRestart;
    this.onQuit = onQuit;

    this.el = {
      hud: document.getElementById('hud'),
      menu: document.getElementById('menu'),
      pause: document.getElementById('pause'),
      upgrade: document.getElementById('upgrade'),
      gameover: document.getElementById('gameover'),
      loading: document.getElementById('loading'),
      touch: document.getElementById('touch'),

      hpFill: document.getElementById('hp-fill'),
      hpText: document.getElementById('hp-text'),
      xpFill: document.getElementById('xp-fill'),
      level: document.getElementById('hud-level'),
      wave: document.getElementById('hud-wave'),
      enemies: document.getElementById('hud-enemies'),
      score: document.getElementById('hud-score'),
      time: document.getElementById('hud-time'),
      dashWrap: document.getElementById('dash-wrap'),
      dashFill: document.getElementById('dash-fill'),
      bossBar: document.getElementById('boss-bar'),
      bossFill: document.getElementById('boss-fill'),
      bossName: document.getElementById('boss-name'),
      crosshair: document.getElementById('crosshair'),
      hitMarker: document.getElementById('hit-marker'),
      vignette: document.getElementById('damage-vignette'),
      toasts: document.getElementById('toasts'),

      cards: document.getElementById('upgrade-cards'),
      goScore: document.getElementById('go-score'),
      goBest: document.getElementById('go-best'),
      goStats: document.getElementById('go-stats'),
      pauseStats: document.getElementById('pause-stats'),
      menuBest: document.getElementById('menu-best'),

      ultPanel: document.getElementById('ult-panel'),
      ultFill: document.getElementById('ult-fill'),
      ultLabel: document.getElementById('ult-label'),
      weaponName: document.getElementById('weapon-name'),
      weaponSlots: document.getElementById('weapon-slots'),
      menuCores: document.getElementById('menu-cores'),
      camState: document.getElementById('cam-state'),
      modeTimer: document.getElementById('mode-timer'),
      installBar: document.getElementById('install-bar'),
      perkGrid: document.getElementById('perk-grid'),
      perksCores: document.getElementById('perks-cores'),
      perksScreen: document.getElementById('perks'),

      soundState: document.getElementById('sound-state'),
      gfxState: document.getElementById('gfx-state'),
      autofireState: document.getElementById('autofire-state'),
    };

    this._lastScore = 0;
    this._vignetteTimer = null;
    this._hitTimer = null;
    this._isTouch = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

    this._bind();
    this._syncSettings();
    this.refreshBest();
  }

  /* ------------------------------------------------------------------ */
  /* Setup                                                               */
  /* ------------------------------------------------------------------ */
  _bind() {
    const e = this.el;

    document.getElementById('btn-play').addEventListener('click', () => {
      this.audio.init();
      this.audio.uiClick();
      this.onPlay?.();
    });

    document.getElementById('btn-pause').addEventListener('click', () => {
      if (this.game.state === 'paused') this.resume();
      else this.pause();
    });

    document.getElementById('btn-resume').addEventListener('click', () => this.resume());
    document.getElementById('btn-quit').addEventListener('click', () => this.quit());
    document.getElementById('btn-menu').addEventListener('click', () => this.toMenu());
    document.getElementById('btn-restart').addEventListener('click', () => {
      this.audio.uiClick();
      this.hide(e.gameover);
      this.onRestart?.();
    });

    document.getElementById('btn-lang').addEventListener('click', () => {
      const next = getLang() === 'uz' ? 'en' : 'uz';
      setLang(next);
      Save.set('lang', next);
      document.getElementById('btn-lang').innerHTML = `<b>${next.toUpperCase()}</b> / ${next === 'uz' ? 'EN' : 'UZ'}`;
      this.audio.uiClick();
    });

    document.getElementById('btn-sound').addEventListener('click', () => {
      const on = !Save.data.sound;
      Save.set('sound', on);
      this.audio.setEnabled(on);
      e.soundState.textContent = on ? 'ON' : 'OFF';
      this.audio.uiClick();
    });

    const GFX_LABELS = { high: 'CINEMATIC', medium: 'BALANCED', low: 'PERFORMANCE' };
    document.getElementById('btn-gfx').addEventListener('click', () => {
      const order = ['high', 'medium', 'low'];
      const idx = order.indexOf(Save.data.quality || 'high');
      const next = order[(idx + 1) % 3];
      Save.set('quality', next);
      this.game.setQuality(next);
      e.gfxState.textContent = GFX_LABELS[next];
      this.audio.uiClick();
      this.toast(`${t('graphics')}: ${GFX_LABELS[next]}`, '');
    });

    document.getElementById('btn-autofire').addEventListener('click', () => {
      const on = !Save.data.autofire;
      Save.set('autofire', on);
      e.autofireState.textContent = on ? 'ON' : 'OFF';
      this.audio.uiClick();
    });

    // keyboard shortcuts
    window.addEventListener('keydown', (ev) => {
      if (ev.code === 'Escape' || ev.code === 'KeyP') {
        if (this.game.state === 'paused') this.resume();
        else this.pause();
      }
      if (this.game.state === 'upgrade') {
        if (ev.code === 'Digit1') this._pickUpgrade(0);
        if (ev.code === 'Digit2') this._pickUpgrade(1);
        if (ev.code === 'Digit3') this._pickUpgrade(2);
      }
    });

    // ---------------- game mode selection ----------------
    const modeCards = [...document.querySelectorAll('.mode-card')];
    const syncModes = () => {
      for (const card of modeCards) {
        card.classList.toggle('selected', card.dataset.mode === (this.game.mode || 'survival'));
      }
    };
    for (const card of modeCards) {
      card.addEventListener('click', () => {
        if (this.game.setMode(card.dataset.mode)) {
          this.audio.uiClick();
          syncModes();
          this.toast(this.game.modeDef.label, 'good');
        }
      });
    }
    syncModes();

    const CAM_LABELS = { close: 'CLOSE', mid: 'MID', far: 'FAR' };
    document.getElementById('btn-cam').addEventListener('click', () => {
      const order = ['close', 'mid', 'far'];
      const idx = order.indexOf(this.game.cameraMode || 'close');
      const next = order[(idx + 1) % 3];
      this.game.setCameraMode(next);
      e.camState.textContent = CAM_LABELS[next];
      this.audio.uiClick();
    });

    this._setupInstall();

    document.getElementById('btn-perks').addEventListener('click', () => {
      this.audio.uiClick();
      this.openPerks();
    });
    document.getElementById('btn-perks-close').addEventListener('click', () => {
      this.audio.uiClick();
      this.hide(this.el.perksScreen);
      this.show(this.el.menu);
    });

    // touch controls
    this._setupTouch();
    this._buildWeaponSlots();

    // hide iOS chrome quirks
    document.addEventListener('gesturestart', (ev) => ev.preventDefault());
  }

  _setupTouch() {
    // Haptic feedback where supported — the single biggest "feel" win on phones.
    this.haptic = (pattern = 12) => {
      try {
        navigator.vibrate?.(pattern);
      } catch {
        /* ignore */
      }
    };

    const stick = document.getElementById('stick');
    const knob = document.getElementById('stick-knob');
    const btnFire = document.getElementById('btn-fire');
    const btnDash = document.getElementById('btn-dash');

    let stickId = null;
    const radius = 42;

    const moveKnob = (dx, dy) => {
      const len = Math.hypot(dx, dy);
      const clamped = Math.min(len, radius);
      const nx = len > 0 ? (dx / len) * clamped : 0;
      const ny = len > 0 ? (dy / len) * clamped : 0;
      knob.style.transform = `translate(${nx}px, ${ny}px)`;

      // 12% dead zone: prevents drift when the thumb rests on the stick
      const nxn = nx / radius;
      const nyn = ny / radius;
      const mag = Math.hypot(nxn, nyn);
      if (mag < 0.12) {
        this.input.touchMove.x = 0;
        this.input.touchMove.y = 0;
      } else {
        // rescale so movement starts smoothly right after the dead zone
        const scaled = (mag - 0.12) / (1 - 0.12);
        this.input.touchMove.x = (nxn / mag) * scaled;
        this.input.touchMove.y = (nyn / mag) * scaled;
      }
      this.input.touchMove.active = true;
      stick.classList.add('active');
    };

    stick.addEventListener('pointerdown', (ev) => {
      stickId = ev.pointerId;
      stick.setPointerCapture(ev.pointerId);
      const r = stick.getBoundingClientRect();
      moveKnob(ev.clientX - (r.left + r.width / 2), ev.clientY - (r.top + r.height / 2));
    });
    stick.addEventListener('pointermove', (ev) => {
      if (ev.pointerId !== stickId) return;
      const r = stick.getBoundingClientRect();
      moveKnob(ev.clientX - (r.left + r.width / 2), ev.clientY - (r.top + r.height / 2));
    });
    const endStick = (ev) => {
      if (ev.pointerId !== stickId) return;
      stickId = null;
      stick.classList.remove('active');
      knob.style.transform = 'translate(0,0)';
      this.input.touchMove.x = 0;
      this.input.touchMove.y = 0;
      this.input.touchMove.active = false;
    };
    stick.addEventListener('pointerup', endStick);
    stick.addEventListener('pointercancel', endStick);

    btnFire.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      this.input.touchAim = true;
      this.input.touchFire = true;
      btnFire.classList.add('active');
    });
    const stopFire = () => {
      this.input.touchFire = false;
      btnFire.classList.remove('active');
    };
    btnFire.addEventListener('pointerup', stopFire);
    btnFire.addEventListener('pointercancel', stopFire);
    btnFire.addEventListener('pointerleave', stopFire);

    btnDash.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      this.input.touchAim = true;
      this.input.touchDash = true;
      btnDash.classList.add('active');
      this.haptic(18);
      setTimeout(() => btnDash.classList.remove('active'), 130);
    });

    const btnUlt = document.getElementById('btn-ult');
    btnUlt.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      // tap = charge, second tap = release
      this.input.touchAim = true;
      if (this.game.ultimate.charging) {
        this.input.ultimatePressed = false;
        this.game.fireUltimate?.();
        this.haptic([0, 30, 40, 60]);
      } else if (this.game.ultimate.ready) {
        this.input.ultimatePressed = true;
        this.haptic(25);
        setTimeout(() => {
          this.input.ultimatePressed = false;
        }, 120);
      }
    });

    document.getElementById('btn-weapon').addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      this.input._weaponCycle = 1;
    });

    // Tapping on the right side of the screen aims there (raycast handles the rest)
    document.getElementById('scene').addEventListener('pointerdown', (ev) => {
      if (!this._isTouch) return;
      if (ev.clientX < window.innerWidth * 0.35) return;
      this.input.mouse.x = ev.clientX;
      this.input.mouse.y = ev.clientY;
      this.input.mouse.ndcX = (ev.clientX / window.innerWidth) * 2 - 1;
      this.input.mouse.ndcY = -(ev.clientY / window.innerHeight) * 2 + 1;
    });
  }

  /** PWA install prompt + APK download link. */
  _setupInstall() {
    const bar = this.el.installBar;
    const btnInstall = document.getElementById('btn-install');
    const btnApk = document.getElementById('btn-apk');

    // Show the bar on touch devices (or when the browser offers an install).
    const isMobile = this._isTouch || /android|iphone|ipad|mobile/i.test(navigator.userAgent || '');
    if (isMobile) bar.classList.remove('hidden');

    window.addEventListener('beforeinstallprompt', (ev) => {
      ev.preventDefault();
      this._deferredPrompt = ev;
      bar.classList.remove('hidden');
    });

    btnInstall.addEventListener('click', async () => {
      this.audio.uiClick();
      if (this._deferredPrompt) {
        this._deferredPrompt.prompt();
        const choice = await this._deferredPrompt.userChoice;
        this._deferredPrompt = null;
        if (choice?.outcome === 'accepted') this.toast(t('installed'), 'good');
      } else {
        // iOS / unsupported: explain how to add it to the home screen
        this.toast('MENU → ADD TO HOME SCREEN', '');
      }
    });

    // The release workflow publishes the APK as a GitHub release asset.
    btnApk.addEventListener('click', () => {
      this.audio.uiClick();
      const url = 'https://github.com/behruzake77/Top-game/releases/latest';
      window.open(url, '_blank', 'noopener');
      this.toast('APK', 'good');
    });

    window.addEventListener('appinstalled', () => {
      this.toast(t('installed'), 'good');
    });
  }

  _syncSettings() {
    const e = this.el;
    this.audio.setEnabled(!!Save.data.sound);
    e.soundState.textContent = Save.data.sound ? 'ON' : 'OFF';
    e.gfxState.textContent = { high: 'CINEMATIC', medium: 'BALANCED', low: 'PERFORMANCE' }[Save.data.quality || 'high'];

    // Rush mode shows a countdown; gauntlet shows the boss ladder progress
    if (e.modeTimer) {
      const def = this.game.modeDef;
      if (def.timeLimit > 0) {
        const tLeft = Math.max(0, this.game.modeTimeLeft ?? def.timeLimit);
        e.modeTimer.textContent = `${Math.floor(tLeft / 60)}:${String(Math.ceil(tLeft % 60)).padStart(2, '0')}`;
        e.modeTimer.classList.toggle('urgent', tLeft <= 15);
        e.modeTimer.classList.remove('hidden');
      } else if (def.bossLadder > 0) {
        e.modeTimer.textContent = `BOSS ${Math.min(def.bossLadder, (this.game.bossLadderIndex ?? 0))}/${def.bossLadder}`;
        e.modeTimer.classList.remove('urgent');
        e.modeTimer.classList.remove('hidden');
      } else {
        e.modeTimer.classList.add('hidden');
      }
    }
    e.camState.textContent = { close: 'CLOSE', mid: 'MID', far: 'FAR' }[Save.data.cameraMode || 'close'];
    e.autofireState.textContent = Save.data.autofire ? 'ON' : 'OFF';
    document.getElementById('btn-lang').innerHTML =
      `<b>${(Save.data.lang || 'uz').toUpperCase()}</b> / ${(Save.data.lang || 'uz') === 'uz' ? 'EN' : 'UZ'}`;
    setLang(Save.data.lang || 'uz');
    applyLang();
  }

  /* ------------------------------------------------------------------ */
  /* Overlay helpers                                                     */
  /* ------------------------------------------------------------------ */
  show(el) {
    el.classList.add('show');
  }

  hide(el) {
    el.classList.remove('show');
  }

  hideAllOverlays() {
    const e = this.el;
    [e.menu, e.pause, e.upgrade, e.gameover, e.loading, e.perksScreen].forEach((x) => this.hide(x));
  }

  showHud() {
    this.el.hud.classList.remove('hidden');
  }

  hideHud() {
    this.el.hud.classList.add('hidden');
  }

  showMenu() {
    this.hideAllOverlays();
    this.hideHud();
    this.el.modeTimer?.classList.add('hidden');
    this.setTouchVisible(false);
    this.show(this.el.menu);
    this.refreshBest();
  }

  startHud() {
    this.hideAllOverlays();
    this.showHud();
    this.el.modeTimer?.classList.add('hidden');
    this.setTouchVisible(true);
    this.el.hpFill.style.width = '100%';
    this.el.xpFill.style.width = '0%';
    this.el.score.textContent = '0';
    this._lastScore = 0;
  }

  refreshBest() {
    this.el.menuBest.textContent = (Save.data.best || 0).toLocaleString();
    this.el.menuCores.textContent = Meta.cores.toLocaleString();
  }

  /* ------------------------------------------------------------------ */
  /* HUD                                                                 */
  /* ------------------------------------------------------------------ */
  updateHud(s) {
    const e = this.el;

    const hpPct = Math.max(0, Math.min(1, s.hp / s.maxHp)) * 100;
    e.hpFill.style.width = hpPct + '%';
    e.hpFill.style.background =
      hpPct < 30
        ? 'linear-gradient(90deg,#ff0044,#ff5c3c)'
        : 'linear-gradient(90deg,#ff2f6d,#ff8a5c)';
    e.hpText.textContent = `${Math.ceil(s.hp)} / ${Math.round(s.maxHp)}`;
    e.xpFill.style.width = Math.min(100, s.xp * 100) + '%';
    e.level.textContent = s.level;
    e.wave.textContent = s.wave;
    e.enemies.textContent = s.enemies;
    e.score.textContent = s.score.toLocaleString();
    e.time.textContent = formatTime(s.time);

    e.dashFill.style.height = Math.min(100, Math.max(0, s.dashProgress * 100)) + '%';
    e.dashWrap.classList.toggle('ready', s.dashReady);

    if (s.score > this._lastScore) {
      e.score.animate?.(
        [
          { transform: 'scale(1)', color: '#b6ff3c' },
          { transform: 'scale(1.16)', color: '#fff' },
          { transform: 'scale(1)', color: '#b6ff3c' },
        ],
        { duration: 190, easing: 'ease-out' },
      );
      this._lastScore = s.score;
    }

    // crosshair grows with fire rate feel & overdrive
    const scale = 1 + (s.overdrive > 0 ? 0.18 : 0);
    e.crosshair.style.transform = `scale(${scale})`;
    e.crosshair.style.borderColor = s.overdrive > 0 ? '#ffb800' : 'rgba(0,240,255,.7)';

    // ---- ultimate meter ----
    if (typeof s.ultimateCharge === 'number') {
      e.ultFill.style.width = Math.min(100, s.ultimateCharge * 100) + '%';
      e.ultPanel.classList.toggle('ready', !!s.ultimateReady);
      e.ultPanel.classList.toggle('charging', !!s.ultimateCharging);
      e.ultLabel.textContent = s.ultimateCharging
        ? 'RELEASE!'
        : s.ultimateReady
          ? t('ultimateReady')
          : t('ultimate');
      const btnUlt = document.getElementById('btn-ult');
      if (btnUlt) btnUlt.classList.toggle('ready', !!s.ultimateReady);
    }

    // ---- weapon heat ----
    if (typeof s.heat === 'number') {
      const heatEl = document.getElementById('heat-fill');
      if (heatEl) heatEl.style.width = Math.min(100, s.heat) + '%';
      const pill = document.getElementById('weapon-pill');
      if (pill) pill.classList.toggle('overheated', !!s.overheated);
    }

    // ---- weapon indicator ----
    if (s.weapon) {
      e.weaponName.textContent = s.weapon.short;
      e.weaponName.style.color = '#' + s.weapon.color.toString(16).padStart(6, '0');
      if (this._weaponIndexCache !== s.weapon.id) {
        this._weaponIndexCache = s.weapon.id;
        [...e.weaponSlots.children].forEach((slot, i) => {
          slot.classList.toggle('on', i === WEAPONS.findIndex((w) => w.id === s.weapon.id));
        });
      }
    }
  }

  _buildWeaponSlots() {
    this.el.weaponSlots.innerHTML = WEAPONS.map(() => '<i></i>').join('');
    this.el.weaponName.textContent = WEAPONS[0].short;
  }

  /* ------------------------------------------------------------------ */
  /* Perks (meta progression)                                            */
  /* ------------------------------------------------------------------ */
  openPerks() {
    this.renderPerks();
    this.hide(this.el.menu);
    this.show(this.el.perksScreen);
  }

  renderPerks() {
    const lang = getLang();
    this.el.perksCores.textContent = Meta.cores.toLocaleString();
    this.el.menuCores.textContent = Meta.cores.toLocaleString();

    const grid = this.el.perkGrid;
    grid.innerHTML = PERK_TREE.map((p) => {
      const lvl = Meta.level(p.id);
      const maxed = lvl >= p.max;
      const cost = p.cost(lvl);
      const affordable = !maxed && Meta.cores >= cost;
      const dots = Array.from({ length: p.max }, (_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('');
      return `
        <button class="perk ${maxed ? 'maxed' : ''} ${affordable ? '' : 'locked'}" data-perk="${p.id}">
          <div class="perk-head">
            <span class="perk-ico">${p.icon}</span>
            <span class="perk-name">${p.name[lang] || p.name.en}</span>
            <span class="perk-lvl">${lvl}/${p.max}</span>
          </div>
          <p>${p.desc[lang] || p.desc.en}</p>
          <div class="perk-dots">${dots}</div>
          <span class="perk-cost">${maxed ? t('maxed') : '◆ ' + cost}</span>
        </button>`;
    }).join('');

    grid.querySelectorAll('.perk').forEach((btn) => {
      btn.addEventListener('click', () => {
        const perk = PERK_TREE.find((p) => p.id === btn.dataset.perk);
        if (!perk) return;
        if (Meta.buy(perk)) {
          this.audio.levelUp();
          this.renderPerks();
        } else {
          this.audio.uiClick();
        }
      });
    });
  }

  refreshCores() {
    this.el.menuCores.textContent = Meta.cores.toLocaleString();
  }

  setBoss(info) {
    const e = this.el;
    if (!info) {
      e.bossBar.classList.add('hidden');
      return;
    }
    e.bossBar.classList.remove('hidden');
    e.bossName.textContent = info.phase ? `${info.name} · PHASE ${info.phase}` : info.name;
    e.bossFill.style.width = Math.max(0, info.hp * 100) + '%';
    e.bossFill.style.background =
      info.phase === 3
        ? 'linear-gradient(90deg,#ffb800,#ff2f6d)'
        : info.phase === 2
          ? 'linear-gradient(90deg,#8a5cff,#ff2f6d)'
          : 'linear-gradient(90deg,#7a1cff,#ff2f6d)';
  }

  onHit(crit) {
    const hm = this.el.hitMarker;
    hm.classList.add('show');
    hm.style.filter = crit ? 'drop-shadow(0 0 8px #ffb800)' : 'drop-shadow(0 0 6px #ff2f6d)';
    clearTimeout(this._hitTimer);
    this._hitTimer = setTimeout(() => hm.classList.remove('show'), 90);
  }

  onDamage(hpPct) {
    const v = this.el.vignette;
    v.style.opacity = String(Math.min(0.95, (1 - hpPct) * 1.2 + 0.25));
    clearTimeout(this._vignetteTimer);
    this._vignetteTimer = setTimeout(() => {
      v.style.opacity = '0';
    }, 160);
    shakeEl(document.getElementById('app'), 5);
  }

  toast(text, kind = '') {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = text;
    this.el.toasts.appendChild(el);
    setTimeout(() => el.remove(), 1900);
    // keep max 4
    while (this.el.toasts.children.length > 4) this.el.toasts.firstChild.remove();
  }

  /* ------------------------------------------------------------------ */
  /* Pause / game over                                                   */
  /* ------------------------------------------------------------------ */
  pause() {
    if (this.game.state !== 'playing' && this.game.state !== 'waveIntro') return;
    this.game.pause();
    this.show(this.el.pause);
    this.renderRunStats(this.el.pauseStats);
  }

  resume() {
    if (this.game.state !== 'paused') return;
    this.hide(this.el.pause);
    this.game.resume();
  }

  quit() {
    this.audio.uiClick();
    this.hide(this.el.pause);
    this.game.state = 'menu';
    this.toMenu();
  }

  toMenu() {
    this.game.toMenu();
    this.hideAllOverlays();
    this.showMenu();
  }

  renderRunStats(container) {
    const g = this.game;
    const rows = [
      [t('kills'), g.kills],
      [t('time'), formatTime(g.runTime)],
      [t('maxWave'), g.wave],
      ['LVL', g.level],
    ];
    container.innerHTML = rows
      .map(([k, v]) => `<div class="stat"><span>${k}</span><b>${v}</b></div>`)
      .join('');
  }

  showGameOver(data) {
    this.audio.stopMusic();
    this.el.goScore.textContent = data.score.toLocaleString();
    this.el.goBest.textContent = data.best.toLocaleString();
    this.el.goStats.innerHTML = [
      [t('kills'), data.kills],
      [t('maxWave'), data.wave],
      [t('time'), formatTime(data.time)],
      [t('accuracy'), Math.round(data.accuracy * 100) + '%'],
    ]
      .map(([k, v]) => `<div class="stat"><span>${k}</span><b>${v}</b></div>`)
      .join('');

    this.el.goStats.insertAdjacentHTML(
      'beforeend',
      `<div class="stat"><span>${t('cores')}</span><b class="perk-cost">◆ ${data.cores ?? 0}</b></div>`,
    );

    // Winning a mode reads differently from dying: show the reason.
    const modeName = (data.mode || this.game?.mode || 'survival').toUpperCase();
    this.el.goStats.insertAdjacentHTML(
      'beforeend',
      `<div class="stat"><span>${t('mode')}</span><b>${data.completed ? `${modeName} ✓` : modeName}</b></div>`,
    );

    this.hideHud();
    this.el.modeTimer?.classList.add('hidden');
    this.setTouchVisible(false);
    this.show(this.el.gameover);
    this.refreshBest();

    if (data.isBest) {
      setTimeout(() => this.toast(t('newBest'), 'good'), 200);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Upgrades                                                            */
  /* ------------------------------------------------------------------ */
  showUpgrades(choices, level) {
    // HUD stays visible for context, but the on-screen controls must not sit
    // under the modal where a stray tap would fire a weapon.
    this.setTouchVisible(false);
    const lang = getLang();
    const container = this.el.cards;
    container.innerHTML = choices
      .map((u, i) => {
        const name = u.name[lang] || u.name.en;
        const desc = u.desc[lang] || u.desc.en;
        return `
        <button class="card ${u.rare ? 'rare' : ''}" data-index="${i}" style="animation-delay:${i * 55}ms">
          <span class="kbdnum">${i + 1}</span>
          <div class="ico">${u.icon}</div>
          <h3>${name}</h3>
          <p>${desc}</p>
          <span class="lvl-tag">${u.rare ? 'RARE' : 'LV ' + level}</span>
        </button>`;
      })
      .join('');

    container.querySelectorAll('.card').forEach((card) => {
      card.addEventListener('click', () => this._pickUpgrade(Number(card.dataset.index)));
    });

    this.show(this.el.upgrade);
    this.hide(this.el.touch);
  }

  _pickUpgrade(index) {
    if (this.game.state !== 'upgrade') return;
    this.hide(this.el.upgrade);
    this.game.chooseUpgrade(index);
    // Always restore the controls unless another upgrade screen is queued.
    if (this.game.state === 'playing') this.setTouchVisible(true);
  }

  hideUpgrade() {
    this.hide(this.el.upgrade);
  }

  setTouchVisible(visible) {
    if (!this._isTouch) return;
    if (visible) this.el.touch.classList.remove('hidden');
    this.el.touch.classList.toggle('hidden', !visible);
    if (!visible) {
      // release any held virtual input so it doesn't stick
      this.input.touchFire = false;
      this.input.touchDash = false;
      this.input.touchMove.active = false;
    }
  }
}
