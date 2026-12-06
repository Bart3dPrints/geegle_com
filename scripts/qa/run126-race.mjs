// Run 12.6: does a catalogue card open when it is clicked the moment the grid
// is painted, before the launcher's iframe `load` event has fired?
import http from 'node:http';
import https from 'node:https';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = path.resolve('dist-bridge');
const evidence = path.join('docs/final-repair/evidence/run126');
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
const shell = http.createServer(staticReply).listen(5026);
const gust = http.createServer(staticReply).listen(5027);
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
await context.addInitScript(() => { try { localStorage.setItem('geegle-entry-ok', '1'); localStorage.setItem('geegle-library-notice-dismissed', '1'); localStorage.setItem('geegle-announcement-dismissed:guest', '1'); } catch {} });
await mkdir(evidence, { recursive: true });
const page = await context.newPage();
await page.goto('http://127.0.0.1:5027/apps/gust/everythingle.html', { waitUntil: 'domcontentloaded' });
const t0 = Date.now();
let catalogueMs = null;
for (let i = 0; i < 400; i++) {
  const state = await page.evaluate(() => {
    const doc = document.querySelector('#frame')?.contentDocument;
    return { tiles: doc?.querySelectorAll('.home-grid a.tile').length ?? 0, painted: doc ? [...doc.querySelectorAll('.home-grid a.tile img')].filter((img) => img.complete && img.naturalWidth > 0).length : 0, wired: Boolean(doc?.__geegleClickWired) };
  }).catch(() => ({ tiles: 0, painted: 0, wired: false }));
  if (state.tiles > 50 && state.painted > 40) { catalogueMs = Date.now() - t0; break; }
  await page.waitForTimeout(25);
}
await page.evaluate(() => { const frame = document.querySelector('#frame'); window.__gLoads = 0; frame.addEventListener('load', () => { window.__gLoads += 1; }); });
const before = await page.evaluate(() => ({ wired: Boolean(document.querySelector('#frame')?.contentDocument?.__geegleClickWired), src: document.querySelector('#frame').src }));
const point = await page.evaluate(() => {
  const frame = document.querySelector('#frame');
  const doc = frame.contentDocument;
  const a = [...doc.querySelectorAll('.home-grid a.tile')].find((x) => /krillion unlimited/i.test((x.querySelector('.game-tile-name')?.textContent || x.textContent || '')));
  if (!a) return null;
  a.scrollIntoView({ block: 'center' });
  const fr = frame.getBoundingClientRect(); const r = a.getBoundingClientRect();
  return { x: fr.left + r.left + r.width / 2, y: fr.top + r.top + r.height / 2, dest: a.getAttribute('data-gust-href') };
});
const early = { catalogueMs, before, point, clickedAt: Date.now() - t0 };
if (point) {
  await page.mouse.click(point.x, point.y);
  let earlyOpened = false;
  for (let i = 0; i < 40; i++) {
    const state = await page.evaluate(() => ({ url: document.querySelector('#url')?.value ?? '', wired: Boolean(document.querySelector('#frame')?.contentDocument?.__geegleClickWired), loads: window.__gLoads ?? 0, src: document.querySelector('#frame').src }));
    if (state.url.includes('/games/') || (point && state.src !== before.src)) { earlyOpened = true; early.result = { ...state, ms: Date.now() - t0 - early.clickedAt }; break; }
    await page.waitForTimeout(50);
  }
  early.opened = earlyOpened;
  if (!earlyOpened) early.result = await page.evaluate(() => ({ url: document.querySelector('#url')?.value ?? '', wired: Boolean(document.querySelector('#frame')?.contentDocument?.__geegleClickWired), loads: window.__gLoads ?? 0 }));
}
// Wait for the launcher to install its forwarder, then click again.
let wiredMs = null;
for (let i = 0; i < 300; i++) {
  const wired = await page.evaluate(() => Boolean(document.querySelector('#frame')?.contentDocument?.__geegleClickWired)).catch(() => false);
  if (wired) { wiredMs = Date.now() - t0; break; }
  await page.waitForTimeout(50);
}
let lateOpened = false;
let late = null;
if (point && wiredMs !== null) {
  await page.mouse.click(point.x, point.y);
  for (let i = 0; i < 100; i++) {
    late = await page.evaluate(() => ({ url: document.querySelector('#url')?.value ?? '', title: document.querySelector('#frame')?.contentDocument?.title ?? '' }));
    if (late.url.includes('/games/')) { lateOpened = true; late.ms = Date.now() - t0 - wiredMs; break; }
    await page.waitForTimeout(50);
  }
}
const summary = { generatedAt: new Date().toISOString(), catalogueMs, wiredMs, early, late: { opened: lateOpened, result: late } };
await writeFile(path.join(evidence, 'race.json'), JSON.stringify(summary, null, 2));
console.log('RACE', JSON.stringify(summary));
console.log('SUMMARY', early.opened ? 'card works before load' : 'CARD DEAD BEFORE LOAD', '| after wiring:', lateOpened ? 'opened' : 'still dead');
await browser.close(); shell.close(); gust.close();
process.exit(early.opened && lateOpened ? 0 : 1);
