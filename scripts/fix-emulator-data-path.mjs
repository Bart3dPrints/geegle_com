#!/usr/bin/env node
// Repoint EmulatorJS wrappers at the maintained CDN.
//
// 847 wrappers used `cdn.jsdelivr.net/gh/genizy/emu@master/`, whose jsDelivr
// account now returns 403. The loader never ran, so those emulators could not
// boot or persist a battery save. EmulatorJS is pinned to a published release
// instead of a mutable branch so a future branch edit cannot break them again.
//
// Usage: node scripts/fix-emulator-data-path.mjs [--check]
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

const gamesDir = new URL('../public/games/', import.meta.url);
const DEAD = /https:\/\/cdn\.jsdelivr\.net\/gh\/genizy\/emu@[^/"']+\/+/g;
const LOCAL = /(EJS_pathtodata\s*=\s*"|src\s*=\s*")emulatorjs\/data\//g;
const LIVE = 'https://cdn.emulatorjs.org/4.2.3/data/';
const check = process.argv.includes('--check');
let files = 0;
let changed = 0;

for (const dirent of readdirSync(gamesDir, { withFileTypes: true })) {
  if (!dirent.isFile() || !dirent.name.toLowerCase().endsWith('.html')) continue;
  const path = new URL(dirent.name, gamesDir);
  const html = readFileSync(path, 'utf8');
  const next = html.replace(DEAD, LIVE).replace(LOCAL, `$1${LIVE}`);
  if (next === html) continue;
  files += 1;
  if (check) continue;
  writeFileSync(path, next);
  changed += 1;
}

console.log(JSON.stringify({ files, changed, live: LIVE, check }));
if (check && files) process.exitCode = 1;