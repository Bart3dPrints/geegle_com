#!/usr/bin/env node
// Run 4.4 — bulk artifact extraction.
// Reads every shipped game wrapper and pulls the structured facts it actually declares:
//   - asset URL (SWF / ROM / Unity build json) — the build's own filename carries the official name
//   - EmulatorJS config (core, game name, ROM file)
//   - Ruffle/object/embed movie URL
//   - Unity product JSON URL (fetched later, separately)
// Everything written here is provenance "local-artifact": derived from the file we ship,
// never from the catalog title and never from artwork.
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseWrapper } from '../run7e/catalog-integrity.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const inventory = JSON.parse(readFileSync(join(ROOT, 'docs/run44/inventory.json'), 'utf8'));

const GAMES_DIR = join(ROOT, 'public/games');

function readArtifact(path) {
  // inventory path is URL-encoded, e.g. /games/Bank%20Robbery.html
  const file = join(ROOT, 'public', decodeURIComponent(path));
  if (!existsSync(file)) return null;
  return readFileSync(file, 'utf8');
}

const ROM_RE = /EJS_gameUrl\s*[:=]\s*["']([^"']+)["']/i;
const EJS_NAME_RE = /EJS_gameName\s*[:=]\s*["']([^"']+)["']/i;
const EJS_CORE_RE = /EJS_core\s*[:=]\s*["']([^"']+)["']/i;
const EJS_VOL_RE = /EJS_startOnLoaded|EJS_player/;
const UNITY_JSON_RE = /UnityLoader\.instantiate\([^,]+,\s*["']([^"']+\.json)["']/i;
const UNITY_JSON_RE2 = /(?:buildUrl|loaderUrl)\s*[:=]\s*["']([^"']+\.json)["']/i;
const META_DESC_RE = /<meta[^>]+name=["']description["'][^>]+content=["']([^"']{4,300})["']/i;
const TITLE_RE = /<title[^>]*>([^<]{2,200})<\/title>/i;

// Asset filename -> human-readable candidate name.
export function nameFromAsset(url) {
  try {
    const clean = url.split('?')[0].split('#')[0];
    let base = decodeURIComponent(clean.split('/').pop() || '');
    base = base.replace(/\.(swf|json|zip|z64|n64|nds|gba|gbc|gb|nes|snes|smc|sfc|md|gen|bin|iso|chd|cue|7z|wasm)$/i, '');
    if (!base || /^[0-9a-f]{8,}$/i.test(base)) return null; // opaque hash, no information
    if (/^(index|main|game|build|player|app|bundle|data|content|[0-9.]+)$/i.test(base)) return null;
    return base
      .replace(/[_+]+/g, ' ')
      .replace(/-+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  } catch {
    return null;
  }
}

// ROM filenames usually carry "(USA)", "[!]" style tags; keep the region, drop the dump noise.
export function splitRomTags(name) {
  if (!name) return { name: null, region: null };
  const regionMatch = name.match(/\(([A-Za-z ,]{2,24})\)/g);
  const regions = regionMatch
    ? regionMatch.map((r) => r.slice(1, -1)).filter((r) => /usa|europe|japan|world|korea|china|australia|brazil|canada|france|germany|italy|spain|asia|pal/i.test(r))
    : [];
  const bare = name
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\((?:usa|europe|japan|world|korea|china|australia|brazil|canada|france|germany|italy|spain|asia|pal|ntsc|rev [a-z0-9]|en,[a-z,]+|[a-z]{2})\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  return { name: bare || name, region: regions.length ? regions[0] : null };
}

const out = [];
const urlCounts = new Map();

for (const entry of inventory.entries) {
  const html = readArtifact(entry.path);
  if (!html) {
    out.push({ id: entry.id, missing: true });
    continue;
  }
  const rec = { id: entry.id, platform: entry.platform };

  const parsed = parseWrapper(html);
  const rom = html.match(ROM_RE)?.[1] || parsed.ejs || null;
  const unity = parsed.unity || html.match(UNITY_JSON_RE)?.[1] || html.match(UNITY_JSON_RE2)?.[1] || null;
  const target = parsed.target || rom || unity || null;
  const isUnity = Boolean(unity) && target === unity;
  const isRom = Boolean(rom) && target === rom;

  rec.assetUrl = target;
  rec.assetKind = isUnity ? 'unity-build' : isRom ? 'rom' : target ? 'swf' : null;
  rec.assetSource = parsed.source ?? null;
  rec.ejsCore = html.match(EJS_CORE_RE)?.[1] || null;
  const declaredName = html.match(EJS_NAME_RE)?.[1] || null;
  rec.ejsGameName = declaredName && !/^i-forgot$/i.test(declaredName) ? declaredName : null;
  const desc = html.match(META_DESC_RE)?.[1];
  if (desc) rec.metaDescription = desc;
  const pageTitle = html.match(TITLE_RE)?.[1]?.trim();
  if (pageTitle) rec.pageTitle = pageTitle;

  const assetName = rec.assetUrl ? nameFromAsset(rec.assetUrl) : null;
  if (assetName) {
    const { name, region } = splitRomTags(assetName);
    rec.assetName = name;
    if (region) rec.region = region;
  }

  if (rec.assetUrl) {
    const key = rec.assetUrl;
    urlCounts.set(key, (urlCounts.get(key) || 0) + 1);
  }
  out.push(rec);
}

// Shared asset URLs mean genuinely the same build shipped under several catalog rows.
const shared = [...urlCounts.entries()].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]);
const byUrl = new Map();
for (const rec of out) {
  if (!rec.assetUrl) continue;
  if (!byUrl.has(rec.assetUrl)) byUrl.set(rec.assetUrl, []);
  byUrl.get(rec.assetUrl).push(rec.id);
}

const withAsset = out.filter((r) => r.assetUrl).length;
const withName = out.filter((r) => r.assetName).length;
const withRegion = out.filter((r) => r.region).length;

writeFileSync(
  join(ROOT, 'docs/run44/artifacts.json'),
  JSON.stringify(
    {
      generatedBy: 'scripts/run44/extract-artifacts.mjs',
      provenance: 'local-artifact',
      total: inventory.entries.length,
      withAsset,
      withAssetName: withName,
      withRegion,
      sharedBuilds: shared.map(([url, n]) => ({ url, count: n, ids: byUrl.get(url) })),
      entries: out,
    },
    null,
    1,
  ) + '\n',
);

console.log(JSON.stringify({ total: out.length, withAsset, withName, withRegion, sharedBuildGroups: shared.length }, null, 1));
