// Run 12.4: the separate Krillion Backup application, opened from Geegle Apps.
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
const card = await page.locator('[data-card-id]').filter({ hasText: 'Krillion Backup' }).first().boundingBox();
const started = ms();
await page.mouse.click(card.x + card.width / 2, card.y + card.height / 2);
const guest = page.getByRole('button', { name: /continue as guest/i }).first();
if (await guest.count()) await guest.click({ timeout: 4000 }).catch(() => {});
let frame = null;
for (let i = 0; i < 30; i++) { frame = page.frames().find((f) => f.url().includes('/apps/gust/krillion-backup.html')); if (frame) break; await page.waitForTimeout(500); }
const playerMs = ms() - started;
let state = null;
if (frame) {
  for (let i = 0; i < 30; i++) {
    await page.waitForTimeout(500);
    state = await frame.evaluate(() => {
      const f = document.querySelector('#frame');
      const doc = f.contentDocument;
      return { url: document.querySelector('#url')?.value ?? '', title: doc?.title ?? '', text: (doc?.body?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 160) };
    }).catch(() => null);
    if (state && state.url.includes('krillionunlimited.org')) break;
  }
}
await page.waitForTimeout(1000);
await page.screenshot({ path: path.join(shots, 'krillion-backup.png') });
const ok = Boolean(state && state.url.includes('krillionunlimited.org'));
check('A11', 'Krillion Backup', 'open from Geegle Apps', 'the backup website krillionunlimited.org', `${state?.url || 'not mounted'} | ${state?.title || '?'}`, ok, 'krillion-backup.png');
const labels = ['DAILY', 'ENDLESS', 'CATEGORIES', 'ARCHIVE', 'ANSWERS', 'LOGBOOK', 'HOW TO PLAY', 'SCORING', 'FAQ'];
const rendered = labels.filter((label) => new RegExp(label, 'i').test(state?.text || ''));
check('A12', 'Krillion Backup', 'render the backup interface', 'its own daily/endless labels', `${rendered.join(', ')} | player ${playerMs} ms, ready ${ms() - started} ms`, ok && rendered.length >= 7, 'krillion-backup.png');
await writeFile(path.join(shots, 'results-backup.json'), JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2));
console.log('BACKUP', JSON.stringify(results.map((r) => [r.id, r.pass ? 'PASS' : 'FAIL', r.actual.slice(0, 120)])));
console.log('SUMMARY', `${results.length} checks, ${results.filter((r) => r.pass).length} PASS, ${results.filter((r) => !r.pass).length} FAIL`);
await browser.close(); shell.close(); gust.close();
process.exit(results.some((r) => !r.pass) ? 1 : 0);
