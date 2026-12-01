// Run 7E catalog integrity: parser correctness, durable dedupe, placeholder
// removal, and generated-report consistency.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { readCatalogRows } from '../scripts/catalog-data.mjs';
import { contentHashOf, parseWrapper } from '../scripts/run7e/catalog-integrity.mjs';
import { CATEGORIES } from '../src/data/types.ts';

const rows = readCatalogRows();
const audit = JSON.parse(readFileSync('docs/run7/7E-catalog-audit.json', 'utf8'));
const repairs = JSON.parse(readFileSync('docs/run7/7E-wrapper-repairs.json', 'utf8'));
const dedupe = JSON.parse(readFileSync('docs/run7/7E-dedupe-decisions.json', 'utf8'));

test('the wrapper parser resolves base URLs, object data and player targets', () => {
  const base = parseWrapper('<base href="https://cdn.example/games/"><embed src="game.swf">');
  assert.equal(base.target, 'https://cdn.example/games/game.swf');
  assert.equal(base.source, 'embed');
  const object = parseWrapper('<object data="https://cdn.example/roms/game.gba"></object>');
  assert.equal(object.target, 'https://cdn.example/roms/game.gba');
  assert.equal(object.source, 'object');
  const player = parseWrapper('<script>player.load("https://cdn.example/game.swf")</script>');
  assert.equal(player.target, 'https://cdn.example/game.swf');
  assert.equal(player.source, 'player');
});

test('Ruffle placeholder loads and i-forgot names are recognized', () => {
  const parsed = parseWrapper('<script>player.load("$1"); EJS_gameName = "i-forgot";</script>');
  assert.equal(parsed.target, null);
  assert.equal(parsed.playerPlaceholder, true);
  assert.equal(parsed.usesPlaceholderLoad, true);
  assert.equal(parsed.placeholderName, 'i-forgot');
});

test('the generated audit is self-consistent and has no duplicate paths', () => {
  assert.equal(audit.rows, rows.length);
  assert.equal(audit.uniqueIds, rows.length);
  assert.equal(audit.duplicatePaths.length, 0);
  assert.equal(audit.repeatedCategories.length, 0);
  assert.equal(audit.placeholderNames.length, 0);
  assert.equal(audit.missing.length, 5);
  assert.equal(new Set(rows.map((row) => row.id)).size, rows.length);
});

test('all catalog categories are declared filter categories', () => {
  const declared = new Set(CATEGORIES.map((category) => category.key));
  for (const row of rows) {
    for (const category of row.categories.split(',').filter(Boolean)) {
      assert.ok(declared.has(category), `${row.id}: ${category}`);
    }
  }
});

test('placeholder display names were repaired from the catalog title', () => {
  assert.equal(repairs.repairedNames, 119);
  assert.equal(repairs.unresolved, 3);
  assert.equal(repairs.nameRepairs.length, 119);
  for (const repair of repairs.nameRepairs) {
    assert.ok(rows.some((row) => row.id === repair.id), repair.id);
  }
});

test('the verified dedupe set stays removed and distinct restored rows stay present', () => {
  const ids = new Set(rows.map((row) => row.id));
  assert.equal(dedupe.decisions.length, 24);
  assert.equal(dedupe.removedTotal, 24);
  for (const decision of dedupe.decisions) assert.ok(!ids.has(decision.id), decision.id);
  assert.ok(ids.has('clsnowriderrrr'));
  assert.ok(ids.has('clkengriffeyjr'));
  assert.equal(dedupe.restoredDistinct.length, 2);
});

test('the only shared build is the explicitly retained Snow Rider pair', () => {
  const groups = audit.sharedAssets;
  assert.ok(groups.length <= 1);
  if (groups.length === 1) {
    assert.deepEqual(groups[0].ids.sort(), ['clsnowriderrrr', 'snow-rider']);
  }
});

test('a shared content hash is recognised across mirrors', () => {
  const hash = contentHashOf(
    'https://rawcdn.githack.com/genizy/google-class/main/ragdoll-hit/959bf1c60308f1c34bf072f43c3c17d4.data.unityweb'
  );
  assert.equal(hash, '959bf1c60308f1c34bf072f43c3c17d4');
  assert.equal(contentHashOf('https://cdn.example/game.swf'), null);
  assert.equal(contentHashOf(null), null);
});

test('no duplicate build or duplicate-title card survives the audit', () => {
  assert.equal(audit.sharedBuilds.length, 0);
  assert.equal(audit.duplicateTitles.filter((group) => group.duplicate).length, 0);
  // Same titles that are genuinely different builds stay in the catalog.
  assert.equal(audit.duplicateTitles.filter((group) => group.classification === 'distinct-build').length, 14);
  for (const group of audit.duplicateTitles) {
    assert.equal(group.ids.length, 2, group.titles.join(' | '));
    assert.ok(rows.some((row) => row.id === group.ids[0]));
    assert.ok(rows.some((row) => row.id === group.ids[1]));
  }
});

test('the retained Ragdoll Hit card loads the versioned asset repo', () => {
  const ids = new Set(rows.map((row) => row.id));
  assert.ok(ids.has('clragollhit'));
  assert.ok(!ids.has('clragdollhit'));
});
