import { chromium } from '@playwright/test';
const base = process.argv[2] ?? 'http://127.0.0.1:5173';
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.addInitScript(() => { try { localStorage.setItem('geegle-entry-ok','1'); localStorage.setItem('geegle-library-notice-dismissed','1'); localStorage.setItem('geegle-announcement-dismissed:guest','1'); } catch {} });
const page = await context.newPage();
const logs = [];
page.on('console', (m) => logs.push(m.text().slice(0, 240)));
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
const notice = page.locator('[data-frame-kind="needs-own-origin"]');
if (await notice.count()) { console.log('NOTICE SHOWN (no second origin on this server)'); await browser.close(); process.exit(0); }
let frame = null;
await page.waitForTimeout(1500);
for (const f of page.frames()) if (/apps\/gust\//.test(f.url())) frame = f;
if (!frame) { console.log('NO FRAME', page.frames().map((f) => f.url())); await browser.close(); process.exit(0); }
for (const wait of [5000, 8000, 9000]) {
  await page.waitForTimeout(wait);
  const state = await frame.evaluate(() => {
    const imgs = [...document.querySelectorAll('img')];
    const csp = [...document.querySelectorAll('meta[http-equiv="Content-Security-Policy"]')].map((m) => (m.getAttribute('content') ?? '').slice(0, 120));
    return {
      t: Math.round(performance.now()),
      imgs: imgs.length,
      blob: imgs.filter((i) => (i.getAttribute('src') ?? '').startsWith('blob:')).length,
      absolute: imgs.filter((i) => /^https?:/.test(i.getAttribute('src') ?? '')).length,
      loaded: imgs.filter((i) => i.complete && i.naturalWidth > 0).length,
      empty: imgs.filter((i) => i.complete && i.naturalWidth === 0).length,
      sample: imgs.slice(0, 5).map((i) => ({ src: (i.getAttribute('src') ?? '').slice(0, 64), w: i.naturalWidth })),
      resources: performance.getEntriesByType('resource').length,
      overlay: document.getElementById('overlayText')?.textContent ?? null,
      csp,
      imgsWithBg: [...document.querySelectorAll('[style*="url("]')].length,
    };
  }).catch((e) => String(e).slice(0, 160));
  console.log('STATE', JSON.stringify(state));
}
await page.screenshot({ path: '/tmp/g121/tiles2-22s.png' });
console.log('LOGS', JSON.stringify(logs.filter((l) => /CSP|Content Security|REQDIAG|blocked|Timeout|wisp|error/i.test(l)).slice(-18)));
await browser.close();
