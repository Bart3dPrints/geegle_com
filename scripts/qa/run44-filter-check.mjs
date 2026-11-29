import { chromium } from '@playwright/test';

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = [];
page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(`console: ${message.text()}`);
});
await page.goto('http://127.0.0.1:5199/', { waitUntil: 'domcontentloaded' });
await page.evaluate(() => { history.replaceState({ geegleView: 'library' }, '', '/'); });
await page.reload({ waitUntil: 'networkidle' });
await page.waitForSelector('[data-filters-toggle]', { timeout: 15000 });
// The guest library notice is modal on first visit; dismiss it once.
const gotIt = page.locator('button', { hasText: 'Got it' });
if (await gotIt.count()) {
  await gotIt.first().click();
  await page.waitForTimeout(300);
}

const before = await page.locator('[data-card]').count();
await page.locator('[data-filters-toggle]').click();
await page.waitForSelector('#geegle-filter-panel', { timeout: 5000 });

// Platform facet: Flash
const flashChip = page.locator('#geegle-filter-panel button', { hasText: /^Flash/ }).first();
const flashLabel = (await flashChip.textContent())?.trim();
await flashChip.click();
await page.waitForTimeout(300);
const afterFlash = await page.locator('[data-card]').count();
const activeChips = await page.locator('[data-active-filters] button').allTextContents();

// Add the multiplayer facet: combines with the platform filter.
const mpChip = page.locator('#geegle-filter-panel button', { hasText: /^Multiplayer/ }).first();
await mpChip.click();
await page.waitForTimeout(300);
const afterMp = await page.locator('[data-card]').count();

// Clear one filter individually.
await page.locator('[data-active-filters] button[aria-label^="Remove filter: Flash"]').click();
await page.waitForTimeout(300);
const afterClearOne = await page.locator('[data-card]').count();

// Clear all.
await page.locator('[data-active-filters] button', { hasText: 'Clear all' }).click();
await page.waitForTimeout(300);
const afterClearAll = await page.locator('[data-card]').count();
const chipsGone = await page.locator('[data-active-filters]').count();

// Unknown handling: adding the opt-in can only widen a positive filter.
const unknownBox = page.locator('#geegle-filter-panel input[type="checkbox"]');
await page.locator('#geegle-filter-panel button', { hasText: /^Multiplayer/ }).first().click();
await page.waitForTimeout(300);
const withoutUnknown = await page.locator('[data-card]').count();
await unknownBox.check();
await page.waitForTimeout(300);
const withUnknown = await page.locator('[data-card]').count();
await page.locator('[data-active-filters] button', { hasText: 'Clear all' }).click();
await page.waitForTimeout(300);

// Alternative-name search.
await page.locator('#library-search').fill('BTD5');
await page.waitForTimeout(400);
const suggestions = await page.locator('[role="listbox"] [role="option"]').allTextContents();
await page.locator('#library-search').press('Enter');
await page.waitForTimeout(500);
const searchResults = await page.locator('[data-card]').count();
const statusText = await page.locator('[role="status"]').first().textContent().catch(() => null);

// Private nickname for the guest account, then a fresh session.
await page.evaluate(() => {
  localStorage.setItem('geegle-game-nicknames:guest', JSON.stringify({ clslope: 'the cone game' }));
});
await page.reload({ waitUntil: 'networkidle' });
await page.waitForSelector('[data-filters-toggle]', { timeout: 15000 });
await page.locator('#library-search').fill('the cone game');
await page.waitForTimeout(400);
const nicknameTop = await page.locator('[role="listbox"] [role="option"]').first().textContent();
await page.evaluate(() => localStorage.removeItem('geegle-game-nicknames:guest'));

console.log(JSON.stringify({
  withoutUnknown, withUnknown, nicknameTop: nicknameTop?.trim(),
  before, flashLabel, afterFlash, activeChips: activeChips.map((t) => t.trim()),
  afterMp, afterClearOne, afterClearAll, chipsGone,
  suggestions: suggestions.map((t) => t.trim()).slice(0, 5),
  searchResults, statusText: statusText?.trim(), errors: errors.slice(0, 5),
}, null, 2));
await browser.close();
