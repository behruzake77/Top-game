# NEON ARENA v4

Brauzerda ishlaydigan **3D arena omon-qolish o'yini** — Three.js, protsedural grafika, real bloom post-processing va WebAudio sintezi. **Hech qanday tashqi asset fayli yo'q**: har bir model, zarracha, ovoz va shrift kod ichida generatsiya qilinadi.

![engine](https://img.shields.io/badge/engine-Three.js%20r169-00f0ff?style=flat-square)
![build](https://img.shields.io/badge/build-Vite%205-8a5cff?style=flat-square)
![tests](https://img.shields.io/badge/tests-255%20passing-b6ff3c?style=flat-square)
![android](https://img.shields.io/badge/Android-APK%20tayyor-3ddc84?style=flat-square)
![pwa](https://img.shields.io/badge/PWA-oflayn-8a5cff?style=flat-square)

```bash
npm install
npm run dev            # http://localhost:5173
npm test               # 255 tekshiruv
npm run test:balance   # qiyinlik egri chizig'i simulyatsiyasi
npm run build

npm run android:apk    # APK (Java 17 + Android SDK kerak)
```

---

## v4 — telefon, yaqin kamera va qotishlarni yo'q qilish

### 🎮 Uchta o'yin rejimi

Menyuda uchta karta — tanlov `localStorage`da saqlanadi:

| Rejim | Qoida | Hisob |
|---|---|---|
| **OMON QOLISH** | Cheksiz to'lqinlar — o'lasizmi, to'xtaydi | ×1.0 |
| **TEZKOR** | Qattiq **90 soniya**, o'lim ham, vaqt ham tugatadi | ×1.5 + 225 bonus |
| **SINOQ** | **3 ta boss** ketma-ket, orasida faqat 3 ta eskort | ×2 + 300 bonus |

- `TEZKOR`da tepada **taymer** bor: 15 soniya qolganda qizil pulsatsiya;
- `SINOQ`da tepada **BOSS 1/3** hisoblagichi, har boss o'lgach janob **+18 HP** oladi
  va keyingi boss oldiga health pickup qo'yiladi — marafon, ambush emas;
- `GAME_MODES` (`src/game.js`) — bitta jadval, `updateMode()` esa rejim qoidalarini bajaradi;
- `completeRun()` — g'alaba bilan tugash (o'lim emas): alohida natija ekrani, `MODE ✓`.

### 📱 Telefonga o'rnatish (uch xil yo'l)

| Yo'l | Nima qiladi | Qanday |
|---|---|---|
| **PWA** | Telefon brauzerida darhol, oflayn | Saytni oching → `TELEFONGA O'RNATISH` |
| **APK** | Haqiqiy Android ilova | `android.yml` workflow yoki `npm run android:apk` |
| **Brauzer** | Hech narsa o'rnatmasdan | Preview havolasi |

**PWA** (`public/manifest.webmanifest`, `public/sw.js`): fullscreen, oflayn kesh, 3 o'lchamdagi PNG ikona, `apple-touch-icon`, xavfsiz hudud (notch) hisobga olingan.
**APK**: Capacitor 6 (`capacitor.config.json`, `appId uz.neonarena.game`, `webDir dist`) + to'liq `android/` loyihasi:

- `MainActivity.java` — **immersive sticky fullscreen**, ekran o'chmaydi (`FLAG_KEEP_SCREEN_ON`), notch ortidan chizish, DOM storage yoqilgan;
- `AndroidManifest.xml` — WebGL2 talab qilinadi (Play Store mos kelmaydigan qurilmalarni filtrlaydi), `VIBRATE`, `hardwareAccelerated`, rotatsiyada qayta ishga tushmaydi;
- ikonkalar 5 zichlikda (`mdpi`→`xxxhdpi`) generatsiya qilingan;
- `minSdk 26` — WebGL2 barqaror ishlaydigan eng past versiya.

> **Halol eslatma:** bu sandboxda **JDK ham, Android SDK ham yo'q** — shuning uchun APK bu yerda kompilyatsiya qilinmadi. `.github/workflows/android.yml` GitHub'da har push'da APK yig'adi va release'ga ilova qiladi. Batafsil: [`docs/ANDROID.md`](docs/ANDROID.md).

### 🎥 Yaqin kamera — personaj yirik planda

Uchta rig, `CAMERA_RIGS` (`src/game.js`):

| Rejim | Masofa | Balandlik | FOV | Foydalanish |
|---|---|---|---|---|
| `CLOSE` *(default)* | 7.6 | 5.6 | 62° | personaj ekran balandligining ~30% ini egallaydi |
| `MID` | 10.5 | 8.4 | 58° | muvozanat |
| `FAR` | 13.5 | 12.5 | 56° | taktik ko'rinish |

Professional kamera detallari:

- **yelka ofseti** (0.85 birlik) — personaj nishonni *hech qachon* to'smaydi;
- tezlikka qarab **orqaga tortilish** va **FOV kengayishi** (harakat tezligi hissi);
- yugurishda **head bob**, strafe'da **Gollandiya burchagi** (Dutch roll);
- zarba asosidagi **trauma shake** (uch sinus yig'indisi, chiziqli emas);
- nishon tomon **aim lead**;
- portret rejimda **+10° FOV** avtomatik.

### 🎯 Otish assisti (mobil uchun hal qiluvchi)

- `bestTarget()` — masofa, oldida turishi va xavfliligi bo'yicha **ball** beradi (shunchaki eng yaqin emas);
- **lead** — harakatlanayotgan dushman yo'liga o'q uzadi;
- **aim magnet** — nishonga 6° ichida o'q o'tsa, mushak xotirasi kabi yumshoq tortadi;
- avto-nishon faqat tegish rejimida, sichqonchada o'chirilgan.

### 🍳 "Qotishlar" — ildizidan tuzatildi

`tools/state-soak.mjs` — **4 daqiqalik uzluksiz soaki**, har kadrda holat mashinasi tekshiriladi. Topilgan va tuzatilgan haqiqiy qotishlar:

1. **`setInput()` chaqirilmasa o'yin butunlay qotardi** — `update()` `if (!input) return;` bilan indamay chiqib ketardi. Endi `NULL_INPUT` fallback: input yo'qligi = "harakat yo'q", qotish emas.
2. **`update(dt)` input qabul qilmasdi** — endi `update(dt, inputOverride)`, ya'ni test/embed uchun ham to'g'ri ishlaydi.
3. **`setInput()` metodi umuman yo'q edi** — qo'shildi.
4. **Qisman input obyekti crash qilardi** (`input.keys.has`, `input.mouse.ndcX`) — barcha o'qishlar himoyalangan (`?.`, fallback).
5. **Fon tab'idan qaytganda simulyatsiya 30 sekundga "sakrardi"** — `dt` endi `1/20` bilan cheklangan.
6. **To'da bitta nuqtaga yig'ilib qolardi** — endi har dushmanning o'z **qurshov sektori** (`surroundOffset`) va **halqa masofasi** (`ringDist`) bor; 8 ta grunt 5.4 radian bo'ylab taqsimlanadi.
7. **Dash bosishi yo'qolardi** — 0.18 s **input buferi**, cooldown tugashi bilan avtomatik otiladi.

### 🎮 Mobil boshqaruv sayqali

- **12% dead-zone** bilan yumshoq joystick (barmoq tekkanda siljish yo'q);
- **haptik javob** (`navigator.vibrate`): dash 18 ms, ultimate 25 ms / zaryad 100 ms;
- ultimate tugmasi faqat **tayyor bo'lganda** ishlaydi (ilgari bo'sh bosish zaryadni buzardi);
- landshaft telefonlar uchun alohida CSS (`max-height: 520px`) — kattaroq tugmalar, chetga yaqinroq;
- `touch-action: none` + `env(safe-area-inset-*)`.

### 🔧 Ish stoli sifatida

- `tools/pwa-audit.mjs` — 37 tekshiruv: manifest, ikona o'lchamlari (PNG sarlavhasidan o'qiladi), SW strategiyasi, Capacitor, Android manifest, CI workflow;
- `tools/jank-test.mjs` — 8 tekshiruv: cover'dan aylanib o'tish, to'da siqilishi, o'q tunnellanishi (50 ms kadrda), dash buferi, burchakka yopishib qolish, uzoq kadrlar;
- `tools/_jsdom-lite.mjs` — umumiy brauzer shimi (canvas 2D + DOM), barcha harness'lar uchun.

---

## v3 — grafika, harakat va aniqlik

### 🎬 Protsedural teksturalar (`textures.js`)
Hech qanday rasm fayli yo'q, lekin **haqiqiy** sirtlar bor:
- **Pol**: texnik beton — panel choklari, perchinlar, tirnalishlar, dog'li roughness va zanjir emissiyasi.
- **Devor/to'siq**: cho'tkalangan metall + payvand choki.
- **Normal map** balandlik maydonidan avtomatik hisoblab chiqiladi (`heightToNormal`) — shuning uchun yorug'lik sirt bo'ylab haqiqiy o'ynaydi.
- Yorug'lik chiziqlari, pol yo'laklari, xavf disklari — hammasi joylashtirilgan.

### 🏃 Personaj: bo'g'inli skelet va animatsiya
Personaj endi 20+ tugundan iborat **rig**: son → tizza → oyoq, yelka → tirsak → panja, bo'yin → bosh.
- **Yugurish sikli** masofaga bog'liq (oyoq sirpanmaydi), qo'llar qarshi tebranadi.
- **Tezlanishga engashish**, burilishda yon tomonga qiyshayish (banking).
- **Dash** da cho'zilish, **tushish/zarba** da siqilish (squash).
- **O'lim**: orqaga yiqilish, bo'g'inlar bo'shashishi.
- Nafas olish, visor pulsatsiyasi, yaralanganda qizil emissiya.
- Muzzle flash + dinamik yorug'lik har o'qda.

### 🎥 Kamera — bu "his" ni beradi
- Tezlik bilan orqaga tortiladi va ko'tariladi (tezlik hissi).
- Har o'qda **FOV kengayadi**, dash da +6°.
- **Trauma-based shake** — tasodifiy emas, so'nuvchi sinuslar yig'indisi (tabiiy ko'rinadi).
- Yugurishda bosh tebranishi, nishonga qarab yumshoq lead.
- Har o'q uchun alohida silliqlash — vertikal kechikish og'irlik beradi.

### 🔥 Qurol qizishi (overheat)
Cheksiz bosib turish endi strategiya: har qurolning o'z **issiqlik profili** va **sovish tezligi** bor.
Railgun tez qiziydi, scatter sekin. Qizib ketganda qurol 1.6 s qulflanadi — HUD da ko'rsatiladi.
Bu bilan `hold fire` o'rniga **burst fire** o'ynashga majbur bo'lasiz.

### 🎯 Raqib guruhi taktikasi
Har dushmanga **rol** beriladi: `direct` yoki `flank`.
- Flankers yoy bo'ylab yaqinlashadi va yaqin masofada **yon tomonga tarqaladi** — to'da bitta chiziqqa aylanmaydi, sizni qurshovga oladi.
- Bu o'yinchini pozitsiya tanlashga majbur qiladi.

### 🔊 Audio yaxshilandi
- **3D masofa pasayishi** (`spatial(dist)`) — uzoqdagi o'limlar bo'g'iq eshitiladi.
- Og'ir qurollar uchun past "thump" + uzoq tail.
- Portlash: boom + vayrona crackle + past shovqin.

### ⚙️ Grafika presetlari
`CINEMATIC / BALANCED / PERFORMANCE` — bitta tugma, uchta sozlama to'plami (bloom, soya, pixel ratio, zarracha soni). Telefonda `PERFORMANCE` tanlang.

---

## Nima bor

### ⚔ 4 ta qurol — har biri boshqacha o'ynaydi
| Qurol | Xulqi | Raqamlar |
|---|---|---|
| **PULS RIFLE** | balanslangan avtomat | 12 zarar, 6.2/s, 46 tezlik |
| **SCATTERGUN** | 6 ta sochiluvchi o'q, kuchli itarish | 6.5×6, 2.1/s, yaqin masofa |
| **LANCE RAILGUN** | bir zumda, qatorni teshib o'tadi | 68 zarar, 0.95/s, +6 pierce |
| **ROCKET POD** | portlash bilan hududiy zarar | 30 zarar, 4.2m splash |

Qurol almashish: `1-4`, `Q`, sichqoncha g'ildiragi, telefonda `⇄`. Har qurol alohida 3D model bilan (`weapons.js`) — o'yinchining qo'lida ko'rinadi. Barcha qurollarni ochish uchun `ARSENAL` perki kerak.

### 💠 OVERDRIVE ULTIMATE
- Zarar yetkazish va o'ldirish bilan **zaryad to'ladi**.
- `F` ni **bosib turib** zaryadlash, qo'yib yuborishda 360° shockwave.
- **Qancha uzoq ushlasangiz, shuncha kuchli** (35% → 100% quvvat).
- 16 m radiusda dushmanlarga zarar, yaqin o'qlarni yo'q qiladi, bochkalarni zanjirli portlatadi.

### 👹 3 fazali boss jangi
**WARLORD** faqat HP yostig'i emas — har fazada yangi naqshlar:

| Faza | HP | Naqshlar |
|---|---|---|
| **1** | 100–65% | cannon volley (3×3 fan), lunge |
| **2** | 65–35% | + radial o'q halqasi, qo'shin chaqirish |
| **3** | 35–0% | + spiral barrage, yer zarbi (6.5m AoE), tezroq |

- Har hujum **oldindan ko'rsatiladi** (yerga chizilgan qizil/sariq halqa) — adolatli jang.
- Faza o'zgarishida sekin harakat (slow-mo), ekran chirog'i va halqa.
- Faza ko'rsatkichi boss barida, ranglar fazaga qarab o'zgaradi.

### 💥 Arena taktikaga aylanadi
- **Portlovchi bochkalar** har ~12 s da paydo bo'ladi.
- Otib portlatilsa 5.6 m radiusda 120 zarar — **zanjirli reaksiya** bilan qo'shnilarini ham portlatadi.
- O'yinchiga zarar ham yetkazadi: ularni o'zingizga yaqin portlatmang.

### 🌌 Haqiqiy post-processing (`postfx.js`)
- **UnrealBloomPass** — faqat neon/emissiv qismlar porlaydi (threshold 0.22).
- **Xromatik aberratsiya** markazdan uzoqlashgan sari kuchayadi.
- **Vinyetka + jonli film donasi** — tekis joylarda banding yo'q.
- **Zarar qizil chirog'i**, boss fazasida bloom portlashi.
- `SIFAT → LOW` da butun stack o'chadi (telefonlar uchun).

### 🔢 Zarar raqamlari
- `damageNumbers.js` — 5×7 **bitmap shrift** DataTexture sifatida, **bitta draw call**.
- Kritiklar kattaroq va sariq, boss zarari pushti, oddiy oq.

### ♾ Meta-progressiya (`meta.js`)
- Har o'yindan **Cores** yig'iladi (`score·0.06 + wave·9 + kills·0.5`).
- 6 ta doimiy perk: Hayotiylik, Kuch, Chaqqonlik, Omad, Arsenal, Zaryad.
- `localStorage` da saqlanadi, o'yinlar orasida qoladi.

### 🎯 Asosiy jang tizimi
- 6 dushman turi: GRUNT, RUNNER, SHOOTER (line-of-sight), TANK, LANCER, WARLORD.
- 18 xil doimiy yaxshilanish, "rare" kartalar, chegaralar, zanjirli level-up.
- Krit, piercing, splash, knockback, life-steal, qalqon, magnet.
- GPU zarrachalar (1 draw call), portlash halqalari, vayronalar — hammasi pooled.

### 🎨 Va h.k.
- O'zbek/ingliz tili, rekord, pauza, sifat sozlamasi, avto-otish.
- **Telefon**: joystick, otish/dash/ultimate/qurol tugmalari, avto-nishon.
- Protsedural audio: qurol tovushlari, portlash, level-up, ambiyent musiqa + limiter.

---

## Boshqaruv

| Amal | Klaviatura | Telefon |
|---|---|---|
| Harakat | `WASD` / strelkalar | joystick (chap) |
| Nishon | sichqoncha | avto-nishon (eng yaqin dushman) |
| Otish | chap tugma / `AUTO-OTISH` | katta qizil tugma |
| Dash | `SPACE` / `SHIFT` | `DASH` |
| **Qurol** | `1-4`, `Q`, g'ildirak | `⇄` |
| **Ultimate** | `F` (bosib tur → qo'yib yubor) | `F` (2 marta bosish) |
| Pauza | `ESC` / `P` | `❚❚` |
| Yaxshilanish | `1` `2` `3` | kartani bosish |
| Grafika | — | `GRAFIKA` tugmasi |
| **Kamera** | — | `KAMERA` tugmasi (CLOSE/MID/FAR) |

---

## Arxitektura

```
src/
├── main.js          boot + callback wiring
├── game.js          loop, to'lqinlar, jang, kamera (1400 satr)
├── player.js        model, harakat, dash, recoil
├── enemies.js       6 tur + AI holat mashinasi
├── boss.js          3 fazali WARLORD, naqshli hujumlar
├── weapons.js       4 qurol + stat resolver + 3D modellar
├── ultimate.js      zaryadlanuvchi shockwave
├── bullets.js       o'q havzasi + segment kolliziya
├── arena.js         arena, to'siqlar, yorug'lik, LOS, fon
├── textures.js      protsedural teksturalar + normal map generatori
├── props.js         portlovchi bochkalar (zanjirli)
├── particles.js     GPU zarrachalar (shader)
├── damageNumbers.js bitmap shrift + point sprites
├── effects.js       halqalar, flash, vayronalar
├── postfx.js        bloom + aberratsiya + vinyetka
├── pickups.js       health / overdrive / shield
├── upgrades.js      18 yaxshilanish + vaznli roll
├── meta.js          Cores + 6 doimiy perk
├── audio.js         protsedural WebAudio
├── ui.js            HUD, menyu, kartalar, perk daraxti, touch
├── utils.js         input, saqlash, i18n, matematika
└── style.css        neon UI (1380 satr)
```

**Dizayn qarorlari**
- **Early-exit state machine**: `menu → waveIntro → playing ⇄ upgrade → dead`. Har holatda aniq nima yangilanishi.
- **Pooling hamma joyda**: o'qlar, zarrachalar, halqalar, raqamlar qayta ishlatiladi.
- **Callback interfeysi**: `Game` DOM bilmaydi, `UI` fizika bilmaydi → jsdom'da test qilsa bo'ladi.
- **Stat resolver**: qurol raqamlari × o'yinchi yaxshilanishlari, ya'ni progressiya har qurolda ishlaydi.

---

## Testlar — 255 tekshiruv

```bash
npm test
```

| Fayl | Nima tekshiradi | Soni |
|---|---|---|
| `tools/dom-audit.mjs` | HTML↔JS shartnomasi, i18n kalitlari (62 id) | 1 |
| `tools/perf-audit.mjs` | Kadr ichidagi `new THREE.*` byudjeti | 1 |
| `tools/sim.mjs` | AI (flanking), kolliziya, upgrade matematikasi | 18 |
| `tools/ui-test.mjs` | To'liq integratsiya: menu→o'yin→level-up→pauza→boss→perk→o'lim→restart | 74 |
| `tools/scene-check.mjs` | Kamera rejimlari, ekrandagi o'lcham, NaN transformlar | 21 |
| `tools/systems-test.mjs` | Qurollar, ultimate, barrel zanjiri, boss fazalari, meta | 63 |
| `tools/jank-test.mjs` | Mexanika qotishlari: AI, tunnellanish, dash, kolliziya | 8 |
| `tools/state-soak.mjs` | 4 daqiqalik holat mashinasi soaki | 14 |
| `tools/pwa-audit.mjs` | Manifest, ikona, SW, Capacitor, Android, CI | 37 |
| `tools/modes-test.mjs` | Uch rejim: taymer, boss narvoni, qayta boshlash | 20 |
| `tools/balance.mjs` | 8 ta to'liq o'yin simulyatsiyasi (`npm run test:balance`) | — |

**Bu testlar topgan haqiqiy xatolar** (hammasi tuzatilgan):
1. Birinchi to'lqin boshlanmasligi (`waveIntro` dan chiqish yo'q edi).
2. O'yinchi dushmanlardan **cheksiz qochib ketishi** (tezlik balansi).
3. **Boss o'lgandan keyin sahnada qolib ketishi** (`update()` override tufayli o'lim taymeri ishlamagan).
4. `hp = 0` da `gameOver()` chaqirilmasligi (invuln tufayli `takeDamage` `false` qaytargan).
5. `hpFill.scale.x` o'rniga `style.width` ishlatilgani uchun mobil HUD buzilishi.
6. Ultimate yaqin o'qlarni **noto'g'ri pool** dan o'chirishi.
7. Bochkalar o'yinchining tepasida paydo bo'lishi.
8. Saqlash xatosi **indamay yutilishi** (endi ogohlantirish beradi).
9. O'limdan keyin `setTimeout` level-up ekranini qayta ochishi.
10. **Qobiliyat tanlangandan keyin mobil tugmalar yo'qolib qolishi** — `chooseUpgrade` UI'ga holat o'zgarishidan *oldin* xabar berardi. Endi regressiya testi bilan qo'riqlanadi.
11. **0 HP da "zombi" holati** — o'lim faqat `hurtPlayer` ichida tekshirilardi; barrel splash yoki to'g'ridan-to'g'ri zarar o'yinni tugatmasdi. Endi har kadrda markazlashgan tekshiruv.
12. Qalqon (shield) katta zararni yutib, o'limni "yashirishi" — testda aniqlangan, testlar endi bufflarni tozalaydi.

**v4'da topilgan va tuzatilgan qotishlar:**

13. **`setInput()` chaqirilmasa o'yin butunlay qotib qolardi** — `update()` `if (!input) return;` bilan indamay chiqib ketardi. Endi `NULL_INPUT` fallback.
14. **`setInput()` metodi umuman yo'q edi** — `main.js` uni chaqira olmasdi; qo'shildi.
15. **`update(dt)` input qabul qilmasdi** — endi `update(dt, inputOverride)`.
16. **Qisman input obyekti crash qilardi** — `input.keys.has`, `input.mouse.ndcX` himoyalangan.
17. **Fon tab'idan qaytganda simulyatsiya sakrardi** — `dt` `1/20` bilan cheklangan.
18. **Dash bosishi yo'qolardi** — 0.18 s input buferi.
19. **To'da bitta nuqtaga yig'ilardi** — qurshov sektori + halqa masofasi (5.4 radian tarqalish).
20. **O'q nishondan chetga chiqib ketardi** — `firePlayer()` endi nishon burchagiga buriladi (tegishda to'liq, sichqonchada ±26°).
21. **Auto-aim bossni chetlab o'tardi** — bossga 6× ustuvorlik; avval qo'shinlarni otib, boss yonidan o'tib ketardi.
22. **Boss jangda deyarli zarar yetkazmasdi** (2.2 s bo'shliq) va keyin **adolatsiz** bo'lib qoldi (35 birlikdan 17.7 zarar) — endi 1.8 s kadens, sekinroq o'qlar, 0.75 s charge wind-up va dash bilan **DODGED** oynasi.

---

## Ma'lum cheklovlar

- **Multiplayer yo'q** — server talab qiladi.
- **APK bu muhitda kompilyatsiya qilinmadi**: sandboxda JDK ham, Android SDK ham yo'q. Loyiha to'liq tayyor — GitHub Actions yoki o'z kompyuteringizda `npm run android:apk` bilan yig'iladi.
- **Skrinshot bera olmadim**: bu sandboxda headless brauzer yuklanmaydi (TLS bloklangan), shuning uchun vizual natija faqat preview'da ko'riladi. Mantiq esa 255 test bilan qoplagan.
- Past qurilmalarda `GRAFIKA → PERFORMANCE` tanlang (bloom va soyalar o'chadi).
- iPhone'da APK o'rnatib bo'lmaydi — PWA sifatida "Add to Home Screen" ishlatiladi.
- `SINOQ` rejimi qiyin: bot o'rtacha 18 s yashaydi (birinchi boss ~10 s da keladi). Bu ataylab shunday — bu rejim "marafon" uchun, yangi o'yinchi uchun emas.
- Global reyting jadvali yo'q — hozircha lokal rekord.

## Litsenziya

MIT
