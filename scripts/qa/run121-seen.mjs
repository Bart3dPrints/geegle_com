import { chromium } from '@playwright/test';
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.addInitScript(() => { try { localStorage.setItem('geegle-entry-ok','1'); localStorage.setItem('geegle-library-notice-dismissed','1'); localStorage.setItem('geegle-announcement-dismissed:guest','1'); } catch {} });
await context.addInitScript(() => {
  window.__seen = [];
  window.addEventListener('message', (event) => {
    const d = event.data;
    if (!d || d.t !== 'q') return;
    const frame = document.querySelector('iframe');
    window.__seen.push({ i: d.i, url: String(d.url).slice(0, 54), origin: String(event.origin), same: event.source === frame?.contentWindow, frameSrc: frame?.getAttribute('src') ?? null });
  });
});
const page = await context.newPage();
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
await page.waitForTimeout(8000);
const seen = await page.evaluate(() => window.__seen ?? []);
console.log('SEEN', seen.length, JSON.stringify(seen.slice(0, 4)), JSON.stringify(seen.slice(-2)));
const frames = page.frames().map((f) => f.url().slice(0, 90));
console.log('FRAMES', JSON.stringify(frames));
await browser.close();
