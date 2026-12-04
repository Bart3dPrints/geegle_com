// Run 10C — read the accepted answers the destination itself offers.
import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://127.0.0.1:4174';
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
await context.addInitScript(() => {
  localStorage.setItem('geegle-library-notice-dismissed', 'true');
  localStorage.setItem('geegle-account-reminder-off', '1');
});
const page = await context.newPage();
await page.goto(base + '/', { waitUntil: 'load' });
const landing = page.getByRole('combobox', { name: /search the web/i });
const librarySearch = page.getByRole('combobox', { name: /search games, apps and proxies/i });
await Promise.race([landing.waitFor({ timeout: 20000 }), librarySearch.waitFor({ timeout: 20000 })]);
if (await landing.isVisible().catch(() => false)) {
  await landing.fill('games');
  await landing.press('Enter');
}
await librarySearch.waitFor({ timeout: 20000 });
await librarySearch.fill('krillion');
await librarySearch.press('Enter');
await page.locator('[data-card-id="clkrillion-backup"]').first().waitFor({ timeout: 20000 });
await page.locator('[data-card-id="clkrillion-backup"]').getByRole('button').first().click();
await page.waitForTimeout(1200);
const frame = page.frames().find((candidate) => candidate !== page.mainFrame());
await frame.waitForSelector('#startBtn', { timeout: 20000 });
await frame.locator('#startBtn').click({ force: true });
await frame.waitForSelector('#promptBox:not([hidden])', { timeout: 20000 });
console.log('PROMPT', (await frame.locator('#promptBox').innerText()).replace(/\s+/g, ' '));
await frame.locator('#catchBtn').click({ force: true });
await page.waitForTimeout(800);
console.log(JSON.stringify(await frame.evaluate(() => {
  const panel = document.querySelector('#catchPanel, #catchOverlay, .catch-panel');
  const entries = [...document.querySelectorAll('#catchList li, #catchList a, .catch-entry, [data-answer]')];
  return {
    panelId: panel?.id ?? null,
    panelText: (panel?.textContent ?? '').replace(/\s+/g, ' ').slice(0, 500),
    entries: entries.slice(0, 15).map((entry) => (entry.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)),
    buttons: [...document.querySelectorAll('#catchPanel button, .catch-panel button')].map((button) => (button.textContent ?? '').trim().slice(0, 40)),
  };
}, null), null, 2));
await page.screenshot({ path: 'docs/run10c/apps/backup-catch.png' });
await browser.close();
