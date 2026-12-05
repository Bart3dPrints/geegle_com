// One-off: what does the production-shaped shell show after entry?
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
page.on('console', (message) => {
  if (message.type() === 'error' || message.type() === 'warning') console.log(message.type(), message.text().slice(0, 160));
});
page.on('pageerror', (error) => console.log('PAGEERROR', String(error).slice(0, 160)));
await page.goto(base + '/', { waitUntil: 'networkidle' });
for (let second = 0; second < 12; second += 1) {
  await page.waitForTimeout(1000);
  const state = await page.evaluate(() => ({
    tabs: [...document.querySelectorAll('[data-tab]')].map((node) => node.getAttribute('data-tab')),
    main: Boolean(document.querySelector('main')),
    mainClass: document.querySelector('main')?.className ?? null,
    cards: document.querySelectorAll('[data-card-id]').length,
    buttons: [...document.querySelectorAll('button')].slice(0, 12).map((node) => (node.textContent ?? '').trim().slice(0, 28)),
    text: (document.body.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 140),
    coi: window.crossOriginIsolated,
  }));
  console.log(`${(second + 1) * 1000}ms`, JSON.stringify(state));
}
await page.screenshot({ path: '/tmp/geegle-run12/shell-5002.png' });
await browser.close();
