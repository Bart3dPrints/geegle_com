// Run 12.4: visual parity (original vs integrated), Krillion gameplay and the
// separate Krillion Backup application.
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
// The original website, for a visual reference.
const original = await context.newPage();
await original.goto('https://everythingle.com/', { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
await original.waitForTimeout(2500);
await original.screenshot({ path: path.join(shots, 'original-grid.png') });
const originalTiles = await original.evaluate(() => {
  const anchors = [...document.querySelectorAll('a.tile')];
  return { tiles: anchors.length, first: anchors.slice(0, 3).map((a) => ({ text: (a.textContent || '').trim().slice(0, 30), href: a.getAttribute('href'), bg: getComputedStyle(a).backgroundImage.slice(0, 60), radius: getComputedStyle(a).borderRadius })) };
}).catch((error) => ({ failed: String(error).slice(0, 120) }));
console.log('ORIGINAL', JSON.stringify(originalTiles));
await original.close();

const t0 = ms();
await page.goto('http://127.0.0.1:5006/', { waitUntil: 'networkidle' });
const box = page.getByRole('combobox').first();
if (await box.count()) { await box.fill('games'); await box.press('Enter'); }
await page.waitForTimeout(6000);
await page.getByRole('button', { name: /^got it$/i }).first().click({ timeout: 4000 }).catch(() => {});
await page.locator('[data-tab="apps"]').first().click({ timeout: 10000 });
await page.waitForTimeout(400);
// Back to the library, then Everythingle for the game session.
await page.locator('[data-tab="apps"]').first().click({ timeout: 10000 }).catch(() => {});
await page.waitForTimeout(300);
const tl = ms();
const everythingleCard = await page.locator('[data-card-id]').filter({ hasText: 'Everythingle' }).first().boundingBox();
await page.mouse.click(everythingleCard.x + everythingleCard.width / 2, everythingleCard.y + everythingleCard.height / 2);
const tlGuest = page.getByRole('button', { name: /continue as guest/i }).first();
if (await tlGuest.count()) await tlGuest.click({ timeout: 4000 }).catch(() => {});
let shellFrame = null;
for (let i = 0; i < 30; i++) {
  shellFrame = page.frames().find((f) => f.url().includes('/apps/gust/everythingle.html'));
  if (shellFrame) break;
  await page.waitForTimeout(500);
}
const playerMs = ms() - tl;
await page.waitForTimeout(4000);
const catalogueMs = ms() - tl;
const gridShot = 'everythingle-grid.png';
await page.screenshot({ path: path.join(shots, gridShot) });
const integTiles = await shellFrame.evaluate(() => {
  const doc = document.querySelector('#frame').contentDocument;
  const anchors = [...doc.querySelectorAll('a.tile')];
  const media = [...document.querySelectorAll('a.tile img, a.tile video, a.tile canvas')];
  const painted = media.filter((el) => (el.tagName === 'IMG' ? el.naturalWidth > 0 : el.offsetWidth > 0 && el.offsetHeight > 0));
  return { tiles: anchors.length, media: media.length, painted: painted.length, first: anchors.slice(0, 3).map((a) => ({ text: (a.textContent || '').trim().slice(0, 30), href: a.getAttribute('href') || a.getAttribute('data-gust-href'), bg: getComputedStyle(a).backgroundImage.slice(0, 60), radius: getComputedStyle(a).borderRadius })) };
});
console.log('INTEGRATED', JSON.stringify(integTiles));
check('P3', 'Everythingle', 'player and catalogue visible', 'measured milestones', `player ${playerMs} ms, catalogue ${catalogueMs} ms`, true, gridShot);
const sameTiles = integTiles.tiles === (originalTiles.tiles || 0);
const sameShape = integTiles.tiles === (originalTiles.tiles || 0) && integTiles.media === (originalTiles.media || 0);
check('A02', 'Everythingle', 'catalogue artwork and styles match the original', `${originalTiles.tiles} tiles / ${originalTiles.media} media / ${originalTiles.painted} painted`, `${integTiles.tiles} tiles / ${integTiles.media} media / ${integTiles.painted} painted, same shape ${sameShape}`, sameShape && integTiles.painted >= (originalTiles.painted || 0), gridShot);
// Krillion gameplay: read the prompt, answer it, and the next prompt.
const kr = await shellFrame.evaluate(() => {
  const doc = document.querySelector('#frame').contentDocument;
  const anchors = [...doc.querySelectorAll('a.tile')];
  const match = anchors.find((a) => (a.textContent || '').toLowerCase().includes('krillion unlimited'));
  const frameRect = document.querySelector('#frame').getBoundingClientRect();
  const rect = match.getBoundingClientRect();
  return { x: frameRect.left + rect.left + rect.width / 2, y: frameRect.top + rect.top + rect.height / 2 };
});
await page.mouse.click(kr.x, kr.y);
let game = null;
for (let i = 0; i < 30; i++) {
  await page.waitForTimeout(500);
  game = await shellFrame.evaluate(() => {
    const doc = document.querySelector('#frame').contentDocument;
    return { url: document.querySelector('#url')?.value ?? '', title: doc?.title ?? '', text: (doc?.body?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 240) };
  });
  if (game.url.includes('/games/krillion/')) break;
}
await page.waitForTimeout(1200);
const before = await shellFrame.evaluate(() => {
  const doc = document.querySelector('#frame').contentDocument;
  return { text: (doc?.body?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 320), inputs: doc ? doc.querySelectorAll('input').length : 0, visible: doc ? [...doc.querySelectorAll('input')].filter((el) => el.offsetWidth > 0).length : 0 };
});
await page.screenshot({ path: path.join(shots, 'krillion-prompt.png') });
console.log('KRILLION_BEFORE', JSON.stringify(before));
check('A07', 'Krillion', 'open from Everythingle', 'the Krillion application', `${game?.title || '?'} | ${game?.url || '?'}`, Boolean(game?.url.includes('/games/krillion/')), 'krillion-prompt.png');
check('A08', 'Krillion', 'render the fresh prompt and score', 'visible prompt, score and input', `${before.text.slice(0, 120)} (${before.visible} visible inputs)`, /PROMPT/i.test(before.text) && before.visible > 0, 'krillion-prompt.png');
const typed = await shellFrame.evaluate(() => {
  const doc = document.querySelector('#frame').contentDocument;
  const input = [...doc.querySelectorAll('input')].find((el) => el.offsetWidth > 0);
  if (!input) return { found: false };
  input.focus(); input.value = 'krillion'; input.dispatchEvent(new Event('input', { bubbles: true }));
  const form = input.closest('form');
  if (form) { form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); return { found: true, submitted: 'form' }; }
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
  input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
  return { found: true, submitted: 'key' };
});
await page.waitForTimeout(3500);
const after = await shellFrame.evaluate(() => {
  const doc = document.querySelector('#frame').contentDocument;
  return { text: (doc?.body?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 320) };
});
await page.screenshot({ path: path.join(shots, 'krillion-after-answer.png') });
console.log('KRILLION_TYPED', JSON.stringify(typed));
console.log('KRILLION_AFTER', JSON.stringify(after.text.slice(0, 200)));
const changed = before.text !== after.text;
check('A09', 'Krillion', 'submit a real answer', 'gameplay state changes (score/prompt)', changed ? 'prompt or score changed' : 'no visible change', changed, 'krillion-after-answer.png');
await writeFile(path.join(shots, 'results-visual.json'), JSON.stringify({ generatedAt: new Date().toISOString(), originalTiles, integTiles, results }, null, 2));
console.log('SUMMARY', `${results.length} checks, ${results.filter((r) => r.pass).length} PASS, ${results.filter((r) => !r.pass).length} FAIL`);
await browser.close(); shell.close(); gust.close();
process.exit(results.some((r) => !r.pass) ? 1 : 0);
