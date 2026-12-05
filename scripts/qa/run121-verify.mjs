// Production-shaped check: the shell and the GUST second origin are served
// from static files, and /gust-assets/* is proxied to the application's host
// exactly like the documented Caddy block. No isolation headers anywhere.
import http from 'node:http';
import https from 'node:https';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = path.resolve('dist-bridge');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webp': 'image/webp', '.mp4': 'video/mp4' };

function staticReply(req, res, coi) {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
  const files = [path.join(root, url), path.join(root, url, 'index.html'), path.join(root, `${url}.html`)];
  (async () => {
    for (const file of files) {
      try {
        const body = await readFile(file);
        if (coi) { res.setHeader('Cross-Origin-Opener-Policy', 'same-origin'); res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp'); }
        res.setHeader('Content-Type', types[path.extname(file)] ?? 'application/octet-stream');
        res.writeHead(200); res.end(body); return;
      } catch { /* next */ }
    }
    res.writeHead(404); res.end('not found');
  })();
}

const shell = http.createServer((req, res) => staticReply(req, res, false)).listen(5004);
const gust = http.createServer((req, res) => staticReply(req, res, false)).listen(5005);

const proxy = http.createServer((req, res) => {
  const url = (req.url ?? '/').replace(/^\/gust-assets/, '');
  const upstream = https.request({ host: 'everythingle.com', path: url, method: req.method ?? 'GET', headers: { 'user-agent': 'geegle-e2e', accept: req.headers.accept ?? '*/*' } }, (answer) => {
    const headers = { ...answer.headers };
    delete headers['content-encoding'];
    delete headers['transfer-encoding'];
    res.writeHead(answer.statusCode ?? 502, headers);
    answer.pipe(res);
  });
  upstream.on('error', () => { res.writeHead(502); res.end('proxy failed'); });
  req.pipe(upstream);
}).listen(5006);

const browser = await chromium.launch({ headless: true });
const results = [];
for (const [width, height] of [[1440, 900], [1024, 600], [390, 844]]) {
  const context = await browser.newContext({ viewport: { width, height } });
  await context.addInitScript(() => { try { localStorage.setItem('geegle-entry-ok', '1'); localStorage.setItem('geegle-library-notice-dismissed', '1'); localStorage.setItem('geegle-announcement-dismissed:guest', '1'); } catch {} });
  const page = await context.newPage();
  const started = Date.now();
  await page.goto('http://127.0.0.1:5004/', { waitUntil: 'networkidle' });
  const field = page.getByRole('combobox', { name: /search the web/i }).first();
  if (await field.count()) { await field.fill('games'); await field.press('Enter'); }
  await page.waitForFunction(() => !document.querySelector('main')?.classList.contains('invisible'), null, { timeout: 30000 });
  await page.getByRole('button', { name: /^got it$/i }).first().click({ timeout: 5000 }).catch(() => {});
  await page.locator('[data-tab="apps"]').first().click({ timeout: 10000 });
  await page.waitForTimeout(300);
  await page.locator('[data-card-id]').filter({ hasText: 'Everythingle' }).first().click();
  const guest = page.getByRole('button', { name: /continue as guest/i }).first();
  if (await guest.count()) await guest.click({ timeout: 5000 }).catch(() => {});
  let frame = null;
  for (let attempt = 0; attempt < 20 && !frame; attempt += 1) {
    await page.waitForTimeout(500);
    for (const f of page.frames()) if (/apps\/gust\//.test(f.url())) frame = f;
  }
  const deadline = Date.now() + 20000;
  let state = null;
  while (frame && Date.now() < deadline) {
    await page.waitForTimeout(1000);
    state = await frame.evaluate(() => {
      const imgs = [...document.querySelectorAll('img')];
      return {
        controls: [...document.querySelectorAll('button,a,input')].length,
        loaded: imgs.filter((i) => i.complete && i.naturalWidth > 0).length,
        empty: imgs.filter((i) => i.complete && i.naturalWidth === 0).length,
        overlay: document.getElementById('overlayText')?.textContent ?? null,
        tiles: document.querySelectorAll('[class*=tile]').length,
      };
    }).catch((error) => ({ error: String(error).slice(0, 120) }));
    if (state && state.loaded > 6) break;
  }
  results.push({ viewport: `${width}x${height}`, ms: Date.now() - started, ...state });
  await page.screenshot({ path: `/tmp/g121/everythingle-${width}x${height}.png` });
  await context.close();
}
console.log('RESULTS', JSON.stringify(results));
await browser.close(); shell.close(); gust.close(); proxy.close();
