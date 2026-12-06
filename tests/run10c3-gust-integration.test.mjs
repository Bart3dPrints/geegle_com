// Run 10C.3 — GUST integration contracts.
//
// The three supplied launchers are byte-identical to the supplied documents and
// the general GUST browser is derived from the same hardened build. Every file
// is a bundled app under /apps/gust/, mounted only with the opaque-origin
// player sandbox, and no build ships the upstream Discord user-token client.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { build } from 'esbuild';

const { outputFiles: [{ text }] } = await build({
  stdin: { resolveDir: process.cwd(), contents: "export * from './src/lib/externalFrame.ts';" },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const frame = await import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);

const external = readFileSync('src/data/external.ts', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
const notices = readFileSync('public/apps/gust/THIRD-PARTY-NOTICES.txt', 'utf8');
const sums = readFileSync('public/apps/gust/SHA256SUMS.txt', 'utf8');

const FILES = {
  'public/apps/gust/GUST.html': '3ba865cc621e78411fe90348379351396f6e46c0f1d2675afb2c8b672ccfe358',
  'public/apps/gust/everythingle.html': 'fdef407475acfaf9618dec98b037a38613968a0c13c05ce48d60b8ba919b55e3',
  'public/apps/gust/krillion.html': '052e4a31292a7324c48e1aea3685fde1b8fd249201e94c5c3c7434b92ef6d21c',
  'public/apps/gust/krillion-backup.html': '15cbb5e875227eb0083ac48397f59439819275938719f90e6aded1ac894d76f5',
};

const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

test('every bundled GUST page is present and byte-identical to its declared hash', () => {
  for (const [file, expected] of Object.entries(FILES)) {
    assert.ok(existsSync(file), file);
    assert.equal(sha(file), expected, file);
    assert.ok(sums.includes(expected), `${file} is listed in SHA256SUMS.txt`);
  }
});

test('the three supplied launchers remain byte-identical to the owner originals', () => {
  assert.match(sums, /fdef407475acfaf9618dec98b037a38613968a0c13c05ce48d60b8ba919b55e3 {2}\/Users\/hobartwang\/Downloads\/freebuff-gust-kriion-everythingle\/everythingle-gust\.html/);
  assert.match(sums, /052e4a31292a7324c48e1aea3685fde1b8fd249201e94c5c3c7434b92ef6d21c {2}\/Users\/hobartwang\/Downloads\/freebuff-gust-kriion-everythingle\/krillion-gust\.html/);
  assert.match(sums, /15cbb5e875227eb0083ac48397f59439819275938719f90e6aded1ac894d76f5 {2}\/Users\/hobartwang\/Downloads\/freebuff-gust-kriion-everythingle\/krillion-backup-gust\.html/);
});

test('/apps/gust pages use the opaque-origin player and accept only bundled paths', () => {
  for (const file of ['GUST.html', 'everythingle.html', 'krillion.html', 'krillion-backup.html']) {
    const policy = frame.externalFramePolicy(`/apps/gust/${file}`);
    assert.ok(policy, file);
    assert.equal(policy.remote, false, file);
    assert.doesNotMatch(policy.sandbox, /allow-same-origin/, file);
    assert.doesNotMatch(policy.sandbox, /allow-top-navigation/, file);
    assert.match(policy.sandbox, /allow-scripts/, file);
    assert.equal(frame.isBundledExternalApp(`/apps/gust/${file}`), true, file);
    assert.equal(frame.isRemoteExternal(`/apps/gust/${file}`), false, file);
    assert.equal(frame.openExternalDestination(`/apps/gust/${file}`), false, file);
  }
  assert.equal(frame.externalFramePolicy('/apps/../src/App.tsx'), null);
  assert.equal(frame.externalFramePolicy('/apps/not-a-page.txt'), null);
  assert.equal(frame.isBundledExternalApp('/apps/../src/App.tsx'), false);
});

test('the catalog keeps one GUST card per application', () => {
  for (const [id, title, path] of [
    ['everythingle', 'Everythingle', '/apps/gust/everythingle.html'],
    ['clkrillion', 'Krillion', '/apps/gust/krillion.html'],
    ['clkrillion-backup', 'Krillion Backup', '/apps/gust/krillion-backup.html'],
  ]) {
    assert.equal((external.match(new RegExp(`id: '${id}'`, 'g')) ?? []).length, 1, id);
    assert.equal((external.match(new RegExp(`title: '${title}'`, 'g')) ?? []).length, 1, title);
    assert.match(external, new RegExp(`path: '${path.replaceAll('/', '\\/')}'`), path);
  }
  // GUST Browser is a proxy, not an application: one card, in Proxies.
  assert.doesNotMatch(external, /GUST_BROWSER|id: 'gust-browser'/);
  assert.doesNotMatch(external, /everythingle-gust|krillion-gust|krillion-backup-gust/);
  assert.match(external, /export const GUST_ENTRIES: GameEntry\[\] = \[/);
  assert.match(external, /GUST_ENTRIES: GameEntry\[\] = \[\n  EVERYTHINGLE,\n  KRILLION,\n  KRILLION_BACKUP,\n\];/);
  assert.doesNotMatch(external, /^ {2}GUST_BROWSER,$/m);
  assert.match(app, /\.\.\.GUST_ENTRIES,/);
  assert.match(app, /isBundledExternalApp\(active\.path\)/);
});

test('GUST Browser is a proxy exactly once and not an application card', () => {
  const proxies = readFileSync('src/data/proxies.ts', 'utf8');
  assert.equal((proxies.match(/id: 'gust'/g) ?? []).length, 1);
  assert.match(proxies, /name: 'GUST Browser'/);
  assert.match(proxies, /remote\('Server 1', '\/apps\/gust\/GUST\.html'\)/);
  // No dead application entry and no duplicated card: the browser is proxied.
  assert.equal((external.match(/id: 'gust-browser'/g) ?? []).length, 0);
  assert.doesNotMatch(external, /GUST_BROWSER/);
  // Its authentic artwork stays, keyed by the same stable id.
  const artwork = readFileSync('src/data/serviceArtwork.ts', 'utf8');
  assert.match(artwork, /gust: \{ url: '\/artwork\/gust\.jpg'/);
  assert.equal(existsSync('public/artwork/gust.jpg'), true);
});

test('every GUST card has its own image and the Everythingle logo is used', () => {
  for (const [id, thumb] of [
    ['everythingle', '/artwork/everythingle.webp'],
    ['clkrillion', '/artwork/clkrillion.webp'],
    ['clkrillion-backup', '/artwork/clkrillion-backup.webp'],
  ]) {
    assert.match(external, new RegExp(`id: '${id}'[\\s\\S]*?thumb: '${thumb.replaceAll('/', '\\/')}'`), id);
    assert.equal(existsSync(`public${thumb}`), true, thumb);
  }
});

test('no bundled GUST build ships the removed Discord user-token client', () => {
  for (const file of Object.keys(FILES)) {
    const html = readFileSync(file, 'utf8');
    assert.doesNotMatch(html, /BAKED_TOKEN|['"]dtoken['"]|discord\.com\/api|GUST_DISCORD_SEED|Discord Anywhere/, file);
  }
});

test('the AGPL, LGPL and MIT notices are shipped with the files', () => {
  assert.match(readFileSync('public/apps/gust/LICENSE-GUST.txt', 'utf8'), /GNU AFFERO GENERAL PUBLIC LICENSE/);
  assert.match(readFileSync('public/apps/gust/LICENSE-LGPL-3.0.txt', 'utf8'), /GNU LESSER GENERAL PUBLIC LICENSE/);
  assert.match(readFileSync('public/apps/gust/LICENSE-ACORN-MIT.txt', 'utf8'), /Permission is hereby granted/);
  assert.match(notices, /GUST/);
  assert.match(notices, /WISP/);
  assert.match(notices, /Discord[\s\S]{0,40}client/);
  assert.match(notices, /opaque-origin/);
});
