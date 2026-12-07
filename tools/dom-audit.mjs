/**
 * Static audit: every id / i18n key referenced by the code must exist in index.html.
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const files = fs.readdirSync(path.join(root, 'src')).filter((f) => f.endsWith('.js'));

const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
const usedIds = new Map();
for (const f of files) {
  const src = fs.readFileSync(path.join(root, 'src', f), 'utf8');
  for (const m of src.matchAll(/getElementById\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    if (!usedIds.has(m[1])) usedIds.set(m[1], f);
  }
}

const problems = [];
for (const [id, file] of usedIds) {
  if (!htmlIds.has(id)) problems.push(`MISSING ELEMENT  #${id}  (used in ${file})`);
}

// data-i18n keys
const utils = fs.readFileSync(path.join(root, 'src', 'utils.js'), 'utf8');
const i18nKeys = [...html.matchAll(/data-i18n="([^"]+)"/g)].map((m) => m[1]);
const uzBlock = utils.slice(utils.indexOf('uz: {') + 5, utils.indexOf('},', utils.indexOf('uz: {')));
const enBlock = utils.slice(utils.indexOf('en: {') + 5, utils.indexOf('},', utils.indexOf('en: {')));
for (const key of new Set(i18nKeys)) {
  if (!new RegExp(`\\b${key}\\s*:`).test(uzBlock)) problems.push(`MISSING UZ STRING  ${key}`);
  if (!new RegExp(`\\b${key}\\s*:`).test(enBlock)) problems.push(`MISSING EN STRING  ${key}`);
}

// t('key') calls in code must exist too
for (const f of files) {
  const src = fs.readFileSync(path.join(root, 'src', f), 'utf8');
  for (const m of src.matchAll(/\bt\(\s*['"]([a-zA-Z_]+)['"]/g)) {
    const key = m[1];
    if (!new RegExp(`\\b${key}\\s*:`).test(uzBlock)) problems.push(`t('${key}') not in UZ table (${f})`);
    if (!new RegExp(`\\b${key}\\s*:`).test(enBlock)) problems.push(`t('${key}') not in EN table (${f})`);
  }
}

console.log(`checked ${usedIds.size} element ids, ${new Set(i18nKeys).size} i18n keys across ${files.length} modules`);
if (problems.length) {
  console.log('\n' + problems.join('\n'));
  process.exit(1);
}
console.log('PASS  DOM contract intact');
