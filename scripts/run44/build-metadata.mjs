#!/usr/bin/env node
// Run 4.4 metadata build.
//
// Merges:
//   1. docs/run44/inventory.json — platform verified from each shipped artifact
//   2. docs/run44/inventory.json declaredPlayers — player range declared by the
//      shipped wrapper's own `window.gameconfig`
//   3. scripts/run44/research/*.json — researched records with sources
// into src/data/gameMetadata.ts.
//
// Output is deterministic (sorted ids, sorted keys) so diffs stay reviewable and
// batches can be added incrementally without rewriting other agents' data.
// Research records win over artifact-derived values; artifact values fill gaps.

import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { catalogRoot as root } from '../catalog-data.mjs';
import { validateBatch } from './schema.mjs';

const inventoryPath = new URL('docs/run44/inventory.json', root);
const researchDir = new URL('scripts/run44/research/', root);
const outPath = new URL('src/data/gameMetadata.ts', root);
const progressPath = new URL('docs/run44/progress.json', root);

if (!existsSync(inventoryPath)) {
  console.error('Run `node scripts/run44/inventory.mjs` first.');
  process.exit(1);
}

const inventory = JSON.parse(readFileSync(inventoryPath, 'utf8'));
const ids = new Set(inventory.entries.map((entry) => entry.id));

const research = new Map();
const batchSummaries = [];
const errors = [];

if (existsSync(researchDir)) {
  const files = readdirSync(researchDir).filter((file) => file.endsWith('.json')).sort();
  for (const file of files) {
    const batch = JSON.parse(readFileSync(new URL(file, researchDir), 'utf8'));
    const batchErrors = validateBatch(batch);
    for (const message of batchErrors) errors.push(`${file}: ${message}`);
    for (const record of batch.games ?? []) {
      if (!ids.has(record.id)) {
        errors.push(`${file}: id "${record.id}" is not in the catalog`);
        continue;
      }
      if (research.has(record.id)) {
        errors.push(`${file}: id "${record.id}" already researched elsewhere`);
        continue;
      }
      research.set(record.id, { ...record, batch: batch.batch ?? file.replace(/\.json$/, '') });
    }
    batchSummaries.push({
      file,
      batch: batch.batch ?? null,
      researchedOn: batch.researchedOn ?? null,
      games: (batch.games ?? []).length,
    });
  }
}

// Deterministic derived values (whole-catalog acronyms, Unity build productName).
// Lowest precedence: a researched value always wins over a derived one.
const derivedPath = new URL('docs/run44/derived.json', root);
if (existsSync(derivedPath)) {
  const derivedFile = JSON.parse(readFileSync(derivedPath, 'utf8'));
  for (const [id, record] of Object.entries(derivedFile.games ?? {})) {
    if (!ids.has(id) || research.has(id)) continue;
    research.set(id, { ...record, id, batch: 'derived' });
  }
}

if (errors.length) {
  console.error('Metadata validation failed:');
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

function sortObject(value) {
  if (Array.isArray(value)) return value.map(sortObject);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, sortObject(value[key])])
  );
}

/**
 * Compact runtime record: only what the search index and the filter need.
 * Citations, notes and research status stay in docs/run44/progress.json so the
 * shipped bundle does not carry URLs that the interface never shows.
 */
function compactRecord(record) {
  const out = {};
  const orderedKeys = [
    'aliases',
    'playersMin',
    'playersMax',
    'singleplayer',
    'multiplayer',
    'localMultiplayer',
    'onlineMultiplayer',
    'coop',
    'competitive',
    'inputs',
    'platform',
    'features',
  ];
  for (const key of orderedKeys) {
    if (record[key] === undefined) continue;
    if (Array.isArray(record[key]) && record[key].length === 0) continue;
    out[key] = record[key];
  }
  return out;
}

// Runtime records are compact; the progress manifest keeps the full record
// (citations, notes and research status) so provenance survives every rebuild.
const records = {};
const fullRecords = {};
for (const id of [...research.keys()].sort()) {
  records[id] = compactRecord(research.get(id));
  fullRecords[id] = sortObject({
    status: research.get(id).status ?? 'partial',
    ...research.get(id),
  });
}

// Platform is verified from the shipped artifact for every local entry.
// Emitted as one space-separated string per platform: far smaller than an
// array of quoted ids, and split once at startup.
const platformLists = {};
for (const entry of inventory.entries) {
  if (entry.platform === 'unknown' && !entry.fileExists) continue;
  if (entry.platform === 'external') continue;
  (platformLists[entry.platform] ??= []).push(entry.id);
}
const platforms = {};
for (const key of Object.keys(platformLists).sort()) {
  platforms[key] = platformLists[key].sort().join(' ');
}

// Player ranges declared by the shipped wrapper config.
const artifactPlayers = {};
for (const entry of inventory.entries) {
  if (entry.declaredPlayers) {
    artifactPlayers[entry.id] = [entry.declaredPlayers.min, entry.declaredPlayers.max];
  }
}

// Entries whose own artifact declares an EmulatorJS core. EmulatorJS documents
// keyboard, Gamepad API controller and on-screen touch input, so those input
// methods are attributable to exactly these entries (see emulatorjs.org/docs).
const emulatorJsIds = inventory.entries
  .filter((entry) => entry.evidence.startsWith('artifact declares EmulatorJS core'))
  .map((entry) => entry.id)
  .sort()
  .join(' ');

const header = `// AUTO-GENERATED by scripts/run44/build-metadata.mjs - do not edit by hand.
//
// Sources:
//   - platform: verified from the shipped artifact in public/games (Ruffle,
//     Unity, EmulatorJS core or HTML5 markers)
//   - artifactPlayers: player range declared by the wrapper's window.gameconfig
//   - records: researched batches under scripts/run44/research with citations
//
// Regenerate with: node scripts/run44/inventory.mjs && node scripts/run44/build-metadata.mjs

import type { GameMetadata, Platform } from './metadataTypes';

/**
 * Platform verified from the shipped artifact, as space-separated id lists.
 * Split once at startup by src/lib/gameMetadata.ts.
 */
export const PLATFORM_LISTS: Partial<Record<Platform, string>> = ${JSON.stringify(
  platforms,
  null,
  2
)};

/** Player range declared by the shipped wrapper config: [min, max]. */
export const ARTIFACT_PLAYERS: Record<string, [number, number]> = ${JSON.stringify(
  artifactPlayers,
  null,
  2
)};

/** Space-separated ids whose artifact embeds an EmulatorJS core. */
export const EMULATORJS_IDS = ${JSON.stringify(emulatorJsIds)};

/** Researched records with citations. Every game without a record is unknown. */
export const RESEARCH: Record<string, GameMetadata> = ${JSON.stringify(records, null, 2)};
`;

writeFileSync(outPath, header);

// Persistent per-game progress manifest: one row per catalog entry.
const progress = {
  generatedBy: 'scripts/run44/build-metadata.mjs',
  catalogTotal: inventory.total,
  batches: batchSummaries,
  researched: fullRecords,
  games: inventory.entries
    .map((entry) => {
      const record = research.get(entry.id);
      const status = record?.status ?? (entry.platform !== 'unknown' ? 'derived' : 'unknown');
      return {
        id: entry.id,
        title: entry.title,
        status,
        batch: record?.batch ?? null,
        aliases: record?.aliases?.length ?? 0,
        verifiedFields: record
          ? [
              ...(record.aliases?.length ? ['aliases'] : []),
              ...['singleplayer', 'multiplayer', 'localMultiplayer', 'onlineMultiplayer', 'coop', 'competitive'].filter(
                (field) => typeof record[field] === 'boolean'
              ),
              ...(record.playersMin ? ['players'] : []),
              ...(record.inputs?.length ? ['inputs'] : []),
            ]
          : [],
        platform: entry.platform,
        unknownFields: [
          ...(!entry.platform || entry.platform === 'unknown' ? ['platform'] : []),
          ...(record && record.playersMin ? [] : ['players']),
          ...(record && record.inputs?.length ? [] : ['inputs']),
          ...['singleplayer', 'multiplayer', 'localMultiplayer', 'onlineMultiplayer'].filter(
            (field) => !record || typeof record[field] !== 'boolean'
          ),
        ],
        sources: record?.sources?.length ?? 0,
        outstanding: record?.notes ?? null,
      };
    })
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
};
writeFileSync(progressPath, `${JSON.stringify(progress, null, 2)}\n`);

// Counts below describe research only: derived-only records are reported apart
// so an acronym computed from a title never inflates the researched totals.
const researchedOnly = [...research.values()].filter((record) => record.batch !== 'derived');
const withAliases = researchedOnly.filter((record) => record.aliases?.length).length;
const verified = researchedOnly.filter((record) => record.status === 'verified').length;
const partial = researchedOnly.filter((record) => record.status === 'partial').length;
const empty = researchedOnly.filter((record) => record.status === 'unknown').length;
const platformCoverage = inventory.entries.filter((entry) => entry.platform !== 'unknown').length;

console.log(`Catalog entries: ${inventory.total}`);
console.log(`Researched records: ${[...research.values()].filter((r) => r.batch !== 'derived').length} (derived-only records: ${[...research.values()].filter((r) => r.batch === 'derived').length}) (verified ${verified}, partial ${partial}, unresolved ${empty})`);
console.log(`Games with researched alternative names: ${withAliases}`);
console.log(`Platform verified from artifact: ${platformCoverage}`);
console.log(`Wrote ${outPath.pathname}`);
console.log(`Wrote ${progressPath.pathname}`);
