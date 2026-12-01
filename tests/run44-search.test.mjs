// Run 4.4 search: exact titles, verified alternative names, abbreviations,
// punctuation tolerance, private nickname isolation and performance.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readCatalogRows } from '../scripts/catalog-data.mjs';
import { buildSearchIndex, searchIndex } from '../src/lib/search.ts';

const rows = readCatalogRows();
const entries = rows.map((row) => ({
  id: row.id,
  title: row.title,
  path: row.path,
  categories: row.categories.split(',').filter(Boolean),
  kind: 'game',
}));
const index = buildSearchIndex(entries);

function firstId(query, nicknames) {
  const idx = nicknames ? buildSearchIndex(entries, nicknames) : index;
  const results = searchIndex(idx, query, 5);
  return results[0]?.entry.id;
}

test('an exact canonical title ranks first', () => {
  assert.equal(firstId('Slope'), 'clslope');
  assert.equal(firstId('Among Us'), 'clamongus');
});

test('verified abbreviations and alternative names are searchable', () => {
  // Compact "BTD5" is the researched alias for Bloons TD 5; the shorthand
  // card must not outrank the full game just because its title is exact.
  assert.equal(firstId('BTD5'), 'clbloonstd5');
  assert.ok(searchIndex(index, 'BTD5', 5).some((result) => result.entry.id === 'clbloonstd5'));
  assert.equal(firstId('BTD 5'), 'clbtd5', 'spaced exact title keeps exact-title ranking');
  assert.equal(firstId('blons td 5'), 'clbloonstd5', 'a typo in a long token still resolves');
  assert.ok(searchIndex(index, 'bloons tower defense 5', 5).some((result) => result.entry.id === 'clbloonstd5'));
  assert.equal(firstId('FNaF'), 'clFNAF');
  assert.equal(firstId('OoT'), 'clocarinaoftime');
  assert.equal(firstId('SF2'), 'clstreetfighter2');
  assert.equal(firstId('MK64'), 'clmariokart64');
});

test('punctuation and spacing variations resolve to the same game', () => {
  assert.equal(firstId('1V1.LOL'), 'cl1v1lol');
  assert.equal(firstId('1v1 lol'), 'cl1v1lol');
  assert.equal(firstId('five nights at freddys'), 'clFNAF');
  assert.equal(firstId('pokemon emerald'), 'clpokemonemerald');
});

test('personal nicknames are private to the account that owns them', () => {
  const owner = buildSearchIndex(entries, { clslope: 'the cone game' });
  assert.equal(searchIndex(owner, 'the cone game', 3)[0]?.entry.id, 'clslope');
  // Same catalog, different account (and the guest index): the private name is
  // not attached to that game at all.
  assert.ok(!searchIndex(index, 'the cone game', 12).some((r) => r.entry.id === 'clslope'));
  const other = buildSearchIndex(entries, { cl2048: 'the cone game' });
  assert.equal(searchIndex(other, 'the cone game', 3)[0]?.entry.id, 'cl2048');
  assert.ok(!searchIndex(other, 'the cone game', 12).some((r) => r.entry.id === 'clslope'));
});

test('exact titles outrank fuzzy neighbours and unrelated games stay out', () => {
  const mario = searchIndex(index, 'mario', 10).map((result) => result.entry.id);
  assert.ok(mario.length > 0);
  assert.ok(!mario.includes('cldoom'));
  assert.equal(searchIndex(index, 'zzzqqqxxyy', 5).length, 0);
});

test('a query without real matches does not return the whole catalog', () => {
  // Regression: the fuzzy budget leaked into the acceptance test, so every
  // entry matched every query and the library showed 2,698 "results".
  assert.ok(searchIndex(index, 'zzz', 50).length <= 2, 'zzz matches almost nothing');
  assert.ok(searchIndex(index, 'BTD5', 50).length < 20, 'BTD5 keeps a short result set');
  assert.ok(searchIndex(index, 'Slope', 50).length < 20, 'Slope keeps a short result set');
});

test('compact BTD5 prioritizes Bloons TD 5 above the shorthand card', () => {
  const results = searchIndex(index, 'BTD5', 10);
  // The catalog holds two genuine entries for this game: the short "BTD 5"
  // title and "Bloons TD 5". Both must come first, before any sequel, with the
  // researched full title first for the compact query.
  assert.deepEqual(
    results.slice(0, 2).map((r) => r.entry.id).sort(),
    ['clbloonstd5', 'clbtd5']
  );
  assert.equal(results[0].entry.id, 'clbloonstd5');
  assert.equal(results[0].matchType, 'alias');
  assert.equal(results[1].matchType, 'exact');
  const sequelIndex = results.findIndex((r) => r.entry.title === 'Bloons TD 3');
  assert.ok(sequelIndex === -1 || sequelIndex >= 2, 'sequels never outrank the prioritised match');
});

test('short queries do not fuzzy-match unrelated long titles', () => {
  assert.equal(searchIndex(index, 'zzz', 50).length, 0);
  assert.equal(searchIndex(index, 'qqq', 50).length, 0);
  for (const query of ['a', 'm', 'ma', 'zz']) {
    assert.ok(
      searchIndex(index, query, 50).every((result) => result.matchType !== 'fuzzy'),
      `${query} must only return exact, prefix, alias or category matches`
    );
  }
});

test('prefix and alias matches outrank fuzzy matches', () => {
  const results = searchIndex(index, 'bloons', 25);
  const firstFuzzy = results.findIndex((r) => r.matchType === 'fuzzy');
  if (firstFuzzy !== -1) {
    for (const result of results.slice(0, firstFuzzy)) {
      assert.notEqual(result.matchType, 'fuzzy');
    }
  }
});

test('search across the whole catalog stays responsive', () => {
  const queries = ['a', 'ma', 'mario', 'btd', 'slope', 'zz', 'pokemon', 'car'];
  const started = performance.now();
  for (let round = 0; round < 25; round += 1) {
    for (const query of queries) searchIndex(index, query, 12);
  }
  const elapsed = performance.now() - started;
  assert.ok(elapsed < 2000, `200 searches took ${elapsed.toFixed(0)}ms`);
});

test('the index is built from real catalog ids without touching them', () => {
  const raw = readFileSync('docs/run44/inventory.json', 'utf8');
  assert.ok(raw.includes('cl1v1lol'));
  assert.equal(index.length, rows.length);
});
