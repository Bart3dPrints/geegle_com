// Run 12.4: the standalone Krillion application (krillion.cc) and the
// player/first-content milestones for both applications.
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
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.addInitScript(() => { try { localStorage.setItem('geegle-entry-ok', '1'); localStorage.setItem('geegle-library-notice-dismissed', '1'); localStorage.setItem('geegle-announcement-dismissed:guest', '1'); } catch {} });
const page = await context.newPage();
const results = [];
const check = (id, game, action, expected, actual, pass, shot) => results.push({ id, game, action, expected, actual, pass, shot });
const ms = () => Date.now();
await page.goto('http://127.0.0.1:5006/', { waitUntil: 'networkidle' });
const box = page.getByRole('combobox').first();
if (await box.count()) { await box.fill('games'); await box.press('Enter'); }
await page.waitForTimeout(6000);
await page.getByRole('button', { name: /^got it$/i }).first().click({ timeout: 4000 }).catch(() => {});
await page.locator('[data-tab="apps"]').first().click({ timeout: 10000 });
await page.waitForTimeout(400);
const openApp = async (name, marker) => {
  const started = ms();
  const cardLocator = page.locator('[data-card-id]').filter({ hasText: name }).first();
  await cardLocator.scrollIntoViewIfNeeded().catch(() => {});
  const card = await cardLocator.boundingBox();
  await page.mouse.click(card.x + card.width / 2, card.y + card.height / 2);
  const guest = page.getByRole('button', { name: /continue as guest/i }).first();
  if (await guest.count()) await guest.click({ timeout: 4000 }).catch(() => {});
  let frame = null;
  for (let i = 0; i < 60; i++) { frame = page.frames().find((f) => f.url().includes(marker)); if (frame) break; await page.waitForTimeout(100); }
  const playerMs = ms() - started;
  let readyMs = null;
  let state = null;
  if (frame) {
    for (let i = 0; i < 80; i++) {
      state = await frame.evaluate(() => {
        const f = document.querySelector('#frame');
        const doc = f.contentDocument;
        return { url: document.querySelector('#url')?.value ?? '', title: doc?.title ?? '', text: (doc?.body?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 160) };
      }).catch(() => null);
      if (state && /^https?:\/\//.test(state.url) && !state.url.includes(marker)) { readyMs = ms() - started; break; }
      await page.waitForTimeout(100);
    }
  }
  return { state, playerMs, readyMs, started };
};
const exitPlayer = async () => {
  const exit = page.getByRole('button', { name: 'Back to library' }).first();
  if (await exit.count()) await exit.click({ timeout: 3000 }).catch(() => {});
  for (let i = 0; i < 40; i++) { if (!(await page.locator('[data-external-player]').count())) break; await page.waitForTimeout(100); }
  await page.waitForTimeout(500);
};
const e = await openApp('Everythingle', '/apps/gust/everythingle.html');
let tiles = 0;
let tilesMs = null;
for (let i = 0; i < 200; i++) {
  const frame = page.frames().find((f) => f.url().includes('/apps/gust/everythingle.html'));
  if (frame) {
    const state = await frame.evaluate(() => ({ tiles: document.querySelector('#frame').contentDocument?.querySelectorAll('a.tile').length ?? 0 })).catch(() => null);
    if (state && state.tiles > 50) { tiles = state.tiles; tilesMs = ms() - e.started; break; }
  }
  await page.waitForTimeout(50);
}
check('P5', 'Everythingle', 'player visible / catalogue painted', 'usable catalogue', `player ${e.playerMs} ms, ${tiles} tiles at ${tilesMs ?? '?'} ms`, tiles > 50 && typeof tilesMs === 'number', '');
await exitPlayer();
const k = await openApp('Krillion', '/apps/gust/krillion.html');
await page.screenshot({ path: path.join(shots, 'krillion-app.png') });
const kOk = Boolean(k.state && k.state.url.includes('krillion.cc'));
check('A07', 'Krillion (krillion.cc)', 'open from Geegle Apps', 'the official Krillion application', `${k.state?.url || '?'} | ${k.state?.title || '?'}`, kOk, 'krillion-app.png');
check('P4', 'Krillion (krillion.cc)', 'player visible / first content', 'usable interface', `player ${k.playerMs} ms, destination ${k.readyMs ?? '?'} ms`, kOk && typeof k.readyMs === 'number', 'krillion-app.png');
await exitPlayer();
const b = await openApp('Krillion Backup', '/apps/gust/krillion-backup.html');
const bOk = Boolean(b.state && b.state.url.includes('krillionunlimited.org'));
check('P2', 'Krillion Backup', 'player visible / first content', 'rendered backup interface', `player ${b.playerMs} ms, destination ${b.readyMs ?? '?'} ms`, bOk && typeof b.readyMs === 'number', '');
await writeFile(path.join(shots, 'results-krillion-app.json'), JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2));
console.log('APP', JSON.stringify(results.map((r) => [r.id, r.pass ? 'PASS' : 'FAIL', r.actual.slice(0, 130)])));
console.log('SUMMARY', `${results.length} checks, ${results.filter((r) => r.pass).length} PASS, ${results.filter((r) => !r.pass).length} FAIL`);
await browser.close(); shell.close(); gust.close();
process.exit(results.some((r) => !r.pass) ? 1 : 0);
