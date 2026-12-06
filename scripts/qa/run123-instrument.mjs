// Instrument the grid page's click path before clicking a tile.
import http from 'node:http';
import https from 'node:https';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = path.resolve('dist-bridge');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.webp': 'image/webp', '.mp4': 'video/mp4', '.avif': 'image/avif' };
function proxy(req, res) {
  const upstream = https.request({ host: 'everythingle.com', path: (req.url ?? '/').replace(/^\/gust-assets/, ''), method: req.method ?? 'GET', headers: { 'user-agent': 'geegle-acceptance', accept: req.headers.accept ?? '*/*' } }, (answer) => {
    const headers = { ...answer.headers }; delete headers['content-encoding']; delete headers['transfer-encoding'];
    res.writeHead(answer.statusCode ?? 502, headers); answer.pipe(res);
  });
  upstream.on('error', () => { res.writeHead(502); res.end('x'); });
  req.pipe(upstream);
}
function staticReply(req, res) {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
  if (url.startsWith('/gust-assets/')) return proxy(req, res);
  (async () => {
    for (const file of [path.join(root, url), path.join(root, url, 'index.html'), path.join(root, `${url}.html`)]) {
      try { const body = await readFile(file); res.setHeader('Content-Type', types[path.extname(file)] ?? 'application/octet-stream'); res.writeHead(200); res.end(body); return; } catch { /* next */ }
    }
    res.writeHead(404); res.end('x');
  })();
}
const shell = http.createServer(staticReply).listen(5004);
const gust = http.createServer(staticReply).listen(5005);
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.addInitScript(() => { try { localStorage.setItem('geegle-entry-ok', '1'); localStorage.setItem('geegle-library-notice-dismissed', '1'); localStorage.setItem('geegle-announcement-dismissed:guest', '1'); } catch {} });
const page = await context.newPage();
page.on('console', (m) => console.log('CONSOLE', m.type(), m.text().slice(0, 200)));
page.on('pageerror', (e) => console.log('PAGEERROR', String(e).slice(0, 300)));
page.on('requestfailed', (r) => console.log('REQFAIL', r.url().slice(0, 120), r.failure()?.errorText ?? ''));
await page.goto('http://127.0.0.1:5004/', { waitUntil: 'networkidle' });
const field = page.getByRole('combobox', { name: /search the web/i }).first();
if (await field.count()) { await field.fill('games'); await field.press('Enter'); }
await page.waitForFunction(() => !document.querySelector('main')?.classList.contains('invisible'), null, { timeout: 30000 });
await page.getByRole('button', { name: /^got it$/i }).first().click({ timeout: 5000 }).catch(() => {});
await page.locator('[data-tab="apps"]').first().click({ timeout: 10000 });
await page.waitForTimeout(300);
await page.locator('[data-card-id]').filter({ hasText: 'Everythingle' }).first().click();
const guest = page.getByRole('button', { name: /continue as guest/i }).first();
if (await guest.count()) await guest.click({ timeout: 5000 }).catch(() => {});
await page.waitForTimeout(9000);

const app = page.frames().find((f) => f.url().startsWith('blob:'));
const shellFrame = page.frames().find((f) => f.url().includes('/apps/gust/'));
console.log('APP', app?.url().slice(0, 60));
console.log('SHELL', shellFrame?.url().slice(0, 70));
const state = await app.evaluate(() => {
  const out = { scripts: [], injectedText: null, hasRouter: false, anchor: null, parentKeys: [] };
  for (const node of document.querySelectorAll('script')) {
    const text = node.textContent ?? '';
    out.scripts.push({ injected: node.getAttribute('data-gust-injected'), length: text.length, postsN: text.includes("t:'n'") || text.includes('t: \'n\'') || text.includes('"t":"n"') ? 'yes' : 'no' });
    if (node.getAttribute('data-gust-injected')) out.injectedText = text.slice(0, 400);
  }
  const anchor = document.querySelector('a.tile');
  out.anchor = anchor ? { href: anchor.getAttribute('href'), gust: anchor.getAttribute('data-gust-href'), sandbox: anchor.ownerDocument?.defaultView?.frameElement?.getAttribute('sandbox') ?? 'no-frameElement' } : 'missing';
  out.hasRouter = typeof window.__gustRouter;
  out.frameElement = (() => { try { return window.frameElement?.getAttribute('sandbox') ?? 'none'; } catch (error) { return String(error).slice(0, 80); } })();
  (window.__calls = []);
  try {
    const original = window.parent.postMessage.bind(window.parent);
    window.parent.postMessage = (...args) => { window.__calls.push(args.map((a) => String(a).slice(0, 120))); };
  } catch (error) { out.postMessagePatch = String(error).slice(0, 120); }
  document.addEventListener('click', (event) => {
    const anchor = event.target && event.target.closest ? event.target.closest('a,area') : null;
    window.__calls.push(['listener', anchor ? (anchor.getAttribute('data-gust-href') || anchor.getAttribute('href') || 'none') : 'no anchor', String(event.defaultPrevented)]);
  }, true);
  return out;
}).catch((error) => ({ failed: String(error).slice(0, 200) }));
console.log('STATE', JSON.stringify(state).slice(0, 2200));
const tile = app.locator('a.tile').filter({ hasText: /Krillion Unlimited/ }).first();
await tile.click({ timeout: 5000 }).catch((error) => console.log('CLICKERR', String(error).slice(0, 200)));
await page.waitForTimeout(4000);
console.log('CALLS', JSON.stringify(await app.evaluate(() => window.__calls).catch(() => null)).slice(0, 1200));
console.log('SHELL TABS', JSON.stringify(await shellFrame.evaluate(() => ({ tabs: (window.tabs ?? []).map((t) => ({ id: t.id, url: String(t.url).slice(0, 60) })), frame: (document.querySelector('#frame')?.getAttribute('src') ?? '').slice(0, 70) })).catch(() => null)));
await page.screenshot({ path: '/tmp/g121/instrument.png' });
await browser.close(); shell.close(); gust.close();
