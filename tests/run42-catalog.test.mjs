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
  for (const id of ['helios', 'arctic', 'cherry', 'soluos', 'achroma', 'bull-33', 'xylora', 'backup']) {
    assert.ok(proxies.includes(`id: '${id}'`), `${id} still listed`);
  }
  assert.ok(proxies.includes("remote('Server 1'"), 'server labels unchanged');
});

test('both cards have artwork on disk', () => {
  assert.ok(existsSync('public/artwork/everythingle.jpg'));
  assert.ok(existsSync('public/artwork/gust.jpg'));
  const art = readFileSync('src/data/serviceArtwork.ts', 'utf8');
  assert.ok(art.includes('/artwork/gust.jpg'));
});
