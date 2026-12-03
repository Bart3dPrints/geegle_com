import { chromium } from '@playwright/test';

const url = process.argv[2] || 'http://127.0.0.1:57123/';
const browser = await chromium.launch();
const page = await browser.newPage();
const errors = [];
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(`${message.type()}: ${message.text()}`);
});
page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(4000);
const state = await page.evaluate(() => ({
  rootChildren: document.getElementById('root')?.childElementCount ?? -1,
  text: (document.getElementById('root')?.innerText ?? '').slice(0, 120),
  title: document.title,
}));
console.log(JSON.stringify({ state, errors: errors.slice(0, 12) }, null, 2));
await browser.close();
