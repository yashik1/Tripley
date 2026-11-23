#!/usr/bin/env node
/**
 * Renames the app: brand.json (name, slug, link scheme, Android package, iOS
 * bundle id, domain) and the name in the app's wording, docs and tests.
 *
 *   node scripts/rename.cjs --name Kawan --domain joinkawan.com --package com.joinkawan.app
 *   node scripts/rename.cjs ... --write      (without --write it only lists what would change)
 *
 * The Android package and iOS bundle id can't change once the app is in a
 * store, so pick them before the first upload. Left alone on purpose:
 * database migrations (they're applied once and never edited), storage keys
 * on people's devices ("tripley.cache…": renaming them would drop offline
 * data), and identifiers in code. See README, "Renaming the app".
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const BRAND = path.join(ROOT, 'brand.json');

/** Folders and files whose wording is renamed. */
const INCLUDE = ['src', 'tests/unit', 'tests/e2e', 'docs', 'public/manifest.json', 'public/index.html', 'README.md', 'supabase/functions', 'app.config.ts'];
const EXTENSIONS = new Set(['.ts', '.tsx', '.cjs', '.js', '.json', '.md', '.html']);

/** The old name as a whole word, capitalized ("Tripley", "Tripley’s"), never inside identifiers. */
function renameText(text, from, to) {
  const re = new RegExp(`(?<![A-Za-z0-9_$.@/-])${from}(?![A-Za-z0-9_$])`, 'g');
  let count = 0;
  const out = text.replace(re, () => {
    count += 1;
    return to;
  });
  return { text: out, count };
}

/** Checks the new identifiers; returns the problems (empty when all is well). */
function validate({ name, domain, pkg, scheme }) {
  const problems = [];
  if (!name || !/^[A-Z][A-Za-z0-9 ]{1,23}$/.test(name)) problems.push('--name: start with a capital letter, letters, digits and spaces, up to 24 characters.');
  if (!domain || !/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) problems.push('--domain: a domain like joinkawan.com (lowercase, no https://).');
  if (!pkg || !/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){1,}$/.test(pkg)) problems.push('--package: like com.joinkawan.app (lowercase parts separated by dots, each starting with a letter).');
  if (!scheme || !/^[a-z][a-z0-9+.-]{1,30}$/.test(scheme)) problems.push('--scheme: lowercase letters and digits, like kawan.');
  return problems;
}

function files(rel) {
  const abs = path.join(ROOT, rel);
  if (!fs.existsSync(abs)) return [];
  if (fs.statSync(abs).isFile()) return [abs];
  return fs.readdirSync(abs, { withFileTypes: true }).flatMap((d) => {
    if (d.name === 'node_modules' || d.name.startsWith('.')) return [];
    const child = path.join(rel, d.name);
    if (d.isDirectory()) return files(child);
    return EXTENSIONS.has(path.extname(d.name)) ? [path.join(ROOT, child)] : [];
  });
}

function args(argv) {
  const out = { write: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--write') out.write = true;
    else if (a.startsWith('--')) out[a.slice(2)] = argv[(i += 1)];
  }
  return out;
}

function main() {
  const a = args(process.argv.slice(2));
  const brand = JSON.parse(fs.readFileSync(BRAND, 'utf8'));
  const next = {
    ...brand,
    name: a.name,
    slug: (a.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
    scheme: a.scheme || (a.name || '').toLowerCase().replace(/[^a-z0-9]/g, ''),
    androidPackage: a.package,
    iosBundleId: a['ios-bundle'] || a.package,
    domain: a.domain,
  };
  const problems = validate({ name: next.name, domain: next.domain, pkg: next.androidPackage, scheme: next.scheme });
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exit(1);
  }
  const changes = [];
  for (const file of [...new Set(INCLUDE.flatMap(files))]) {
    const before = fs.readFileSync(file, 'utf8');
    const { text, count } = renameText(before, brand.name, next.name);
    if (count) changes.push({ file: path.relative(ROOT, file), count, text });
  }
  console.log(`${brand.name} → ${next.name}`);
  console.log(JSON.stringify({ from: brand, to: next }, null, 2));
  for (const c of changes) console.log(`  ${String(c.count).padStart(4)}  ${c.file}`);
  console.log(`${changes.reduce((n, c) => n + c.count, 0)} mentions in ${changes.length} files.`);
  if (!a.write) {
    console.log('Nothing written. Add --write to rename.');
    return;
  }
  for (const c of changes) fs.writeFileSync(path.join(ROOT, c.file), c.text);
  fs.writeFileSync(BRAND, `${JSON.stringify(next, null, 2)}\n`);
  console.log('Renamed. Next: npm test, check the diff, and follow README "Renaming the app".');
}

if (require.main === module) main();

module.exports = { renameText, validate };
