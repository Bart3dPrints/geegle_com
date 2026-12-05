// One-off: are the destination's images failing, and if so why?
import { chromium } from '@playwright/test';

const base = process.argv[2] ?? 'http://127.0.0.1:5002';
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.addInitScript(() => {
  try {
    localStorage.setItem('geegle-entry-ok', '1');
    localStorage.setItem('geegle-library-notice-dismissed', '1');
    localStorage.setItem('geegle-announcement-dismissed:guest', '1');
  } catch { /* blocked */ }
});
const page = await context.newPage();
const failures = [];
page.on('requestfailed', (request) => failures.push(`${request.url().slice(0, 110)} ${request.failure()?.errorText}`));
page.on('response', (response) => {
  if (response.status() >= 400) failures.push(`${response.status()} ${response.url().slice(0, 110)}`);
});
await page.goto(base + '/', { waitUntil: 'networkidle' });
await page.waitForTimeout(500);
const field = page.getByRole('combobox', { name: /search the web/i }).first();
if (await field.count()) {
  await field.fill('games');
  await field.press('Enter');
}
await page.waitForFunction(() => !document.querySelector('main')?.classList.contains('invisible'), null, { timeout: 30_000 });
await page.getByRole('button', { name: /^got it$/i }).first().click({ timeout: 5_000 }).catch(() => undefined);
await page.locator('[data-tab="apps"]').first().click({ timeout: 10_000 });
await page.waitForTimeout(400);
await page.locator('[data-card-id]').filter({ hasText: 'Everythingle' }).first().click();
const guest = page.getByRole('button', { name: /continue as guest/i }).first();
if (await guest.count()) await guest.click({ timeout: 5_000 }).catch(() => undefined);
let inner;
for (let waited = 0; waited < 25_000; waited += 500) {
  inner = page.frames().find((frame) => frame.url().startsWith('blob:'));
  if (inner) break;
  await page.waitForTimeout(500);
}
await page.waitForTimeout(4000);
if (!inner) {
  console.log('no destination');
} else {
  const state = await inner.evaluate(() => {
    const images = [...document.images];
    const failed = images.filter((image) => image.complete && image.naturalWidth === 0);
    const pending = images.filter((image) => !image.complete);
    const resources = performance.getEntriesByType('resource');
    return {
      images: images.length,
      failed: failed.slice(0, 6).map((image) => ({ src: (image.currentSrc || image.src).slice(0, 90), w: image.width, h: image.height })),
      pending: pending.length,
      sample: images.slice(0, 4).map((image) => ({ src: (image.currentSrc || image.src).slice(0, 90), complete: image.complete, w: image.naturalWidth })),
      resources: resources.length,
      red: resources.filter((entry) => entry.responseStatus && entry.responseStatus >= 400).slice(0, 5).map((entry) => `${entry.responseStatus} ${entry.name.slice(0, 90)}`),
      backgroundImages: [...document.querySelectorAll('*')].filter((node) => getComputedStyle(node).backgroundImage !== 'none').length,
      imagesInCss: [...document.querySelectorAll('*')].map((node) => getComputedStyle(node).backgroundImage).filter((value) => value.startsWith('url(')).slice(0, 4),
    };
  });
  console.log('DESTINATION', JSON.stringify(state, null, 1));
}
console.log('FAILURES', JSON.stringify(failures.slice(0, 12), null, 1));
await browser.close();
