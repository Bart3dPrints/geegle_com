// Visual coverage for the major surfaces outside the library grid.
//
// The appearance review already covers the library, themes, settings, startup,
// backgrounds and the mobile tutorial. This script captures the remaining
// first-class surfaces a visitor can open - Chat, Friends, Notifications,
// Collections and the game player - so "review every major interface surface"
// is backed by images instead of inference.
//
// Usage: BASE=http://127.0.0.1:41730/ node scripts/qa/run10d-surfaces.mjs
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const base = process.env.BASE ?? 'http://127.0.0.1:41730/';
const outDir = resolve('docs/evidence/run10/surfaces');
await mkdir(outDir, { recursive: true });

const browser = await chromium.launch();
const report = { base, startedAt: new Date().toISOString(), captures: [], errors: [] };

async function open(colorScheme) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme });
  await context.addInitScript(() => {
    try {
      localStorage.setItem('geegle-library-notice-dismissed', 'true');
      localStorage.setItem('geegle-startup-animation', 'false');
      localStorage.setItem('geegle-release-ack:guest', JSON.stringify('1.5.0'));
    } catch {
      /* the real document runs this again with an origin */
    }
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => report.errors.push(`${colorScheme}: ${String(error).slice(0, 200)}`));
  page.on('console', (message) => {
    if (message.type() === 'error') report.errors.push(`${colorScheme}: ${message.text().slice(0, 200)}`);
  });
  return { context, page };
}

async function dismiss(page) {
  for (let pass = 0; pass < 3; pass += 1) {
    for (const label of ['Got it', 'Not now', 'Continue as guest']) {
      const button = page.getByRole('button', { name: label });
      if (await button.count()) await button.first().click({ timeout: 1500 }).catch(() => undefined);
    }
    for (const label of ['Dismiss announcement', 'Dismiss release notes']) {
      const button = page.locator(`button[aria-label="${label}"]`);
      if (await button.count()) await button.first().click({ timeout: 1500 }).catch(() => undefined);
    }
    await page.waitForTimeout(180);
  }
}

async function enter(page) {
  await page.goto(base, { waitUntil: 'load', timeout: 60000 });
  if ((await page.locator('[data-primary-dock]').count()) === 0) {
    await page.locator('.gl-field input').first().fill('games');
    await page.keyboard.press('Enter');
  }
  await page.waitForSelector('[data-primary-dock]', { timeout: 60000 });
  await dismiss(page);
  await page.waitForTimeout(400);
}

async function capture(page, name, colorScheme) {
  const path = `surfaces/${name}-${colorScheme}.png`;
  await page.screenshot({ path: resolve('docs/evidence/run10', path), fullPage: false });
  report.captures.push({ name, colorScheme, path });
  return path;
}

for (const colorScheme of ['dark', 'light']) {
  const { context, page } = await open(colorScheme);
  await enter(page);

  for (const tab of ['chat', 'friends', 'notifications']) {
    await page.locator(`[data-tab="${tab}"]`).click();
    await page.waitForTimeout(900);
    assert.ok(await page.locator('[data-primary-dock]').count(), `${tab} keeps the dock`);
    await capture(page, tab, colorScheme);
  }

  // Collections is a dialog, not a tab.
  await page.locator('[data-collections-open]').click();
  await page.waitForTimeout(600);
  await capture(page, 'collections', colorScheme);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // The player is the one surface with an iframe. A local game loads without a
  // CDN, so a screenshot here proves the shell, not a remote dependency.
  await page.locator('[data-tab="games"]').click();
  await page.waitForTimeout(500);
  // Use the locally hosted 2048 build the audit already exercises: the first
  // catalog card is not guaranteed to mount the in-page player.
  const search = page.locator('[data-tutorial="library-search"] input');
  await search.click();
  await search.fill('');
  await search.pressSequentially('2048', { delay: 20 });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(700);
  const card = page.locator('[data-card]').first();
  await card.getByRole('button', { name: /^Play / }).click();
  // A guest is asked once per session to continue without an account before
  // the first launch; answer it the way a visitor does.
  const guest = page.getByRole('button', { name: 'Continue as guest' });
  if (await guest.count()) await guest.first().click({ timeout: 3000 }).catch(() => undefined);
  await page.waitForSelector('[data-game-player]', { timeout: 20000 });
  await page.waitForTimeout(1600);
  await capture(page, 'player', colorScheme);

  await context.close();
}

await writeFile(resolve('docs/evidence/run10', 'surfaces.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({ captures: report.captures.length, errors: report.errors }, null, 2));
await browser.close();
