# APK yasash — qadam-baqadam

O'yin **Capacitor 6** ustida qurilgan: `dist/` papkasi Android WebView ichida ishlaydi.
Android loyihasi (`android/`) repo ichida to'liq tayyor.

## Variant A — GitHub Actions (eng oson, hech narsa o'rnatmasdan)

1. `main` yoki `arena/**` branch'ga push qiling.
2. GitHub → **Actions** → **Build Android APK**.
3. Ishlash tugagach, pastdagi **Artifacts → neon-arena-apk** dan `.apk` faylni yuklab oling
   (yoki **Releases** bo'limidan — `main` branch'da release avtomatik yaratiladi).
4. Telefonda `.apk` ni oching. Android "Noma'lum manbalardan o'rnatish"ga ruxsat so'raydi — ruxsat bering.

Ishlab chiqarish (imzolangan) APK uchun repo sozlamalariga 4 ta secret qo'shing:

| Secret | Nima |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | `keystore.jks` faylining base64'i |
| `ANDROID_KEYSTORE_PASSWORD` | keystore paroli |
| `ANDROID_KEY_ALIAS` | kalit nomi |
| `ANDROID_KEY_PASSWORD` | kalit paroli |

Keystore yasash:

```bash
keytool -genkey -v -keystore keystore.jks -keyalg RSA -keysize 2048 \
  -validity 10000 -alias neonarena
base64 -w0 keystore.jks    # natijani ANDROID_KEYSTORE_BASE64 ga qo'ying
```

## Variant B — o'z kompyuteringizda

Talablar: **JDK 17**, **Android SDK** (`ANDROID_HOME`), Node 20+.

```bash
npm install
npm run android:apk        # build → cap sync → gradlew assembleDebug
# natija: android/app/build/outputs/apk/debug/app-debug.apk
```

Android Studio bilan:

```bash
npm run build && npx cap sync android
npx cap open android       # Studio ochiladi → Run ▶
```

## Telefonga o'rnatish

```bash
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

yoki faylni telefonga ko'chirib, fayl menejeridan oching.

## Nima sozlangan

| Fayl | Nima uchun |
|---|---|
| `capacitor.config.json` | `appId uz.neonarena.game`, `webDir dist`, splash/status-bar ranglari |
| `android/app/src/main/AndroidManifest.xml` | WebGL2 talabi, `VIBRATE`, `hardwareAccelerated`, `largeHeap`, rotatsiyada restart yo'q |
| `android/app/src/main/java/uz/neonarena/game/MainActivity.java` | immersive fullscreen, ekran o'chmaydi, notch, DOM storage |
| `android/app/src/main/res/values/styles.xml` | qora splash — oq chaqnash yo'q |
| `android/app/src/main/res/mipmap-*/` | 5 zichlikda ikonkalar |
| `android/variables.gradle` | `minSdk 26` (WebGL2 uchun), `targetSdk 36` |

## Muammolar

- **Oq ekran** → `npm run build && npx cap sync android` qayta ishga tushiring; `dist/` bo'sh bo'lsa shunday bo'ladi.
- **Gradle JDK topmayapti** → Android Studio → Settings → Build → Gradle → *Gradle JDK = 17*.
- **`SDK location not found`** → `ANDROID_HOME` ni qo'ying yoki `android/local.properties` ga `sdk.dir=...` yozing.
- **O'yin sekin** → ilova ichida `GRAFIKA → PERFORMANCE`.

## iOS?

iOS uchun APK yo'q. `public/manifest.webmanifest` tufayli Saytni Safari'da ochib
**Share → Add to Home Screen** qilsa, xuddi ilova kabi fullscreen ishlaydi.
Kelajakda: `npx cap add ios` (macOS + Xcode kerak).
