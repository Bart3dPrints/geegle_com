import { chromium } from '@playwright/test';
const base = process.argv[2] ?? 'http://127.0.0.1:5001';
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.addInitScript(() => { try { localStorage.setItem('geegle-entry-ok','1'); localStorage.setItem('geegle-library-notice-dismissed','1'); localStorage.setItem('geegle-announcement-dismissed:guest','1'); } catch {} });
const page = await context.newPage();
const logs = [];
page.on('console', (m) => logs.push(m.text().slice(0, 220)));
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
const frame = page.frames().find((f) => /apps\/gust\//.test(f.url()));
if (!frame) { console.log('NO FRAME', page.frames().map((f) => f.url())); await browser.close(); process.exit(0); }
for (const wait of [3000, 7000, 10000]) {
  await page.waitForTimeout(wait);
  const state = await frame.evaluate(() => {
    const imgs = [...document.querySelectorAll('img')];
    return {
      t: Math.round(performance.now()),
      imgs: imgs.length,
      withSrc: imgs.filter((i) => i.getAttribute('src')).length,
      blob: imgs.filter((i) => (i.getAttribute('src') ?? '').startsWith('blob:')).length,
      data: imgs.filter((i) => (i.getAttribute('src') ?? '').startsWith('data:')).length,
      loaded: imgs.filter((i) => i.complete && i.naturalWidth > 0).length,
      empty: imgs.filter((i) => i.complete && i.naturalWidth === 0).length,
      sample: imgs.slice(0, 4).map((i) => ({ src: (i.getAttribute('src') ?? '').slice(0, 70), w: i.naturalWidth, c: i.complete })),
      resources: performance.getEntriesByType('resource').length,
      overlay: document.getElementById('overlayText')?.textContent ?? null,
      tiles: document.querySelectorAll('[class*=tile], [class*=game], [class*=card]').length,
      bodyText: (document.body.innerText ?? '').replace(/\s+/g, ' ').slice(0, 160),
    };
  }).catch((e) => String(e).slice(0, 200));
  console.log('STATE', JSON.stringify(state));
}
await page.screenshot({ path: '/tmp/g121/tiles-20s.png' });
const rel = logs.filter((l) => /REQDIAG|CSP|Content Security|error|fail|timeout|wisp/i.test(l));
console.log('LOGS', JSON.stringify(rel.slice(-25)));
await browser.close();
