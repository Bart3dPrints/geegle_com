// The bundled GUST pages post { t: 'q' } to their parent and wait for a reply.
// These tests pin what Geegle answers: only that message, only http(s), never
// credentials, the app's own host through Geegle's asset path, and an honest
// error instead of a silent timeout.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const { outputFiles: [{ text }] } = await build({
  stdin: { resolveDir: process.cwd(), contents: "export * from './src/lib/gustBridge.ts';" },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const bridge = await import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);

test('only the page request message is answered', () => {
  assert.deepEqual(
    bridge.asGustRequest({ t: 'q', i: 3, url: 'https://everythingle.com/games/krillion/icon.svg' }),
    { t: 'q', i: 3, url: 'https://everythingle.com/games/krillion/icon.svg' },
  );
  for (const value of [null, undefined, 'q', {}, { t: 'r', i: 1, url: 'x' }, { t: 'q', i: 'x', url: 'x' }, { t: 'q', i: 1 }]) {
    assert.equal(bridge.asGustRequest(value), null, JSON.stringify(value));
  }
});

test('the asset host moves to the first-party path, everything else stays direct', () => {
  assert.equal(
    bridge.gustRequestUrl('https://everythingle.com/games/krillion/icon.svg?v=5', '/gust-assets'),
    '/gust-assets/games/krillion/icon.svg?v=5',
  );
  assert.equal(
    bridge.gustRequestUrl('https://everythingle.com/games/krillion/icon.svg?v=5'),
    'https://everythingle.com/games/krillion/icon.svg?v=5',
  );
  assert.equal(
    bridge.gustRequestUrl('https://example.com/page', '/gust-assets'),
    'https://example.com/page',
  );
});

test('the bridge never forwards credentials or other protocols', () => {
  assert.equal(bridge.gustRequestUrl('https://user:pass@everythingle.com/x', '/gust-assets'), null);
  assert.equal(bridge.gustRequestUrl('javascript:alert(1)'), null);
  assert.equal(bridge.gustRequestUrl('data:text/html,hi'), null);
  assert.equal(bridge.gustRequestUrl('not a url'), null);
});

test('an answered request carries the bytes the page expects', async () => {
  const calls = [];
  const reply = await bridge.answerGustRequest(
    { t: 'q', i: 7, url: 'https://everythingle.com/games/krillion/icon.svg?v=5' },
    {
      assetOrigin: '/gust-assets',
      fetch: async (url, init) => {
        calls.push({ url, init });
        return new Response('<svg/>', { status: 200, headers: { 'content-type': 'image/svg+xml' } });
      },
    },
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/gust-assets/games/krillion/icon.svg?v=5');
  assert.equal(calls[0].init.credentials, 'omit');
  assert.equal(reply.t, 'r');
  assert.equal(reply.i, 7);
  assert.equal(reply.s, 200);
  assert.equal(reply.m, 'image/svg+xml');
  assert.equal(Buffer.from(reply.d, 'base64').toString(), '<svg/>');
  assert.equal(reply.e, undefined);
});

test('a failed request is reported, never left waiting', async () => {
  const reply = await bridge.answerGustRequest(
    { t: 'q', i: 9, url: 'https://everythingle.com/games/krillion/icon.svg' },
    {
      fetch: async () => {
        throw new Error('Timeout');
      },
    },
  );
  assert.equal(reply.t, 'r');
  assert.equal(reply.i, 9);
  assert.equal(reply.e, 'Timeout');
  assert.equal(reply.d, undefined);
});

test('an answer is only sent back to this player’s frame', () => {
  const contentWindow = {};
  const frame = { contentWindow };
  assert.equal(bridge.isGustFrameMessage({ source: contentWindow }, frame), true);
  assert.equal(bridge.isGustFrameMessage({ source: {} }, frame), false);
  assert.equal(bridge.isGustFrameMessage({ source: contentWindow }, null), false);
});

test('the player answers the bridge and the asset path is configured', async () => {
  const player = (await import('node:fs')).readFileSync('src/components/ExternalAppPlayer.tsx', 'utf8');
  assert.match(player, /answerGustRequest/);
  assert.match(player, /isGustFrameMessage/);
  assert.match(player, /VITE_GUST_ASSET_ORIGIN/);
  assert.match(player, /postMessage\(reply, '\*'\)/);
});
