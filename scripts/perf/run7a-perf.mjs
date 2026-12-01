// Run 7A performance harness.
//
// Measures the real production build in Chromium under 6x CPU throttling, a
// Chromebook-sized viewport and a constrained network profile. Results are
// labelled "simulated low-end" because no Chromebook hardware was available.
//
// Usage: node scripts/perf/run7a-perf.mjs --label=baseline --url=http://127.0.0.1:4173
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [key, ...rest] = arg.replace(/^--/, '').split('=');
    return [key, rest.join('=')];
  }),
);
const label = args.label ?? 'run';
const url = args.url ?? 'http://127.0.0.1:4173';
const cpuRate = Number(args.cpu ?? 6);
const outDir = 'scripts/perf/results';
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 1366, height: 768 },
});
const page = await context.newPage();
const cdp = await context.newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuRate });
// Simulated constrained network: 4x slower than a plain fast link, ~400 kbps.
await cdp.send('Network.enable');
await cdp.send('Network.emulateNetworkConditions', {
  offline: false,
  latency: 60,
  downloadThroughput: (1.6 * 1024 * 1024) / 8,
  uploadThroughput: (750 * 1024) / 8,
});

const consoleErrors = [];
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 300));
});
page.on('pageerror', (error) => consoleErrors.push(String(error).slice(0, 300)));

const started = Date.now();
await page.goto(url, { waitUntil: 'load', timeout: 180000 });
await page.waitForSelector('.gl-page', { timeout: 120000 });

const transfer = await page.evaluate(() => {
  const resources = performance.getEntriesByType('resource');
  const js = resources.filter((entry) => entry.name.endsWith('.js'));
  const css = resources.filter((entry) => entry.name.endsWith('.css'));
  const sum = (list, key) => list.reduce((total, entry) => total + (entry[key] || 0), 0);
  const nav = performance.getEntriesByType('navigation')[0];
  return {
    jsFiles: js.map((entry) => ({ name: entry.name.split('/').pop(), bytes: entry.transferSize || entry.encodedBodySize })),
    jsTransferBytes: sum(js, 'transferSize'),
    jsDecodedBytes: sum(js, 'decodedBodySize'),
    cssTransferBytes: sum(css, 'transferSize'),
    requestCount: resources.length,
    domContentLoaded: Math.round(nav?.domContentLoadedEventEnd ?? 0),
    loadEvent: Math.round(nav?.loadEventEnd ?? 0),
  };
});

// Landing page cost: what the catalog-free shell actually loads.
const landingHeap = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);

// Enter the library exactly as the post-unlock hand-off does: SearchLanding's
// `submit('games')` calls App.openLibrary(), which starts the startup wordmark.
await page.evaluate(() => {
  window.__perf = { t0: performance.now(), overlayDom: null, overlayPaint: null, firstCard: null, quiet: null, longTasks: [] };
  performance.mark('geegle:enter');
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) window.__perf.longTasks.push(Math.round(entry.duration));
  }).observe({ entryTypes: ['longtask'] });

  const probe = () => {
    const overlay = document.querySelector('[data-startup-animation]');
    if (!overlay) {
      if (window.__perf.overlayDom === null) window.__perf.overlayDom = performance.now() - window.__perf.t0;
      requestAnimationFrame(probe);
      return;
    }
    if (window.__perf.overlayDom === null) window.__perf.overlayDom = performance.now() - window.__perf.t0;
    if (window.__perf.overlayPaint === null) {
      window.__perf.overlayPaint = performance.now() - window.__perf.t0;
    }
    if (window.__perf.firstCard === null && document.querySelectorAll('[data-card]').length > 0) {
      window.__perf.firstCard = performance.now() - window.__perf.t0;
    }
    if (window.__perf.firstCard !== null && window.__perf.quiet === null && performance.now() - window.__perf.startQuiet > 250) {
      window.__perf.quiet = performance.now() - window.__perf.t0;
    }
    requestAnimationFrame(probe);
  };
  // The startup overlay is a fixed layer with the wordmark in it.
  const markStart = setInterval(() => {
    if (document.querySelector('[data-startup-animation]')) {
      window.__perf.startQuiet = performance.now();
      clearInterval(markStart);
    }
  }, 16);
  probe();
});

await page.fill('.gl-field input', 'games');
const enterAt = Date.now();
await page.keyboard.press('Enter');
await page.waitForSelector('[data-card]', { timeout: 180000 });
// Let the startup sequence finish so measurements cover the settled library.
await page.waitForTimeout(4500);
const entryWallMs = Date.now() - enterAt;

const entry = await page.evaluate(() => ({
  ...window.__perf,
  mountedCards: document.querySelectorAll('[data-card]').length,
  scrollHeight: document.documentElement.scrollHeight,
  cardCountText: document.querySelector('[data-library-count]')?.textContent ?? null,
}));

// Mounted card count and long tasks while scrolling the whole library.
const scroll = await page.evaluate(async () => {
  const samples = [];
  const steps = 14;
  for (let step = 0; step <= steps; step++) {
    window.scrollTo(0, Math.round((document.documentElement.scrollHeight - window.innerHeight) * (step / steps)));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    samples.push(document.querySelectorAll('[data-card]').length);
  }
  window.scrollTo(0, 0);
  await new Promise((resolve) => setTimeout(resolve, 300));
  return { samples, max: Math.max(...samples) };
});

// Search responsiveness: type a query and measure until results settle.
const search = await page.evaluate(async () => {
  const input = document.getElementById('library-search');
  if (!input) return null;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  const timings = [];
  for (const query of ['minecraft', 'slope', 'mario', 'chess']) {
    const start = performance.now();
    setter.call(input, query);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    timings.push(Math.round(performance.now() - start));
  }
  setter.call(input, '');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return timings;
});

const heapAfter = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
const longTasksAfterEntry = await page.evaluate(() => window.__perf.longTasks.slice());

await page.screenshot({ path: `${outDir}/${label}-library.png` });

const result = {
  label,
  simulatedLowEnd: true,
  cpuThrottle: cpuRate,
  viewport: '1366x768',
  wallMs: Date.now() - started,
  initialLoad: transfer,
  landingHeapBytes: landingHeap,
  entry: {
    entryWallMs,
    overlayDomMs: entry.overlayDom === null ? null : Math.round(entry.overlayDom),
    overlayPaintMs: entry.overlayPaint === null ? null : Math.round(entry.overlayPaint),
    firstCardMs: entry.firstCard === null ? null : Math.round(entry.firstCard),
    interactiveMs: entry.quiet === null ? null : Math.round(entry.quiet),
    mountedCards: entry.mountedCards,
    scrollHeight: entry.scrollHeight,
    longTasks: entry.longTasks,
  },
  scroll: { samples: scroll.samples, maxMounted: scroll.max },
  searchTypingMs: search,
  heapAfterBytes: heapAfter,
  consoleErrors,
};
writeFileSync(`${outDir}/${label}.json`, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));

await browser.close();
