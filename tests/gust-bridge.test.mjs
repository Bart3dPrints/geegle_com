// The bundled GUST pages post { t: 'q' } to their parent and wait for a reply.
// These tests pin what Geegle answers: only that message, only http(s), never
// credentials, only the application's own host through Geegle's asset path,
// and a sender from the destination's own window.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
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

test('the asset host moves to the first-party path, everything else is empty', () => {
  assert.equal(
    bridge.gustRequestUrl('https://everythingle.com/games/krillion/icon.svg?v=5', '/gust-assets'),
    '/gust-assets/games/krillion/icon.svg?v=5',
  );
  assert.equal(
    bridge.gustRequestUrl('https://everythingle.com/games/krillion/icon.svg?v=5'),
    'https://everythingle.com/games/krillion/icon.svg?v=5',
  );
  // The application's own browser answered ad badges with an empty response,
  // and the bridge stays to its own host so it cannot proxy anything else.
  assert.equal(bridge.gustRequestUrl('https://www.playwire.com/badge.png', '/gust-assets'), null);
  assert.equal(bridge.gustRequestUrl('https://example.com/page', '/gust-assets'), null);
  assert.equal(bridge.isApplicationAssetHost('everythingle.com'), true);
  assert.equal(bridge.isApplicationAssetHost('cdn.everythingle.com'), true);
  assert.equal(bridge.isApplicationAssetHost('everythingle.com.evil.example'), false);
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

test('a request for another host is answered without fetching it', async () => {
  let called = 0;
  const reply = await bridge.answerGustRequest(
    { t: 'q', i: 2, url: 'https://www.playwire.com/badge.png' },
    { assetOrigin: '/gust-assets', fetch: async () => { called += 1; return new Response('x'); } },
  );
  assert.equal(called, 0, 'the bridge must not fetch a third-party host');
  assert.equal(reply.t, 'r');
  assert.equal(reply.s, 200);
  assert.equal(reply.d, '');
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

test('the app’s own nested sender is accepted, nothing else is', () => {
  const contentWindow = {};
  const frame = { contentWindow };
  // The built player measured every request from a nested window.
  assert.equal(bridge.isGustFrameMessage({ source: contentWindow, origin: 'null' }, frame, 'http://127.0.0.1:5005'), true);
  assert.equal(bridge.isGustFrameMessage({ source: {}, origin: 'null' }, frame, 'http://127.0.0.1:5005'), true);
  assert.equal(bridge.isGustFrameMessage({ source: {}, origin: 'http://127.0.0.1:5005' }, frame, 'http://127.0.0.1:5005'), true);
  assert.equal(bridge.isGustFrameMessage({ source: {}, origin: 'https://example.com' }, frame, 'http://127.0.0.1:5005'), false);
  assert.equal(bridge.isGustFrameMessage({ source: contentWindow }, null, 'http://127.0.0.1:5005'), false);
});

test('the player answers the bridge, replies to the sender and has no cache', () => {
  const player = readFileSync('src/components/ExternalAppPlayer.tsx', 'utf8');
  assert.match(player, /answerGustRequest/);
  assert.match(player, /isGustFrameMessage/);
  assert.match(player, /destinationOrigin/);
  assert.match(player, /event\.source as Window/);
  assert.match(player, /source\?\.postMessage\(reply/);
  assert.match(player, /resolveAssetOrigin/);
  assert.doesNotMatch(player, /bridgeCache/);
  assert.match(bridge.resolveAssetOrigin.toString(), /VITE_GUST_ASSET_ORIGIN/);
  // Production and development both serve the fixed first-party path; an
  // absolute override is available for a different host.
  assert.equal(bridge.resolveAssetOrigin(), '/gust-assets');
});

test('the deployment config is a real artifact, not only prose', () => {
  const caddy = readFileSync('deploy/Caddyfile', 'utf8');
  // One shell origin, one application origin, and the asset path proxy.
  assert.match(caddy, /^bartisawesome\.livops\.app \{/m);
  assert.match(caddy, /^gust\.bartisawesome\.livops\.app \{/m);
  assert.match(caddy, /handle_path \/gust-assets\/\*/);
  assert.match(caddy, /reverse_proxy https:\/\/everythingle\.com/);
  // The isolation headers that broke every remote destination are absent.
  assert.doesNotMatch(caddy, /Cross-Origin-Opener-Policy|Cross-Origin-Embedder-Policy|Cross-Origin-Resource-Policy/);
});
