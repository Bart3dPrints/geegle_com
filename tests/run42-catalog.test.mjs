// Run 4.2 catalog entries: exactly one Everythingle and one GUST, with the
// destination each is meant to open and artwork that exists on disk.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const external = readFileSync('src/data/external.ts', 'utf8');
const proxies = readFileSync('src/data/proxies.ts', 'utf8');
const apps = readFileSync('src/App.tsx', 'utf8');

test('exactly one Everythingle entry, pointing at everythingle.com', () => {
  assert.equal((external.match(/id: 'everythingle'/g) ?? []).length, 1);
  assert.ok((external.match(/https:\/\/everythingle\.com\//g) ?? []).length >= 1);
  assert.ok(/title: 'Everythingle'/.test(external));
  assert.ok(/kind: 'app'/.test(external.split('EVERYTHINGLE')[1] ?? ''));
});

test('Everythingle is added to the Apps grid exactly once', () => {
  assert.equal((apps.match(/EVERYTHINGLE/g) ?? []).length, 2, 'one import, one list entry');
  assert.ok(/^ {2}EVERYTHINGLE,$/m.test(apps));
});

test('exactly one GUST proxy with one official endpoint', () => {
  assert.equal((proxies.match(/id: 'gust'/g) ?? []).length, 1);
  assert.equal((proxies.match(/https:\/\/gust-browser\.vercel\.app\//g) ?? []).length, 1);
  assert.ok(/name: 'GUST'/.test(proxies));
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

test('Xylora is removed from every active surface', () => {
  // The owner cancelled Xylora in Run 9.2. Unlike Bull-33 (disabled) and the
  // Sandstone shells (quarantined for provenance), Xylora is gone: no service
  // entry, catalogue row, artwork, save-coverage row or dedicated wrapper.
  assert.equal((proxies.match(/id: 'xylora'/gi) ?? []).length, 0, 'no service entry');
  assert.equal((proxies.match(/\/games\/xylora/gi) ?? []).length, 0, 'no destination URL');
  assert.equal(
    (readFileSync('src/data/generated-catalog.ts', 'utf8').match(/xylora/gi) ?? []).length,
    0,
    'no catalogue row'
  );
  assert.equal(
    (readFileSync('src/data/serviceArtwork.ts', 'utf8').match(/xylora/gi) ?? []).length,
    0,
    'no artwork entry'
  );
  assert.equal(
    (readFileSync('src/data/saveCoverage.ts', 'utf8').match(/xylora/gi) ?? []).length,
    0,
    'no save-coverage row'
  );
  assert.ok(!existsSync('public/games/xylora.html'), 'the dedicated wrapper is not distributed');
  assert.ok(!existsSync('public/artwork/services/xylora.webp'), 'the artwork file is removed');
});

test('every visible service still labels its servers as Server N', () => {
  const labels = proxies.match(/remote\('([^']+)'/g) ?? [];
  assert.ok(labels.length > 0);
  for (const label of labels) {
    assert.match(label, /remote\('Server \d+'/, `${label} is a plain Server N label`);
  }
  assert.ok(!/remote\('Server \d+',\s*'[^']*\/\/.*\/\//.test(proxies), 'no URL shown in a normal control label');
});

test('both cards have artwork on disk', () => {
  assert.ok(existsSync('public/artwork/everythingle.jpg'));
  assert.ok(existsSync('public/artwork/gust.jpg'));
  const art = readFileSync('src/data/serviceArtwork.ts', 'utf8');
  assert.ok(art.includes('/artwork/gust.jpg'));
});
