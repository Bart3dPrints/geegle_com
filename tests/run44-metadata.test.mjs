// Run 4.4 metadata: inventory accuracy, artifact-derived platforms and the
// provenance rules that keep researched claims honest.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readCatalogRows } from '../scripts/catalog-data.mjs';
import { validateBatch } from '../scripts/run44/schema.mjs';

const inventory = JSON.parse(readFileSync('docs/run44/inventory.json', 'utf8'));
const progress = JSON.parse(readFileSync('docs/run44/progress.json', 'utf8'));
const rows = readCatalogRows();
const byId = new Map(inventory.entries.map((entry) => [entry.id, entry]));

test('inventory matches the real catalog exactly, with no duplicate ids', () => {
  assert.equal(inventory.total, rows.length);
  assert.equal(new Set(rows.map((row) => row.id)).size, rows.length);
  assert.equal(inventory.entries.length, rows.length);
  assert.deepEqual(
    inventory.entries.map((entry) => entry.id).sort(),
    rows.map((row) => row.id).sort()
  );
});

test('platform detection reads the shipped artifact, not the title', () => {
  // False positive guard: the wrapper contains WebGL shader text with "RGBA",
  // which a loose /gba/ scan would misclassify as Game Boy Advance.
  assert.equal(byId.get('clhil-climbracing2').platform, 'html5');
  assert.equal(byId.get('clmariokart64').platform, 'n64');
  assert.equal(byId.get('clmariokartds').platform, 'nds');
  assert.equal(byId.get('clpokemonemerald').platform, 'gba');
  assert.equal(byId.get('clbloonstd5').platform, 'flash');
  assert.equal(byId.get('clslope').platform, 'unity');
  // Evidence is always recorded for a derived platform.
  for (const entry of inventory.entries) {
    if (entry.platform !== 'unknown') assert.ok(entry.evidence.length > 0, entry.id);
  }
});

test('canonical identifiers are preserved and every metadata id is a catalog id', () => {
  const catalogIds = new Set(rows.map((row) => row.id));
  for (const id of Object.keys(progress.researched)) assert.ok(catalogIds.has(id), id);
  assert.equal(progress.catalogTotal, rows.length);
  // The metadata layer never rewrites catalog rows.
  assert.ok(rows.some((row) => row.id === 'clpokemonemerald' && row.title === 'Pokemon Emerald'));
});

test('every researched batch validates against the shared schema', () => {
  for (const file of ['batch-a', 'batch-b', 'batch-c', 'batch-d']) {
    const batch = JSON.parse(readFileSync(`scripts/run44/research/${file}.json`, 'utf8'));
    assert.deepEqual(validateBatch(batch), [], file);
  }
});

test('unresolved entries are marked unknown instead of guessed', () => {
  assert.equal(progress.researched.clagariolite.status, 'unknown');
  assert.equal(progress.researched.clgeometrydashwave.status, 'unknown');
  assert.equal(progress.researched.clagariolite.singleplayer, undefined);
  const row = progress.games.find((game) => game.id === 'clagariolite');
  assert.equal(row.status, 'unknown');
  assert.ok(row.sources >= 1, 'the uncertainty itself is sourced');
});

test('a game with gameplay claims always carries a citation', () => {
  for (const [id, record] of Object.entries(progress.researched)) {
    const claims = ['singleplayer', 'multiplayer', 'localMultiplayer', 'onlineMultiplayer', 'coop', 'competitive']
      .some((field) => typeof record[field] === 'boolean');
    if (claims) assert.ok((record.sources ?? []).length > 0, id);
  }
});
