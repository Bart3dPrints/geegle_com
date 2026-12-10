// Run 14 acceptance: the owner announcement and the interactive background
// settings, measured in a real built app (npm start -> dist).
//
//   node scripts/qa/run14-acceptance.mjs [baseUrl] [outDir]
//
// It covers the exact copy, both dismissal scopes, the desktop and 390 px
// layouts, Escape and focus, one dialog at a time, the settings controls and
// the single-canvas rule across preset switches.

import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const baseUrl = process.argv[2] || 'http://127.0.0.1:5091/';
const outDir = resolve(process.argv[3] || 'docs/evidence/run14');
const EXACT_TEXT =
  "hi guys :) if ygs arent gonna use chat notifs or friends ima remove it cus it lowk adds like 3 gb's of code and it takes me ages to clone the github repo. if you want it kept, send a message in the public channel.";
const results = [];
const consoleErrors = [];
const record = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

async function enterLibrary(page) {
  await page.fill('input[placeholder="Search the web"]', 'games');
  await page.press('input[placeholder="Search the web"]', 'Enter');
  // The one-time library notice can arrive first; the owner announcement waits
  // for it. Either way, the library itself is what we need.
  // Settings load asynchronously, so the one-time notice can arrive several
  // seconds after the library paints. Wait for it or the owner dialog.
  const notice = page.getByRole('button', { name: 'Got it' });
  const owner = page.locator('[data-owner-announcement]');
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    if (await owner.count()) return;
    if (await notice.count()) {
      if (await notice.first().isVisible().catch(() => false)) {
        await notice.first().click();
        return;
      }
    }
    await page.waitForTimeout(250);
  }
}

async function waitForOwner(page, timeout = 20000) {
  await page.locator('[data-owner-announcement]').waitFor({ state: 'visible', timeout });
}

async function dismissNoticeIfPresent(page) {
  const notice = page.getByRole('button', { name: 'Got it' });
  try {
    if ((await notice.count()) && (await notice.first().isVisible())) {
      await notice.first().click({ timeout: 5000 });
    }
  } catch {
    // The notice can finish animating out between the check and the click.
  }
}

await mkdir(outDir, { recursive: true });
const browser = await chromium.launch();

// ---------------------------------------------------------------- desktop
const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await desktop.addInitScript(() => {
  try { localStorage.setItem('geegle-entry-ok', '1'); } catch { /* ignore */ }
});
let page = await desktop.newPage();
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text());
});
page.on('pageerror', (error) => consoleErrors.push(String(error)));

await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);
record(
  'landing page does not show the owner announcement',
  (await page.locator('[data-owner-announcement]').count()) === 0,
);

await enterLibrary(page);
await waitForOwner(page);

const dialog = page.locator('[data-owner-announcement]');
const text = await page.locator('#owner-announcement-text').innerText();
record('owner copy is exact', text.trim() === EXACT_TEXT, JSON.stringify(text.slice(0, 40)));
record(
  'no heading, title or icon in the dialog',
  (await dialog.locator('h1,h2,h3,h4,h5,h6,[title]').count()) === 0
    && (await dialog.locator('svg').count()) === 1,
  `${await dialog.locator('svg').count()} svg (the close cross)`,
);
record(
  'Close and Never show again are present',
  (await page.getByRole('button', { name: 'Close', exact: true }).count()) === 1
    && (await page.getByRole('button', { name: 'Never show again' }).count()) === 1,
);
record(
  'only one dialog is open',
  (await page.locator('[role="dialog"]').count()) === 1,
  `${await page.locator('[role="dialog"]').count()} dialogs`,
);
await page.waitForTimeout(400);
await page.screenshot({ path: resolve(outDir, 'announcement-1440x900.png') });

// Focus starts on Close and Escape dismisses.
const focusedLabel = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '');
record('Close receives focus when the dialog opens', focusedLabel === 'Close', focusedLabel);
await page.keyboard.press('Escape');
await page.waitForTimeout(400);
record('Escape closes the announcement', (await page.locator('[data-owner-announcement]').count()) === 0);
const sessionKey = await page.evaluate(() =>
  Object.keys(sessionStorage).find((key) => key.startsWith('geegle-owner-announcement-session')),
);
record('Close is stored for this tab session', Boolean(sessionKey), sessionKey ?? 'missing');

// Reload: the library opens again and the announcement stays closed.
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1200);
if (await page.locator('input[placeholder="Search the web"]').count()) {
  await enterLibrary(page);
} else {
  await dismissNoticeIfPresent(page);
}
await page.waitForTimeout(6500);
record(
  'Close survives a reload in the same tab',
  (await page.locator('[data-owner-announcement]').count()) === 0,
);

// A new tab starts a new session and shows the message again.
const secondTab = await desktop.newPage();
await secondTab.goto(baseUrl, { waitUntil: 'domcontentloaded' });
await secondTab.waitForTimeout(1200);
await enterLibrary(secondTab);
await waitForOwner(secondTab);
record('a new tab shows the announcement again (session scope)', true);

// Never show again is browser-scoped.
await secondTab.getByRole('button', { name: 'Never show again' }).click();
await secondTab.waitForTimeout(300);
const neverKey = await secondTab.evaluate(() =>
  Object.keys(localStorage).find((key) => key.startsWith('geegle-owner-announcement:')),
);
record('Never show again writes the versioned browser preference', Boolean(neverKey), neverKey ?? 'missing');
await secondTab.reload({ waitUntil: 'domcontentloaded' });
await secondTab.waitForTimeout(1200);
if (await secondTab.locator('input[placeholder="Search the web"]').count()) {
  await enterLibrary(secondTab);
} else {
  await dismissNoticeIfPresent(secondTab);
}
await secondTab.waitForTimeout(6500);
record(
  'Never show again survives a reload',
  (await secondTab.locator('[data-owner-announcement]').count()) === 0,
);

// ------------------------------------------------------------ background UI
// The second tab is already in the library and has no announcement left.
const backgroundPage = secondTab;
await backgroundPage.getByRole('button', { name: 'Settings' }).click();
await backgroundPage.locator('[data-tutorial="settings-tab-appearance"]').click();
await backgroundPage.waitForTimeout(500);
const enable = backgroundPage.getByLabel('Enable interactive background');
// A real click: dispatching from the element avoids Playwright waiting for a
// navigation that this settings panel never performs.
await enable.evaluate((element) => element.click());
await backgroundPage.waitForTimeout(300);
record('the background switch turns on', await enable.isChecked());
await backgroundPage.waitForTimeout(800);
const animatedCanvases = () =>
  backgroundPage.locator('[data-interactive-background][data-interactive-paused="false"] canvas').count();
record(
  'enabling the background runs exactly one animated canvas',
  (await animatedCanvases()) === 1,
  `${await animatedCanvases()} animated canvases`,
);
record(
  'the library layer pauses while the settings preview is open',
  (await backgroundPage.locator('[data-interactive-background][data-interactive-paused="true"]').count()) >= 1,
);
record(
  'the live preview is the real component',
  (await backgroundPage.locator('[data-interactive-preview="true"] canvas').count()) === 1,
);

const presets = ['Particle Network', 'Aurora', 'Contour Waves', 'Interactive Grid', 'Starfield', 'Static'];
for (const preset of presets) {
  await backgroundPage.getByRole('button', { name: preset, exact: true }).click();
  await backgroundPage.waitForTimeout(220);
  const found = await backgroundPage.locator(`[data-interactive-background="${preset === 'Particle Network' ? 'particles' : preset === 'Contour Waves' ? 'contour' : preset === 'Interactive Grid' ? 'grid' : preset.toLowerCase()}"]`).count();
  record(`${preset} switches the live layer`, found >= 1);
}
const canvasesAfterSwitching = await animatedCanvases();
record('switching presets never runs two animated canvases', canvasesAfterSwitching === 1, `${canvasesAfterSwitching}`);

// Secondary HEX actually reaches the stored settings.
const secondaryInput = backgroundPage.locator('[aria-label="Secondary HEX colour"]');
await secondaryInput.fill('#f59e0b');
await secondaryInput.press('Enter');
await backgroundPage.waitForTimeout(900);
const stored = await backgroundPage.evaluate(() => {
  try { return JSON.parse(localStorage.getItem('geegle-appearance') || '{}'); } catch { return {}; }
});
record(
  'the secondary HEX reaches the saved appearance',
  stored?.interactive?.secondary === '#f59e0b',
  JSON.stringify(stored?.interactive?.secondary ?? null),
);
record(
  'colour changes do not rewrite game-card styling',
  stored?.card === null || stored?.card === undefined,
  JSON.stringify(stored?.card ?? null),
);
await backgroundPage.getByRole('button', { name: 'Aurora', exact: true }).click();
await backgroundPage.waitForTimeout(400);
await backgroundPage.screenshot({ path: resolve(outDir, 'settings-backgrounds-1440x900.png') });
await backgroundPage.getByRole('button', { name: 'Close settings' }).click().catch(async () => {
  await backgroundPage.keyboard.press('Escape');
});
await backgroundPage.waitForTimeout(500);
await backgroundPage.screenshot({ path: resolve(outDir, 'library-aurora-1440x900.png') });

// --------------------------------------------------------------- mobile
const mobile = await browser.newContext({ viewport: { width: 390, height: 844 } });
await mobile.addInitScript(() => {
  try { localStorage.setItem('geegle-entry-ok', '1'); } catch { /* ignore */ }
});
const mobilePage = await mobile.newPage();
await mobilePage.goto(baseUrl, { waitUntil: 'domcontentloaded' });
await mobilePage.waitForTimeout(1200);
await enterLibrary(mobilePage);
await waitForOwner(mobilePage, 25000);
const box = await mobilePage.locator('[data-owner-announcement] > div').boundingBox();
record('the announcement fits a 390 px screen', Boolean(box) && box.width <= 374, box ? `${Math.round(box.width)} px` : 'no box');
record(
  'both buttons are visible on a small screen',
  (await mobilePage.getByRole('button', { name: 'Close', exact: true }).isVisible())
    && (await mobilePage.getByRole('button', { name: 'Never show again' }).isVisible()),
);
await mobilePage.waitForTimeout(400);
await mobilePage.screenshot({ path: resolve(outDir, 'announcement-390x844.png') });

// Keyboard-only escape on the small screen.
await mobilePage.keyboard.press('Tab');
await mobilePage.keyboard.press('Tab');
await mobilePage.keyboard.press('Escape');
await mobilePage.waitForTimeout(300);
record('Escape works on the small screen', (await mobilePage.locator('[data-owner-announcement]').count()) === 0);

await browser.close();

const summary = {
  generatedAt: new Date().toISOString(),
  baseUrl,
  passed: results.filter((entry) => entry.ok).length,
  failed: results.filter((entry) => !entry.ok).length,
  results,
  consoleErrors: [...new Set(consoleErrors)].slice(0, 20),
};
await writeFile(resolve(outDir, 'acceptance.json'), `${JSON.stringify(summary, null, 2)}\n`);
console.log(`\n${summary.passed} passed, ${summary.failed} failed`);
if (summary.failed > 0) process.exitCode = 1;
