// Shared game cards carry a permanent catalog id, never a URL or a description
// the recipient cannot resolve. The parser is the trust boundary: anything that
// is not the exact, well-formed payload is ordinary text.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

async function load(entry) {
  const { outputFiles: [{ text }] } = await build({
    stdin: { resolveDir: process.cwd(), contents: entry },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
  });
  return import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);
}

const share = await load("export * from './src/lib/gameShare.ts';");

test('a shared game round-trips its permanent id and title', () => {
  const body = share.gameShareBody('slope', 'Slope');
  assert.equal(body, 'geegle-game:slope|Slope');
  assert.deepEqual(share.parseSharedGame(body), { kind: 'game', gameId: 'slope', title: 'Slope' });
});

test('separators in the title cannot forge a second field', () => {
  const body = share.gameShareBody('slope', 'Slope | hacked\nsecond line');
  assert.equal(body.split('|').length, 2);
  const parsed = share.parseSharedGame(body);
  assert.equal(parsed.gameId, 'slope');
  assert.ok(!parsed.title.includes('\n'));
});

test('malformed or foreign payloads stay ordinary text', () => {
  for (const body of [
    null,
    undefined,
    '',
    'hello',
    'geegle-game:',
    'geegle-game:|Title',
    'geegle-game:has space|Title',
    'geegle-game:slope',
    'geegle-collection:c1|My list',
  ]) {
    assert.equal(share.parseSharedGame(body), null, String(body));
  }
});

test('collection payloads are parsed by the same shared contract', () => {
  const body = share.collectionShareBody('c1', 'My list');
  assert.deepEqual(share.parseSharedCollectionMessage(body), {
    kind: 'collection',
    collectionId: 'c1',
    name: 'My list',
  });
  assert.equal(share.parseSharedGame(body), null);
});

test('an overlong title is truncated rather than rejected', () => {
  const parsed = share.parseSharedGame(`geegle-game:slope|${'x'.repeat(200)}`);
  assert.equal(parsed.title.length, 120);
});
