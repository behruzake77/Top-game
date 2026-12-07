# NEON ARENA

Brauzerda ishlaydigan **3D arena omon-qolish o'yini** — Three.js, protsedural grafika, ovoz sintezi va hech qanday tashqi asset faylisiz. Hamma model, effekt va tovushlar kod ichida generatsiya qilinadi.

![NEON ARENA](https://img.shields.io/badge/engine-Three.js%20r169-00f0ff?style=flat-square)
![Vite](https://img.shields.io/badge/build-Vite%205-8a5cff?style=flat-square)
![Tests](https://img.shields.io/badge/tests-75%20passing-b6ff3c?style=flat-square)

---

## Tez start

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # ishlab chiqarish uchun dist/
npm test         # to'liq test to'plami (75 ta tekshiruv)
```

---

## Nima bor

### Jang tizimi
- **6 xil dushman**, har birining o'z AI xulqi:
  | Dushman | Xulqi | O'ziga xosligi |
  |---|---|---|
  | **GRUNT** | ta'qib | asosiy piyoda |
  | **RUNNER** | zarba (charge) | juda tez, to'lqin bilan harakatlanadi |
  | **TANK** | ta'qib | sekin, ko'p HP, katta zarar |
  | **SHOOTER** | masofa saqlash + yon harakat | o'q otadi, burchak ostida aylanadi |
  | **LANCER** | windup → sakrash | oldindan belgi beradi, keyin tashlanadi |
  | **WARLORD** | boss (har 5-to'lqin) | 3 o'qli volley, aylanuvchi halqalar, 2 qurol |
- **Line-of-sight**: dushmanlar devor ortidan o'q otmaydi (`Arena.lineBlocked`).
- Segment-vs-circle kolliziya — tez o'qlar ham sirt bo'ylab o'tib ketmaydi.
- Kritik zarbalar, piercing, portlovchi o'qlar, knockback, life-steal, qalqon, overdrive.

### O'yinchi
- Tezlanishga asoslangan harakat (silliq, inertia bilan), 1.45 s dash cooldown bilan.
- Avtomatik nishonga burilish, muzzle flash, qurol recoil, qadam tebranishi.
- **Lazer ko'rsatkich + yerdagi reticle** — o'q qayerga ketishini ko'rish mumkin.

### Progressiya
- **18 xil doimiy yaxshilanish**, har birida daraja chegarasi (`max`), "rare" kartalar.
- 3 tadan tasodifiy variant, vaznli tanlov (kam olinganlari ko'proq chiqadi, HP to'la bo'lsa "to'liq shifo" kamroq).
- XP egri: `26 × 1.32^(lvl-1)`.
- Darajalar zanjiri: bir vaqtda bir necha daraja oshsa, kartalar ketma-ket ochiladi.

### Qiyinlik egri chizig'i
- To'lqin byudjeti: `6 + wave·2.6 + wave^1.35`, HP `+13%/to'lqin`, dushman tezligi `+1.8%/to'lqin` (35% da to'xtaydi).
- Har 5-to'lqinda boss: `950 × 1.35^(wave/5 − 1)` HP.
- O'yinchini cheksiz qochib ketishdan to'sish uchun dushman tezligi va shooter masofasi sozlangan.

### Vizual
- Refleksli pol, neon to'r, shahar silueti (90 instanced minora), 1400 yulduz.
- 6 ta yorug'lik + soyalar (sifatga qarab o'chadi), ACES tonemapping, fog.
- GPU zarrachalar tizimi (bitta `Points` = bitta draw call), portlash halqalari, uchqunlar, vayronalar.
- `prefers` emas — **sifat sozlamasi**: HIGH / MEDIUM / LOW (pixel ratio, soya, zarracha soni).

### Audio
- To'liq **protsedural WebAudio**: otishma, hit, krit, o'lim, portlash, dash, pickup, level-up, boss.
- Dinamik kompressor (limiter) — zich jangda ham klip bo'lmaydi.
- Ambiyent musiqasi: minor arpeggio + bas pad, o'yin pauzasida avtomatik to'xtaydi.

### UX
- **O'zbek / ingliz tili** (localStorage'da saqlanadi).
- Rekord, eng yuqori to'lqin, umumiy kill, o'yinlar soni saqlanadi.
- Pauza (ESC/P, tab almashganda avto-pauza), statistika, qayta o'ynash.
- **Telefon**: virtual joystick, otish/dash tugmalari, avto-nishon (mobil uchun).
- Vibration-free, `safe-area-inset` hisobga olingan, portret rejimda FOV kengaytiriladi.

---

## Boshqaruv

| Amal | Klaviatura | Telefon |
|---|---|---|
| Harakat | `W A S D` / strelkalar | chap joystick |
| Nishon | sichqoncha | avtomatik (eng yaqin dushman) |
| Otish | chap tugma (yoki auto-fire) | o'ngdagi katta tugma |
| Dash | `SPACE` / `SHIFT` | `DASH` tugmasi |
| Pauza | `ESC` / `P` | ❚❚ tugmasi |
| Yaxshilanish tanlash | `1` `2` `3` | kartani bosish |

---

## Arxitektura

```
src/
├── main.js        # boot, callback'lar bilan bog'lash
├── game.js        # asosiy loop, to'lqinlar, jang, kamera, saqlash
├── player.js      # o'yinchi modeli, harakat, dash, otish
├── enemies.js     # 6 dushman turi + AI holat mashinasi
├── bullets.js     # o'q havzasi (pool) + segment kolliziya
├── arena.js       # arena, to'siqlar, yorug'lik, fon, LOS
├── particles.js   # GPU zarrachalar (shader)
├── effects.js     # halqalar, flash, vayronalar (pooled)
├── pickups.js     # health / overdrive / shield
├── upgrades.js    # yaxshilanishlar katalogi + vaznli roll
├── audio.js       # protsedural WebAudio sintetizatori
├── ui.js          # DOM: HUD, menyu, kartalar, touch
├── utils.js       # input, saqlash, i18n, matematika
└── style.css      # neon UI
```

Dizayn qarorlari:
- **Hech qanday tashqi asset yo'q** — yuklanish bir zumda, `dist` ~580 KB (gzip ~150 KB), hammasi Three.js.
- **Pooling** hamma joyda: o'qlar, zarrachalar, halqalar, dushmanlar qayta ishlatiladi — GC spike yo'q.
- **Callback interfeysi**: `Game` DOM haqida bilmaydi, `UI` fizika haqida bilmaydi → test qilish oson.
- **Deterministik testlar**: lcg seed bilan `Math.random` almashtiriladi.

---

## Testlar

```bash
npm test
```

| Fayl | Nima tekshiradi | Soni |
|---|---|---|
| `tools/dom-audit.mjs` | HTML ↔ JS shartnomasi: `getElementById`, `data-i18n`, `t()` kalitlari | 1 |
| `tools/sim.mjs` | AI, kolliziya, arena chegaralari, upgrade matematikasi (45 s simulyatsiya) | 17 |
| `tools/ui-test.mjs` | To'liq integratsiya (jsdom): menu → o'yin → level-up → pauza → boss → o'lim → restart | 41 |
| `tools/scene-check.mjs` | Kamera yo'nalishi, o'yinchi ekranda, NaN transformlar, model tugunlari | 17 |

Testlar brauzersiz ishlaydi: WebGL renderer `createRenderer` orqali almashtiriladi, shuning uchun CI'da ham ishlaydi.

---

## Ma'lum cheklovlar

- Multiplayer yo'q (server talab qiladi).
- Mobil brauzerda WebGL ishlashi qurilmaga bog'liq; past qurilmalarda **SIFAT → LOW** tanlang.
- Ovoz faqat foydalanuvchi bosishidan keyin yoqiladi (brauzer siyosati).
- Reyting jadvali lokal (localStorage), global emas.

## Litsenziya

MIT — o'zgartiring, tarqating, o'z nomingiz bilan chiqaring.
