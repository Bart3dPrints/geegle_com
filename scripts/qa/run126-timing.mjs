// Run 12.6: measure the player's real launch path per game.
//
// Readiness here is deliberately stricter than the Run 12.5 harness: the
// destination URL, a title that names that game, readyState complete, that
// game's own DOM marker, visible controls and no proxy overlay. The previous
// check only required "some title, some text, some control", which accepted
// the previous game's document (or a blank intermediate) as ready.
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
const shell = http.createServer(staticReply).listen(5016);
const gust = http.createServer(staticReply).listen(5017);
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
await context.addInitScript(() => { try { localStorage.setItem('geegle-entry-ok', '1'); localStorage.setItem('geegle-library-notice-dismissed', '1'); localStorage.setItem('geegle-announcement-dismissed:guest', '1'); } catch {} });
await mkdir(shots, { recursive: true });
const page = await context.newPage();
page.on('console', (msg) => { const text = msg.text(); if (/Loaded:|WISP|relay|error|fail/i.test(text)) console.log('PAGE', text.slice(0, 220)); });
page.on('pageerror', (err) => console.log('PAGEERROR', err.message.slice(0, 200)));

const games = [
  { name: 'Krillion Unlimited', slug: 'krillion', path: '/games/krillion/', title: /krillion unlimited/i, marker: '#begin' },
  { name: 'Perceptle Unlimited', slug: 'perceptle', path: '/games/perceptle/', title: /perceptle unlimited/i, marker: '#app' },
  { name: 'Merrillion', slug: 'merrillion', path: '/games/merrillion/', title: /merrillion/i, marker: '#mrnApp' },
  { name: 'Krillion City', slug: 'krillion-city', path: '/games/krillion-city/', title: /krillion city/i, marker: '#kcWorld' },
  { name: 'Extraplot Unlimited', slug: 'extraplot', path: '/games/extraplot/', title: /extraplot/i, marker: '#xp-app' },
  { name: 'Perceptle Extreme', slug: 'perceptle-extreme', path: '/games/perceptle-extreme/', title: /perceptle extreme/i, marker: '#app' },
  { name: 'Noillirk', slug: 'noillirk', path: '/games/noillirk/', title: /noillirk/i, marker: '#begin' },
  { name: 'Wordle', slug: 'wordle', path: '/games/wordle/', title: /wordle unlimited/i, marker: '#board' },
  { name: 'Unwordle', slug: 'unwordle', path: '/games/unwordle/', title: /unwordle/i, marker: '#grid' },
  { name: 'Fermi', slug: 'fermi', path: '/games/fermi/', title: /fermi/i, marker: '#card' },
];

const sample = (game) => page.evaluate(({ marker, pathname }) => {
  const f = document.querySelector('#frame');
  const doc = f?.contentDocument ?? null;
  const view = doc?.defaultView ?? null;
  const body = doc?.body ?? null;
  const overlay = document.querySelector('#overlay');
  const visible = (el) => {
    if (!el || !view) return false;
    const style = view.getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0' && rect.width > 0 && rect.height > 0;
  };
  const tile = doc?.querySelector(marker);
  const resources = view ? view.performance.getEntriesByType('resource').map((r) => ({ name: r.name.replace(/^https?:\/\/[^/]+/, ''), ms: Math.round(r.duration) })).sort((a, b) => b.ms - a.ms).slice(0, 4) : [];
  return {
    url: document.querySelector('#url')?.value ?? '',
    src: (() => { try { return f?.src ?? ''; } catch { return ''; } })(),
    overlayHidden: overlay ? overlay.classList.contains('hidden') : true,
    title: doc?.title ?? '',
    readyState: doc?.readyState ?? '',
    text: (body?.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 240),
    controls: body ? [...body.querySelectorAll('button, input, textarea, select, canvas, video, [role="button"], [role="listbox"]')].filter(visible).length : 0,
    marker: Boolean(tile && visible(tile)),
    images: doc ? [...doc.images].filter((img) => img.complete && img.naturalWidth > 0).length : 0,
    location: doc?.location?.href ?? '',
    resources,
    navigated: Boolean(pathname && doc?.location?.pathname && doc.location.pathname.startsWith(pathname)),
  };
}, { marker: game.marker, pathname: game.path });

// Direct launcher page: the same player the Geegle card mounts, without the
// library entry flow. The full shell path is measured separately below.
const shellFrame = () => page.frames().find((f) => f.url().includes('/apps/gust/everythingle.html'));
await page.goto('http://127.0.0.1:5017/apps/gust/everythingle.html', { waitUntil: 'domcontentloaded' });
let catalogue = null;
for (let i = 0; i < 400; i++) {
  const state = await page.evaluate(() => {
    const doc = document.querySelector('#frame')?.contentDocument;
    const tiles = doc ? [...doc.querySelectorAll('.home-grid a.tile')] : [];
    return { tiles: tiles.length, painted: tiles.filter((a) => { const img = a.querySelector('img'); return img && img.complete && img.naturalWidth > 0; }).length, title: doc?.title ?? '', overlay: document.querySelector('#overlay')?.classList.contains('hidden') ?? true };
  }).catch(() => ({ tiles: 0, painted: 0, title: '', overlay: false }));
  if (state.tiles > 50 && state.painted > 40) { catalogue = { ...state, ms: i * 50 }; break; }
  await page.waitForTimeout(50);
}
console.log('CATALOGUE', JSON.stringify(catalogue));
await page.screenshot({ path: path.join(shots, 'catalogue.png') });
// The crafted click forwarder is installed by the launcher on the frame's
// `load` event. Wait for it so this probe measures launch time, not that race
// (the race itself is exercised by run126-race.mjs).
let wiredMs = null;
for (let i = 0; i < 300; i++) {
  const wired = await page.evaluate(() => Boolean(document.querySelector('#frame')?.contentDocument?.__geegleClickWired)).catch(() => false);
  if (wired) { wiredMs = i * 50; break; }
  await page.waitForTimeout(50);
}
console.log('CLICK_WIRED_AFTER', wiredMs, 'ms');
// Let the catalogue finish its first layout (images decode, sticky header
// settles); clicking a still-moving tile is a different problem.
await page.waitForTimeout(2500);

const results = [];
const click = async (game) => {
  const found = await page.evaluate((wanted) => {
    const frame = document.querySelector('#frame');
    const doc = frame.contentDocument;
    const match = [...doc.querySelectorAll('.home-grid a.tile')].find((a) => ((a.querySelector('.game-tile-name')?.textContent || a.textContent || '').toLowerCase().includes(wanted.toLowerCase())));
    if (!match) return null;
    match.scrollIntoView({ block: 'center', behavior: 'instant' });
    return true;
  }, game.name);
  if (!found) return null;
  // The page uses smooth scrolling for in-page moves; let the instant scroll
  // settle and then read the card's real position.
  await page.waitForTimeout(300);
  return page.evaluate((wanted) => {
    const frame = document.querySelector('#frame');
    const match = [...frame.contentDocument.querySelectorAll('.home-grid a.tile')].find((a) => ((a.querySelector('.game-tile-name')?.textContent || a.textContent || '').toLowerCase().includes(wanted.toLowerCase())));
    if (!match) return null;
    const frameRect = frame.getBoundingClientRect();
    const rect = match.getBoundingClientRect();
    return { x: frameRect.left + rect.left + rect.width / 2, y: frameRect.top + rect.top + rect.height / 2, dest: match.getAttribute('data-gust-href'), beforeSrc: frame.src };
  }, game.name);
};

for (const game of games) {
  let target = await click(game);
  if (!target) { results.push({ game: game.name, pass: false, error: 'card not found' }); continue; }
  // A click that lands while the layout is settling can miss the card. Retry
  // once, and record the retry so a measurement never hides a dead click.
  let t0 = Date.now();
  await page.mouse.click(target.x, target.y);
  let startedNav = false;
  for (let i = 0; i < 20; i++) {
    const url = await page.evaluate(() => document.querySelector('#url')?.value ?? '');
    if (url.includes('/games/')) { startedNav = true; break; }
    await page.waitForTimeout(25);
  }
  let retried = false;
  if (!startedNav) {
    retried = true;
    target = await click(game) ?? target;
    t0 = Date.now();
    await page.mouse.click(target.x, target.y);
  }
  const marks = { click: 0 };
  let last = null;
  let ready = null;
  for (let i = 0; i < 300; i++) {
    last = await sample(game);
    const urlReady = last.url === `https://everythingle.com${game.path}`;
    // A navigation replaces the frame's blob document. Until that happens the
    // iframe still holds the previous page, whose title/text/controls would
    // otherwise satisfy any "some title, some text" test.
    const newDoc = Boolean(target.beforeSrc) && last.src !== target.beforeSrc;
    if (marks.newDoc === undefined && newDoc) marks.newDoc = Date.now() - t0;
    if (marks.title === undefined && newDoc && game.title.test(last.title)) marks.title = Date.now() - t0;
    if (marks.complete === undefined && newDoc && last.readyState === 'complete') marks.complete = Date.now() - t0;
    if (marks.marker === undefined && newDoc && last.marker) marks.marker = Date.now() - t0;
    const isReady = urlReady && newDoc && game.title.test(last.title) && last.readyState === 'complete' && last.marker && last.controls > 0 && last.overlayHidden;
    if (isReady) { ready = { ...last, ms: Date.now() - t0 }; marks.ready = Date.now() - t0; break; }
    await page.waitForTimeout(50);
  }
  const shot = `ready-${game.slug}.png`;
  if (ready) await page.screenshot({ path: path.join(shots, shot) });
  results.push({ game: game.name, pass: Boolean(ready), retried, marks, ready: ready ? { ms: ready.ms, title: ready.title, controls: ready.controls, text: ready.text.slice(0, 120), images: ready.images, resources: ready.resources } : null, last: last ? { url: last.url, title: last.title, readyState: last.readyState, controls: last.controls, marker: last.marker, overlayHidden: last.overlayHidden, text: last.text.slice(0, 120), resources: last.resources } : null, shot });
  console.log('GAME', game.name, ready ? `READY ${ready.ms} ms` : 'NOT READY', JSON.stringify(marks), ready ? `${ready.controls} controls` : JSON.stringify(last));
  // Back to the catalogue; a launch that never became ready must still be recoverable.
  await page.evaluate(() => document.querySelector('#back')?.click());
  let back = { tiles: 0 };
  for (let i = 0; i < 300; i++) {
    back = await page.evaluate(() => { const doc = document.querySelector('#frame')?.contentDocument; return { tiles: doc?.querySelectorAll('.home-grid a.tile').length ?? 0, url: document.querySelector('#url')?.value ?? '' }; }).catch(() => ({ tiles: 0, url: '' }));
    if (back.tiles > 50 && back.url === 'https://everythingle.com/') break;
    await page.waitForTimeout(50);
  }
  results[results.length - 1].back = back;
  console.log('BACK', game.name, JSON.stringify(back));
}

await writeFile(path.join(evidence, 'timing.json'), JSON.stringify({ generatedAt: new Date().toISOString(), catalogue, results }, null, 2));
const failed = results.filter((r) => !r.pass || !(r.back?.tiles > 50));
console.log('SUMMARY', `${results.length - failed.length}/${results.length} ready`, failed.map((f) => `${f.game}:${f.pass ? 'back' : 'ready'}`).join(' '));
await browser.close(); shell.close(); gust.close();
process.exit(failed.length ? 1 : 0);
