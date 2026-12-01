// Run 7F interface verification.
//
// Proves in a real browser that:
// - exactly one primary dock renders (no second customizable dock, no dock or
//   layout editor buttons anywhere);
// - every destination in the dock works, including Queue and Collections;
// - saved views round-trip through real localStorage;
// - there is no horizontal overflow at desktop, Chromebook and phone widths;
// - the browser console stays clean.
//
// Usage: BASE=http://127.0.0.1:5287/ node scripts/qa/run7f-interface.mjs
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://127.0.0.1:5291/';
const shots = process.env.SHOTS ?? new URL('./shots-run7f/', import.meta.url).pathname;
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));

async function openLibrary() {
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByPlaceholder('Search the web').fill('games');
  await page.getByRole('button', { name: 'Geegle Search' }).click();
  await page.waitForSelector('[data-primary-dock] [data-tab]', { timeout: 20000 });
  // The one-time development notice is a real modal; dismiss it like a visitor.
  // It can mount a moment after the dock, so wait for it instead of guessing.
  const notice = page.locator('[role="dialog"]').filter({ hasText: 'Please wait' });
  try {
    await notice.waitFor({ timeout: 4000 });
    await page.getByRole('button', { name: 'Got it' }).click();
    await notice.waitFor({ state: 'detached', timeout: 4000 });
  } catch {
    // No notice this visit.
  }
  await page.waitForTimeout(500);
}

const report = {};
await openLibrary();

report.docks = await page.locator('[data-primary-dock]').count();
report.secondDock = await page.locator('[data-quick-dock]').count();
report.layoutButtons = await page.locator('[data-layout-editor-open]').count();
report.dockEditors = await page.locator('[data-layout-editor], [data-dock-editor]').count();
report.manageDock = await page.getByText('Manage dock', { exact: false }).count();
report.dockItems = await page.locator('[data-primary-dock] button').allInnerTexts();
assert.equal(report.docks, 1, 'exactly one primary dock');
assert.equal(report.secondDock, 0, 'the duplicate customizable dock is gone');
assert.equal(report.layoutButtons, 0, 'the layout editor button is gone');
assert.equal(report.dockEditors, 0, 'no editor is mounted');
assert.equal(report.manageDock, 0, 'no dock management control remains');
for (const label of ['Games', 'Apps', 'Proxies', 'Friends', 'Notifications', 'Chat', 'Queue', 'Collections']) {
  assert.ok(report.dockItems.some((item) => item.trim().startsWith(label)), `dock keeps ${label}`);
}
await page.screenshot({ path: shots + '/library-1440.png' });

// Queue and Collections open real panels from the one dock.
await page.locator('[data-primary-dock] [data-queue-open]').click();
await page.waitForSelector('[role="dialog"][aria-label*="Queue" i]', { timeout: 5000 });
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
await page.locator('[data-primary-dock] [data-collections-open]').click();
await page.waitForSelector('[role="dialog"][aria-label*="Collection" i]', { timeout: 5000 });
// A guest can open Collections but cannot save one. The panel explains why
// instead of offering a create button that would silently lose the collection.
const collectionGate = page.getByText('Sign in to create collections', { exact: false });
await collectionGate.waitFor({ timeout: 5000 });
report.guestCollectionMessage = (await collectionGate.innerText()).trim();
assert.match(report.guestCollectionMessage, /sign in/i, 'guest collections explain the limitation');
assert.equal(await page.getByLabel('New collection name').count(), 0, 'no dead create control for guests');
await page.keyboard.press('Escape');
await page.waitForTimeout(300);

// Every section still navigates.
for (const tab of ['apps', 'proxies', 'friends', 'notifications', 'chat', 'games']) {
  await page.locator(`[data-primary-dock] [data-tab="${tab}"]`).click();
  await page.waitForTimeout(250);
  assert.equal(await page.locator(`[data-primary-dock] [data-tab="${tab}"]`).getAttribute('aria-current'), 'page', `${tab} tab is current`);
}

// Saved views: save the current presentation, change it, load it back, delete
// and restore it. Data is real localStorage, not a stub.
await page.locator('[data-saved-views-open]').click();
await page.waitForSelector('[data-saved-views]', { timeout: 5000 });
await page.getByLabel('Name this view').fill('Run 7F check');
await page.getByRole('button', { name: 'Save current' }).click();
await page.waitForSelector('text=Run 7F check', { timeout: 5000 });
await page.getByRole('button', { name: 'Load' }).first().click();
const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('geegle-saved-layouts') || '[]'));
assert.ok(stored.some((entry) => entry.name === 'Run 7F check'), 'the saved view reached storage');
await page.locator('[data-saved-views-open]').click();
await page.waitForSelector('[data-saved-views]');
await page.getByRole('button', { name: 'Delete Run 7F check' }).click();
await page.waitForSelector('text=Recently deleted');
await page.getByRole('button', { name: 'Restore' }).first().click();
await page.waitForTimeout(400);
assert.equal(await page.getByRole('button', { name: 'Restore' }).count(), 0, 'restored view leaves the deleted list');
await page.keyboard.press('Escape');
await page.waitForTimeout(300);

// Three widths, no horizontal page overflow.
for (const [name, width, height] of [['desktop', 1440, 900], ['chromebook', 1366, 768], ['mobile', 390, 844]]) {
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(500);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  report[`overflow_${name}`] = overflow;
  assert.equal(overflow, 0, `no horizontal overflow at ${name}`);
  // Every dock destination must be inside the dock at every width: no clipped
  // Chat, Queue or Collections behind a hidden horizontal scroll.
  const clipped = await page.evaluate(() => {
    const nav = document.querySelector('[data-primary-dock] > div');
    const box = nav.getBoundingClientRect();
    return [...nav.querySelectorAll('button')]
      .filter((button) => {
        const rect = button.getBoundingClientRect();
        return rect.left < box.left - 1 || rect.right > box.right + 1;
      })
      .map((button) => button.textContent.trim());
  });
  report[`clipped_${name}`] = clipped;
  assert.deepEqual(clipped, [], `every dock destination is visible at ${name}`);
  await page.screenshot({ path: `${shots}/library-${name}.png`, fullPage: false });
}

assert.deepEqual(errors, [], 'browser console is clean');
console.log(JSON.stringify({ report, errors }, null, 2));
await browser.close();