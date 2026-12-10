// Run 14 user-visible latency, measured in the built app.
//
//   node scripts/qa/run14-perf.mjs [baseUrl] [outFile]
//
// Times are wall-clock from a user action to the element the user needs next,
// not component mount counts. Three samples per metric, median reported.

import { chromium } from '@playwright/test';
import { writeFile } from 'node:fs/promises';

const baseUrl = process.argv[2] || 'http://127.0.0.1:5091/';
const outFile = process.argv[3] || 'docs/evidence/run14/performance.json';

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.addInitScript(() => {
  try { localStorage.setItem('geegle-entry-ok', '1'); } catch { /* ignore */ }
});

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return Math.round(sorted[Math.floor(sorted.length / 2)] * 10) / 10;
};

const samples = { libraryEntryMs: [], settingsOpenMs: [] };

for (let run = 0; run < 3; run += 1) {
  const page = await context.newPage();
  const start = Date.now();
  await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  await page.locator('input[placeholder="Search the web"]').waitFor({ state: 'visible', timeout: 15000 });
  const landingMs = Date.now() - start;

  const entryStart = Date.now();
  await page.fill('input[placeholder="Search the web"]', 'games');
  await page.press('input[placeholder="Search the web"]', 'Enter');
  // The library is usable when its own search field and the card grid exist.
  await page.locator('[data-tutorial="library-search"]').first().waitFor({ state: 'visible', timeout: 20000 });
  await page.locator('[data-tutorial="game-card"]').first().waitFor({ state: 'visible', timeout: 20000 });
  samples.libraryEntryMs.push(Date.now() - entryStart);

  // The owner announcement is queued behind the library notice. Dismiss every
  // startup dialog so the next action is the one being timed, not a blocked
  // click. A short loop covers the 260 ms queue and the notice hand-off.
  for (let attempt = 0; attempt < 6; attempt += 1) {
    await page.waitForTimeout(400);
    if ((await page.locator('[role="dialog"]').count()) === 0) continue;
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
  }

  const settingsStart = Date.now();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('[role="dialog"]').first().waitFor({ state: 'visible', timeout: 15000 });
  samples.settingsOpenMs.push(Date.now() - settingsStart);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  const memory = await page.evaluate(() => {
    const value = performance.memory;
    return value ? Math.round(value.usedJSHeapSize / 1048576) : null;
  });
  samples.usedHeapMb = memory;
  samples.landingMs = samples.landingMs ?? [];
  samples.landingMs.push(landingMs);
  await page.close();
}

const summary = {
  generatedAt: new Date().toISOString(),
  baseUrl,
  viewport: '1440x900',
  samples,
  median: {
    landingMs: median(samples.landingMs ?? [0]),
    libraryEntryMs: median(samples.libraryEntryMs),
    settingsOpenMs: median(samples.settingsOpenMs),
  },
};
await writeFile(outFile, `${JSON.stringify(summary, null, 2)}\n`);
console.log(JSON.stringify(summary, null, 2));
await browser.close();
