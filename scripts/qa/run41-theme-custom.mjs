// Run 4.1 per-element customisation check: change individual colours, prove the
// change applies only to that element, survives a reload, and that turning
// Ambient Mode off removes the lighting without touching the colours.
//
// Usage: start the app on 5173, then `bun scripts/qa/run41-theme-custom.mjs`

import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const BASE = process.env.GEEGLE_BASE ?? 'http://127.0.0.1:5173';
mkdirSync('docs/evidence/run41', { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`);
};

await page.goto(`${BASE}/#games`, { waitUntil: 'domcontentloaded' });
const notice = page.locator('div.fixed.inset-0.z-50').first();
await notice.waitFor({ state: 'visible', timeout: 6000 }).catch(() => {});
if (await notice.count()) await notice.locator('button').last().click().catch(() => {});

const settings = page.locator('[role="dialog"][aria-label="Settings"]');
const dismissNotices = async () => {
  const overlay = page.locator('div.fixed.inset-0.z-50').first();
  await overlay.waitFor({ state: 'visible', timeout: 1500 }).catch(() => {});
  if (await overlay.count()) {
    await overlay.locator('button').last().click().catch(() => {});
    await page.waitForTimeout(300);
  }
};
const openSettings = async (tab = 'Theme') => {
  await dismissNotices();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.locator('[data-theme-preset]').first().waitFor({ state: 'visible', timeout: 8000 });
  await page.getByRole('tab', { name: tab, exact: true }).click().catch(() => {});
  await page.waitForTimeout(200);
};
const closeSettings = async () => {
  await page.keyboard.press('Escape');
  await settings.waitFor({ state: 'hidden', timeout: 4000 });
  await page.waitForTimeout(300);
};

const read = () =>
  page.evaluate(() => {
    const style = (selector) => {
      const element = document.querySelector(selector);
      return element ? getComputedStyle(element) : null;
    };
    return {
      field: style('.geegle-field')?.backgroundColor ?? null,
      header: style('header')?.backgroundColor ?? null,
      body: getComputedStyle(document.body).backgroundColor,
      card: style('.card')?.backgroundColor ?? null,
      bubbleIn: style('[data-bubble-in-style]')?.backgroundColor ?? null,
    };
  });

await openSettings('Appearance');
const before = await read();

// Search field: pick a strongly different colour through the hex input.
const hex = page.locator('[data-color-row="field"] input[aria-label="Search field hex value"]');
await hex.fill('#c81e1e');
await hex.press('Enter');
await page.waitForTimeout(400);
await closeSettings();
const afterField = await read();
check('the search field takes its own colour', afterField.field === 'rgb(200, 30, 30)', afterField.field ?? 'missing');
check('changing the field leaves the header alone', afterField.header === before.header, `${before.header} -> ${afterField.header}`);
check('changing the field leaves the page background alone', afterField.body === before.body, `${before.body} -> ${afterField.body}`);

// Reload: the choice is local and must still apply.
await page.reload({ waitUntil: 'domcontentloaded' });
// Saved settings load asynchronously; wait for the stored value to be applied.
await page.waitForFunction(
  () => document.querySelector('.geegle-field') &&
    getComputedStyle(document.querySelector('.geegle-field')).backgroundColor === 'rgb(200, 30, 30)',
  { timeout: 8000 },
).catch(() => {});
const afterReload = await read();
check('the field colour survives a reload', afterReload.field === 'rgb(200, 30, 30)', afterReload.field ?? 'missing');

// Header override, then reset just that row.
await openSettings('Appearance');
const headerHex = page.locator('[data-color-row="header"] input[aria-label="Header hex value"]');
await headerHex.fill('#123456');
await headerHex.press('Enter');
await page.waitForTimeout(400);
await closeSettings();
const afterHeader = await read();
check('the header takes its own colour', afterHeader.header === 'rgb(18, 52, 86)', afterHeader.header ?? 'missing');
check('the header override leaves the field alone', afterHeader.field === 'rgb(200, 30, 30)');

await openSettings('Appearance');
await page.locator('[data-color-row="header"] button[aria-label*="Reset"]').click().catch(async () => {
  await page.locator('[data-color-row="header"] button').last().click();
});
await page.waitForTimeout(400);
await closeSettings();
const afterReset = await read();
check('resetting the header returns it to the preset', afterReset.header === before.header, `${afterReset.header}`);
check('resetting the header keeps the field override', afterReset.field === 'rgb(200, 30, 30)');

// Ambient: turn it off, confirm the layer is gone and colours stay.
await openSettings('Theme');
const toggle = page.locator('[data-ambient-toggle]');
const ambientBefore = await page.locator('[data-ambient="on"]').count();
if (!ambientBefore) {
  // Scroll the toggle into view; it lives in the Appearance section.
  await toggle.scrollIntoViewIfNeeded();
}
if (await toggle.getAttribute('aria-checked') === 'false') await toggle.click();
await closeSettings();
const litCount = await page.locator('[data-ambient="on"]').count();
await openSettings('Theme');
await toggle.scrollIntoViewIfNeeded();
await toggle.click();
await closeSettings();
const darkCount = await page.locator('[data-ambient="on"]').count();
const afterAmbientOff = await read();
check('Ambient Mode removes the lighting layer', litCount === 1 && darkCount === 0, `${litCount} -> ${darkCount}`);
check('turning Ambient Mode off keeps custom colours', afterAmbientOff.field === 'rgb(200, 30, 30)');
await page.screenshot({ path: 'docs/evidence/run41/custom-colours-ambient-off.jpg', type: 'jpeg', quality: 76 });

console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL CUSTOMISATION CHECKS PASSED');
await browser.close();
process.exit(failures ? 1 : 0);
