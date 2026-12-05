// Acceptance: the shell and the GUST second origin are plain static servers
// (no isolation headers), and the shell serves /gust-assets/* by proxying the
// application's own host, exactly like the documented Caddy block.
import http from 'node:http';
import https from 'node:https';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

// Self-sufficient: builds exactly what it serves (no changelog regeneration,
// which `npm run build` would also do). Pass --keep to leave the output.
const root = path.resolve('dist-bridge');
if (!existsSync(root)) {
  console.log('building dist-bridge');
  const built = spawnSync('npx', ['vite', 'build', '--outDir', 'dist-bridge'], {
    stdio: 'inherit',
    env: { ...process.env, VITE_GUST_APP_ORIGIN: 'http://127.0.0.1:5005', VITE_GUST_ASSET_ORIGIN: '/gust-assets' },
  });
  if (built.status !== 0) { console.error('the build failed'); process.exit(1); }
}
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webp': 'image/webp', '.mp4': 'video/mp4', '.avif': 'image/avif' };
let proxyHits = 0;
let proxyOk = 0;

function proxy(req, res) {
  proxyHits += 1;
  const pathname = (req.url ?? '/').replace(/^\/gust-assets/, '');
  const upstream = https.request({ host: 'everythingle.com', path: pathname, method: req.method ?? 'GET', headers: { 'user-agent': 'geegle-acceptance', accept: req.headers.accept ?? '*/*' } }, (answer) => {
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
  const deadline = Date.now() + 18000;
  let state = null;
  while (frame && Date.now() < deadline) {
    await page.waitForTimeout(1000);
    state = await frame.evaluate(() => {
      const imgs = [...document.querySelectorAll('img')];
      return {
        controls: [...document.querySelectorAll('button,a,input')].length,
        tiles: document.querySelectorAll('[class*=tile]').length,
        images: imgs.length,
        painted: imgs.filter((i) => i.complete && i.naturalWidth > 0).length,
        overlay: document.getElementById('overlayText')?.textContent ?? null,
      };
    }).catch((error) => ({ error: String(error).slice(0, 120) }));
    if (state && state.painted > 4) break;
  }
  results.push({ viewport: `${width}x${height}`, ms: Date.now() - started, ...state });
  await page.screenshot({ path: `/tmp/g121/everythingle-${width}x${height}.png` });
  await context.close();
}
console.log('RESULTS', JSON.stringify(results));
console.log('PROXY_HITS', proxyHits, 'PROXY_OK', proxyOk);
await browser.close(); shell.close(); gust.close();
if (!process.argv.includes('--keep')) {
  const { rmSync } = await import('node:fs');
  rmSync(root, { recursive: true, force: true });
  console.log('removed dist-bridge (pass --keep to keep it)');
}
