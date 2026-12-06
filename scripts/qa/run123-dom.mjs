import { chromium } from '@playwright/test';
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.addInitScript(() => { try { localStorage.setItem('geegle-entry-ok', '1'); localStorage.setItem('geegle-library-notice-dismissed', '1'); localStorage.setItem('geegle-announcement-dismissed:guest', '1'); } catch {} });
const page = await context.newPage();
await page.goto('http://127.0.0.1:5199/', { waitUntil: 'networkidle' });
const box = page.getByRole('combobox').first();
if (await box.count()) { await box.fill('games'); await box.press('Enter'); }
await page.waitForTimeout(6000);
await page.getByRole('button', { name: /^got it$/i }).first().click({ timeout: 4000 }).catch(() => {});
await page.waitForTimeout(1500);
const dom = await page.evaluate(() => ({
  text: document.body.innerText.replace(/\s+/g, ' ').slice(0, 260),
  tabs: [...document.querySelectorAll('[data-tab]')].map((n) => (n.getAttribute('data-tab') ?? '')).slice(0, 10),
  roles: [...document.querySelectorAll('[role=tab]')].map((n) => (n.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 16)).slice(0, 10),
  cards: document.querySelectorAll('.card').length,
}));
console.log('DOM', JSON.stringify(dom));
await page.screenshot({ path: '/tmp/g123/dom5.png' });
await browser.close();
