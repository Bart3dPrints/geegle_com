// Run 12.7: the official krillion.cc application through Geegle.
//
// The card now opens /apps/krillion.html, a script-free wrapper around the
// site's published embed route (https://krillion.cc/embed/, frame-ancestors *).
// This probe proves the real interface loads and that a dive accepts input and
// returns the game's own verdict, inside the actual Apps player.
import http from 'node:http';
import https from 'node:https';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';


/** Rendered text without script/style payloads (textContent alone can match hidden code). */
function excerpt(text, pattern) {
  const flat = text.replace(/\s+/g, ' ');
  const match = flat.match(pattern);
  if (!match || match.index === undefined) return flat.slice(0, 240);
  return flat.slice(Math.max(0, match.index - 60), match.index + match[0].length + 120);
}

function visibleText(frame) {
  return frame.locator('body').evaluate((el) => {
    const copy = el.cloneNode(true);
    copy.querySelectorAll('script, style, noscript').forEach((node) => node.remove());
    return copy.textContent ?? '';
  });
}

const root = path.resolve('dist-bridge');
const evidence = path.join('docs/final-repair/evidence/run127');
const shots = path.join(evidence, 'shots');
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
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
await context.addInitScript(() => { try { localStorage.setItem('geegle-entry-ok', '1'); localStorage.setItem('geegle-library-notice-dismissed', '1'); localStorage.setItem('geegle-announcement-dismissed:guest', '1'); } catch {} });
await mkdir(shots, { recursive: true });
const page = await context.newPage();
const errors = [];
page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text().slice(0, 220)); });
const results = [];
const check = (id, action, expected, actual, pass) => results.push({ id, action, expected, actual, pass });

await page.goto('http://127.0.0.1:5006/', { waitUntil: 'networkidle' });
const box = page.getByRole('combobox').first();
if (await box.count()) { await box.fill('games'); await box.press('Enter'); }
await page.waitForTimeout(6000);
await page.getByRole('button', { name: /^got it$/i }).first().click({ timeout: 4000 }).catch(() => {});
await page.locator('[data-tab="apps"]').first().click({ timeout: 10000 });
await page.waitForTimeout(500);
const card = page.locator('[data-card-id]').filter({ hasText: 'Krillion' }).filter({ hasNotText: 'Backup' }).first();
await card.scrollIntoViewIfNeeded().catch(() => {});
const started = Date.now();
const bounds = await card.boundingBox();
await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
const guest = page.getByRole('button', { name: /continue as guest/i }).first();
if (await guest.count()) await guest.click({ timeout: 4000 }).catch(() => {});

let game = null;
for (let i = 0; i < 150; i++) {
  game = page.frames().find((f) => f.url().includes('krillion.cc/embed'));
  if (game) break;
  await page.waitForTimeout(100);
}
const openedMs = Date.now() - started;
check('K01', 'open official Krillion from the Apps card', 'the real krillion.cc embed in the player', game ? game.url() : `no embed frame; ${page.frames().map((f) => f.url().slice(0, 90)).join(' | ')}`, Boolean(game));
if (!game) {
  await page.screenshot({ path: path.join(shots, 'krillion-missing.png') });
  await writeFile(path.join(evidence, 'krillion-official.json'), JSON.stringify({ generatedAt: new Date().toISOString(), results, errors }, null, 2));
  console.log('KRILLION', JSON.stringify(results.map((r) => [r.id, r.pass ? 'PASS' : 'FAIL', r.actual.slice(0, 220)])));
  await browser.close(); shell.close(); gust.close(); process.exit(1);
}

let text = '';
for (let i = 0; i < 150; i++) {
  text = await visibleText(game).catch(() => '');
  if (/BEGIN DESCENT/i.test(text)) break;
  await page.waitForTimeout(100);
}
const readyMs = Date.now() - started;
check('K02', 'the official interface renders its home screen', 'Krillion home with BEGIN DESCENT', `${openedMs} ms to frame, ${readyMs} ms to interface; ${text.replace(/\s+/g, ' ').slice(0, 180)}`, /BEGIN DESCENT/i.test(text));
// The SSR text is visible before React hydrates; give the official page its
// own startup (measured ~1 s) before pressing its control and capture the
// settled home screen, not the player's loading overlay.
await page.waitForTimeout(2500);
await page.screenshot({ path: path.join(shots, 'krillion-home.png') });
await game.locator('button', { hasText: /BEGIN DESCENT/i }).first().click({ timeout: 10000 });
let prompt = '';
for (let i = 0; i < 120; i++) {
  prompt = await visibleText(game).catch(() => '');
  if (/PROMPT\s+1 OF 7/i.test(prompt) && /CLOCK STARTING|DEPTH/i.test(prompt)) break;
  await page.waitForTimeout(100);
}
check('K03', 'BEGIN DESCENT starts a real dive', 'prompt 1 of 7, depth and clock visible', excerpt(prompt, /PROMPT\s+1 OF 7/i), /PROMPT\s+1 OF 7/i.test(prompt));

const input = game.locator('input').first();
let enabled = false;
for (let i = 0; i < 100; i++) {
  enabled = await input.isVisible().catch(() => false) && await input.isEditable().catch(() => false);
  if (enabled) break;
  await page.waitForTimeout(100);
}
let verdict = '';
let value = '';
if (enabled) {
  await input.fill('pizza');
  value = await input.inputValue();
  await input.press('Enter');
  for (let i = 0; i < 100; i++) {
    verdict = await visibleText(game).catch(() => '');
    if (/no echo|try again|\+\d+\s*PTS|PROMPT\s+2 OF 7|NOTHING LANDED/i.test(verdict)) break;
    await page.waitForTimeout(100);
  }
}
await page.screenshot({ path: path.join(shots, 'krillion-answered.png') });
check('K04', 'type “pizza” and submit it', 'the official game returns its own verdict', `${enabled ? 'input enabled' : 'no input'} | typed “${value}” | ${excerpt(verdict, /no echo|try again|\+\d+\s*PTS|PROMPT\s+2 OF 7|NOTHING LANDED/i)}`, enabled && value === 'pizza' && /no echo|try again|\+\d+\s*PTS|PROMPT\s+2 OF 7|NOTHING LANDED/i.test(verdict));

await writeFile(path.join(evidence, 'krillion-official.json'), JSON.stringify({
  generatedAt: new Date().toISOString(), openedMs, readyMs, url: game.url(), results, errors,
  integration: 'Official https://krillion.cc/embed/ framed directly; frame-ancestors * on that route; sandbox keeps its own origin but forbids top navigation.',
  notes: 'Modern geegle console may report blocked third-party analytics from the embed; the game itself runs on its own origin.',
}, null, 2));
console.log('KRILLION', JSON.stringify(results.map((r) => [r.id, r.pass ? 'PASS' : 'FAIL', r.actual.replace(/\s+/g, ' ').slice(0, 220)])));
console.log('SUMMARY', `${results.filter((r) => r.pass).length}/${results.length} PASS`);
await browser.close(); shell.close(); gust.close();
process.exit(results.every((r) => r.pass) ? 0 : 1);
