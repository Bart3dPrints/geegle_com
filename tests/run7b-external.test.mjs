// Run 7B/10C.3 contracts: external destinations are framed by a dedicated
// player, remote sites keep their own origin but can never navigate the Geegle
// tab, and bundled pages get an opaque origin. GUST is not silently relabelled:
// the three supplied launchers and the GUST Browser are bundled apps.

import { test } from 'node:test';
import assert from 'node:assert/strict';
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

const player = readFileSync('src/components/ExternalAppPlayer.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');
const proxies = readFileSync('src/data/proxies.ts', 'utf8');
const external = readFileSync('src/data/external.ts', 'utf8');
const krillion = readFileSync('public/games/krillion.html', 'utf8');

test('remote destinations keep their own origin but never top-navigate', () => {
  const policy = frame.externalFramePolicy('https://everythingle.com/');
  assert.equal(policy.remote, true);
  assert.equal(policy.host, 'everythingle.com');
  assert.match(policy.sandbox, /allow-same-origin/);
  assert.match(policy.sandbox, /allow-scripts/);
  assert.doesNotMatch(policy.sandbox, /allow-top-navigation/);
  assert.doesNotMatch(policy.sandbox, /allow-top-navigation-by-user-activation/);
});

test('bundled application pages get an opaque origin', () => {
  for (const value of ['/games/example.html', '/apps/gust/GUST.html']) {
    const policy = frame.externalFramePolicy(value);
    assert.equal(policy.remote, false, value);
    assert.doesNotMatch(policy.sandbox, /allow-same-origin/, value);
    assert.match(policy.sandbox, /allow-scripts/, value);
  }
});

test('only /games/ and /apps/ pages and https destinations are frameable', () => {
  for (const value of ['/', '/index.html', '/games/../src/App.tsx', '/apps/../src/App.tsx', 'javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'https://user:pass@example.com/']) {
    assert.equal(frame.externalFramePolicy(value), null, value);
  }
  assert.equal(frame.externalFramePolicy('/games/krillion.html').src, '/games/krillion.html');
  assert.equal(frame.externalFramePolicy('/apps/gust/GUST.html').src, '/apps/gust/GUST.html');
});

test('isRemoteExternal and isBundledExternalApp separate the two player routes', () => {
  assert.equal(frame.isRemoteExternal('https://krillionunlimited.org/'), true);
  assert.equal(frame.isRemoteExternal('/games/krillion.html'), false);
  assert.equal(frame.isRemoteExternal('javascript:alert(1)'), false);
  assert.equal(frame.isBundledExternalApp('/apps/gust/GUST.html'), true);
  assert.equal(frame.isBundledExternalApp('/apps/gust/krillion.html'), true);
  assert.equal(frame.isBundledExternalApp('/games/example.html'), false);
  assert.equal(frame.isBundledExternalApp('https://everythingle.com/'), false);
  assert.equal(frame.isBundledExternalApp('/apps/../src/App.tsx'), false);
});

test('new-tab actions refuse bundled pages and unsafe protocols', () => {
  const calls = [];
  globalThis.window = { open: (...args) => { calls.push(args); return {}; } };
  assert.equal(frame.openExternalDestination('/games/example.html'), false);
  assert.equal(frame.openExternalDestination('javascript:alert(1)'), false);
  assert.equal(frame.openExternalDestination('https://everythingle.com/'), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'https://everythingle.com/');
  assert.match(calls[0][2], /noopener/);
});

test('App mounts external content in the dedicated player, not GamePlayer', () => {
  assert.match(app, /const ExternalAppPlayer = deferred\(/);
  assert.match(app, /<ExternalAppPlayer/);
  assert.match(app, /isRemoteExternal\(active\.path\)/);
  assert.match(app, /isBundledExternalApp\(active\.path\)/);
  assert.match(player, /sandbox=\{policy\.sandbox\}/);
  assert.match(player, /referrerPolicy="no-referrer"/);
  assert.match(player, /data-external-player/);
});

test('the Krillion wrapper keeps its embed sandboxed without top navigation', () => {
  assert.match(krillion, /sandbox="allow-same-origin allow-scripts/);
  assert.doesNotMatch(krillion, /allow-top-navigation/);
  assert.match(krillion, /referrerpolicy="no-referrer"/);
});

test('the GUST proxy uses the bundled browser, not the old Patcher address', () => {
  const block = proxies.split("id: 'gust'")[1]?.split("id: '")[0] ?? '';
  assert.match(block, /\/apps\/gust\/GUST\.html/);
  assert.doesNotMatch(block, /gust-browser\.vercel\.app/);
  // A browser, not a builder: the obsolete Patcher endpoint is not offered.
  assert.doesNotMatch(block, /unavailableReason/);
  assert.match(block, /name: 'GUST Browser'/);
});

test('no GUST build ships a Discord token client', () => {
  for (const file of [
    'public/apps/gust/GUST.html',
    'public/apps/gust/everythingle.html',
    'public/apps/gust/krillion.html',
    'public/apps/gust/krillion-backup.html',
  ]) {
    assert.ok(existsSync(file), file);
    const html = readFileSync(file, 'utf8');
    assert.doesNotMatch(html, /BAKED_TOKEN|['"]dtoken['"]|discord\.com\/api|GUST_DISCORD_SEED|Discord Anywhere/, file);
  }
  for (const file of ['public/games/GUST.html', 'public/games/gust.html', 'GUST.html']) {
    assert.equal(existsSync(file), false, file);
  }
  assert.doesNotMatch(player, /dtoken|GUST_DISCORD_SEED|Discord Anywhere|EpoxyClient/);
  assert.doesNotMatch(krillion, /dtoken|GUST_DISCORD_SEED/);
});

test('Everythingle launches GUST, Krillionverse loads directly, and both Krillion cards use the shared trivia launcher', () => {
  assert.match(external, /id: 'everythingle'[\s\S]*path: '\/apps\/gust\/everythingle\.html'/);
  assert.match(external, /id: 'krillionverse'[\s\S]*path: 'https:\/\/krillionverse\.com\/games'/);
  assert.match(external, /id: 'clkrillion-backup'[\s\S]*path: '\/apps\/gust\/trivia\.html\?game=clkrillion-backup'/);
  assert.match(external, /id: 'clkrillion'[\s\S]*path: '\/apps\/gust\/trivia\.html\?game=clkrillion'/);
  assert.match(krillion, /https:\/\/krillion\.cc\//);
});

test('Helios uses its own origin instead of a same-origin bundled copy', () => {
  assert.match(proxies, /id: 'helios'[\s\S]*https:\/\/helios-browser\.vercel\.app\//);
  assert.doesNotMatch(proxies.split("id: 'helios'")[1].split("id: 'arctic'")[0], /\/games\/heilos\.html/);
  assert.equal(existsSync('public/games/heilos.html'), false);
});

const data = await import(`data:text/javascript;base64,${Buffer.from((await build({
  stdin: { resolveDir: process.cwd(), contents: "export { PROXY_SERVICES } from './src/data/proxies.ts'; export { KRILLION, KRILLION_BACKUP, EVERYTHINGLE, KRILLIONVERSE } from './src/data/external.ts';" },
  bundle: true, write: false, platform: 'node', format: 'esm',
})).outputFiles[0].text).toString('base64')}`);

test('every unusable proxy endpoint explains why and cannot launch', () => {
  const unusable = data.PROXY_SERVICES.flatMap((service) =>
    service.endpoints.filter((endpoint) => endpoint.available === false).map((endpoint) => ({ service, endpoint })),
  );
  // Six genuinely disabled endpoints remain, each from a real check. The GUST
  // Patcher endpoint is no longer offered at all (GUST Browser is now a proxy
  // using the bundled build), so it is correctly absent from this list.
  assert.ok(unusable.length >= 6, `only ${unusable.length} disabled endpoints`);
  for (const { service, endpoint } of unusable) {
    assert.ok(endpoint.unavailableReason && endpoint.unavailableReason.length > 20, `${service.id} ${endpoint.label} has no reason`);
  }
});

test('proxy ids and Server labels stay unique and stable', () => {
  const ids = data.PROXY_SERVICES.map((service) => service.id);
  assert.equal(new Set(ids).size, ids.length, 'duplicate proxy id');
  for (const service of data.PROXY_SERVICES) {
    const labels = service.endpoints.map((endpoint) => endpoint.label);
    assert.deepEqual(labels, labels.map((_, index) => `Server ${index + 1}`), `${service.id} labels changed`);
  }
});

test('Everythingle and Krillionverse stay apps and GUST Browser is a proxy', () => {
  assert.equal(data.EVERYTHINGLE.kind, 'app');
  assert.equal(data.EVERYTHINGLE.path, '/apps/gust/everythingle.html');
  assert.equal(data.KRILLIONVERSE.kind, 'app');
  assert.equal(data.KRILLIONVERSE.path, 'https://krillionverse.com/games');
  assert.equal(data.KRILLION_BACKUP.title, 'Krillion Unlimited');
  assert.equal(data.KRILLION_BACKUP.path, '/apps/gust/trivia.html?game=clkrillion-backup');
  assert.equal(data.KRILLION.path, '/apps/gust/trivia.html?game=clkrillion');
  const gust = data.PROXY_SERVICES.find((service) => service.id === 'gust');
  assert.equal(gust.name, 'GUST Browser');
  assert.deepEqual(gust.endpoints, [{ label: 'Server 1', url: '/apps/gust/GUST.html', verified: false }]);
});

test('frames do not request the invalid pointer-lock permissions feature', () => {
  // 'pointer-lock' is not a Permissions-Policy feature name; Chromium logs
  // "Unrecognized feature" for it. Pointer lock is granted by the sandbox
  // token instead, which both players already carry.
  assert.doesNotMatch(player, /allow="[^"]*pointer-lock/);
  assert.match(player, /allow="autoplay; fullscreen; gamepad"/);
  const gamePlayer = readFileSync('src/components/GamePlayer.tsx', 'utf8');
  assert.doesNotMatch(gamePlayer, /allow="[^"]*pointer-lock/);
});

test('the Krillion status line cannot stay on Loading forever', () => {
  // The embed does not post ready/start in every browser; the frame's own load
  // event must replace a stale loading line.
  assert.match(krillion, /frame\.addEventListener\('load'/);
  assert.match(krillion, /'Krillion loaded'/);
});
