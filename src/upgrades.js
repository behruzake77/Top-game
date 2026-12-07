/**
 * Upgrade catalogue. Every entry mutates player stats (or game rules)
 * and can be stacked — `max` limits how many times it may appear.
 */
export const UPGRADES = [
  {
    id: 'damage',
    icon: '🔥',
    name: { uz: 'KUCHAYTIRILGAN O\'Q', en: 'OVERCHARGED ROUNDS' },
    desc: { uz: "+30% o'q zarari", en: '+30% bullet damage' },
    max: 8,
    apply: (p) => {
      p.stats.damage *= 1.3;
    },
  },
  {
    id: 'firerate',
    icon: '⚡',
    name: { uz: 'TEZ OTISH', en: 'RAPID FIRE' },
    desc: { uz: "+25% otish tezligi", en: '+25% fire rate' },
    max: 8,
    apply: (p) => {
      p.stats.fireRate *= 1.25;
    },
  },
  {
    id: 'multishot',
    icon: '🔱',
    name: { uz: "KO'P O'Q", en: 'SPREAD SHOT' },
    desc: { uz: "+1 o'q har otishda", en: '+1 bullet per shot' },
    max: 4,
    rare: true,
    apply: (p) => {
      p.stats.multishot += 1;
    },
  },
  {
    id: 'speed',
    icon: '👟',
    name: { uz: 'TEZ OYOQ', en: 'SWIFT BOOTS' },
    desc: { uz: '+12% harakat tezligi', en: '+12% move speed' },
    max: 6,
    apply: (p) => {
      p.stats.speed *= 1.12;
    },
  },
  {
    id: 'hp',
    icon: '❤️',
    name: { uz: 'ZIRH QATLAMI', en: 'ARMOUR PLATING' },
    desc: { uz: '+25 maksimal HP (va shifo)', en: '+25 max HP (and heal)' },
    max: 8,
    apply: (p) => {
      p.stats.maxHp += 25;
      p.heal(25);
    },
  },
  {
    id: 'regen',
    icon: '✚',
    name: { uz: 'NANO TIKLANISH', en: 'NANO REPAIR' },
    desc: { uz: "+0.8 HP/s tiklanadi", en: 'Regenerate 0.8 HP/s' },
    max: 5,
    apply: (p) => {
      p.stats.regen += 0.8;
    },
  },
  {
    id: 'pierce',
    icon: '➤',
    name: { uz: 'TESUVCHI O\'Q', en: 'PIERCING ROUNDS' },
    desc: { uz: "+1 dushmandan o'tib ketadi", en: '+1 enemy pierced' },
    max: 3,
    rare: true,
    apply: (p) => {
      p.stats.pierce += 1;
    },
  },
  {
    id: 'crit',
    icon: '🎯',
    name: { uz: 'KRITIK NISHON', en: 'CRITICAL AIM' },
    desc: { uz: '+12% kritik ehtimoli', en: '+12% crit chance' },
    max: 6,
    apply: (p) => {
      p.stats.critChance = Math.min(0.9, p.stats.critChance + 0.12);
    },
  },
  {
    id: 'lifesteal',
    icon: '🩸',
    name: { uz: 'QON SO\'RISH', en: 'VAMPIRIC EDGE' },
    desc: { uz: "Zararning 4% i HP bo'lib qaytadi", en: 'Heal 4% of damage dealt' },
    max: 4,
    rare: true,
    apply: (p) => {
      p.stats.lifeSteal += 0.04;
    },
  },
  {
    id: 'magnet',
    icon: '🧲',
    name: { uz: 'MAGNIT', en: 'MAGNET FIELD' },
    desc: { uz: '+1.6 yig\'ish radiusi', en: '+1.6 pickup radius' },
    max: 4,
    apply: (p) => {
      p.stats.magnet += 1.6;
    },
  },
  {
    id: 'explosive',
    icon: '💥',
    name: { uz: 'PORTLOVCHI O\'Q', en: 'EXPLOSIVE ROUNDS' },
    desc: { uz: "O'qlar hududga zarar beradi", en: 'Bullets splash damage' },
    max: 3,
    rare: true,
    apply: (p) => {
      p.stats.explosiveness += 0.45;
    },
  },
  {
    id: 'knockback',
    icon: '💨',
    name: { uz: 'ZARBA', en: 'IMPACT FORCE' },
    desc: { uz: '+45% itarish kuchi', en: '+45% knockback' },
    max: 4,
    apply: (p) => {
      p.stats.knockback *= 1.45;
    },
  },
  {
    id: 'bulletspeed',
    icon: '🚀',
    name: { uz: 'TEZ O\'Q', en: 'HYPER VELOCITY' },
    desc: { uz: '+20% o\'q tezligi va o\'lchami', en: '+20% bullet speed & size' },
    max: 5,
    apply: (p) => {
      p.stats.bulletSpeed *= 1.2;
      p.stats.bulletSize = Math.min(0.42, p.stats.bulletSize * 1.1);
    },
  },
  {
    id: 'dash',
    icon: '🌀',
    name: { uz: 'FANTOM DASH', en: 'PHANTOM DASH' },
    desc: { uz: 'Dash tezroq tiklanadi', en: 'Dash recharges faster' },
    max: 4,
    rare: true,
    apply: (p) => {
      p.stats.dashCooldownMult = (p.stats.dashCooldownMult ?? 1) * 0.78;
    },
  },
  {
    id: 'heal',
    icon: '💉',
    name: { uz: 'TO\'LIQ SHIFO', en: 'FULL REPAIR' },
    desc: { uz: "Barcha HP tiklanadi", en: 'Restore all HP' },
    max: 99,
    apply: (p) => {
      p.hp = p.stats.maxHp;
    },
  },
];

/** Pick n distinct upgrade choices, weighted towards unpicked ones. */
export function rollUpgrades(n, takenCounts, player) {
  const pool = UPGRADES.filter((u) => (takenCounts[u.id] ?? 0) < u.max);
  const choices = [];
  const used = new Set();

  while (choices.length < n && used.size < pool.length) {
    // weight rare upgrades lower, and already-taken upgrades slightly lower
    const weights = pool.map((u) => {
      if (used.has(u.id)) return 0;
      const taken = takenCounts[u.id] ?? 0;
      let w = 10 + (1 - taken / u.max) * 8;
      if (u.rare) w *= 0.55;
      // don't offer full heal if already healthy
      if (u.id === 'heal' && player.hp / player.stats.maxHp > 0.7) w *= 0.15;
      return w;
    });
    const total = weights.reduce((a, b) => a + b, 0);
    let r = Math.random() * total;
    let idx = 0;
    for (let i = 0; i < pool.length; i++) {
      r -= weights[i];
      if (r <= 0) {
        idx = i;
        break;
      }
    }
    used.add(pool[idx].id);
    choices.push(pool[idx]);
  }
  return choices;
}
