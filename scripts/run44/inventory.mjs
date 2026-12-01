#!/usr/bin/env node
// Run 4.4 catalog inventory.
//
// Reads the real catalog rows (src/data/raw/*.txt plus path-exceptions.txt) and
// inspects the actual local game artifact to derive the platform with evidence.
// Writes docs/run44/inventory.json (deterministic, id-sorted) and prints a
// summary. Never rewrites catalog data.

import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { catalogRoot as root, localFilename, readCatalogRows } from '../catalog-data.mjs';

const GAMES_DIR = new URL('public/games/', root);
const OUT_DIR = new URL('docs/run44/', root);
const OUT_FILE = new URL('inventory.json', OUT_DIR);

const ALLOWED_EXTERNAL = /^https:\/\//;

/** Files that are documentation, not launchable entries. */
function isGameFile(name) {
  return /\.html?$/i.test(name);
}

function decodeEntities(html) {
  return html
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/** Emulator core names used by the shipped wrapper configs (EmulatorJS and
 * `window.gameconfig`). Exact matches only: loose scanning produces false
 * positives from unrelated words such as "RGBA" containing "gba". */
const CORE_PLATFORMS = {
  nds: 'nds',
  desmume: 'nds',
  desmume2015: 'nds',
  melonds: 'nds',
  gba: 'gba',
  mgba: 'gba',
  gbajs: 'gba',
  gb: 'gb',
  gbc: 'gbc',
  gambatte: 'gb',
  snes: 'snes',
  snes9x: 'snes',
  nes: 'nes',
  nestopia: 'nes',
  n64: 'n64',
  parallel_n64: 'n64',
  mupen64plus: 'n64',
  psx: 'psx',
  playstation: 'psx',
  sega: 'genesis',
  genesis: 'genesis',
  megadrive: 'genesis',
  segamd: 'genesis',
  segagg: 'gamegear',
  segams: 'mastersystem',
  segasaturn: 'saturn',
  arcade: 'arcade',
  fbneo: 'arcade',
  mame: 'arcade',
  atari2600: 'atari2600',
  jaguar: 'jaguar',
  ngp: 'ngp',
  mednafen_wswan: 'wonderswan',
  lynx: 'lynx',
  coleco: 'coleco',
};

/**
 * Derive the platform from the shipped artifact itself. Only markers that are
 * present in the file we would actually serve are accepted; a title or an
 * artwork file is never used as evidence.
 */
export function detectPlatform(html) {
  if (html == null) return { platform: 'external', evidence: 'launch path is an external URL' };
  const source = decodeEntities(html);
  if (/RufflePlayer|ruffle\.js|ruffle\.min\.js|new\s+Ruffle/i.test(source)) {
    return { platform: 'flash', evidence: 'artifact loads Ruffle (Flash emulation)' };
  }
  if (/unityInstance|UnityLoader|\.unityweb|createUnityInstance/i.test(source)) {
    return { platform: 'unity', evidence: 'artifact loads a Unity WebGL build' };
  }
  const config = source.match(/window\.gameconfig\s*=\s*\{([\s\S]*?)\}/);
  if (config) {
    const core = config[1].match(/core\s*:\s*['"]([^'"]+)['"]/)?.[1]?.toLowerCase();
    if (core && CORE_PLATFORMS[core]) {
      return {
        platform: CORE_PLATFORMS[core],
        evidence: `artifact gameconfig declares core "${core}"`,
      };
    }
    return { platform: 'unknown', evidence: 'artifact gameconfig declares an unrecognised core' };
  }
  const ejsCore = source
    .match(/EJS_core\s*=\s*['"]([^'"]+)['"]/)?.[1]
    ?.toLowerCase();
  if (ejsCore) {
    const platform = CORE_PLATFORMS[ejsCore];
    return platform
      ? { platform, evidence: `artifact declares EmulatorJS core "${ejsCore}"` }
      : { platform: 'unknown', evidence: `artifact uses unrecognised EmulatorJS core "${ejsCore}"` };
  }
  if (/player\.load\(\s*['"][^'"]+\.swf/i.test(source)) {
    return { platform: 'flash', evidence: 'artifact loads a .swf through the Flash player' };
  }
  if (/(?:swfUrl|gameUrl)\s*:\s*["'][^"']+\.swf/i.test(source)) {
    return { platform: 'flash', evidence: 'artifact declares a .swf URL for a Flash runtime' };
  }
  if (/<(?:object|embed)\b[^>]+(?:data|src)=["'][^"']+\.swf/i.test(source)) {
    return { platform: 'flash', evidence: 'artifact embeds a .swf object' };
  }
  if (/<canvas|requestAnimationFrame|createElement\(['"]canvas['"]\)/i.test(source)) {
    return { platform: 'html5', evidence: 'artifact is a self-contained HTML5 build' };
  }
  if (/phaser|pixi(?:js)?|createjs|three\.min\.js/i.test(source)) {
    return { platform: 'html5', evidence: 'artifact loads an HTML5 game framework' };
  }
  if (/<base\s+href=["']https?:\/\//i.test(source)) {
    return { platform: 'html5', evidence: 'artifact loads an HTML5 build from a remote base URL' };
  }
  if (/<iframe/i.test(source)) {
    return { platform: 'html5', evidence: 'artifact embeds an HTML5 build in an iframe' };
  }
  return { platform: 'unknown', evidence: 'artifact has no platform marker' };
}

/**
 * Player range declared by a shipped wrapper config (`window.gameconfig`).
 * Only used when the artifact states it; never inferred from a title.
 */
export function detectPlayers(html) {
  if (html == null) return null;
  const source = decodeEntities(html);
  const config = source.match(/window\.gameconfig\s*=\s*\{([\s\S]*?)\}/);
  if (!config) return null;
  const min = Number(config[1].match(/\bmin\s*:\s*(\d+)/)?.[1]);
  const max = Number(config[1].match(/\bmax\s*:\s*(\d+)/)?.[1]);
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 1 || max < min) return null;
  return { min, max };
}


const files = new Map();
for (const entry of readdirSync(GAMES_DIR, { withFileTypes: true })) {
  if (!entry.isFile() || !isGameFile(entry.name)) continue;
  files.set(entry.name.normalize('NFC'), entry.name);
}

const rows = readCatalogRows();
const seen = new Set();
const inventory = [];
const duplicates = [];

for (const row of rows) {
  if (seen.has(row.id)) {
    duplicates.push({ id: row.id, title: row.title });
    continue;
  }
  seen.add(row.id);
  const local = localFilename(row.path);
  let platform = 'unknown';
  let evidence = 'no local artifact';
  let fileExists = null;
  let declaredPlayers = null;
  if (local === null) {
    if (ALLOWED_EXTERNAL.test(row.path)) {
      platform = 'external';
      evidence = 'launch path is an external URL';
    }
  } else {
    const actual = files.get(local.normalize('NFC'));
    fileExists = Boolean(actual);
    if (actual) {
      const html = readFileSync(new URL(actual, GAMES_DIR), 'utf8');
      ({ platform, evidence } = detectPlatform(html));
      declaredPlayers = detectPlayers(html);
    } else {
      evidence = 'referenced file is not present on disk';
    }
  }
  inventory.push({
    id: row.id,
    title: row.title,
    path: row.path,
    categories: row.categories.split(',').filter(Boolean),
    platform,
    declaredPlayers,
    fileExists,
    evidence,
  });
}

inventory.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

const byPlatform = {};
for (const entry of inventory) byPlatform[entry.platform] = (byPlatform[entry.platform] ?? 0) + 1;

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(OUT_FILE, `${JSON.stringify({ generatedBy: 'scripts/run44/inventory.mjs', total: inventory.length, byPlatform, duplicates, entries: inventory }, null, 2)}\n`);

console.log(`Catalog rows: ${rows.length}`);
console.log(`Unique ids: ${inventory.length}`);
console.log(`Duplicate rows: ${duplicates.length}`);
console.log(`Missing local files: ${inventory.filter((entry) => entry.fileExists === false).length}`);
console.log(`Declared player ranges: ${inventory.filter((entry) => entry.declaredPlayers).length}`);
console.log('Platforms:', Object.entries(byPlatform).sort().map(([k, v]) => `${k}=${v}`).join(' '));
console.log(`Wrote ${OUT_FILE.pathname}`);
