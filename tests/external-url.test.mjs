// External URL guards: one https:// scheme, no doubled schemes, relative
// application paths preserved, unsupported protocols rejected, and every
// configured proxy endpoint usable as-is.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const { outputFiles: [{ text }] } = await build({
  stdin: { resolveDir: process.cwd(), contents: "export * from './src/lib/externalUrl.ts';" },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const url = await import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);

test('a bare hostname gains one https scheme', () => {
  assert.equal(url.normalizeExternalUrl('youtube.com/watch?v=abc'), 'https://youtube.com/watch?v=abc');
  assert.equal(url.normalizeExternalUrl('  krillion.cc  '), 'https://krillion.cc/');
});

test('an existing https address is never prefixed again', () => {
  const normalized = url.normalizeExternalUrl('https://krillion.cc/embed-guide/');
  assert.equal(normalized, 'https://krillion.cc/embed-guide/');
  assert.equal(normalized.match(/https:\/\//g).length, 1);
});

test('http is upgraded to https exactly once', () => {
  assert.equal(url.normalizeExternalUrl('http://example.com/a'), 'https://example.com/a');
});

test('a loopback origin keeps its http scheme', () => {
  // It is another process on this computer, not a network hop — upgrading it to
  // https would point at a server that is not there.
  assert.equal(
    url.normalizeExternalUrl('http://127.0.0.1:5174/apps/gust/everythingle.html'),
    'http://127.0.0.1:5174/apps/gust/everythingle.html',
  );
  assert.equal(url.normalizeExternalUrl('http://localhost:5174/'), 'http://localhost:5174/');
  assert.equal(url.normalizeExternalUrl('http://127.0.0.2.example.com/'), 'https://127.0.0.2.example.com/');
});

test('the GUST builds move to the configured second origin only', async () => {
  const frame = await (await build({
    stdin: { resolveDir: process.cwd(), contents: "export * from './src/lib/externalFrame.ts';" },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
    define: { 'import.meta.env': JSON.stringify({ VITE_GUST_APP_ORIGIN: 'https://gust.example/' }) },
  })).outputFiles[0].text;
  const moved = await import(`data:text/javascript;base64,${Buffer.from(frame).toString('base64')}`);
  assert.equal(moved.GUST_APP_ORIGIN, 'https://gust.example');
  assert.equal(moved.isGustAppPath('/apps/gust/krillion.html'), true);
  assert.equal(moved.isGustAppPath('/games/krillion.html'), false);
  assert.equal(moved.isGustAppPath('https://everythingle.com/'), false);
  assert.equal(
    moved.resolveGustAppUrl('/apps/gust/krillion.html'),
    'https://gust.example/apps/gust/krillion.html',
  );
  assert.equal(
    moved.resolveGustAppUrl('/games/krillion.html'),
    '/games/krillion.html',
  );
  const policy = moved.externalFramePolicy(moved.resolveGustAppUrl('/apps/gust/GUST.html'));
  assert.equal(policy.remote, true);
  assert.match(policy.sandbox, /allow-same-origin/);
  assert.equal(
    moved.EVERYTHINGLE_PATH,
    '/apps/gust/everythingle.html',
    'the bundled Everythingle launcher keeps its stable path',
  );
});

test('without a second origin Everythingle still uses the bundled GUST launcher', async () => {
  const frame = await (await build({
    stdin: { resolveDir: process.cwd(), contents: "export * from './src/lib/externalFrame.ts';" },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
  })).outputFiles[0].text;
  const bundled = await import(`data:text/javascript;base64,${Buffer.from(frame).toString('base64')}`);
  assert.equal(bundled.GUST_APP_ORIGIN, '');
  assert.equal(bundled.resolveProductionExternalPath, undefined, 'no silent direct-embed fallback');
  assert.equal(
    bundled.resolveGustAppUrl('/apps/gust/everythingle.html'),
    '/apps/gust/everythingle.html',
  );
  const policy = bundled.externalFramePolicy('/apps/gust/everythingle.html');
  assert.equal(policy.remote, false);
  assert.equal(policy.canBoot, true, 'the bundled build shims storage and forwards clicks');
  assert.doesNotMatch(policy.sandbox, /allow-same-origin/, 'the player origin is never exposed');
  assert.doesNotMatch(policy.sandbox, /allow-top-navigation/);
  assert.equal(bundled.externalFramePolicy('/apps/gust/GUST.html').canBoot, false);
  assert.equal(bundled.externalFramePolicy('/apps/gust/krillion.html').canBoot, false);

  const app = readFileSync('src/App.tsx', 'utf8');
  assert.doesNotMatch(app, /resolveProductionExternalPath/);
  assert.doesNotMatch(app, /everythingle\.com/);
  const data = readFileSync('src/data/external.ts', 'utf8');
  assert.match(data, /path: '\/apps\/gust\/everythingle\.html'/);
  assert.doesNotMatch(data, /direct cross-origin player|falls back to the official/i);
});

test('doubled schemes are rejected instead of rewritten', () => {
  assert.equal(url.normalizeExternalUrl('https://https://example.com'), null);
  assert.equal(url.normalizeExternalUrl('https://example.com/https://other.test'), null);
});

test('relative application paths stay relative', () => {
  assert.equal(url.normalizeExternalUrl('/games/wrapper.html'), '/games/wrapper.html');
  assert.equal(url.normalizeExternalUrl('/games/Soundboard.html'), '/games/Soundboard.html');
  assert.equal(url.normalizeExternalUrl('//evil.example/x'), null);
});

test('unsupported or dangerous protocols are rejected', () => {
  for (const value of [
    'javascript:alert(1)',
    'data:text/html,<script>',
    'file:///etc/passwd',
    'ftp://example.com/a',
    'mailto:someone@example.com',
    'https://user:pass@example.com/',
    'not a url',
  ]) {
    assert.equal(url.normalizeExternalUrl(value), null, value);
  }
  assert.equal(url.normalizeExternalUrl(''), null);
});

test('isSingleHttpsUrl confirms exactly one scheme', () => {
  assert.equal(url.isSingleHttpsUrl('https://example.com/'), true);
  assert.equal(url.isSingleHttpsUrl('https://https://example.com'), false);
  assert.equal(url.isSingleHttpsUrl('http://example.com'), false);
  assert.equal(url.isSingleHttpsUrl('/games/a.html'), false);
});

test('every configured proxy endpoint is a single valid https address', () => {
  const source = readFileSync('src/data/proxies.ts', 'utf8');
  const endpoints = [...source.matchAll(/(?:remote|local)\('Server \d+', '([^']+)'\)/g)].map((m) => m[1]);
  // A floor, not an exact count: it catches an accidental mass deletion of the
  // whole service list. Run 8 withdrew Bull-33 and its four endpoints, so the
  // true count is 47. Every endpoint is still validated individually below.
  assert.ok(endpoints.length >= 47, `only ${endpoints.length} endpoints found`);
  for (const endpoint of endpoints) {
    if (endpoint.startsWith('/')) {
      assert.equal(url.normalizeExternalUrl(endpoint), endpoint, endpoint);
      continue;
    }
    assert.equal(url.isSingleHttpsUrl(endpoint), true, endpoint);
    assert.equal(url.normalizeExternalUrl(endpoint), endpoint, endpoint);
  }
});

test('the YouTube player normalizes once and stays on YouTube hosts', () => {
  const source = readFileSync('src/components/YouTubeApp.tsx', 'utf8');
  assert.match(source, /normalizeExternalUrl/);
  assert.ok(!/startsWith\('http'\) \? trimmed : `https:\/\/\$\{trimmed\}`/.test(source), 'no blind prefix');
  assert.match(source, /youtube-nocookie\.com/);
  assert.match(source, /includes\(host\)/);
});

test('the frame policy alone says whether a bundled GUST page can boot', async () => {
  // One owner for the decision: the player must not re-derive it from the URL.
  const frame = await (await build({
    stdin: { resolveDir: process.cwd(), contents: "export * from './src/lib/externalFrame.ts';" },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
  })).outputFiles[0].text;
  const policy = await import(`data:text/javascript;base64,${Buffer.from(frame).toString('base64')}`);
  assert.equal(policy.externalFramePolicy('/apps/gust/everythingle.html').canBoot, true);
  assert.equal(policy.externalFramePolicy('/apps/gust/GUST.html').canBoot, false);
  assert.equal(policy.externalFramePolicy('/games/krillion.html').canBoot, true);
  assert.equal(policy.externalFramePolicy('https://everythingle.com/').canBoot, true);
});

test('Everythingle forwards catalogue clicks from inside its opaque document', () => {
  const html = readFileSync('public/apps/gust/everythingle.html', 'utf8');
  assert.match(html, /data-geegle-click-forward/);
  assert.match(html, /parent\.postMessage\(\{t:"n",u:resolved\}/);
  assert.match(html, /new URL\(resolved\)\.origin!==new URL\(BASE\)\.origin/);
  assert.match(html, /window\.addEventListener\("click",go,true\)/);
});

test('the bundled GUST notice still offers a way into the page', () => {
  // Main mounted the page and let it try; the notice must not remove that
  // option, only say why the page may not get storage.
  const player = readFileSync('src/components/ExternalAppPlayer.tsx', 'utf8');
  assert.match(player, /tryAnyway/);
  assert.match(player, /Try anyway/);
  assert.match(player, /needsOwnOrigin && !tryAnyway/);
  assert.match(player, /sandbox=\{policy\.sandbox\}/);
  assert.doesNotMatch(player, /allow-same-origin/);
});
