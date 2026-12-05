import http from 'node:http';
import https from 'node:https';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';
const root = path.resolve('dist-bridge');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };
const serve = (req, res) => { (async () => { const url = decodeURIComponent((req.url ?? '/').split('?')[0]); for (const file of [path.join(root, url), path.join(root, url, 'index.html'), path.join(root, `${url}.html`)]) { try { const body = await readFile(file); res.setHeader('Content-Type', types[path.extname(file)] ?? 'application/octet-stream'); res.writeHead(200); res.end(body); return; } catch {} } res.writeHead(404); res.end('x'); })(); };
const shell = http.createServer(serve).listen(5004);
const gust = http.createServer(serve).listen(5005);
let hits = 0;
const proxy = http.createServer((req, res) => { hits += 1; const upstream = https.request({ host: 'everythingle.com', path: (req.url ?? '/').replace(/^\/gust-assets/, ''), method: 'GET', headers: { 'user-agent': 'audit' } }, (a) => { res.writeHead(a.statusCode ?? 502, { 'content-type': a.headers['content-type'] ?? 'application/octet-stream' }); a.pipe(res); }); upstream.on('error', () => { res.writeHead(502); res.end('x'); }); upstream.end(); }).listen(5006);
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.addInitScript(() => {
  window.__seen = [];
  window.addEventListener('message', (event) => {
    const data = event.data;
    if (data && data.t === 'q') {
      const frames = [...document.querySelectorAll('iframe')];
      window.__seen.push({ url: String(data.url).slice(0, 60), fromFrame: frames.some((f) => f.contentWindow === event.source), frames: frames.length });
    }
  });
  try { localStorage.setItem('geegle-entry-ok', '1'); localStorage.setItem('geegle-library-notice-dismissed', '1'); localStorage.setItem('geegle-announcement-dismissed:guest', '1'); } catch {}
});
const page = await context.newPage();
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
await page.waitForTimeout(12000);
const seen = await page.evaluate(() => ({ seen: (window.__seen ?? []).slice(0, 4), count: (window.__seen ?? []).length, iframes: document.querySelectorAll('iframe').length }));
console.log('SEEN', JSON.stringify(seen));
console.log('PROXY_HITS', hits);
await browser.close(); shell.close(); gust.close(); proxy.close();
