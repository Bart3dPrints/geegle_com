// Run 12.4: repeated launches — open Everythingle, exit, open Krillion, exit,
// open Everythingle again, and check the catalogue still paints.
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
const check = (id, action, expected, actual, pass, shot) => results.push({ id, action, expected, actual, pass, shot });
const ms = () => Date.now();
await page.goto('http://127.0.0.1:5006/', { waitUntil: 'networkidle' });
const box = page.getByRole('combobox').first();
if (await box.count()) { await box.fill('games'); await box.press('Enter'); }
await page.waitForTimeout(6000);
await page.getByRole('button', { name: /^got it$/i }).first().click({ timeout: 4000 }).catch(() => {});
await page.locator('[data-tab="apps"]').first().click({ timeout: 10000 });
await page.waitForTimeout(300);
const open = async (name, marker) => {
  const started = ms();
  const card = await page.locator('[data-card-id]').filter({ hasText: name }).first().boundingBox();
  await page.mouse.click(card.x + card.width / 2, card.y + card.height / 2);
  const guest = page.getByRole('button', { name: /continue as guest/i }).first();
  if (await guest.count()) await guest.click({ timeout: 4000 }).catch(() => {});
  let frame = null;
  for (let i = 0; i < 120; i++) { frame = page.frames().find((f) => f.url().includes(marker)); if (frame) break; await page.waitForTimeout(50); }
  const playerMs = ms() - started;
  let tiles = 0;
  let ready = false;
  for (let i = 0; i < 160; i++) {
    if (frame) {
      const state = await frame.evaluate(() => ({ tiles: document.querySelector('#frame').contentDocument?.querySelectorAll('a.tile').length ?? 0, url: document.querySelector('#url')?.value ?? '' })).catch(() => null);
      if (state && state.tiles > 50) { tiles = state.tiles; ready = true; break; }
    }
    await page.waitForTimeout(50);
  }
  return { playerMs, tiles, ready, readyMs: ms() - started };
};
const exitPlayer = async () => {
  // The player's Exit is the ArrowLeft control labelled "Back to library";
  // the other "Exit*" label toggles fullscreen and must not be pressed here.
  const exit = page.getByRole('button', { name: 'Back to library' }).first();
  if (await exit.count()) await exit.click({ timeout: 3000 }).catch(() => {});
  for (let i = 0; i < 40; i++) {
    if (!(await page.locator('[data-external-player]').count())) break;
    await page.waitForTimeout(100);
  }
  await page.waitForTimeout(600);
};
const first = await open('Everythingle', '/apps/gust/everythingle.html');
check('A18a', 'open Everythingle (first launch)', '58 tiles', `${first.tiles} tiles, player ${first.playerMs} ms, ready ${first.readyMs} ms`, first.ready, '');
let entered = false;
let left = false;
const fs = page.getByRole('button', { name: 'Fullscreen', exact: true }).first();
if (await fs.count()) {
  await fs.click({ timeout: 3000 }).catch(() => {});
  for (let i = 0; i < 20; i++) { entered = await page.evaluate(() => Boolean(document.fullscreenElement)); if (entered) break; await page.waitForTimeout(100); }
  const fsExit = page.getByRole('button', { name: 'Exit fullscreen', exact: true }).first();
  if (await fsExit.count()) await fsExit.click({ timeout: 3000 }).catch(() => {});
  for (let i = 0; i < 20; i++) { left = await page.evaluate(() => !document.fullscreenElement); if (left) break; await page.waitForTimeout(100); }
}
check('A18d', 'Fullscreen control on the player', 'enters and leaves fullscreen', `entered ${entered}, left ${left}`, entered && left, '');
await page.screenshot({ path: path.join(shots, 'reopen-first.png') });
await exitPlayer();
const krillion = await open('Krillion Backup', '/apps/gust/krillion-backup.html');
const krUrl = await (async () => { const f = page.frames().find((x) => x.url().includes('/apps/gust/krillion-backup.html')); return f ? f.evaluate(() => document.querySelector('#url')?.value ?? '').catch(() => '') : ''; })();
check('A18b', 'open Krillion Backup after Everythingle', 'krillionunlimited.org', `${krUrl}, player ${krillion.playerMs} ms`, krUrl.includes('krillionunlimited.org'), '');
await exitPlayer();
const again = await open('Everythingle', '/apps/gust/everythingle.html');
check('A18c', 'open Everythingle again after Exit', '58 tiles', `${again.tiles} tiles, player ${again.playerMs} ms, ready ${again.readyMs} ms`, again.ready, 'reopen-second.png');
await page.screenshot({ path: path.join(shots, 'reopen-second.png') });
await writeFile(path.join(shots, 'results-reopen.json'), JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2));
console.log('REOPEN', JSON.stringify(results.map((r) => [r.id, r.pass ? 'PASS' : 'FAIL', r.actual])));
console.log('SUMMARY', `${results.length} checks, ${results.filter((r) => r.pass).length} PASS, ${results.filter((r) => !r.pass).length} FAIL`);
await browser.close(); shell.close(); gust.close();
process.exit(results.some((r) => !r.pass) ? 1 : 0);
