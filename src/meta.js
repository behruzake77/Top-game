import { Save } from './utils.js';

/**
 * Persistent meta-progression. Cores are earned every run and spent on
 * permanent upgrades that apply to every future attempt — the classic
 * roguelite "one more run" loop.
 */
export const PERK_TREE = [
  {
    id: 'vitality',
    icon: '❤',
    name: { uz: 'HAYOTIYLIK', en: 'VITALITY' },
    desc: { uz: '+12 boshlang\'ich HP', en: '+12 starting HP' },
    max: 8,
    cost: (lvl) => 60 + lvl * 45,
  },
  {
    id: 'power',
    icon: '⚔',
    name: { uz: 'KUCH', en: 'POWER' },
    desc: { uz: "+6% o'q zarari", en: '+6% bullet damage' },
    max: 8,
    cost: (lvl) => 70 + lvl * 50,
  },
  {
    id: 'agility',
    icon: '⚡',
    name: { uz: 'CHAQQONLIK', en: 'AGILITY' },
    desc: { uz: '+4% harakat tezligi', en: '+4% move speed' },
    max: 6,
    cost: (lvl) => 55 + lvl * 40,
  },
  {
    id: 'fortune',
    icon: '🍀',
    name: { uz: 'OMAD', en: 'FORTUNE' },
    desc: { uz: "+15% Core topish", en: '+15% core gain' },
    max: 6,
    cost: (lvl) => 80 + lvl * 60,
  },
  {
    id: 'arsenal',
    icon: '🔫',
    name: { uz: 'ARSENAL', en: 'ARSENAL' },
    desc: { uz: 'Barcha qurollar darhol ochiladi', en: 'All weapons unlocked from the start' },
    max: 1,
    cost: () => 260,
  },
  {
    id: 'charge',
    icon: '💠',
    name: { uz: 'ZARYAD', en: 'CHARGE COIL' },
    desc: { uz: "Ultimate 18% tezroq to'ladi", en: 'Ultimate charges 18% faster' },
    max: 5,
    cost: (lvl) => 90 + lvl * 70,
  },
];

export const Meta = {
  get data() {
    if (!Save.data.perks) Save.data.perks = {};
    return Save.data.perks;
  },

  level(id) {
    return this.data[id] ?? 0;
  },

  get cores() {
    return Save.data.cores ?? 0;
  },

  addCores(n) {
    Save.set('cores', Math.max(0, this.cores + Math.round(n)));
  },

  canBuy(perk) {
    const lvl = this.level(perk.id);
    return lvl < perk.max && this.cores >= perk.cost(lvl);
  },

  buy(perk) {
    if (!this.canBuy(perk)) return false;
    const lvl = this.level(perk.id);
    this.data[perk.id] = lvl + 1;
    Save.set('cores', this.cores - perk.cost(lvl));
    return true;
  },

  /** Bonus applied at the start of a run. */
  startingStats() {
    const v = this.level('vitality');
    const p = this.level('power');
    const a = this.level('agility');
    const f = this.level('fortune');
    return {
      maxHp: 100 + v * 12,
      damage: 12 * (1 + p * 0.06),
      speed: 9.2 * (1 + a * 0.04),
      coreMult: 1 + f * 0.15,
      allWeapons: this.level('arsenal') > 0,
    };
  },

  /** Energy multiplier for the ultimate. */
  chargeMult() {
    return 1 + this.level('charge') * 0.18;
  },

  coresForRun({ score, wave, kills }) {
    const base = score * 0.06 + wave * 9 + kills * 0.5;
    return Math.round(base * this.startingStats().coreMult);
  },
};
