// Run 10C — reconnaissance of the Krillion Backup destination inside Geegle.
//
// The Run 9.1 harness answered a fixed prompt. The live site now asks a
// different prompt each day and may offer suggestions, so this probe records
// the actual controls so the verification can submit a real answer instead of
// guessing a selector.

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
await Promise.race([
  landing.waitFor({ timeout: 20000 }),
  librarySearch.waitFor({ timeout: 20000 }),
]);
if (await landing.isVisible().catch(() => false)) {
  await landing.fill('games');
  await landing.press('Enter');
}
await librarySearch.waitFor({ timeout: 20000 });
await librarySearch.fill('krillion');
await librarySearch.press('Enter');
const card = page.locator('[data-card-id="clkrillion-backup"]');
await card.waitFor({ timeout: 20000 });
await card.getByRole('button').first().click();
await page.waitForTimeout(1500);
const frame = page.frames().find((candidate) => candidate !== page.mainFrame());
if (!frame) throw new Error('no player frame');
await frame.waitForLoadState('domcontentloaded').catch(() => {});
const start = frame.locator('#startBtn');
if (!(await start.count())) throw new Error('no #startBtn');
console.log('START_LABEL', (await start.innerText()).replace(/\s+/g, ' ').trim());
await start.click({ force: true });
await frame.waitForSelector('#promptBox:not([hidden])', { timeout: 20000 });
await page.waitForTimeout(600);
console.log('URL', frame.url());
console.log('TITLE', await frame.title());
console.log(JSON.stringify(await frame.evaluate(() => {
  const describe = (element) => {
    const attributes = {};
    for (const attribute of element.attributes) attributes[attribute.name] = attribute.value.slice(0, 60);
    return {
      tag: element.tagName,
      id: element.id,
      classes: element.className?.toString().slice(0, 120),
      attributes,
      text: (element.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80),
    };
  };
  const controls = [...document.querySelectorAll('input, textarea, button, [role="option"], [role="listbox"], form')];
  return {
    bodyText: (document.body.innerText ?? '').replace(/\s+/g, ' ').slice(0, 700),
    controls: controls.slice(0, 40).map(describe),
  };
}, null), null, 2));
await page.screenshot({ path: 'docs/run10c/apps/backup-recon.png' });
await browser.close();
