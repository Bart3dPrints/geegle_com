// Why does Krillion Backup's dive say "Couldn't load the dive"?
import http from 'node:http';
import https from 'node:https';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = path.resolve('dist-bridge');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.webp': 'image/webp', '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.avif': 'image/avif' };
function proxy(req, res) {
  // The dummy origin mirrors everythingle.com; the real destination page is
  // fetched by the launcher through its own WISP/proxy engine.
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
const shell = http.createServer(staticReply).listen(5006);
const gust = http.createServer(staticReply).listen(5007);
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.addInitScript(() => { try { localStorage.setItem('geegle-entry-ok', '1'); localStorage.setItem('geegle-library-notice-dismissed', '1'); localStorage.setItem('geegle-announcement-dismissed:guest', '1'); } catch {} });
const page = await context.newPage();
const failed = [];
const consoleLog = [];
const requests = [];
page.on('request', (req) => { if (!/\.(css|js|woff2|png|svg|jpg|webp|mp4|avif)$/.test(req.url())) requests.push(req.url().slice(0, 140)); });
page.on('requestfailed', (req) => failed.push({ url: req.url().slice(0, 140), error: req.failure()?.errorText }));
page.on('console', (msg) => consoleLog.push(msg.text().slice(0, 200)));
await page.goto('http://127.0.0.1:5006/', { waitUntil: 'networkidle' });
const box = page.getByRole('combobox').first();
if (await box.count()) { await box.fill('games'); await box.press('Enter'); }
await page.waitForTimeout(6000);
await page.getByRole('button', { name: /^got it$/i }).first().click({ timeout: 4000 }).catch(() => {});
await page.locator('[data-tab="apps"]').first().click({ timeout: 10000 });
await page.waitForTimeout(300);
const card = await page.locator('[data-card-id]').filter({ hasText: 'Krillion Backup' }).first().boundingBox();
await page.mouse.click(card.x + card.width / 2, card.y + card.height / 2);
const guest = page.getByRole('button', { name: /continue as guest/i }).first();
if (await guest.count()) await guest.click({ timeout: 4000 }).catch(() => {});
let frame = null;
for (let i = 0; i < 80; i++) { frame = page.frames().find((f) => f.url().includes('/apps/gust/krillion-backup.html')); if (frame) break; await page.waitForTimeout(100); }
await page.waitForTimeout(8000);
const state = await frame.evaluate(() => {
  const doc = document.querySelector('#frame').contentDocument;
  return { url: document.querySelector('#url')?.value ?? '', text: (doc?.body?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 220) };
});
console.log('STATE', JSON.stringify(state.text.slice(0, 140)), state.url);
console.log('REQUESTS', JSON.stringify(requests.slice(-20)));
console.log('ALL_CONSOLE', JSON.stringify(consoleLog.slice(-14)));
console.log('FAILED', JSON.stringify(failed.slice(-12)));
console.log('CONSOLE', JSON.stringify(consoleLog.filter((t) => /error|fail|cors|block/i.test(t)).slice(-8)));
const reload = page.getByRole('button', { name: /^reload$/i }).first();
console.log('RELOAD_BUTTON', await reload.count());
await browser.close(); shell.close(); gust.close();
