// Run 10D catalog coverage report.
//
// Recomputes the real numbers instead of trusting a previous run: unique ids,
// duplicate paths and titles, local/external destinations, missing launch
// files, artwork coverage and tiers, missing artwork files, SWF wrapper
// targets, and category coverage. It never edits the catalog.
//
//   node scripts/qa/run10d-catalog.mjs
//
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { catalogRoot, localFilename, readCatalogRows } from '../catalog-data.mjs';

// The app filters a small owner-authorized denylist out of the catalog (proxy
// shells and duplicate Polytrack builds). Those rows stay in the raw data for
// provenance, so report what ships in the app, not just what sits on disk.
const catalogSource = readFileSync(new URL('src/data/catalog.ts', catalogRoot), 'utf8');
const excludedIds = new Set(
  (catalogSource.match(/const EXCLUDED_IDS = new Set\(\[([\s\S]*?)\]\)/)?.[1] ?? '')
    .matchAll(/'([^']+)'/g)
    .map((match) => match[1]),
);
const rawRows = readCatalogRows();
const rows = rawRows.filter((row) => !excludedIds.has(row.id));
const gamesDir = new URL('public/games/', catalogRoot);
const knownUnresolved = new Set([
  'clkengriffeyjr',
  'clu-can-t-believe',
  'clgdwaveover100mb',
  'clprecisionclient',
  'clundertale-gameboy-1',
]);

const ids = new Map();
const paths = new Map();
const titles = new Map();
for (const row of rows) {
  if (!ids.has(row.id)) ids.set(row.id, []);
  ids.get(row.id).push(row);
  if (!paths.has(row.path)) paths.set(row.path, []);
  paths.get(row.path).push(row.id);
  const key = row.title.trim().toLowerCase();
  if (!titles.has(key)) titles.set(key, []);
  titles.get(key).push(row.id);
}

const missingFiles = [];
const localRows = [];
const externalRows = [];
for (const row of rows) {
  const file = localFilename(row.path);
  if (file === null) {
    if (row.path.startsWith('https://')) externalRows.push(row);
    else missingFiles.push({ id: row.id, path: row.path, reason: 'not a local or https path' });
    continue;
  }
  localRows.push(row);
  if (!existsSync(new URL(file, gamesDir))) {
    missingFiles.push({ id: row.id, path: row.path, reason: 'file not on disk' });
  }
}

// HTML wrappers that point at a Flash file. A wrapper is only correct when the
// file it names exists (locally or at an absolute URL).
const wrapperTargets = {
  htmlWrappers: 0,
  ruffleWrappers: 0,
  missingTargets: [],
  placeholders: [],
  externalTargets: 0,
};
for (const row of localRows) {
  const file = localFilename(row.path);
  if (!file || !file.toLowerCase().endsWith('.html')) continue;
  const full = new URL(file, gamesDir);
  if (!existsSync(full)) continue;
  const html = readFileSync(full, 'utf8');
  const movie = html.match(/<param[^>]+name=["']movie["'][^>]+value=["']([^"']+)["']/i)?.[1];
  const embed = html.match(/<embed[^>]+src=["']([^"']+)["']/i)?.[1];
  const load = html.match(/player\.load\(["']([^"']+)["']\)/)?.[1];
  if (!movie && !embed && !load) continue;
  wrapperTargets.htmlWrappers += 1;
  if (html.includes('ruffle')) wrapperTargets.ruffleWrappers += 1;

  // `<embed src>` wins when a wrapper ships both; an obvious placeholder is
  // not a file, so fall back to the object's movie parameter (the real source).
  const placeholder = (value) => !value || /^(\$1|idc about this one)$/i.test(value);
  let target = placeholder(embed) ? movie : embed;
  if (!target && load) target = load;
  if (placeholder(target)) {
    wrapperTargets.placeholders.push({ id: row.id, wrapper: file, embed: embed ?? null, movie: movie ?? null });
    continue;
  }
  if (/^https?:/i.test(target)) {
    wrapperTargets.externalTargets += 1;
    continue;
  }
  // A relative SWF inside a wrapper with an external `<base>` is fetched from
  // that base, not from public/games. It cannot be checked offline, so it is
  // recorded as external rather than reported as a missing local file.
  const base = html.match(/<base[^>]+href=["'](https?:[^"']+)["']/i)?.[1];
  if (base) {
    wrapperTargets.externalTargets += 1;
    continue;
  }
  const targetName = target.replace(/^\.?\//, '').replace(/^games\//, '');
  if (!existsSync(new URL(targetName, gamesDir))) {
    wrapperTargets.missingTargets.push({ id: row.id, wrapper: file, target });
  }
}

// Artwork index (generated). One entry per id, either verified or captured.
const artworkSource = readFileSync(new URL('src/data/artworkIndex.ts', catalogRoot), 'utf8');
const artwork = new Map();
for (const match of artworkSource.matchAll(/"([^"]+)":\s*\{\s*url:\s*"([^"]+)",\s*tier:\s*'([^']+)'/g)) {
  artwork.set(match[1], { url: match[2], tier: match[3] });
}
const tiers = {};
const missingArtwork = [];
const missingArtworkFiles = [];
for (const row of rows) {
  const entry = artwork.get(row.id);
  if (!entry) {
    missingArtwork.push(row.id);
    continue;
  }
  tiers[entry.tier] = (tiers[entry.tier] ?? 0) + 1;
  if (entry.url.startsWith('/') && !existsSync(new URL(`public${entry.url}`, catalogRoot))) {
    missingArtworkFiles.push({ id: row.id, url: entry.url });
  }
}

const duplicateIds = [...ids.entries()].filter(([, list]) => list.length > 1).map(([id, list]) => ({ id, count: list.length }));
const duplicatePaths = [...paths.entries()]
  .filter(([, list]) => list.length > 1)
  .map(([path, list]) => ({ path, ids: list }))
  .sort((a, b) => b.ids.length - a.ids.length);
const duplicateTitles = [...titles.entries()]
  .filter(([, list]) => new Set(list).size > 1)
  .map(([title, list]) => ({ title, ids: [...new Set(list)] }));

const categories = {};
const noCategory = [];
for (const row of rows) {
  const list = row.categories.split(',').map((value) => value.trim()).filter(Boolean);
  if (list.length === 0) noCategory.push(row.id);
  for (const category of list) categories[category] = (categories[category] ?? 0) + 1;
}

const serialized = JSON.stringify(rows);
const digest = createHash('sha256').update(serialized).digest('hex').slice(0, 16);
const filesInGames = readdirSync(gamesDir).filter((name) => statSync(new URL(name, gamesDir)).isFile()).length;

const report = {
  generatedAt: new Date().toISOString(),
  catalogDigest: digest,
  counts: {
    rawRows: rawRows.length,
    rows: rows.length,
    excluded: rawRows.length - rows.length,
    uniqueIds: ids.size,
    local: localRows.length,
    external: externalRows.length,
    filesInGames,
    categories: Object.keys(categories).length,
  },
  duplicates: {
    ids: duplicateIds,
    paths: duplicatePaths.slice(0, 20),
    pathGroups: duplicatePaths.length,
    titles: duplicateTitles.length,
    titleSample: duplicateTitles.slice(0, 10),
  },
  missingLaunchFiles: {
    total: missingFiles.length,
    knownUnresolved: missingFiles.filter((entry) => knownUnresolved.has(entry.id)).map((entry) => entry.id),
    unexpected: missingFiles.filter((entry) => !knownUnresolved.has(entry.id)),
  },
  wrappers: wrapperTargets,
  artwork: {
    indexed: artwork.size,
    tiers,
    coveredGames: rows.length - missingArtwork.length,
    missing: missingArtwork.length,
    missingSample: missingArtwork.slice(0, 15),
    missingFiles: missingArtworkFiles.length,
    missingFileSample: missingArtworkFiles.slice(0, 10),
  },
  metadata: {
    withCategories: rows.length - noCategory.length,
    withoutCategories: noCategory.length,
    categoryCounts: Object.fromEntries(Object.entries(categories).sort((a, b) => b[1] - a[1])),
  },
};

writeFileSync(resolve('docs/evidence/run10/catalog.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
