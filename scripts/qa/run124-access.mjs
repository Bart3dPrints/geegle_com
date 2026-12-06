// Can the launcher reach the proxied page's DOM? (same-origin blob + allow-same-origin)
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
await page.goto('http://127.0.0.1:5004/', { waitUntil: 'networkidle' });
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
const shellFrame = page.frames().find((f) => f.url().includes('/apps/gust/everythingle.html'));
const access = await shellFrame.evaluate(() => {
  const frame = document.querySelector('#frame');
  const out = { frameSrc: (frame?.getAttribute('src') ?? '').slice(0, 70), canRead: false, tiles: 0, gustAnchors: 0, error: null };
  try {
    const doc = frame.contentDocument;
    out.canRead = Boolean(doc);
    out.tiles = doc ? doc.querySelectorAll('a.tile').length : 0;
    out.gustAnchors = doc ? [...doc.querySelectorAll('a.tile')].filter((a) => a.getAttribute('data-gust-href')).length : 0;
    // Does the launcher's go() exist and does the frame have a load hook?
    out.hasGo = typeof window.go === 'function';
    out.hasLoadHook = typeof frame.onload === 'function';
  } catch (error) {
    out.error = String(error).slice(0, 160);
  }
  return out;
}).catch((error) => ({ failed: String(error).slice(0, 160) }));
console.log('ACCESS', JSON.stringify(access));
await browser.close(); shell.close(); gust.close();
