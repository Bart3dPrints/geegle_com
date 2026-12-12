// Run 12.8.1 delivery guards: the opaque-sandbox life support that makes the
// GUST Everythingle build boot, and the production server that serves the
// same-origin /gust-assets proxy it needs. These are static guards; the real
// browser acceptance lives in scripts/qa/run1281-*.mjs.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { build } from 'esbuild';

const everythingle = readFileSync('public/apps/gust/everythingle.html', 'utf8');
const server = readFileSync('scripts/serve-production.mjs', 'utf8');
const render = readFileSync('render.yaml', 'utf8');
const headers = readFileSync('public/_headers', 'utf8');
const gustManifest = JSON.parse(readFileSync('scripts/gust-assets.json', 'utf8'));
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));

const { outputFiles: [{ text }] } = await build({
  stdin: { resolveDir: process.cwd(), contents: "export * from './src/lib/externalFrame.ts';" },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const frame = await import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);

test('the bundled Everythingle shell carries an opaque-storage fallback', () => {
  assert.match(everythingle, /data-geegle-opaque-storage/);
  assert.match(everythingle, /window\.indexedDB/);
  assert.match(everythingle, /memoryStore/);
  assert.match(everythingle, /'localStorage', 'sessionStorage'/);
});

test('the storage fallback only installs when native access throws', () => {
  assert.match(everythingle, /try \{ void window\[name\]\.getItem\('__geegle_storage_probe__'\); \}/);
  assert.match(everythingle, /catch \(e\) \{ define\(name, memoryStore\(\)\); \}/);
});

test('Everythingle remains the bootable bundled page in an opaque sandbox', () => {
  const policy = frame.externalFramePolicy(frame.EVERYTHINGLE_PATH);
  assert.ok(policy);
  assert.equal(policy.canBoot, true);
  assert.equal(policy.remote, false);
  assert.doesNotMatch(policy.sandbox, /allow-same-origin/);
});

test('nested games load through srcdoc, not an opaque-origin blob URL', () => {
  assert.match(everythingle, /ifr\.removeAttribute\('src'\)/);
  assert.match(everythingle, /ifr\.setAttribute\('srcdoc'/);
  assert.doesNotMatch(everythingle, /ifr\.setAttribute\('src', iBlob\)/);
});

test('nested parser resources are inlined before the document is serialised', () => {
  const block = everythingle.slice(everythingle.indexOf('const inlineFetch'));
  assert.match(block, /PRIORITY\.script/);
  assert.match(block, /link\[rel~="stylesheet"\]/);
  assert.match(block, /jsBufToDataUrl/);
  assert.match(block, /inlineAllowed/);
  assert.match(block, /shouldSkip\(abs\)/);
  assert.match(block, /nested resource timeout/);
  assert.match(block, /4_000_000/);
});

test('the nested-game fix does not widen the shell CSP or allow destination frames', () => {
  assert.match(everythingle, /script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: data:/);
  assert.doesNotMatch(everythingle, /frame-src[^;]*https:\/\/everythingle\.com/);
  assert.doesNotMatch(everythingle, /script-src[^;]*https:\/\/everythingle\.com/);
});

test('production start script proxies only Everythingle assets', () => {
  assert.match(server, /upstreamHost\s*=\s*'everythingle\.com'/);
  assert.match(server, /\/gust-assets/);
  assert.doesNotMatch(server, /allow-same-origin/);
  assert.doesNotMatch(server, /Access-Control-Allow-Origin/i);
  assert.match(server, /createGzip/);
  assert.match(server, /compressible/);
  assert.match(server, /text\/html/);
  assert.match(server, /content-security-policy/);
  assert.match(server, /Only inert assets are proxied/);
  assert.match(pkg.scripts.start, /serve-production\.mjs/);
  assert.match(pkg.scripts['sync:gust-assets'], /sync-gust-assets\.mjs/);
});

test('the static build carries only inert mirrorable assets', () => {
  assert.ok(gustManifest.length > 200);
  for (const [assetPath, type] of gustManifest) {
    assert.match(type, /^(image|font|audio|video)\//i);
    assert.ok(existsSync(`public/gust-assets/${assetPath.replace(/^\//, '')}`), `missing mirror: ${assetPath}`);
  }
  assert.match(headers, /\/gust-assets\//);
  assert.match(headers, /Content-Security-Policy: default-src 'none'/);
  assert.match(headers, /sandbox/);
});

test('Render blueprint is a Web Service that runs the proxy server', () => {
  assert.match(render, /type:\s*web/);
  assert.match(render, /runtime:\s*node/);
  assert.match(render, /startCommand:\s*npm start/);
  assert.match(render, /buildCommand:.*npm run build/);
});
