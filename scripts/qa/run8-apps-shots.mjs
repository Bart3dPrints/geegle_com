// Captures release evidence for the external applications, one image per entry,
// after the destination's own content has painted inside the player.
//
//   node scripts/qa/run8-apps-shots.mjs [url]

import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] ?? 'http://127.0.0.1:4320';
const OUT = 'docs/evidence/run8';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.addInitScript(() => {
  localStorage.setItem('geegle-account-reminder-off', '1');
  localStorage.setItem('geegle-entry-ok', '1');
  sessionStorage.setItem('geegle-account-reminder-dismissed', '1');
});
const page = await context.newPage();

let entry = 0;
async function enterLibrary() {
  entry += 1;
  await page.goto(`${BASE}/?entry=${entry}`, { waitUntil: 'networkidle' });
  await page.getByRole('combobox', { name: /search the web/i }).fill('games');
  await page.getByRole('button', { name: /geegle search/i }).click();
  await page.locator('[data-card]').first().waitFor({ state: 'visible', timeout: 20000 });
  try {
    await page.locator('[data-startup-animation]').waitFor({ state: 'hidden', timeout: 12000 });
  } catch {
    /* already past it */
  }
}

for (const [id, query, file] of [
  ['clkrillion', 'Krillion', 'krillion-official.png'],
  ['everythingle', 'Everythingle', 'everythingle.png'],
  ['clkrillion-backup', 'Krillion', 'krillion-backup.png'],
]) {
  await enterLibrary();
  const search = page.locator('input[aria-label="Search games, apps and proxies"]');
  await search.fill(query);
  await search.press('Enter');
  await page.locator(`[data-card-id="${id}"]`).first().click();
  await page.waitForTimeout(6000);
  await page.screenshot({ path: `${OUT}/${file}` });
  console.log(`saved ${OUT}/${file}`);
}

await enterLibrary();
await page.getByRole('button', { name: /^proxies$/i }).first().click();
await page.locator('section[aria-label="Proxies"]').waitFor({ state: 'visible' });
await page.waitForTimeout(500);
await page.screenshot({ path: `${OUT}/proxies-gust.png` });
console.log(`saved ${OUT}/proxies-gust.png`);

await browser.close();
