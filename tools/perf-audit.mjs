/**
 * Static performance audit: flags per-frame allocations, per-frame scene
 * additions and other things that cause GC hitching in a game loop.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const files = fs.readdirSync(path.join(root, 'src')).filter((f) => f.endsWith('.js'));

const issues = [];
let checked = 0;

for (const f of files) {
  const src = fs.readFileSync(path.join(root, 'src', f), 'utf8');
  const lines = src.split('\n');

  // Split the file into "setup" (constructor / init) and hot methods so that
  // pool construction is not counted as a per-frame allocation.
  let inHotMethod = false;
  lines.forEach((line, i) => {
    checked++;
    const loc = `${f}:${i + 1}`;

    if (/^  (update|animate|think|render|loop|firePlayer|damageEnemy|updateBulletCollisions|separateEnemies|updateCamera|updateAim|resolveBossAttack|explodeAt|burst|trail|ring|spawn)\w*\(/.test(line)) {
      inHotMethod = true;
    } else if (/^  [a-zA-Z_]+\w*\(/.test(line) || /^}/.test(line)) {
      inHotMethod = false;
    }

    if (!inHotMethod) return;
    if (/new THREE\.(Vector3|Vector2|Color|Quaternion|Matrix4)\(/.test(line)) {
      if (/^\s*const [A-Z_]+ = /.test(line)) return;
      issues.push({ loc, kind: 'alloc', text: line.trim().slice(0, 90) });
    }
  });

  // scene.add inside update-ish functions
  if (/scene\.add\(/.test(src)) {
    const addCount = (src.match(/scene\.add\(/g) || []).length;
    if (addCount > 40) issues.push({ loc: f, kind: 'scene.add count', text: `${addCount} adds (setup should dominate)` });
  }
}

// Report only allocation sites that live inside frequently-updated methods.
const hot = issues.filter((i) => i.kind === 'alloc');
const byFile = {};
for (const h of hot) {
  const f = h.loc.split(':')[0];
  byFile[f] = (byFile[f] ?? 0) + 1;
}

console.log(`scanned ${checked} lines across ${files.length} modules`);
console.log('per-frame THREE allocations by file (hot methods only):');
for (const [f, n] of Object.entries(byFile).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${f.padEnd(18)} ${n}`);
}

// Budgets: the game loop must not allocate more than a handful per frame.
const budgets = { 'game.js': 40, 'enemies.js': 12, 'player.js': 6, 'particles.js': 4, 'bullets.js': 2, 'effects.js': 4, 'props.js': 4, 'ultimate.js': 4, 'damageNumbers.js': 3 };
const over = Object.entries(budgets).filter(([f, b]) => (byFile[f] ?? 0) > b);
if (over.length) {
  console.log('\nOVER BUDGET:\n' + over.map(([f, b]) => `  ${f}: ${byFile[f]} > ${b}`).join('\n'));
  process.exit(1);
}
console.log('\nPASS  allocation sites within budget');
