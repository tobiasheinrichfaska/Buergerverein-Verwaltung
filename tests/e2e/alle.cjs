'use strict';
// Runs every scenario in tests/e2e one after the other (after `npm run build`, unless --ohne-build).
// Usage: NODE_PATH=$(npm root -g) node tests/e2e/alle.cjs [--ohne-build] [nummer ...]
// Against a test area: BV_URL=https://… [BV_USER=… BV_PASS=…] node tests/e2e/alle.cjs (no build, credentials only from the environment).
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { zusammenfassen } = require('./zusammenfassung.cjs');

const wurzel = path.resolve(__dirname, '../..');
const args = process.argv.slice(2);
const ohneBuild = args.includes('--ohne-build') || Boolean(process.env.BV_URL);
const nur = args.filter((a) => /^\d+$/.test(a));

if (!ohneBuild) {
  const b = spawnSync('npm', ['run', 'build'], {
    cwd: wurzel,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (b.status !== 0) {
    console.error('Build fehlgeschlagen.');
    process.exit(2);
  }
}
const env = { ...process.env };
if (!env.NODE_PATH) {
  const r = spawnSync('npm', ['root', '-g'], {
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  env.NODE_PATH = r.stdout.trim();
}
const skripte = fs
  .readdirSync(__dirname)
  .filter((f) => /^\d\d-.*\.cjs$/.test(f))
  .filter((f) => nur.length === 0 || nur.includes(String(Number(f.slice(0, 2)))))
  .sort();
const laeufe = [];
for (const s of skripte) {
  const r = spawnSync(process.execPath, [path.join(__dirname, s)], {
    cwd: wurzel,
    env,
    stdio: 'inherit',
  });
  laeufe.push([s, r.status]);
}
const z = zusammenfassen(laeufe);
console.log('\n=== Zusammenfassung');
for (const zeile of z.zeilen) console.log(zeile);
console.log(z.summe);
process.exit(z.exitCode);
