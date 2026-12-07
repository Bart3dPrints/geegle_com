// Run 12.8.1 diagnostic: boot the bundled GUST page inside the same opaque
// sandbox the player uses, answer its asset bridge, then inspect the proxied
// blob document and a catalogue card click directly through Playwright.
import http from 'node:http';
import https from 'node:https';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = path.resolve('dist');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.webp': 'image/webp', '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.avif': 'image/avif' };
function proxy(req, res) {
  const upstream = https.request({ host: 'everythingle.com', path: (req.url ?? '/').replace(/^\/gust-assets/, ''), method: req.method ?? 'GET', headers: { 'user-agent': 'geegle-qa', accept: req.headers.accept ?? '*/*' } }, (answer) => {
    const headers = { ...answer.headers }; delete headers['content-encoding']; delete headers['transfer-encoding'];
    res.writeHead(answer.statusCode ?? 502, headers); answer.pipe(res);
  });
  upstream.on('error', () => { res.writeHead(502); res.end('x'); });
  req.pipe(upstream);
}
const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
  if (url.startsWith('/gust-assets/')) return proxy(req, res);
  if (url === '/probe') {
    res.setHeader('content-type', 'text/html');
    res.end(`<!doctype html><meta charset="utf-8"><body style="margin:0;background:#111">
<iframe id="f" src="/apps/gust/everythingle.html" sandbox="allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads allow-pointer-lock" style="width:1440px;height:900px;border:0"></iframe>
<script>
window.__noProxy = ${process.env.NO_PROXY === '1' ? 'true' : 'false'};
window.__bridge = { requests: 0, replies: 0, failed: 0, errors: [] };
window.__shellMessages = [];
window.addEventListener('message', async (event) => {
  const d = event.data;
  if (!d || d.t !== 'q' || typeof d.i !== 'number' || !d.url) return;
  window.__bridge.requests += 1;
  const source = event.source;
  try {
    const url = new URL(d.url);
    if (!/(^|\\.)everythingle\\.com$/.test(url.hostname)) {
      window.__bridge.replies += 1;
      source.postMessage({ t: 'r', i: d.i, s: 200, h: {}, m: 'text/plain', d: '' }, '*');
      return;
    }
    if (window.__noProxy) {
      window.__bridge.failed += 1;
      source.postMessage({ t: 'r', i: d.i, e: 'no asset proxy in this deployment' }, '*');
      return;
    }
    const response = await fetch('/gust-assets' + url.pathname + url.search);
    const buffer = await response.arrayBuffer();
    let binary = ''; const bytes = new Uint8Array(buffer);
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    const headers = {}; response.headers.forEach((v, n) => { headers[n] = v; });
    window.__bridge.replies += 1;
    source.postMessage({ t: 'r', i: d.i, s: response.status, h: headers, m: response.headers.get('content-type') || 'application/octet-stream', d: btoa(binary) }, '*');
  } catch (error) {
    window.__bridge.failed += 1;
    window.__bridge.errors.push(String(error && error.message || error));
    source.postMessage({ t: 'r', i: d.i, e: String(error && error.message || error) }, '*');
  }
});
</script></body>`);
    return;
  }
  (async () => {
    for (const file of [path.join(root, url), path.join(root, url, 'index.html'), path.join(root, `${url}.html`)]) {
      try { const body = await readFile(file); res.setHeader('Content-Type', types[path.extname(file)] ?? 'application/octet-stream'); res.writeHead(200); res.end(body); return; } catch { /* next */ }
    }
    res.writeHead(404); res.end('x');
  })();
});
await new Promise((resolve) => server.listen(5098, '127.0.0.1', resolve));

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.addInitScript(() => {
  if (!location.pathname.endsWith('/apps/gust/everythingle.html')) return;
  window.__qIn = 0;
  window.__qForwarded = 0;
  window.addEventListener('message', (event) => {
    if (event.data && event.data.t === 'q') window.__qIn += 1;
  });
  try {
    const original = window.parent.postMessage.bind(window.parent);
    window.parent.postMessage = (data, target) => {
      if (data && data.t === 'q') window.__qForwarded += 1;
      return original(data, target);
    };
  } catch (error) { /* cross-origin parent: cannot wrap */ }
});
const page = await context.newPage();
const logs = [];
page.on('console', (msg) => logs.push(`[${msg.type()}] ${msg.text()}`.slice(0, 400)));
page.on('pageerror', (error) => logs.push(`[pageerror] ${error.message} | ${String(error.stack || '').slice(0, 500)}`));
await page.goto('http://127.0.0.1:5098/probe', { waitUntil: 'domcontentloaded' });

let shell = null;
for (let i = 0; i < 100; i++) {
  shell = page.frames().find((f) => f.url().includes('/apps/gust/everythingle.html'));
  if (shell) break;
  await page.waitForTimeout(100);
}
let blob = null;
for (let i = 0; i < 120; i++) {
  blob = page.frames().find((f) => f.url().startsWith('blob:'));
  const state = blob ? await blob.evaluate(() => ({ tiles: document.querySelectorAll('.home-grid a.tile').length, title: document.title, text: (document.body?.innerText ?? '').slice(0, 80) })).catch(() => null) : null;
  if (state && state.tiles > 5) break;
  await page.waitForTimeout(500);
}
const blobState = await blob?.evaluate(() => {
  const tiles = [...document.querySelectorAll('.home-grid a.tile')];
  return {
    href: location.href,
    title: document.title,
    ready: document.readyState,
    tiles: tiles.length,
    names: tiles.slice(0, 12).map((a) => (a.querySelector('.game-tile-name')?.textContent || a.textContent || '').replace(/\s+/g, ' ').trim()),
    hrefs: tiles.slice(0, 5).map((a) => a.getAttribute('data-gust-href')),
    images: [...document.querySelectorAll('img')].map((img) => ({ src: img.src.slice(0, 80), ok: img.complete && img.naturalWidth > 0, w: img.naturalWidth })),
    painted: [...document.querySelectorAll('img')].filter((img) => img.complete && img.naturalWidth > 0).length,
    body: (document.body?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 260),
    parentIsTop: window.parent === window.top,
    parentFrames: (() => { try { return window.parent.frames.length; } catch { return -1; } })(),
    search: Boolean(document.querySelector('input[type="search"], input[placeholder*="search" i]')),
    categories: document.querySelectorAll('a[href*="/categories/"], [data-category]').length,
  };
}).catch((error) => ({ error: String(error).slice(0, 300) }));

await shell.evaluate(() => { window.__recv = 0; window.addEventListener('message', (event) => { if (event.data && event.data.t === '__mark') window.__recv += 1; }); }).catch(() => {});
await page.evaluate(() => { window.__recv = 0; window.addEventListener('message', (event) => { if (event.data && event.data.t === '__mark') window.__recv += 1; }); }).catch(() => {});
const parentMark = await blob?.evaluate(() => { try { parent.postMessage({ t: '__mark' }, '*'); return 'posted'; } catch (error) { return String(error); } }).catch((error) => String(error));
await page.waitForTimeout(300);
const marks = {
  parentMark,
  shellReceived: await shell.evaluate(() => window.__recv).catch(() => -1),
  probeReceived: await page.evaluate(() => window.__recv).catch(() => -1),
  parentIsTop: await blob?.evaluate(() => window.parent === window.top).catch(() => null),
};
// Let the bridge settle, then read the application's own painted state.
let lastCount = -1;
for (let i = 0; i < 60; i++) {
  await page.waitForTimeout(500);
  const count = await page.evaluate(() => window.__bridge.replies).catch(() => 0);
  if (count === lastCount && count > 0) break;
  lastCount = count;
}
const settledState = await blob?.evaluate(() => {
  const imgs = [...document.querySelectorAll('img')];
  return {
    painted: imgs.filter((img) => img.complete && img.naturalWidth > 0).length,
    total: imgs.length,
    sample: imgs.slice(0, 6).map((img) => ({ src: img.src.slice(0, 50), ok: img.complete && img.naturalWidth > 0 })),
    body: (document.body?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 180),
  };
}).catch((error) => ({ error: String(error).slice(0, 200) }));

let clickResult = null;
if (blobState && blobState.tiles > 5) {
  const card = blob.locator('.home-grid a.tile').filter({ hasText: 'Krillion Unlimited' }).first();
  const count = await card.count().catch(() => 0);
  if (count) {
    await card.click({ noWaitAfter: true, timeout: 5000 }).catch(() => {});
    let url = '';
    for (let i = 0; i < 60; i++) {
      url = await shell.evaluate(() => document.querySelector('#url')?.value ?? '').catch(() => '');
      if (url.includes('/games/')) break;
      await page.waitForTimeout(100);
    }
    const realClickUrl = url;
    // A synthetic click on the same anchor proves whether the destination
    // works at all, separately from the shell's click wiring.
    if (!url.includes('/games/')) {
      await blob.evaluate(() => {
        const a = [...document.querySelectorAll('.home-grid a.tile')].find((el) => (el.textContent || '').includes('Krillion Unlimited'));
        a?.click();
      }).catch(() => {});
      for (let i = 0; i < 60; i++) {
        url = await shell.evaluate(() => document.querySelector('#url')?.value ?? '').catch(() => '');
        if (url.includes('/games/')) break;
        await page.waitForTimeout(100);
      }
    }
    await page.waitForTimeout(1200);
    blob = page.frames().find((f) => f.url().startsWith('blob:'));
    clickResult = {
      realClickUrl,
      syntheticClickUrl: url,
      frameUrl: blob?.url().slice(0, 120) ?? '',
      title: await blob?.title().catch(() => ''),
      body: await blob?.locator('body').innerText().then((text) => text.replace(/\s+/g, ' ').slice(0, 220)).catch(() => ''),
    };
  }
}
const bridge = await page.evaluate(() => window.__bridge).catch(() => null);
await page.screenshot({ path: '/tmp/geegle-opaque.png' });
const shellCounts = await shell.evaluate(() => ({ qIn: window.__qIn ?? -1, qForwarded: window.__qForwarded ?? -1 })).catch(() => null);
console.log(JSON.stringify({ marks, shellCounts, blobState, settledState, clickResult, bridge, logs: logs.slice(0, 40) }, null, 2));
await browser.close();
server.close();
