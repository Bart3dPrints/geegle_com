// Run 12.6: official krillion.cc through the Geegle Apps card.
//
// K01 proves the real application renders (title, artwork, controls).
// K02/K03 record the known blocker: the vendored GUST build paints the frame
// before swapping the proxied Next.js chunks, so React never hydrates and the
// controls do nothing. They are marked blocked, never passed.
//
// This script is deliberately NOT part of `npm run acceptance:125`.
import http from 'node:http';
import https from 'node:https';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = path.resolve('dist-bridge');
const evidence = path.join('docs/final-repair/evidence/run126');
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
const consoleErrors = [];
page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 220)); });
const results = [];
const check = (id, action, expected, actual, pass, blocked = false) => results.push({ id, action, expected, actual, pass, blocked });

await page.goto('http://127.0.0.1:5006/', { waitUntil: 'networkidle' });
const box = page.getByRole('combobox').first();
if (await box.count()) { await box.fill('games'); await box.press('Enter'); }
await page.waitForTimeout(6000);
await page.getByRole('button', { name: /^got it$/i }).first().click({ timeout: 4000 }).catch(() => {});
await page.locator('[data-tab="apps"]').first().click({ timeout: 10000 });
await page.waitForTimeout(500);
const card = page.locator('[data-card-id]').filter({ hasText: 'Krillion' }).filter({ hasNotText: 'Backup' }).first();
await card.scrollIntoViewIfNeeded().catch(() => {});
const appStarted = Date.now();
const bounds = await card.boundingBox();
await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
const guest = page.getByRole('button', { name: /continue as guest/i }).first();
if (await guest.count()) await guest.click({ timeout: 4000 }).catch(() => {});
let launcher = null;
for (let i = 0; i < 120; i++) { launcher = page.frames().find((f) => f.url().includes('/apps/gust/krillion.html')); if (launcher) break; await page.waitForTimeout(100); }
if (!launcher) { console.log('NO LAUNCHER'); await browser.close(); shell.close(); gust.close(); process.exit(2); }

const read = () => launcher.evaluate(() => {
  const doc = document.querySelector('#frame')?.contentDocument;
  const body = doc?.body;
  const visible = [...(body?.querySelectorAll('button, input, [role="button"]') ?? [])].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !el.disabled; });
  return {
    url: document.querySelector('#url')?.value ?? '',
    title: doc?.title ?? '',
    text: (body?.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 1200),
    controls: visible.length,
    overlayHidden: document.querySelector('#overlay')?.classList.contains('hidden') ?? false,
    hasBegin: visible.some((el) => /BEGIN DESCENT/i.test(el.textContent || '')),
    hasInput: visible.some((el) => el.tagName === 'INPUT' && !el.readOnly),
    buttons: visible.map((el) => (el.textContent || el.placeholder || '').replace(/\s+/g, ' ').trim().slice(0, 30)).filter(Boolean).slice(0, 12),
  };
});
let state = null;
let readyMs = null;
for (let i = 0; i < 300; i++) {
  state = await read().catch(() => null);
  if (state && state.url.includes('krillion.cc') && state.hasBegin && state.controls > 0 && state.overlayHidden) { readyMs = Date.now() - appStarted; break; }
  await page.waitForTimeout(50);
}
const playerMs = Date.now() - appStarted;
const runtime = await launcher.evaluate(() => {
  const w = document.querySelector('#frame')?.contentWindow;
  const doc = document.querySelector('#frame')?.contentDocument;
  const chunks = [...(doc?.querySelectorAll('script[data-original-src]') ?? [])].map((s) => s.getAttribute('src') || '');
  return { hydrated: typeof w?.next !== 'undefined' || Boolean(w?.__NEXT_DATA__), remoteChunks: chunks.filter((s) => /^https?:/i.test(s)).length };
});
check('K01', 'open official Krillion from the Apps card', 'krillion.cc interface with BEGIN DESCENT', `${state?.url || '?'} | ${state?.title || '?'} | ${state?.controls ?? 0} controls | player ${playerMs} ms, ready ${readyMs ?? '?'} ms`, Boolean(state && state.url.includes('krillion.cc') && state.hasBegin && state.overlayHidden));
// The launcher fades its overlay out; capture after the fade so the evidence
// shows the page, not the loading splash.
await page.waitForTimeout(700);
await page.screenshot({ path: path.join(shots, 'krillion-home.png') });

const point = await launcher.evaluate(() => {
  const frame = document.querySelector('#frame');
  const el = [...(frame.contentDocument.querySelectorAll('button, [role="button"]') ?? [])].find((b) => /BEGIN DESCENT/i.test(b.textContent || ''));
  if (!el) return null;
  el.scrollIntoView({ block: 'center', behavior: 'instant' });
  const fr = frame.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  return { x: fr.left + r.left + r.width / 2, y: fr.top + r.top + r.height / 2 };
});
if (point) await page.mouse.click(point.x, point.y);
let prompt = null;
for (let i = 0; i < 60; i++) {
  state = await read().catch(() => null);
  if (state && /PROMPT\s+1 OF 7/i.test(state.text)) { prompt = state; break; }
  await page.waitForTimeout(50);
}
check('K02', 'start an unlimited dive', 'prompt 1 of 7 with a score', prompt ? prompt.text.slice(0, 160) : `no prompt after BEGIN DESCENT; hydrated=${runtime.hydrated}; remote Next chunks=${runtime.remoteChunks}`, Boolean(prompt), true);
await page.screenshot({ path: path.join(shots, 'krillion-prompt.png') });
check('K03', 'type an answer and submit it', 'a real answer is accepted and the score advances', 'not attempted: no answer field exists because the page never hydrates', false, true);

await writeFile(path.join(evidence, 'krillion-play.json'), JSON.stringify({
  generatedAt: new Date().toISOString(), playerMs, readyMs, runtime, consoleErrors, results,
  blocker: 'Next.js chunks stay as https://krillion.cc script URLs; the launcher CSP blocks them before hydration. Direct iframe refused by frame-ancestors. Relaxing script-src fails on CORS and weakens the player, so it was reverted.',
}, null, 2));
console.log('KRILLION', JSON.stringify(results.map((r) => [r.id, r.pass ? 'PASS' : (r.blocked ? 'BLOCKED' : 'FAIL'), r.actual.slice(0, 200)])));
console.log('SUMMARY', `rendered ${results.filter((r) => r.pass).length}, blocked ${results.filter((r) => r.blocked).length}`);
await browser.close(); shell.close(); gust.close();
process.exit(results[0]?.pass ? 0 : 1);
