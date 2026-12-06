// Run 12.4: one real Krillion dive — read the prompt, answer it, score changes.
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
await page.goto('http://127.0.0.1:5006/', { waitUntil: 'networkidle' });
const box = page.getByRole('combobox').first();
if (await box.count()) { await box.fill('games'); await box.press('Enter'); }
await page.waitForTimeout(6000);
await page.getByRole('button', { name: /^got it$/i }).first().click({ timeout: 4000 }).catch(() => {});
await page.locator('[data-tab="apps"]').first().click({ timeout: 10000 });
await page.waitForTimeout(400);
const card = await page.locator('[data-card-id]').filter({ hasText: 'Everythingle' }).first().boundingBox();
await page.mouse.click(card.x + card.width / 2, card.y + card.height / 2);
const guest = page.getByRole('button', { name: /continue as guest/i }).first();
if (await guest.count()) await guest.click({ timeout: 4000 }).catch(() => {});
let shellFrame = null;
for (let i = 0; i < 30; i++) { shellFrame = page.frames().find((f) => f.url().includes('/apps/gust/everythingle.html')); if (shellFrame) break; await page.waitForTimeout(500); }
await page.waitForTimeout(4000);
const tile = await shellFrame.evaluate(() => {
  const doc = document.querySelector('#frame').contentDocument;
  const anchors = [...doc.querySelectorAll('a.tile')];
  const match = anchors.find((a) => (a.textContent || '').toLowerCase().includes('krillion unlimited'));
  const frameRect = document.querySelector('#frame').getBoundingClientRect();
  const rect = match.getBoundingClientRect();
  return { x: frameRect.left + rect.left + rect.width / 2, y: frameRect.top + rect.top + rect.height / 2 };
});
await page.mouse.click(tile.x, tile.y);
await page.waitForTimeout(5000);
const read = () => shellFrame.evaluate(() => {
  const doc = document.querySelector('#frame').contentDocument;
  return { url: document.querySelector('#url')?.value ?? '', text: (doc?.body?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 260), html: doc?.title ?? '' };
});
let state = await read();
console.log('MENU', JSON.stringify(state.text.slice(0, 90)), state.url);
// Begin the descent if the menu is up, then wait for the prompt.
const begin = await shellFrame.evaluate(() => {
  const doc = document.querySelector('#frame').contentDocument;
  const button = [...doc.querySelectorAll('button, [role="button"], a')].find((el) => /begin descent/i.test(el.textContent || ''));
  if (!button) return false;
  const rect = button.getBoundingClientRect();
  const frameRect = document.querySelector('#frame').getBoundingClientRect();
  return { x: frameRect.left + rect.left + rect.width / 2, y: frameRect.top + rect.top + rect.height / 2 };
});
if (begin) { await page.mouse.click(begin.x, begin.y); await page.waitForTimeout(4500); }
state = await read();
const promptText = state.text;
const prompt = (promptText.match(/PROMPT \d OF \d\s+([^.▾]{2,60})/i) || [])[1] || '';
console.log('PROMPT', JSON.stringify({ prompt: prompt.trim(), text: promptText.slice(0, 200) }));
await page.screenshot({ path: path.join(shots, 'krillion-dive.png') });
// Answer the prompt through the page's own keyboard handling.
const typed = await shellFrame.evaluate(() => {
  const doc = document.querySelector('#frame').contentDocument;
  const input = [...doc.querySelectorAll('input')].find((el) => el.offsetWidth > 0);
  if (!input) return { found: false };
  input.focus();
  return { found: true };
});
// The daily prompt changes; answer this prompt's own question with common
// answers first, then fall back to broadly shared answers.
const candidates = /blow/i.test(promptText)
  ? ['bubble', 'balloon', 'nose', 'kiss', 'candle', 'smoke', 'trumpet', 'glass', 'mind', 'bubble gum', 'fire']
  : ['swimming', 'basketball', 'pizza', 'coffee', 'new york', 'chicago', 'boston', 'seattle', 'denver', 'atlanta', 'houston', 'miami'];
let accepted = false;
for (const candidate of candidates) {
  await shellFrame.evaluate(() => {
    const doc = document.querySelector('#frame').contentDocument;
    const input = [...doc.querySelectorAll('input')].find((el) => el.offsetWidth > 0);
    if (input) { input.focus(); input.select(); input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })); }
  });
  await page.keyboard.type(candidate);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(2200);
  const probe = await read();
  if (/SCORE\s+([1-9]\d*)/.test(probe.text) || /PROMPT 2 OF 7/.test(probe.text) || /nice|scored|\+\d+/.test(probe.text)) { accepted = true; console.log('ACCEPTED', candidate); break; }
  console.log('REJECTED', candidate, probe.text.slice(0, 60));
}
await page.waitForTimeout(1200);
const after = await read();
await page.screenshot({ path: path.join(shots, 'krillion-scored.png') });
console.log('AFTER_TEXT', JSON.stringify(after.text.slice(0, 200)));
const scored = /SCORE\s+([1-9]\d*)/.test(after.text) || /PROMPT 2 OF 7/.test(after.text);
const results = [
  { id: 'A09', game: 'Krillion', action: 'answer a real prompt in a dive', expected: 'score or next prompt', actual: after.text.slice(0, 160), pass: Boolean(typed.found && scored), shot: 'krillion-scored.png' },
  { id: 'A10', game: 'Krillion', action: 'show the dive score and progress', expected: 'score/progress text', actual: after.text.slice(0, 120), pass: /SCORE/i.test(after.text), shot: 'krillion-scored.png' },
];
await writeFile(path.join(shots, 'results-krillion.json'), JSON.stringify({ generatedAt: new Date().toISOString(), prompt: prompt.trim(), results }, null, 2));
console.log('KRILLION', JSON.stringify(results.map((r) => [r.id, r.pass ? 'PASS' : 'FAIL', r.actual.slice(0, 130)])));
console.log('SUMMARY', `${results.length} checks, ${results.filter((r) => r.pass).length} PASS, ${results.filter((r) => !r.pass).length} FAIL`);
await browser.close(); shell.close(); gust.close();
process.exit(results.some((r) => !r.pass) ? 1 : 0);
