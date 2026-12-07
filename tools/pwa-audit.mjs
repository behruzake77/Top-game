/**
 * PWA / mobile packaging audit.
 * Verifies the manifest, icons, service worker, viewport and mobile-only
 * requirements (fullscreen, orientation, touch, vibration) that an installable
 * game needs. Runs without a browser.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const root = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(root, p));

const checks = [];
const check = (name, cond, extra = '') => {
  checks.push({ name, ok: !!cond });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`);
};

// ---------------------------------------------------------------- manifest
const mPath = 'public/manifest.webmanifest';
check('manifest exists', exists(mPath));
const manifest = JSON.parse(read(mPath));
check('manifest has name + short_name', !!manifest.name && !!manifest.short_name, manifest.name);
check('display is fullscreen', manifest.display === 'fullscreen', manifest.display);
check('theme + background colours set', !!manifest.theme_color && !!manifest.background_color);
check('start_url is root', manifest.start_url === '/', manifest.start_url);
check('manifest declares icons', (manifest.icons || []).length >= 3, String((manifest.icons || []).length));
check('has a maskable icon', (manifest.icons || []).some((i) => i.purpose === 'maskable'));

// icons must be real PNG files with the advertised dimensions
for (const icon of manifest.icons || []) {
  const p = path.join(root, 'public', icon.src.replace(/^\//, ''));
  if (!fs.existsSync(p)) {
    check(`icon exists: ${icon.src}`, false);
    continue;
  }
  const buf = fs.readFileSync(p);
  const isPng = buf[0] === 0x89 && buf.toString('ascii', 1, 4) === 'PNG';
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  const [ew, eh] = icon.sizes.split('x').map(Number);
  check(`icon valid: ${icon.src}`, isPng && w === ew && h === eh, `${w}x${h}`);
}

// ---------------------------------------------------------------- service worker
const sw = read('public/sw.js');
check('service worker exists', sw.length > 500);
check('sw precaches the shell', /SHELL/.test(sw) && /index\.html/.test(sw));
check('sw handles navigation offline', /mode === 'navigate'/.test(sw) && /caches\.match/.test(sw));
check('sw cleans old caches on activate', /caches\.delete/.test(sw));
check('sw skips non-GET', /method !== 'GET'/.test(sw));

// ---------------------------------------------------------------- html
const html = read('index.html');
check('manifest linked in html', /rel="manifest"/.test(html));
check('viewport prevents zoom/scroll', /user-scalable=no/.test(html) && /viewport-fit=cover/.test(html));
check('apple mobile web app meta', /apple-mobile-web-app-capable/.test(html));
check('apple touch icon', /apple-touch-icon/.test(html));
check('theme colour meta', /name="theme-color"/.test(html));
check('service worker registered', /serviceWorker/.test(read('src/main.js')));

// ---------------------------------------------------------------- touch / perf
const css = read('src/style.css');
check('touch-action none for the play surface', /touch-action:\s*none/.test(css));
check('safe-area insets respected', /env\(safe-area-inset/.test(css));
check('landscape phone layout exists', /orientation:\s*landscape/.test(css));
check('haptics wired', /navigator\.vibrate/.test(read('src/ui.js')));

// ---------------------------------------------------------------- capacitor
check('capacitor config exists', exists('capacitor.config.json'));
const cap = JSON.parse(read('capacitor.config.json'));
check('app id is reverse-domain', /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/.test(cap.appId), cap.appId);
check('webDir matches the vite output', cap.webDir === 'dist', cap.webDir);
check('android manifest exists', exists('android/app/src/main/AndroidManifest.xml'));
const am = read('android/app/src/main/AndroidManifest.xml');
check('manifest requires WebGL2', /glEsVersion="0x00030000"/.test(am));
check('manifest enables hardware acceleration', /hardwareAccelerated="true"/.test(am));
check('manifest handles rotation without restart', /configChanges=/.test(am) && /orientation/.test(am));
check('VIBRATE permission for haptics', /android\.permission\.VIBRATE/.test(am));
check('app name string set', /NEON ARENA/.test(read('android/app/src/main/res/values/strings.xml')));

// ---------------------------------------------------------------- release workflow
check('CI workflow for APK exists', exists('.github/workflows/android.yml'));
const ci = read('.github/workflows/android.yml');
check('CI builds with gradle', /assembleRelease|assembleDebug/.test(ci));
check('CI uploads an artifact/release', /upload-artifact|softprops\/action-gh-release/.test(ci));

const failed = checks.filter((c) => !c.ok).length;
console.log(`\n${checks.length - failed}/${checks.length} checks passed`);
process.exit(failed ? 1 : 0);
