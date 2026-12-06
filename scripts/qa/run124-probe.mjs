// Probe the launcher's own navigation path: synthetic message vs wired click.
import http from 'node:http';
import https from 'node:https';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = path.resolve('dist-bridge');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.webp': 'image/webp', '.mp4': 'video/mp4', '.avif': 'image/avif' };
function proxy(req, res) {
  const upstream = https.request({ host: 'everythingle.com', path: (req.url ?? '/').replace(/^\/gust-assets/, ''), method: req.method ?? 'GET', headers: { 'user-agent': 'geegle-probe', accept: req.headers.accept ?? '*/*' } }, (answer) => {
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
const shell = http.createServer(staticReply).listen(5006);
const gust = http.createServer(staticReply).listen(5007);
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.addInitScript(() => { try { localStorage.setItem('geegle-entry-ok', '1'); localStorage.setItem('geegle-library-notice-dismissed', '1'); localStorage.setItem('geegle-announcement-dismissed:guest', '1'); } catch {} });
const page = await context.newPage();
await page.goto('http://127.0.0.1:5006/', { waitUntil: 'networkidle' });
const box = page.getByRole('combobox').first();
if (await box.count()) { await box.fill('games'); await box.press('Enter'); }
await page.waitForTimeout(6000);
await page.getByRole('button', { name: /^got it$/i }).first().click({ timeout: 4000 }).catch(() => {});
await page.locator('[data-tab="apps"]').first().click({ timeout: 10000 });
await page.waitForTimeout(500);
await page.locator('[data-card-id]').filter({ hasText: 'Everythingle' }).first().click();
const guest = page.getByRole('button', { name: /continue as guest/i }).first();
if (await guest.count()) await guest.click({ timeout: 4000 }).catch(() => {});
await page.waitForTimeout(9000);
let shellFrame = page.frames().find((f) => f.url().includes('/apps/gust/everythingle.html'));
if (!shellFrame) {
  console.log('NO_SHELL', page.frames().map((f) => f.url().slice(0, 90)).join(' | '));
  console.log('PAGE_TEXT', (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ').slice(0, 260));
  await page.waitForTimeout(6000);
  shellFrame = page.frames().find((f) => f.url().includes('/apps/gust/everythingle.html'));
}
const wired = await shellFrame.evaluate(() => {
  const doc = document.querySelector('#frame').contentDocument;
  return { wired: Boolean(doc && doc.__geegleClickWired), hasTiles: doc ? doc.querySelectorAll('a.tile').length : 0 };
}).catch((error) => ({ failed: String(error).slice(0, 140) }));
console.log('WIRED', JSON.stringify(wired));
// A) synthetic message straight to the launcher's handler.
await shellFrame.evaluate(() => {
  window.dispatchEvent(new MessageEvent('message', { data: { t: 'n', u: 'https://everythingle.com/games/krillion/' } }));
});
await page.waitForTimeout(7000);
const afterMessage = await shellFrame.evaluate(() => {
  const frame = document.querySelector('#frame');
  const doc = frame.contentDocument;
  return { url: document.querySelector('#url')?.value ?? '', title: doc?.title ?? '', text: (doc?.body?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 100) };
}).catch((error) => ({ failed: String(error).slice(0, 140) }));
console.log('AFTER_MESSAGE', JSON.stringify(afterMessage));
// B) synthetic click dispatched on the first tile (no mouse): does the wire fire?
const synthetic = await shellFrame.evaluate(() => {
  const doc = document.querySelector('#frame').contentDocument;
  const tile = doc.querySelector('a.tile');
  if (!tile) return { failed: 'no tile' };
  const ev = new MouseEvent('click', { bubbles: true, cancelable: true, view: doc.defaultView });
  tile.dispatchEvent(ev);
  return { dispatched: true, defaultPrevented: ev.defaultPrevented, href: tile.getAttribute('data-gust-href') };
}).catch((error) => ({ failed: String(error).slice(0, 140) }));
console.log('SYNTHETIC_CLICK', JSON.stringify(synthetic));
await page.waitForTimeout(7000);
const afterClick = await shellFrame.evaluate(() => {
  const frame = document.querySelector('#frame');
  const doc = frame.contentDocument;
  return { url: document.querySelector('#url')?.value ?? '', title: doc?.title ?? '', text: (doc?.body?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 100) };
}).catch((error) => ({ failed: String(error).slice(0, 140) }));
console.log('AFTER_CLICK', JSON.stringify(afterClick));
await browser.close(); shell.close(); gust.close();
