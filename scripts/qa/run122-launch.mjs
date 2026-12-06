// Probe the tile-launch path in the built player.
//
//   node scripts/qa/run122-launch.mjs   (requires dist-bridge)
//
// It measures the shell (the tabbed GUST browser), clicks the Krillion tile
// with a real mouse and records what the shell does: tab list before/after,
// the #frame destination, console messages, page errors and failed requests.
import http from 'node:http';
import https from 'node:https';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = path.resolve('dist-bridge');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.webp': 'image/webp', '.mp4': 'video/mp4', '.avif': 'image/avif' };

function proxy(req, res) {
  const upstream = https.request({ host: 'everythingle.com', path: (req.url ?? '/').replace(/^\/gust-assets/, ''), method: req.method ?? 'GET', headers: { 'user-agent': 'geegle-acceptance', accept: req.headers.accept ?? '*/*' } }, (answer) => {
    const headers = { ...answer.headers };
    delete headers['content-encoding'];
    delete headers['transfer-encoding'];
    res.writeHead(answer.statusCode ?? 502, headers);
    answer.pipe(res);
  });
  upstream.on('error', () => { res.writeHead(502); res.end('proxy failed'); });
  req.pipe(upstream);
}

function staticReply(req, res) {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
  if (url.startsWith('/gust-assets/')) return proxy(req, res);
  (async () => {
    for (const file of [path.join(root, url), path.join(root, url, 'index.html'), path.join(root, `${url}.html`)]) {
      try {
        const body = await readFile(file);
        res.setHeader('Content-Type', types[path.extname(file)] ?? 'application/octet-stream');
        res.writeHead(200);
        res.end(body);
        return;
      } catch { /* next */ }
    }
    res.writeHead(404);
    res.end('not found');
  })();
}

const shell = http.createServer(staticReply).listen(5004);
const gust = http.createServer(staticReply).listen(5005);

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.addInitScript(() => {
  try {
    localStorage.setItem('geegle-entry-ok', '1');
    localStorage.setItem('geegle-library-notice-dismissed', '1');
    localStorage.setItem('geegle-announcement-dismissed:guest', '1');
  } catch { /* new tab */ }
});
const page = await context.newPage();
const logs = [];
page.on('console', (message) => logs.push(`[console.${message.type()}] ${message.text().slice(0, 240)}`));
page.on('pageerror', (error) => logs.push(`[pageerror] ${String(error).slice(0, 320)}`));
page.on('requestfailed', (request) => logs.push(`[requestfailed] ${request.url().slice(0, 140)} ${request.failure()?.errorText ?? ''}`));

await page.goto('http://127.0.0.1:5004/', { waitUntil: 'networkidle' });
const field = page.getByRole('combobox', { name: /search the web/i }).first();
if (await field.count()) {
  await field.fill('games');
  await field.press('Enter');
}
await page.waitForFunction(() => !document.querySelector('main')?.classList.contains('invisible'), null, { timeout: 30000 });
await page.getByRole('button', { name: /^got it$/i }).first().click({ timeout: 5000 }).catch(() => {});
await page.locator('[data-tab="apps"]').first().click({ timeout: 10000 });
await page.waitForTimeout(300);
await page.locator('[data-card-id]').filter({ hasText: 'Everythingle' }).first().click();
const guest = page.getByRole('button', { name: /continue as guest/i }).first();
if (await guest.count()) await guest.click({ timeout: 5000 }).catch(() => {});
await page.waitForTimeout(9000);

const outer = page.frames().find((frame) => frame.url().includes('/apps/gust/everythingle.html'));
const app = page.frames().find((frame) => frame.url().startsWith('blob:'));
if (!outer || !app) {
  console.log('missing frames', page.frames().map((frame) => frame.url().slice(0, 60)));
  process.exit(1);
}

const shellState = () => outer.evaluate(() => ({
  tabs: (window.tabs ?? []).map((tab) => ({ id: tab.id, title: tab.title, url: String(tab.url).slice(0, 80) })),
  frame: (document.querySelector('#frame')?.getAttribute('src') ?? '').slice(0, 80),
  overlay: document.querySelector('#overlayText')?.textContent ?? null,
  url: document.querySelector('#url')?.value ?? null,
}));

logs.length = 0;
const before = await shellState().catch(() => null);
console.log('SHELL BEFORE', JSON.stringify(before));

const probe = await app.evaluate(() => {
  const out = { parentSameOrigin: null, patched: false, messages: [], listener: null, tileOnclick: null, tileListenersStyle: null };
  try { out.parentSameOrigin = window.parent.location.href; } catch (error) { out.parentSameOrigin = String(error).slice(0, 60); }
  try { window.parent.postMessage = (...args) => { out.messages.push(args.map((a) => String(a).slice(0, 80))); }; out.patched = true; } catch (error) { out.patched = String(error).slice(0, 80); }
  window.addEventListener('message', (event) => out.listener = String(event.data).slice(0, 80));
  out.tileOnclick = document.querySelector('a.tile')?.getAttribute('onclick');
  out.scripts = [...document.querySelectorAll('script')].map((n) => ({ injected: n.getAttribute('data-gust-injected'), len: (n.textContent || '').length })).slice(0, 12);
  window.__probe = out;
  return out;
}).catch((error) => ({ failed: String(error).slice(0, 120) }));
console.log('PROBE', JSON.stringify(probe));
const tile = app.locator('a.tile').filter({ hasText: /Krillion Unlimited/ }).first();
console.log('tile count', await app.locator('a.tile').count(), 'target', (await tile.textContent({ timeout: 5000 }).catch(() => null))?.replace(/\s+/g, ' ').trim());
await tile.click({ timeout: 5000 }).catch((error) => logs.push(`[click error] ${String(error).slice(0, 240)}`));
await page.waitForTimeout(6000);
console.log('PROBE AFTER', JSON.stringify(await app.evaluate(() => window.__probe).catch(() => null)));

const after = await shellState().catch(() => null);
console.log('SHELL AFTER', JSON.stringify(after));
console.log('LOGS', JSON.stringify(logs.slice(0, 20), null, 1));
console.log('FRAMES', page.frames().map((frame) => frame.url().slice(0, 70)));
await page.screenshot({ path: '/tmp/g121/launch-after.png' });
await browser.close();
shell.close();
gust.close();
