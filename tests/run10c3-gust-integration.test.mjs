// Run 10C.3 — GUST integration contracts.
//
// Every file is a bundled GUST build under /apps/gust/: the general browser,
// the original three launchers and the eight Run 15 fixed-destination
// launchers. Each is mounted only with the opaque-origin player sandbox, and no
// build ships the upstream Discord user-token client.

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

// One source of truth: the shipped files and their digests come from the
// portable manifest, so a vendor change cannot drift from a second copy.
const FILES = Object.fromEntries(
  sums.trim().split('\n').map((line) => {
    const match = /^([0-9a-f]{64}) {2}(public\/apps\/gust\/[A-Za-z0-9._-]+\.html)$/.exec(line);
    assert.ok(match, line);
    return [match[2], match[1]];
  }),
);

const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');


test('every bundled GUST page is present and matches its declared hash', () => {
  for (const [file, expected] of Object.entries(FILES)) {
    assert.ok(existsSync(file), file);
    assert.equal(sha(file), expected, file);
    assert.equal(Object.keys(FILES).length, 13);
    assert.ok(notices.includes(expected), `${file}'s digest is listed in THIRD-PARTY-NOTICES.txt`);
  }
});

test('the integrity manifest is portable and lists every shipped page', () => {
  const lines = sums.trim().split('\n');
  assert.equal(lines.length, 13);
  for (const line of lines) {
    assert.match(line, /^[0-9a-f]{64} {2}public\/apps\/gust\/[A-Za-z0-9._-]+\.html$/);
  }
});

const OWNER_LAUNCHERS = [
  ['eraly-unlimited.html', 'Eraly Unlimited', 'https://eraly.cc/embed/?mode=unlimited'],
  ['clueffy.html', 'Clueffy', 'https://clueffy.games/embed/'],
  ['stranded.html', 'Stranded', 'https://stranded.run/embed'],
  ['cosmillion.html', 'Cosmillion', 'https://cosmillion.com/'],
  ['hopdown.html', 'Hopdown', 'https://www.hopdown.io/play'],
  ['anthropeum.html', 'Anthropeum', 'https://anthropeum.com/embed'],
  ['minecraft-krillion.html', 'Minecraft Krillion', 'https://cartovoxel.com/minecraft-krillion'],
  ['minellion.html', 'Minellion', 'https://minellion.io/'],
];
const OWNER_NAMES = OWNER_LAUNCHERS.map(([file]) => file.replace(/\.html$/, ''));
const OWNER_FILES = OWNER_LAUNCHERS.map(([file]) => file);
const KR_HTML = readFileSync('public/apps/gust/krillion.html', 'utf8');
const KR_CSP = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(KR_HTML)?.[1];

test('the eight owner games are fixed-destination GUST sessions', () => {
  for (const [file, title, url] of OWNER_LAUNCHERS) {
    const html = readFileSync(`public/apps/gust/${file}`, 'utf8');
    assert.ok(html.includes(`GUST_LAUNCH_URL = "${url}"`), `${file} pins ${url}`);
    assert.ok(html.includes(`<title>${title}</title>`), `${file} title`);
    assert.equal(/http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1], KR_CSP, `${file} CSP`);
    assert.equal(frame.OPAQUE_GUST_PAGES.has(`/apps/gust/${file}`), true, `${file} boots opaque`);
    const policy = frame.externalFramePolicy(`/apps/gust/${file}`);
    assert.equal(policy?.src, `/apps/gust/${file}`);
    assert.equal(policy?.canBoot, true, `${file} can boot`);
    assert.doesNotMatch(policy.sandbox, /allow-same-origin/, `${file} sandbox`);
    assert.ok(external.includes(`path: '/apps/gust/${file}'`), `${file} card`);
  }
});

test('Run 15 launcher fixes stay in place', () => {
  const cosmillion = readFileSync('public/apps/gust/cosmillion.html', 'utf8');
  const minecraft = readFileSync('public/apps/gust/minecraft-krillion.html', 'utf8');
  const stranded = readFileSync('public/apps/gust/stranded.html', 'utf8');
  const everythingle = readFileSync('public/apps/gust/everythingle.html', 'utf8');
  assert.ok(cosmillion.includes('data-geegle-auto-launch'), 'Cosmillion starts its own game screen');
  for (const name of OWNER_NAMES) {
    const page = readFileSync(`public/apps/gust/${name}.html`, 'utf8');
    assert.ok(page.includes("if (!form.hasAttribute('action') && !form.getAttribute('data-gust-action')) { e.preventDefault(); return; }"), `${name} blocks native submits for actionless forms`);
  }
  for (const name of OWNER_NAMES) {
    const page = readFileSync(`public/apps/gust/${name}.html`, 'utf8');
    assert.ok(page.includes('if (badStatus || nonJs) { try { scr.remove(); } catch (e) {} return; }') && page.includes('payment required'), `${name} skips non-JS script bodies`);
  }
  const minellion = readFileSync('public/apps/gust/minellion.html', 'utf8');
  assert.ok(minellion.includes("const isGameModule = urlObj.hostname === 'minellion.io' && urlObj.pathname === '/heads.js';"), 'Minellion scopes the heads.js exemption to its own host and path');
  assert.ok(minellion.includes("if (isGameModule && d === 'ads.' && !customFilters.includes(d)) return false;"), 'Minellion still applies custom filters');
  assert.ok(everythingle.includes('pending.push(m)'), 'Everythingle queues worker messages');
  assert.ok(everythingle.includes('importScripts('), 'Everythingle rewrites worker imports');
});

test('/apps/gust pages use the opaque-origin player and accept only bundled paths', () => {
  for (const file of ['GUST.html', 'everythingle.html', 'krillion.html', 'krillion-backup.html', ...OWNER_FILES]) {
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

test('the catalog keeps one card per application and Krillion is not proxied', () => {
  for (const [id, title, path] of [
    ['everythingle', 'Everythingle', '/apps/gust/everythingle.html'],
    ['krillionverse', 'Krillionverse', 'https://krillionverse.com/games'],
    ['clkrillion', 'Krillion', '/apps/gust/trivia.html?game=clkrillion'],
    ['clkrillion-backup', 'Krillion Unlimited', '/apps/gust/trivia.html?game=clkrillion-backup'],
  ]) {
    assert.equal((external.match(new RegExp(`id: '${id}'`, 'g')) ?? []).length, 1, id);
    assert.equal((external.match(new RegExp(`title: '${title}'`, 'g')) ?? []).length, 1, title);
    assert.match(external, new RegExp(`path: '${path.replaceAll('/', '\\/').replaceAll('?', '\\?')}'`), path);
  }
  // GUST Browser is a proxy, not an application: one card, in Proxies.
  assert.doesNotMatch(external, /GUST_BROWSER|id: 'gust-browser'/);
  assert.doesNotMatch(external, /everythingle-gust|krillion-gust|krillion-backup-gust/);
  assert.match(external, /export const GUST_ENTRIES: GameEntry\[\] = \[\n  EVERYTHINGLE,\n  KRILLIONVERSE,\n\];/);
  const html = readFileSync('public/apps/gust/trivia.html', 'utf8');
  assert.match(html, /"clkrillion":\{"url":"https:\/\/krillion\.cc\/embed\/","name":"Krillion"\}/);
  assert.match(html, /"clkrillion-backup":\{"url":"https:\/\/krillionunlimited\.org\/","name":"Krillion Unlimited"\}/);
  assert.match(external, /export const TRIVIA_CORE_ENTRIES: GameEntry\[\] = \[\n  KRILLION,\n  KRILLION_BACKUP,\n  \.\.\.EMBED_GAME_ENTRIES,\n\];/);
  assert.doesNotMatch(external, /^ {2}GUST_BROWSER,$/m);
  assert.match(app, /\.\.\.GUST_ENTRIES,/);
  assert.match(app, /\.\.\.TRIVIA_CORE_ENTRIES,\s*\.\.\.TRIVIA_GUST_ENTRIES/);
  assert.match(app, /isBundledExternalApp\(active\.path\)/);
});

test('the shared trivia launcher accepts only an allowlisted slug query in the opaque player', () => {
  const html = readFileSync('public/apps/gust/trivia.html', 'utf8');
  assert.ok(html.length > 100000, 'launcher is a bundled page');
  assert.match(html, /window\.__GEEGLE_GAME = \(function \(\) \{/);
  assert.match(html, /new URLSearchParams\(location\.search\)\.get\('game'\)/);
  assert.match(html, /"formullion":\{"url":"https:\/\/formudle\.com\/formullion","name":"Formullion"\}/);
  const policy = frame.externalFramePolicy('/apps/gust/trivia.html?game=formullion');
  assert.ok(policy, 'slug query accepted');
  assert.equal(policy.remote, false);
  assert.equal(policy.canBoot, true);
  assert.doesNotMatch(policy.sandbox, /allow-same-origin/);
  assert.equal(frame.isBundledExternalApp('/apps/gust/trivia.html?game=formullion'), true);
  assert.equal(frame.isGustAppPath('/apps/gust/trivia.html?game=formullion'), true);
  assert.equal(frame.openExternalDestination('/apps/gust/trivia.html?game=formullion'), false);
  assert.equal(frame.OPAQUE_GUST_PAGES.has('/apps/gust/trivia.html'), true);
  // A bare launcher URL boots only to show its own invalid-link notice.
  assert.equal(frame.isBundledExternalApp('/apps/gust/trivia.html'), true);
  for (const bad of [
    '/apps/gust/trivia.html?game=',
    '/apps/gust/trivia.html?game=Formullion',
    '/apps/gust/trivia.html?game=../App',
    '/apps/gust/trivia.html?game=a&x=1',
    '/apps/gust/trivia.html?x=1',
    '/apps/gust/trivia.html?game=a%2Fb',
  ]) {
    assert.equal(frame.externalFramePolicy(bad), null, bad);
    assert.equal(frame.isBundledExternalApp(bad), false, bad);
  }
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
    ['minellion', '/artwork/minellion.webp'],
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
