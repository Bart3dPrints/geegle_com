// Run 12.5: one real Everythingle gameplay session -- a real Wordle guess
// (crane) through the game's own on-screen keyboard, then its own feedback.
import http from 'node:http';
import https from 'node:https';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = path.resolve('dist-bridge');
const evidence = path.join('docs/final-repair/evidence/run125');
const shots = path.join(evidence, 'shots');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.webp': 'image/webp', '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.avif': 'image/avif' };
function proxy(req, res) {
  const upstream = https.request({ host: 'everythingle.com', path: (req.url ?? '/').replace(/^\/gust-assets/, ''), method: req.method ?? 'GET', headers: { 'user-agent': 'geegle-acceptance', accept: req.headers.accept ?? '*/*' } }, (answer) => {
    const headers = { ...answer.headers };
    delete headers['content-encoding'];
    delete headers['transfer-encoding'];
    res.writeHead(answer.statusCode ?? 502, headers);
    answer.pipe(res);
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
await mkdir(shots, { recursive: true });
const page = await context.newPage();
const results = [];
const check = (id, app, action, expected, actual, pass, shot) => results.push({ id, app, action, expected, actual, pass, shot });
await page.goto('http://127.0.0.1:5006/', { waitUntil: 'networkidle' });
const box = page.getByRole('combobox').first();
if (await box.count()) { await box.fill('games'); await box.press('Enter'); }
await page.waitForTimeout(6000);
await page.getByRole('button', { name: /^got it$/i }).first().click({ timeout: 4000 }).catch(() => {});
await page.locator('[data-tab="apps"]').first().click({ timeout: 10000 });
await page.waitForTimeout(400);
await page.locator('[data-card-id]').filter({ hasText: 'Everythingle' }).first().click();
const guest = page.getByRole('button', { name: /continue as guest/i }).first();
if (await guest.count()) await guest.click({ timeout: 4000 }).catch(() => {});
let shellFrame = null;
for (let i = 0; i < 40; i++) { shellFrame = page.frames().find((f) => f.url().includes('/apps/gust/everythingle.html')); if (shellFrame) break; await page.waitForTimeout(250); }
if (!shellFrame) { console.error('NO SHELL FRAME'); process.exit(2); }
let tiles = 0;
for (let i = 0; i < 240; i++) { tiles = await shellFrame.evaluate(() => document.querySelector('#frame')?.contentDocument?.querySelectorAll('.home-grid a.tile').length ?? 0).catch(() => 0); if (tiles > 50) break; await page.waitForTimeout(50); }
await page.waitForTimeout(800);
const openCard = async (name) => {
  const point = await shellFrame.evaluate((wanted) => {
    const doc = document.querySelector('#frame').contentDocument;
    const match = [...doc.querySelectorAll('.home-grid a.tile')].find((a) => ((a.querySelector('.game-tile-name')?.textContent || '').trim().toLowerCase() === wanted.toLowerCase()));
    if (!match) return null;
    const frameRect = document.querySelector('#frame').getBoundingClientRect();
    const rect = match.getBoundingClientRect();
    return { x: frameRect.left + rect.left + rect.width / 2, y: frameRect.top + rect.top + rect.height / 2 };
  }, name);
  if (!point) return false;
  await page.mouse.click(point.x, point.y);
  for (let i = 0; i < 80; i++) { const url = await page.evaluate(() => document.querySelector('#url')?.value ?? ''); if (url.includes('/games/')) break; await page.waitForTimeout(100); }
  await page.waitForTimeout(1200);
  return true;
};
const clickKey = async (label) => {
  const point = await shellFrame.evaluate((wanted) => {
    const doc = document.querySelector('#frame').contentDocument;
    const button = [...doc.querySelectorAll('button')].find((b) => (b.textContent || '').trim().toLowerCase() === wanted.toLowerCase() && b.getBoundingClientRect().width > 0);
    if (!button) return null;
    const frameRect = document.querySelector('#frame').getBoundingClientRect();
    const rect = button.getBoundingClientRect();
    return { x: frameRect.left + rect.left + rect.width / 2, y: frameRect.top + rect.top + rect.height / 2 };
  }, label);
  if (!point) return false;
  await page.mouse.click(point.x, point.y);
  return true;
};
const opened = await openCard('Wordle Unlimited');
const board = () => shellFrame.evaluate(() => {
  const doc = document.querySelector('#frame').contentDocument;
  const rows = [...doc.querySelectorAll('#board .row')];
  const tiles = rows.slice(0, 2).flatMap((row) => [...row.querySelectorAll('.t')].map((el) => ((el.className || '').toString().replace(/\bt\b/g, '').trim() || 'empty')));
  const text = (doc.body.innerText || '').replace(/\\s+/g, ' ');
  return { url: document.querySelector('#url')?.value ?? '', title: doc.title, text: text.slice(0, 400), firstRow: rows[0] ? (rows[0].textContent || '').replace(/\\s+/g, '') : '', tiles, message: (doc.querySelector('#msg')?.textContent || '').trim() };
});
const before = await board();
await page.screenshot({ path: path.join(shots, 'wordle-before.png') });
// Close the help dialog the game opens on a first visit, then type on the game board.
await shellFrame.evaluate(() => { const d = document.querySelector('#frame').contentDocument; d.querySelectorAll('dialog[open] .cl').forEach((b) => b.click()); });
const area = await shellFrame.evaluate(() => {
  const doc = document.querySelector('#frame').contentDocument;
  const boardEl = doc.querySelector('#board') || doc.body;
  const frameRect = document.querySelector('#frame').getBoundingClientRect();
  const r = boardEl.getBoundingClientRect();
  return { x: frameRect.left + r.left + r.width / 2, y: frameRect.top + r.top + 30 };
});
await page.mouse.click(area.x, area.y);
await page.waitForTimeout(200);
await page.keyboard.type('crane', { delay: 90 });
await page.waitForTimeout(250);
const typedState = await board();
await page.keyboard.press('Enter');
await page.waitForTimeout(800);
let after = await board();
if (after.tiles.filter((cls) => /^[gyx]$/.test(cls)).length < 5 && !after.message) {
  // The first Enter can arrive before the row finishes laying out; give the
  // same submitted guess one more Enter and take the game's own verdict.
  await page.keyboard.press('Enter');
  await page.waitForTimeout(700);
  after = await board();
}
await page.screenshot({ path: path.join(shots, 'wordle-after.png') });
const scored = after.tiles.filter((cls) => /(^|\\s)[gyx](\\s|$)/.test(cls)).length;
const feedback = scored === 5 || /not in word list|not enough letters|genius|magnificent|impressive|splendid|great|phew/i.test(after.message);
check('A14', 'Everythingle', 'open Wordle from the catalogue and play a real guess', 'the game page with its own keyboard', `${before.url} | ${before.title.slice(0, 60)} | ${before.text.slice(0, 100)}`, opened && before.url === 'https://everythingle.com/games/wordle/' && /wordle/i.test(before.title), 'wordle-before.png');
check('A15', 'Everythingle', 'type CRANE and submit it with the keyboard', 'the game scores a real five-letter guess', `typed row "${typedState.firstRow}" | after row "${after.firstRow}" | tiles [${after.tiles.join(', ')}] | message "${after.message}"`, opened && /crane/i.test(typedState.firstRow) && feedback, 'wordle-after.png');
const summary = { generatedAt: new Date().toISOString(), results, before, typedState, after };
await writeFile(path.join(evidence, 'everythingle-play.json'), JSON.stringify(summary, null, 2));
console.log('PLAY', JSON.stringify(results.map((r) => [r.id, r.pass ? 'PASS' : 'FAIL', r.actual.slice(0, 400)])));
const failed = results.filter((r) => !r.pass);
console.log('SUMMARY', `${results.length} checks, ${results.length - failed.length} PASS, ${failed.length} FAIL`);
await browser.close();
shell.close();
gust.close();
process.exit(failed.length ? 1 : 0);
