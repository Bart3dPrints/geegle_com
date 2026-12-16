// Run 4.2 catalog entries: exactly one Everythingle and one GUST, with the
// destination each is meant to open and artwork that exists on disk.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const external = readFileSync('src/data/external.ts', 'utf8');
const proxies = readFileSync('src/data/proxies.ts', 'utf8');
const apps = readFileSync('src/App.tsx', 'utf8');

test('one card per application: Everythingle, Krillionverse, Krillion and Krillion Unlimited', () => {
  for (const [id, title, path] of [
    ['everythingle', 'Everythingle', '/apps/gust/everythingle.html'],
    ['krillionverse', 'Krillionverse', 'https://krillionverse.com/games'],
    ['clkrillion', 'Krillion', '/apps/gust/trivia.html?game=clkrillion'],
    ['clkrillion-backup', 'Krillion Unlimited', '/apps/gust/trivia.html?game=clkrillion-backup'],
  ]) {
    assert.equal((external.match(new RegExp(`id: '${id}'`, 'g')) ?? []).length, 1, id);
    assert.match(external, new RegExp(`title: '${title}'`), title);
    assert.match(external, new RegExp(`path: '${path.replaceAll('/', '\\/').replaceAll('?', '\\?')}'`), path);
  }
  assert.doesNotMatch(external, /title: 'Krillion \(Backup\)'|title: 'Krillion Backup'/);
  assert.doesNotMatch(external, /title: 'Everythingle via GUST'/);
});

test('the former direct destinations no longer have cards', () => {
  assert.doesNotMatch(external, /path: 'https:\/\/everythingle\.com\/'/);
  assert.doesNotMatch(external, /path: 'https:\/\/krillionunlimited\.org\/'/);
  assert.doesNotMatch(external, /path: '\/games\/krillion\.html'/);
  assert.doesNotMatch(external, /DUAL_SECTION_ENTRIES/);
});

test('the four bundled apps are the whole Apps catalog addition', () => {
  assert.equal((apps.match(/\bGUST_ENTRIES\b/g) ?? []).length, 2, 'one import, one spread');
  assert.match(apps, /^ {2}\.\.\.GUST_ENTRIES,$/m);
  assert.doesNotMatch(apps, /^ {2}(EVERYTHINGLE|KRILLION),$/m);
});

test('exactly one GUST Browser proxy, pointing at the bundled build', () => {
  assert.equal((proxies.match(/id: 'gust'/g) ?? []).length, 1);
  assert.equal((proxies.match(/remote\('Server 1', '\/apps\/gust\/GUST\.html'\)/g) ?? []).length, 1);
  assert.doesNotMatch(proxies, /gust-browser\.vercel\.app/);
  assert.match(proxies, /name: 'GUST Browser'/);
});

test('existing proxies are untouched', () => {
  for (const id of ['helios', 'arctic', 'cherry', 'soluos', 'achroma', 'backup']) {
    assert.ok(proxies.includes(`id: '${id}'`), `${id} still listed`);
  }
  assert.ok(proxies.includes("remote('Server 1'"), 'server labels unchanged');
});

test('Bull-33 is withdrawn from every surface', () => {
  // Removed by the owner in Run 8. It must not be reachable from the grid, a
  // server selector, search results or a related launch control, and no artwork
  // entry may keep it half-present.
  assert.equal((proxies.match(/id: 'bull-33'/g) ?? []).length, 0, 'no service entry');
  assert.equal((proxies.match(/https:\/\/bull33\./g) ?? []).length, 0, 'no endpoint');
  assert.equal((proxies.match(/Bull-33/g) ?? []).length, 1, 'only the removal note mentions it');
  const art = readFileSync('src/data/serviceArtwork.ts', 'utf8');
  assert.equal((art.match(/bull-33/g) ?? []).length, 0, 'no artwork entry');
});

test('Xylora is canceled and gone from every surface', () => {
  // Owner decision: the service is canceled, not merely disabled. Nothing may
  // keep it reachable or half-present, so a search for it returns no card.
  assert.equal((proxies.match(/xylora/gi) ?? []).length, 0, 'no service entry or endpoint');
  assert.ok(proxies.includes("id: 'backup'"), 'the neighbouring service is untouched');
  const art = readFileSync('src/data/serviceArtwork.ts', 'utf8');
  assert.equal((art.match(/xylora/gi) ?? []).length, 0, 'no artwork entry');
  assert.equal(existsSync('public/games/xylora.html'), false, 'wrapper deleted');
  assert.equal(existsSync('public/artwork/services/xylora.webp'), false, 'artwork deleted');
  assert.equal((readFileSync('src/data/generated-catalog.ts', 'utf8').match(/xylora/gi) ?? []).length, 0, 'no catalog entry');
  assert.equal((readFileSync('scripts/catalog-overrides.json', 'utf8').match(/xylora/gi) ?? []).length, 0, 'no override');
});

test('every visible service still labels its servers as Server N', () => {
  const labels = proxies.match(/remote\('([^']+)'/g) ?? [];
  assert.ok(labels.length > 0);
  for (const label of labels) {
    assert.match(label, /remote\('Server \d+'/, `${label} is a plain Server N label`);
  }
  assert.ok(!/remote\('Server \d+',\s*'[^']*\/\/.*\/\//.test(proxies), 'no URL shown in a normal control label');
});

test('all four cards have distinct artwork on disk', () => {
  // GUST Browser is a proxy card now; its artwork is keyed in
  // illustrative SERCICE_ARTWORK and checked by run10c3.
  assert.ok(existsSync('public/artwork/gust.jpg'), 'GUST Browser artwork');
  for (const [id, thumb] of [
    ['everythingle', '/artwork/everythingle.webp'],
    ['krillionverse', '/artwork/krillionverse.webp'],
    ['clkrillion', '/artwork/clkrillion.webp'],
    ['clkrillion-backup', '/artwork/clkrillion-backup.webp'],
  ]) {
    assert.ok(existsSync(`public${thumb}`), thumb);
    assert.match(external, new RegExp(`id: '${id}'[\\s\\S]*?thumb: '${thumb.replaceAll('/', '\\/')}'`), id);
  }
  assert.equal(new Set(['/artwork/gust.jpg', '/artwork/everythingle.webp', '/artwork/krillionverse.webp', '/artwork/clkrillion.webp', '/artwork/clkrillion-backup.webp']).size, 5);
});
