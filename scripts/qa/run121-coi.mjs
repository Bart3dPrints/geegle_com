// Experiment: the GUST second origin serves COOP/COEP, the shell does not.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = path.resolve('dist-coi');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };

async function reply(req, res, coi) {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
  const candidates = [path.join(root, url), path.join(root, url, 'index.html'), path.join(root, `${url}.html`), path.join(root, url.replace(/\/$/, '') + '.html')];
  for (const file of candidates) {
    try {
      const body = await readFile(file);
      if (coi) {
        res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
        res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
      }
      res.setHeader('Content-Type', types[path.extname(file)] ?? 'application/octet-stream');
      res.writeHead(200);
      res.end(body);
      return;
    } catch { /* try next */ }
  }
  res.writeHead(404);
  res.end('not found');
}

const shell = http.createServer((req, res) => void reply(req, res, false)).listen(5004);
const gust = http.createServer((req, res) => void reply(req, res, true)).listen(5005);

const base = 'http://127.0.0.1:5004';
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.addInitScript(() => { try { localStorage.setItem('geegle-entry-ok', '1'); localStorage.setItem('geegle-library-notice-dismissed', '1'); localStorage.setItem('geegle-announcement-dismissed:guest', '1'); } catch {} });
const page = await context.newPage();
const logs = [];
page.on('console', (m) => logs.push(m.text().slice(0, 200)));
await page.goto(base + '/', { waitUntil: 'networkidle' });
const field = page.getByRole('combobox', { name: /search the web/i }).first();
if (await field.count()) { await field.fill('games'); await field.press('Enter'); }
await page.waitForFunction(() => !document.querySelector('main')?.classList.contains('invisible'), null, { timeout: 30000 });
await page.getByRole('button', { name: /^got it$/i }).first().click({ timeout: 5000 }).catch(() => {});
await page.locator('[data-tab="apps"]').first().click({ timeout: 10000 });
await page.waitForTimeout(300);
await page.locator('[data-card-id]').filter({ hasText: 'Everythingle' }).first().click();
const guest = page.getByRole('button', { name: /continue as guest/i }).first();
if (await guest.count()) await guest.click({ timeout: 5000 }).catch(() => {});
await page.waitForTimeout(4000);
let frame = null;
for (const f of page.frames()) if (/apps\/gust\//.test(f.url())) frame = f;
if (!frame) {
  console.log('NO FRAME', page.frames().map((f) => f.url()));
} else {
  for (const wait of [4000, 8000]) {
    await page.waitForTimeout(wait);
    const state = await frame.evaluate(() => {
      const imgs = [...document.querySelectorAll('img')];
      return {
        t: Math.round(performance.now()),
        coi: window.crossOriginIsolated,
        imgs: imgs.length,
        blob: imgs.filter((i) => (i.getAttribute('src') ?? '').startsWith('blob:')).length,
        loaded: imgs.filter((i) => i.complete && i.naturalWidth > 0).length,
        empty: imgs.filter((i) => i.complete && i.naturalWidth === 0).length,
        overlay: document.getElementById('overlayText')?.textContent ?? null,
        resources: performance.getEntriesByType('resource').length,
        bodyText: (document.body.innerText ?? '').replace(/\s+/g, ' ').slice(0, 140),
      };
    }).catch((error) => String(error).slice(0, 160));
    console.log('STATE', JSON.stringify(state));
  }
}
await page.screenshot({ path: '/tmp/g121/coi-1440.png' });
console.log('LOGS', JSON.stringify(logs.filter((l) => /REQDIAG|blocked|Timeout|wisp|error|COEP|CORP/i.test(l)).slice(-10)));
await browser.close();
shell.close();
gust.close();
