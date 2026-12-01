// Run 7F tutorial verification in a real browser: replay, progress, Back,
// Next/Finish, Skip, focus restoration, and no cancelled layout/dock steps.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://127.0.0.1:5287/';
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
  const notice = page.locator('[role="dialog"]').filter({ hasText: 'Please wait' });
  try {
    await notice.waitFor({ timeout: 4000 });
    await page.getByRole('button', { name: 'Got it' }).click();
    await notice.waitFor({ state: 'detached', timeout: 4000 });
  } catch { /* no notice */ }
  await page.waitForTimeout(400);
}

const report = {};
await openLibrary();

// The version indicator and the once-per-release announcement are real.
await page.waitForSelector('[data-tutorial="version-badge"]', { timeout: 5000 });
report.version = (await page.locator('[data-tutorial="version-badge"]').innerText()).trim();
assert.match(report.version, /^V\d+\.\d+\.\d+$/);
const announcement = page.locator('[data-tutorial="release-announcement"]');
report.announcement = await announcement.count();
if (report.announcement) assert.match(await announcement.innerText(), /new in this release/i);

await page.locator('[data-tutorial="settings-open"]').click();
await page.waitForSelector('[data-tutorial="settings-tab-tutorial"]', { timeout: 5000 });
await page.locator('[data-tutorial="settings-tab-tutorial"]').click();
await page.waitForSelector('[data-tutorial="tutorial-panel"]', { timeout: 5000 });

const disabledReplays = await page.locator('[data-tutorial="tutorial-panel"] button[aria-label^="Replay the"]').evaluateAll(
  (buttons) => buttons.filter((button) => button.disabled).map((button) => button.getAttribute('aria-label')),
);
report.disabledReplays = disabledReplays;
assert.deepEqual(disabledReplays, [], 'every available section can be replayed');
report.progress = (await page.locator('[data-tutorial="tutorial-panel"]').getByText(/\d+ of \d+ steps/).innerText()).trim();

// Replay the library section and walk forward through every step. A missing
// target would make the engine skip ahead, so the counter must increase by one.
await page.getByRole('button', { name: 'Replay the Games library tutorial' }).click();
const card = page.locator('[data-tutorial-card]');
await card.waitFor({ state: 'visible', timeout: 5000 });
const titles = [];
const preview = [];
let lastIndex = 0;
for (let guard = 0; guard < 40; guard += 1) {
  await page.waitForTimeout(250);
  const progressText = (await card.locator('p').first().innerText()).trim();
  const match = progressText.match(/(\d+)\s+of\s+(\d+)/i);
  assert.ok(match, 'tutorial shows progress: ' + progressText);
  const index = Number(match[1]);
  const total = Number(match[2]);
  assert.ok(index === lastIndex + 1 || index === lastIndex, 'progress advances one step at a time: ' + progressText);
  lastIndex = Math.max(lastIndex, index);
  const title = (await card.locator('h3').innerText()).trim();
  const body = (await card.locator('p').nth(1).innerText()).trim();
  if (!titles.includes(title)) titles.push(title);
  assert.doesNotMatch(title + ' ' + body, /manage dock|layout editor|rearrange the (dock|interface)|drag the dock/i);
  preview.push(`${index}/${total} ${title}`);
  if (await card.getByRole('button', { name: 'Finish' }).count()) {
    await card.getByRole('button', { name: 'Finish' }).click();
    break;
  }
  if (lastIndex >= 2) {
    // Back must return to the previous step and keep the counter stable.
    const beforeBack = lastIndex;
    await card.getByRole('button', { name: 'Back' }).click();
    await page.waitForTimeout(200);
    const backText = (await card.locator('p').first().innerText()).trim();
    const backIndex = Number(backText.match(/(\d+)\s+of/i)[1]);
    assert.equal(backIndex, beforeBack - 1, 'Back returns one step');
    await card.getByRole('button', { name: 'Next' }).click();
    await page.waitForTimeout(200);
    const forwardText = (await card.locator('p').first().innerText()).trim();
    assert.equal(Number(forwardText.match(/(\d+)\s+of/i)[1]), beforeBack, 'Next returns to the same step');
  }
  await card.getByRole('button', { name: 'Next' }).click();
}
await card.waitFor({ state: 'detached', timeout: 5000 });
report.librarySteps = titles.length;
report.lastStep = lastIndex;
report.preview = preview.slice(0, 3);
assert.ok(titles.length >= 5, 'the library tour presents real steps');

// Skip closes immediately and restores focus to a stable shell control.
await page.waitForTimeout(200);
if (!(await page.locator('[data-tutorial="tutorial-panel"]').count())) {
  await page.locator('[data-tutorial="settings-open"]').click();
  await page.waitForSelector('[data-tutorial="settings-tab-tutorial"]', { timeout: 5000 });
  await page.locator('[data-tutorial="settings-tab-tutorial"]').click();
  await page.waitForSelector('[data-tutorial="tutorial-panel"]', { timeout: 5000 });
}
await page.getByRole('button', { name: 'Replay the full tutorial' }).click();
await card.waitFor({ state: 'visible', timeout: 5000 });
await card.getByRole('button', { name: 'Skip' }).click();
await card.waitFor({ state: 'detached', timeout: 5000 });
await page.waitForTimeout(250);
report.focusAfterSkip = await page.evaluate(() => {
  const active = document.activeElement;
  return active ? (active.getAttribute('data-tutorial') || active.getAttribute('aria-label') || active.tagName) : null;
});
assert.ok(report.focusAfterSkip && report.focusAfterSkip !== 'BODY', 'focus returns to a control after Skip');

assert.deepEqual(errors, [], 'browser console is clean');
console.log(JSON.stringify({ report, errors }, null, 2));
await browser.close();