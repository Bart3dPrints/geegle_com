// One-off: why the destination's images are never requested.
import { chromium } from '@playwright/test';

const base = process.argv[2] ?? 'http://127.0.0.1:5173';
const app = process.argv[3] ?? 'Everythingle';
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
const pageLog = [];
page.on('console', (message) => pageLog.push(`${message.type()}: ${message.text().slice(0, 200)}`));
page.on('pageerror', (error) => pageLog.push(`pageerror: ${String(error).slice(0, 160)}`));
await page.goto(base + '/', { waitUntil: 'networkidle' });
await page.waitForTimeout(400);
const field = page.getByRole('combobox', { name: /search the web/i }).first();
if (await field.count()) {
  await field.fill('games');
  await field.press('Enter');
}
await page.waitForFunction(() => !document.querySelector('main')?.classList.contains('invisible'), null, { timeout: 30_000 });
await page.getByRole('button', { name: /^got it$/i }).first().click({ timeout: 5_000 }).catch(() => undefined);
await page.locator('[data-tab="apps"]').first().click({ timeout: 10_000 });
await page.waitForTimeout(400);
await page.locator('[data-card-id]').filter({ hasText: app }).first().click();
const guest = page.getByRole('button', { name: /continue as guest/i }).first();
if (await guest.count()) await guest.click({ timeout: 5_000 }).catch(() => undefined);
let inner;
for (let waited = 0; waited < 25_000; waited += 500) {
  inner = page.frames().find((frame) => frame.url().startsWith('blob:'));
  if (inner) break;
  await page.waitForTimeout(500);
}
await page.waitForTimeout(4000);
console.log('PAGE LOG', JSON.stringify(pageLog.filter((line) => !/vite|React DevTools/.test(line)).slice(0, 20), null, 1));
if (!inner) {
  console.log('no destination');
} else {
  const result = await inner.evaluate(async () => {
    const metas = [...document.querySelectorAll('meta[http-equiv]')].map((node) => ({
      httpEquiv: node.getAttribute('http-equiv'),
      content: (node.getAttribute('content') ?? '').slice(0, 200),
    }));
    const image = document.querySelector('img');
    const src = image ? (image.currentSrc || image.src) : null;
    let fetched = 'untried';
    if (src) {
      try {
        const response = await fetch(src);
        fetched = `${response.status} ${response.type} ${(response.headers.get('content-type') ?? '')}`;
      } catch (error) {
        fetched = `rejected: ${String(error).slice(0, 120)}`;
      }
    }
    return { origin: location.origin, metas, imageSrc: src ? src.slice(0, 90) : null, fetched, images: document.images.length };
  }).catch((error) => ({ error: String(error).slice(0, 200) }));
  console.log('DESTINATION', JSON.stringify(result, null, 1));
}
await browser.close();
