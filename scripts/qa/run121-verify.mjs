// Acceptance for the bundled GUST applications.
//
// It builds exactly what it serves, runs two plain static origins with no
// isolation headers, and serves /gust-assets/* by proxying the application's
// own host exactly like deploy/Caddyfile. It measures the document that
// actually renders: the application's own blob document, not the outer
// shell frame (which keeps its "Loading.." overlay and one image).
//
//   node scripts/qa/run121-verify.mjs [--keep]
//
import http from 'node:http';
import https from 'node:https';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = path.resolve('dist-bridge');
if (!existsSync(root)) {
  console.log('building dist-bridge');
  const built = spawnSync('npx', ['vite', 'build', '--outDir', 'dist-bridge'], {
    stdio: 'inherit',
    env: { ...process.env, VITE_GUST_APP_ORIGIN: 'http://127.0.0.1:5005', VITE_GUST_ASSET_ORIGIN: '/gust-assets' },
  });
  if (built.status !== 0) { console.error('the build failed'); process.exit(1); }
}

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.webp': 'image/webp', '.mp4': 'video/mp4', '.avif': 'image/avif' };
let proxyHits = 0;
let proxyOk = 0;

function proxy(req, res) {
  proxyHits += 1;
  const upstream = https.request({ host: 'everythingle.com', path: (req.url ?? '/').replace(/^\/gust-assets/, ''), method: req.method ?? 'GET', headers: { 'user-agent': 'geegle-acceptance', accept: req.headers.accept ?? '*/*' } }, (answer) => {
    const headers = { ...answer.headers };
    delete headers['content-encoding'];
    delete headers['transfer-encoding'];
    res.writeHead(answer.statusCode ?? 502, headers);
    answer.pipe(res);
    if ((answer.statusCode ?? 0) < 400) proxyOk += 1;
  });
  upstream.on('error', () => { res.writeHead(502); res.end('proxy failed'); });
  req.pipe(upstream);
}

function staticReply(req, res) {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
  if (url.startsWith('/gust-assets/')) return proxy(req, res);
  (async () => {
    for (const file of [path.join(root, url), path.join(root, url, 'index.html'), path.join(root, `${url}.html`)]) {
      try {
        const body = await readFile(file);
        res.setHeader('Content-Type', types[path.extname(file)] ?? 'application/octet-stream');
        res.writeHead(200); res.end(body); return;
      } catch { /* next */ }
    }
    res.writeHead(404); res.end('not found');
  })();
}

const shell = http.createServer(staticReply).listen(5004);
const gust = http.createServer(staticReply).listen(5005);

const browser = await chromium.launch({ headless: true });
const results = [];
for (const [width, height] of [[1440, 900], [390, 844]]) {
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
  await page.waitForTimeout(9000);

  const measured = [];
  for (const frame of page.frames()) {
    const state = await frame.evaluate(() => {
      const imgs = [...document.querySelectorAll('img')];
      return {
        images: imgs.length,
        painted: imgs.filter((i) => i.complete && i.naturalWidth > 0).length,
        tiles: document.querySelectorAll('[class*=tile]').length,
        overlay: document.getElementById('overlayText')?.textContent ?? null,
      };
    }).catch(() => null);
    if (state) measured.push({ url: frame.url().slice(0, 60), ...state });
  }
  const application = measured.filter((entry) => entry.url.startsWith('blob:')).sort((a, b) => b.painted - a.painted)[0] ?? null;
  const shellState = measured.find((entry) => entry.url.includes('/apps/gust/')) ?? null;
  const result = { viewport: `${width}x${height}`, ms: Date.now() - started, shell: shellState, application };

  // A real mouse click on a tile: does it open the game?
  const appFrame = page.frames().find((frame) => frame.url().startsWith('blob:'));
  if (appFrame) {
    const before = page.frames().length;
    const tile = appFrame.locator('[class*=tile]').filter({ hasText: /Krillion/i }).first();
    const clicked = (await tile.textContent({ timeout: 5000 }).catch(() => null))?.replace(/\s+/g, ' ').trim() ?? null;
    await tile.click({ timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(4000);
    result.tileClick = {
      tile: clicked,
      framesBefore: before,
      framesAfter: page.frames().length,
      urls: page.frames().map((frame) => frame.url().slice(0, 60)),
    };
  }
  results.push(result);
  await page.screenshot({ path: `/tmp/g121/everythingle-${width}x${height}.png` });
  await context.close();
}
console.log('RESULT', JSON.stringify(results));
console.log('PROXY_HITS', proxyHits, 'PROXY_OK', proxyOk);
await browser.close();
shell.close();
gust.close();
if (!process.argv.includes('--keep')) {
  const { rmSync } = await import('node:fs');
  rmSync(root, { recursive: true, force: true });
  console.log('removed dist-bridge (pass --keep to keep it)');
}
