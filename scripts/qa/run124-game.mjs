// Geegle acceptance: open Everythingle from the built site, click real game
// cards with the mouse, and report which game actually opens.
import http from 'node:http';
import https from 'node:https';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = path.resolve('dist-bridge');
const shotDir = process.env.SHOT_DIR || '/tmp/g124';
const title = process.argv[2] || 'Krillion';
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
const shellFrame = page.frames().find((f) => f.url().includes('/apps/gust/everythingle.html'));
const tiles = await shellFrame.evaluate(() => {
  const doc = document.querySelector('#frame').contentDocument;
  return [...doc.querySelectorAll('a.tile')].map((a) => ({ text: a.textContent.trim().replace(/\s+/g, ' ').slice(0, 30), href: a.getAttribute('data-gust-href') || a.getAttribute('href') })).slice(0, 12);
}).catch((error) => ({ failed: String(error).slice(0, 120) }));
console.log('TILES', JSON.stringify(tiles));
const tile = await shellFrame.evaluate((wanted) => {
  const doc = document.querySelector('#frame').contentDocument;
  const anchors = [...doc.querySelectorAll('a.tile')];
  const match = anchors.find((a) => (a.textContent || '').toLowerCase().includes(wanted.toLowerCase())) || anchors.find((a) => /\/games\//.test(a.getAttribute('data-gust-href') || ''));
  if (!match) return null;
  const frameRect = document.querySelector('#frame').getBoundingClientRect();
  const rect = match.getBoundingClientRect();
  return { x: frameRect.left + rect.left + rect.width / 2, y: frameRect.top + rect.top + rect.height / 2, label: (match.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40), dest: match.getAttribute('data-gust-href') };
}, title).catch((error) => ({ failed: String(error).slice(0, 120) }));
console.log('CLICK', JSON.stringify(tile));
if (!tile || tile.failed) { await page.screenshot({ path: path.join(shotDir, 'no-tile.png') }); await browser.close(); shell.close(); gust.close(); process.exit(2); }
await page.mouse.click(tile.x, tile.y);
await page.waitForTimeout(9000);
const after = await shellFrame.evaluate(() => {
  const frame = document.querySelector('#frame');
  const doc = frame.contentDocument;
  return { url: document.querySelector('#url')?.value ?? '', src: (frame.getAttribute('src') || '').slice(0, 60), title: doc?.title ?? '', text: (doc?.body?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 120) };
}).catch((error) => ({ failed: String(error).slice(0, 140) }));
console.log('AFTER', JSON.stringify(after));
console.log('FRAMES', page.frames().map((f) => f.url().slice(0, 70)).join(' | '));
await page.screenshot({ path: path.join(shotDir, `game-${title.toLowerCase().replace(/\W+/g, '-')}.png`) });
await browser.close(); shell.close(); gust.close();
