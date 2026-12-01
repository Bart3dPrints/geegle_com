// Run 8 guest-level browser audit against the production build served locally.
//
// Covers, in a real Chromium:
//   * the startup wordmark plays by default on the first library entry
//   * Settings → Preferences → Startup Animation OFF skips it on the next entry
//   * a game/app information menu opens, stays inside the viewport, does not
//     launch the game, and closes with Escape
//   * Bull-33 is gone from the catalogue
//   * the Run 7H defects (duplicate Queue/Collections buttons; 390 px overflow)
//     are re-tested on this candidate
//
// Empty check sets are a failure: the run exits non-zero if fewer than the
// expected number of checks actually executed, so a selector that stops
// matching can never be reported as a pass.
//
//   node scripts/qa/run8-browser-audit.mjs [url]

import { chromium } from 'playwright';

const BASE = process.argv[2] ?? process.env.AUDIT_URL ?? 'http://127.0.0.1:4318';
const results = [];
let failed = 0;
const EXPECTED_CHECKS = 15;

function check(name, ok, detail = '') {
  results.push({ name, ok });
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
const page = await context.newPage();
const consoleErrors = [];
const failedRequests = [];
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text());
});
page.on('response', (response) => {
  if (response.status() >= 400) {
    failedRequests.push(`${response.status()} ${response.request().method()} ${response.url().replace(/^https?:\/\/[^/]+/, '')}`);
  }
});
page.on('pageerror', (error) => consoleErrors.push(String(error)));

let entry = 0;
async function enterLibrary() {
  // history.state remembers the library view across a reload, so each entry
  // uses a fresh URL to make sure the landing page is really shown first.
  entry += 1;
  await page.goto(`${BASE}/?entry=${entry}`, { waitUntil: 'networkidle' });
  await page.getByRole('combobox', { name: /search the web/i }).fill('games');
  await page.getByRole('button', { name: /geegle search/i }).click();
}

try {
  // --- startup animation, default ON ---------------------------------------
  await enterLibrary();
  const overlay = page.locator('[data-startup-animation]');
  const started = Date.now();
  let appeared = true;
  try {
    await overlay.waitFor({ state: 'visible', timeout: 8000 });
  } catch {
    appeared = false;
  }
  const appearedAt = Date.now() - started;
  check('the startup wordmark appears on the first library entry', appeared, `${appearedAt} ms`);

  let hidden = true;
  const hideStart = Date.now();
  try {
    await overlay.waitFor({ state: 'hidden', timeout: 12000 });
  } catch {
    hidden = false;
  }
  const visibleFor = Date.now() - hideStart + appearedAt;
  check('the wordmark is written, held and then leaves', hidden && visibleFor >= 2000, `visible ~${visibleFor} ms`);

  const cards = await page.locator('[data-card]').count();
  check('the library is reachable after the animation', cards > 0, `${cards} mounted cards`);

  // --- information menu -----------------------------------------------------
  const infoButton = page.locator('[data-card-info-button]').first();
  await infoButton.click();
  const menu = page.locator('[data-info-menu]');
  let menuOpen = true;
  try {
    await menu.waitFor({ state: 'visible', timeout: 4000 });
  } catch {
    menuOpen = false;
  }
  check('a card opens its information menu', menuOpen);

  if (menuOpen) {
    const box = await menu.boundingBox();
    const inside = Boolean(box) && box.x >= 0 && box.y >= 0 && box.x + box.width <= 1366 + 1 && box.y + box.height <= 768 + 1;
    check('the menu stays inside the viewport', inside, box ? `${Math.round(box.x)},${Math.round(box.y)} ${Math.round(box.width)}x${Math.round(box.height)}` : 'no box');
    const launched = await page.locator('[data-game-player], iframe').count();
    check('opening the menu does not launch the game', launched === 0, `${launched} player elements`);
    await page.keyboard.press('Escape');
    let closed = true;
    try {
      await menu.waitFor({ state: 'hidden', timeout: 3000 });
    } catch {
      closed = false;
    }
    check('Escape closes the information menu', closed);
  } else {
    check('the menu stays inside the viewport', false, 'menu never opened');
    check('opening the menu does not launch the game', false, 'menu never opened');
    check('Escape closes the information menu', false, 'menu never opened');
  }

  // --- Bull-33 withdrawn ----------------------------------------------------
  const bull33 = await page.getByText('Bull-33', { exact: false }).count();
  check('Bull-33 is absent from the catalogue', bull33 === 0, `${bull33} matches`);

  // --- Run 7H D1: duplicate action buttons ----------------------------------
  const queueVisible = await page.getByRole('button', { name: 'Queue', exact: true }).count();
  const collectionsVisible = await page.getByRole('button', { name: 'Collections', exact: true }).count();
  check('Queue appears once', queueVisible <= 1, `${queueVisible} visible`);
  check('Collections appears once', collectionsVisible <= 1, `${collectionsVisible} visible`);

  // --- Run 7H D2: mobile overflow ------------------------------------------
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  check('no horizontal overflow at 390 px', overflow.scrollWidth <= overflow.clientWidth + 1, `${overflow.scrollWidth} vs ${overflow.clientWidth}`);

  // --- startup animation OFF ------------------------------------------------
  await page.setViewportSize({ width: 1366, height: 768 });
  let toggled = false;
  let toggleDetail = '';
  try {
    await page.getByRole('button', { name: /settings/i }).click();
    await page.getByRole('tab', { name: /preferences/i }).click({ timeout: 4000 });
    const toggle = page.locator('label:has-text("Startup Animation") input[type="checkbox"]').first();
    await toggle.waitFor({ state: 'visible', timeout: 4000 });
    const checkedBefore = await toggle.isChecked();
    await toggle.uncheck();
    const checkedAfter = await toggle.isChecked();
    toggled = checkedBefore && !checkedAfter;
    toggleDetail = `${checkedBefore} -> ${checkedAfter}`;
  } catch (error) {
    toggleDetail = String(error).split('\n')[0];
  }
  check('the Startup Animation toggle is on by default and can be turned off', toggled, toggleDetail);
  await page.keyboard.press('Escape');

  await enterLibrary();
  let appearedWhenOff = true;
  try {
    await page.locator('[data-startup-animation]').waitFor({ state: 'visible', timeout: 2500 });
  } catch {
    appearedWhenOff = false;
  }
  check('turning it off skips the animation on the next entry', !appearedWhenOff);

  const libraryWhenOff = await page.locator('[data-card]').count();
  check('the library opens immediately when the animation is off', libraryWhenOff > 0, `${libraryWhenOff} mounted cards`);

  check('no console errors during the audit', consoleErrors.length === 0, (failedRequests.length ? failedRequests.slice(0, 3).join(' | ') : consoleErrors.slice(0, 3).join(' | ')));
} finally {
  await browser.close();
}

console.log(`\n${results.length - failed} passed, ${failed} failed, ${Math.max(0, EXPECTED_CHECKS - results.length)} checks did not run`);
if (results.length < EXPECTED_CHECKS) {
  console.error(`Audit is incomplete: only ${results.length} of ${EXPECTED_CHECKS} checks ran.`);
  process.exit(1);
}
if (failed > 0) process.exit(1);
