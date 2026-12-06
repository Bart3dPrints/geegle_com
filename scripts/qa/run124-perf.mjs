// Run 12.4: cold/warm milestones for Everythingle and Krillion, each in a
// fresh context, in the production-shaped build.
import http from 'node:http';
import https from 'node:https';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = path.resolve('dist-bridge');
const shots = process.env.SHOT_DIR || '/tmp/g124/shots';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.webp': 'image/webp', '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.avif': 'image/avif' };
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
const ms = () => Date.now();
const results = [];
const measure = async (name, marker, expectUrl, expectTiles, expectText) => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(() => { try { localStorage.setItem('geegle-entry-ok', '1'); localStorage.setItem('geegle-library-notice-dismissed', '1'); localStorage.setItem('geegle-announcement-dismissed:guest', '1'); } catch {} });
  const page = await context.newPage();
  const t0 = ms();
  await page.goto('http://127.0.0.1:5006/', { waitUntil: 'networkidle' });
  const box = page.getByRole('combobox').first();
  if (await box.count()) { await box.fill('games'); await box.press('Enter'); }
  await page.waitForTimeout(6000);
  await page.getByRole('button', { name: /^got it$/i }).first().click({ timeout: 4000 }).catch(() => {});
  const libraryMs = ms() - t0;
  await page.locator('[data-tab="apps"]').first().click({ timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(300);
  const started = ms();
  const card = await page.locator('[data-card-id]').filter({ hasText: name }).first().boundingBox();
  await page.mouse.click(card.x + card.width / 2, card.y + card.height / 2);
  const guest = page.getByRole('button', { name: /continue as guest/i }).first();
  if (await guest.count()) await guest.click({ timeout: 4000 }).catch(() => {});
  let frame = null;
  for (let i = 0; i < 120; i++) { frame = page.frames().find((f) => f.url().includes(marker)); if (frame) break; await page.waitForTimeout(50); }
  const playerMs = ms() - started;
  let usableMs = null;
  let shape = null;
  if (frame) {
    for (let i = 0; i < 200; i++) {
      shape = await frame.evaluate(() => {
        const f = document.querySelector('#frame');
        const doc = f.contentDocument;
        return { url: document.querySelector('#url')?.value ?? '', tiles: doc ? doc.querySelectorAll('a.tile').length : 0, text: (doc?.body?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 200) };
      }).catch(() => null);
      const ready = shape && shape.url.includes(expectUrl) && (expectTiles === 0 || shape.tiles >= expectTiles) && (!expectText || shape.text.includes(expectText));
      if (ready) { usableMs = ms() - started; break; }
      await page.waitForTimeout(50);
    }
  }
  const state = await frame?.evaluate(() => ({ url: document.querySelector('#url')?.value ?? '', text: (document.querySelector('#frame').contentDocument?.body?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 100) })).catch(() => null);
  await page.screenshot({ path: path.join(shots, `perf-${name.toLowerCase().replace(/\W+/g, '-')}.png`) });
  results.push({ app: name, libraryMs, playerMs, usableMs, shape, state });
  await context.close();
};
for (let run = 0; run < 2; run++) await measure('Everythingle', '/apps/gust/everythingle.html', 'https://everythingle.com/', 40, 'Krillion');
for (let run = 0; run < 2; run++) await measure('Krillion', '/apps/gust/krillion.html', 'https://krillion.cc/', 0, 'Krillion');
await measure('Krillion Backup', '/apps/gust/krillion-backup.html', 'https://krillionunlimited.org/', 0, 'KRILLION');
await writeFile(path.join(shots, 'results-perf.json'), JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2));
console.log('PERF', JSON.stringify(results));
await browser.close(); shell.close(); gust.close();
