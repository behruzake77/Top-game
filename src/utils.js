/**
 * Tiny helper module: input handling (keyboard + pointer + touch),
 * localisation and misc utilities.
 */

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const rand = (a, b) => a + Math.random() * (b - a);
export const randInt = (a, b) => Math.floor(rand(a, b + 1));
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const TAU = Math.PI * 2;

/** Frame-rate independent exponential smoothing factor. */
export const damp = (dt, rate) => 1 - Math.exp(-rate * dt);

/** Weighted random pick: items must expose `.weight`. */
export function weightedPick(items) {
  const total = items.reduce((s, i) => s + i.weight, 0);
  let r = Math.random() * total;
  for (const it of items) {
    r -= it.weight;
    if (r <= 0) return it;
  }
  return items[items.length - 1];
}

/* -------------------------------------------------------------------- */
/* Localisation                                                          */
/* -------------------------------------------------------------------- */
export const STRINGS = {
  en: {
    tagline: 'Survive the neon arena',
    play: 'PLAY',
    mode: 'MODE',
    modeSurvival: 'SURVIVAL',
    modeSurvivalDesc: 'Endless waves',
    modeRush: 'RUSH',
    modeRushDesc: '90 seconds, no stop',
    modeGauntlet: 'GAUNTLET',
    modeGauntletDesc: '3 bosses in a row',
    best: 'BEST',
    wave: 'WAVE',
    score: 'SCORE',
    dash: 'DASH',
    sound: 'SOUND',
    quality: 'QUALITY',
    graphics: 'GRAPHICS',
    camera: 'CAMERA',
    install: 'INSTALL APP',
    apk: 'DOWNLOAD APK',
    installed: 'INSTALLED',
    autofire: 'AUTOFIRE',
    move: 'move',
    shoot: 'shoot',
    lmb: 'LMB',
    pause: 'pause',
    resume: 'RESUME',
    quit: 'MAIN MENU',
    paused: 'PAUSED',
    retry: 'PLAY AGAIN',
    gameOver: 'GAME OVER',
    levelUp: 'LEVEL UP',
    chooseUpgrade: 'CHOOSE AN UPGRADE',
    upgradeHint: 'You can also press 1 / 2 / 3',
    loading: 'LOADING',
    mobileHint: 'On phone: joystick left; fire, dash & ultimate right',
    ultimate: 'OVERDRIVE',
    ultimateReady: 'ULTIMATE READY',
    weapon: 'WEAPON',
    perks: 'PERMANENT UPGRADES',
    perksTitle: 'PERMANENT UPGRADES',
    perksHint: 'Cores are earned every run and kept forever',
    cores: 'CORES',
    back: 'BACK',
    maxed: 'MAXED',
    coresEarned: '+{n} CORES',
    weaponLocked: 'ARSENAL PERK REQUIRED',
    phase: 'PHASE {n}',
    waveAnnounce: 'WAVE {n}',
    waveCleared: 'WAVE CLEAR',
    bossIncoming: 'BOSS INCOMING',
    kills: 'KILLS',
    time: 'TIME',
    accuracy: 'ACCURACY',
    maxWave: 'WAVE',
    newBest: 'NEW RECORD!',
    paused_by_user: 'PAUSED',
  },
  uz: {
    tagline: 'Neon arenada omon qol',
    play: "O'YNASH",
    mode: 'REJIM',
    modeSurvival: 'OMON QOLISH',
    modeSurvivalDesc: "Cheksiz to'lqinlar",
    modeRush: 'TEZKOR',
    modeRushDesc: "90 soniya, to'xtovsiz",
    modeGauntlet: 'SINOQ',
    modeGauntletDesc: '3 ta boss ketma-ket',
    best: 'REKORD',
    wave: "TO'LQIN",
    score: 'BALL',
    dash: 'DASH',
    sound: 'OVOZ',
    quality: 'SIFAT',
    graphics: 'GRAFIKA',
    camera: 'KAMERA',
    install: "TELEFONGA O'RNATISH",
    apk: 'APK YUKLAB OLISH',
    installed: "O'RNATILDI",
    autofire: 'AUTO-OTISH',
    move: 'harakat',
    shoot: 'otish',
    lmb: 'CHAP',
    pause: 'pauza',
    resume: 'DAVOM ETISH',
    quit: 'MENYUGA',
    paused: 'PAUZA',
    retry: "QAYTA O'YNASH",
    gameOver: "O'YIN TUGADI",
    levelUp: 'DARAJA OSHDI',
    chooseUpgrade: 'YAXSHILANISHNI TANLA',
    upgradeHint: '1 / 2 / 3 tugmalari bilan ham tanlang',
    loading: 'YUKLANMOQDA',
    mobileHint: "Telefonda: chapda joystick, o'ngda otish, dash va ultimate",
    ultimate: 'OVERDRIVE',
    ultimateReady: 'ULTIMATE TAYYOR',
    weapon: 'QUROL',
    perks: "DOIMIY YAXSHILANISHLAR",
    perksTitle: 'DOIMIY YAXSHILANISHLAR',
    perksHint: "Cores har o'yindan keyin yig'iladi va saqlanib qoladi",
    cores: 'CORES',
    back: 'ORQAGA',
    maxed: 'MAKSIMAL',
    coresEarned: '+{n} CORE',
    weaponLocked: 'ARSENAL PERKI KERAK',
    phase: 'FAZA {n}',
    waveAnnounce: "{n}-TO'LQIN",
    waveCleared: "TO'LQIN TOZALANDI",
    bossIncoming: 'BOSS KELMOQDA',
    kills: "O'LDIRILGAN",
    time: 'VAQT',
    accuracy: 'ANIQLIK',
    maxWave: "TO'LQIN",
    newBest: 'YANGI REKORD!',
    paused_by_user: 'PAUZA',
  },
};

let lang = 'uz';
export const getLang = () => lang;
export function setLang(l) {
  lang = STRINGS[l] ? l : 'en';
  applyLang();
}
export function t(key, vars) {
  const table = STRINGS[lang] || STRINGS.en;
  let s = table[key] ?? STRINGS.en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, v);
  return s;
}
export function applyLang() {
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.dataset.i18n;
    const val = t(key);
    if (val) el.textContent = val;
  });
  document.documentElement.lang = lang;
}

/* -------------------------------------------------------------------- */
/* Input                                                                 */
/* -------------------------------------------------------------------- */
export class Input {
  constructor(domElement) {
    this.keys = new Set();
    this.pressed = new Set(); // edge-triggered keys, cleared each frame
    this.mouse = { x: 0, y: 0, ndcX: 0, ndcY: 0, down: false, pressed: false };
    this.touchMove = { x: 0, y: 0, active: false };
    this.touchFire = false;
    this.touchDash = false;
    this.touchAim = false; // enabled once a touch is detected
    this.ultimatePressed = false;
    this.ultimateChargePressed = false;
    this._weaponCycle = 0;
    this._weaponSelect = -1;

    this._bind(domElement);
  }

  _bind(el) {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      this.pressed.add(e.code);
      this.onKey?.(e);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouse.down = false;
    });

    el.addEventListener('pointermove', (e) => {
      this.mouse.x = e.clientX;
      this.mouse.y = e.clientY;
      this.mouse.ndcX = (e.clientX / window.innerWidth) * 2 - 1;
      this.mouse.ndcY = -(e.clientY / window.innerHeight) * 2 + 1;
    });
    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') this.touchAim = true;
      if (e.pointerType === 'mouse') {
        this.touchAim = false;
        this.mouse.down = true;
        this.mouse.pressed = true;
        if (e.button === 0) this.mouse.x = e.clientX;
      }
    });
    window.addEventListener('pointerup', (e) => {
      if (e.pointerType === 'mouse' && e.button === 0) this.mouse.down = false;
    });
    el.addEventListener('contextmenu', (e) => e.preventDefault());

    el.addEventListener(
      'wheel',
      (e) => {
        // scrolling swaps weapons — the standard shooter muscle memory
        this._weaponCycle = Math.sign(e.deltaY);
      },
      { passive: true },
    );
  }

  /** Was a key just pressed this frame? (consumed flag avoids repeats) */
  consumePressed() {
    const p = this.mouse.pressed;
    this.mouse.pressed = false;
    return p;
  }

  /** Wheel-driven weapon cycle: -1 / 0 / +1, consumed on read. */
  consumeWeaponCycle() {
    const d = this._weaponCycle;
    this._weaponCycle = 0;
    return d;
  }

  /** Edge-triggered key test (true once per physical press). */
  wasPressed(code) {
    if (this.pressed.has(code)) {
      this.pressed.delete(code);
      return true;
    }
    return false;
  }

  clearPressed() {
    this.pressed.clear();
  }

  axis() {
    let x = 0;
    let y = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) y -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) y += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    if (this.touchMove.active) {
      x = this.touchMove.x;
      y = this.touchMove.y;
    }
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    return { x, y, len: Math.min(1, len) };
  }
}

/* -------------------------------------------------------------------- */
/* Storage                                                               */
/* -------------------------------------------------------------------- */
const SAVE_KEY = 'neon-arena-save-v1';

export const Save = {
  data: { best: 0, bestWave: 0, totalKills: 0, sound: true, quality: 'high', autofire: false, lang: 'uz', plays: 0 },
  /** Storage can be blocked (private mode, sandboxed iframe). Degrade, don't crash. */
  _store() {
    try {
      const ls = typeof localStorage !== 'undefined' ? localStorage : null;
      if (ls) return ls;
    } catch {
      /* access itself can throw */
    }
    return null;
  },
  load() {
    try {
      const ls = this._store();
      const raw = ls?.getItem(SAVE_KEY);
      if (raw) Object.assign(this.data, JSON.parse(raw));
    } catch {
      this.storageAvailable = false;
    }
    return this.data;
  },
  save() {
    try {
      const ls = this._store();
      if (!ls) {
        this.storageAvailable = false;
        return false;
      }
      ls.setItem(SAVE_KEY, JSON.stringify(this.data));
      this.storageAvailable = true;
      return true;
    } catch {
      // log once so a broken save is visible instead of silently losing progress
      if (!this._warned) {
        this._warned = true;
        console.warn('[neon-arena] progress could not be saved (storage unavailable)');
      }
      this.storageAvailable = false;
      return false;
    }
  },
  set(key, value) {
    this.data[key] = value;
    this.save();
  },
};

/* -------------------------------------------------------------------- */
/* Misc                                                                  */
/* -------------------------------------------------------------------- */
export function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function shakeEl(el, mag = 6) {
  // Web Animations API is missing on very old browsers — degrade silently.
  if (!el || typeof el.animate !== 'function') return;
  el.animate(
    [
      { transform: 'translate(0,0)' },
      { transform: `translate(${rand(-mag, mag)}px, ${rand(-mag, mag)}px)` },
      { transform: `translate(${rand(-mag, mag)}px, ${rand(-mag, mag)}px)` },
      { transform: 'translate(0,0)' },
    ],
    { duration: 180, easing: 'ease-out' },
  );
}
