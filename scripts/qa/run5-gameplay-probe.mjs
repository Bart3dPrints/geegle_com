#!/usr/bin/env node
// Run 5 gameplay batch probe.
//
// For each game: launch it in the real player, interact through the page's own
// input events, and record the account-scoped storage keys the GAME wrote. The
// script never writes a storage key itself. A game with no new keys is reported
// as "no storage observed", never as saving.
//
// Usage:
//   API_URL=... BASE_URL=http://127.0.0.1:5199 node scripts/qa/run5-gameplay-probe.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:5199';
const PASSWORD = process.env.RUN5_PASSWORD ?? `Probe!${Date.now().toString(36)}`;
const USERNAME = `run5p${Date.now().toString(36)}`.slice(0, 32);

const GAMES = [
  { id: 'cl2048', title: '2048', runtime: 'html5' },
  { id: 'clspacebarclicker', title: 'Spacebar Clicker', runtime: 'html5' },
  { id: 'clblockblast', title: 'Block Blast', runtime: 'unity' },
  { id: 'cl3dash', title: '3 Dash', runtime: 'unity' },
  { id: 'cl10bullets', title: '10 Bullets', runtime: 'ruffle' },
  { id: 'cl13bones', title: '13 Bones', runtime: 'emscripten' },
];

const results = [];
const browser = await chromium.launch({ headless: true });

async function openLibrary(page) {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  const search = page.getByRole('combobox', { name: 'Search the web' });
  await search.fill('games');
  await search.press('Enter');
  await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor({ timeout: 15000 });
  const gotIt = page.getByRole('button', { name: 'Got it' });
  if (await gotIt.isVisible().catch(() => false)) await gotIt.click();
}

async function signUp(page) {
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: /Don't have an account/ }).click();
  await page.locator('#auth-username').fill(USERNAME);
  await page.locator('#auth-password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('button', { name: 'Account', exact: true }).waitFor({ timeout: 20000 });
}

async function signIn(page) {
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.locator('#auth-username').fill(USERNAME);
  await page.locator('#auth-password').fill(PASSWORD);
  await page.locator('form').getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('button', { name: 'Account', exact: true }).waitFor({ timeout: 20000 });
}

const scopedKeys = (page, id) =>
  page.evaluate((gameId) => Object.keys(localStorage).filter((key) => key.startsWith(`geegle-game:${gameId}:`)), id);

const unscoped = (key) => key.split(':').slice(3).join(':');

async function launch(page, game) {
  await page.locator('#library-search').fill(game.title);
  const play = page.getByRole("button", { name: `Play ${game.title}`, exact: true }).first();
  await play.waitFor({ timeout: 10000 });
  const started = Date.now();
  await play.click();
  await page.waitForSelector(`iframe[title="${game.title}"]`, { timeout: 30000 });
  const frame = page.frames().find((entry) => entry.url().includes(game.id));
  if (!frame) return { frame: null, loadMs: Date.now() - started };
  await frame.waitForLoadState('domcontentloaded');
  await frame.locator('body').waitFor({ timeout: 20000 });
  return { frame, loadMs: Date.now() - started };
}

async function interact(frame) {
  await frame.evaluate(() => {
    const target = document.querySelector('canvas') || document.body;
    const rect = target.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    for (let press = 0; press < 3; press += 1) {
      for (const type of ['mousedown', 'mouseup', 'click']) {
        target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
      }
    }
    for (const key of ['ArrowRight', ' ', 'Enter', 'ArrowUp']) {
      for (const type of ['keydown', 'keyup']) {
        target.dispatchEvent(new KeyboardEvent(type, { bubbles: true, key, code: key === ' ' ? 'Space' : key }));
      }
    }
  }).catch(() => undefined);
  await frame.page().waitForTimeout(2500);
}

async function exit(page) {
  await page.getByRole('button', { name: 'Back to library' }).click();
  await page.locator('iframe[title]').waitFor({ state: 'detached', timeout: 15000 }).catch(() => undefined);
}

const context = await browser.newContext();
const page = await context.newPage();
page.on('dialog', (dialog) => dialog.accept());
const consoleErrors = [];
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 300));
});
await openLibrary(page);
await signUp(page);

for (const game of GAMES) {
  const before = consoleErrors.length;
  const record = { ...game, launch: 'ok', loadMs: null, keysWritten: [], keys: {}, errors: [], outcome: 'no-storage-observed' };
  try {
    const { frame, loadMs } = await launch(page, game);
    record.loadMs = loadMs;
    if (!frame) {
      record.outcome = 'load-failed';
      record.launch = 'no-frame';
    } else {
      const keysBefore = await scopedKeys(page, game.id);
      await interact(frame);
      const keysAfter = await scopedKeys(page, game.id);
      record.keysWritten = keysAfter.filter((key) => !keysBefore.includes(key));
      for (const key of keysAfter) {
        const value = await page.evaluate((storageKey) => localStorage.getItem(storageKey), key).catch(() => null);
        record.keys[unscoped(key)] = typeof value === 'string' ? value.slice(0, 120) : null;
      }
      if (record.keysWritten.length) record.outcome = 'storage-write-observed';
      await exit(page);
    }
  } catch (error) {
    record.outcome = 'error';
    record.launch = 'error';
    record.errors.push(error instanceof Error ? error.message.slice(0, 300) : String(error));
  }
  record.errors.push(...consoleErrors.slice(before).slice(0, 4));
  results.push(record);
  console.log(`${game.id} [${game.runtime}] ${record.outcome} keys=${record.keysWritten.length} load=${record.loadMs}ms`);
}

// Second independent session: restore before play only for games that wrote keys.
for (const record of results.filter((entry) => entry.keysWritten.length)) {
  const restoreContext = await browser.newContext();
  const restorePage = await restoreContext.newPage();
  restorePage.on('dialog', (dialog) => dialog.accept());
  try {
    await openLibrary(restorePage);
    await signIn(restorePage);
    const { frame } = await launch(restorePage, record);
    if (frame) {
      const values = await frame.evaluate((keys) => keys.map((key) => localStorage.getItem(key)), record.keysWritten.map(unscoped));
      record.restoredInNewSession = values.every((value) => value !== null);
      record.restoredKeys = Object.fromEntries(record.keysWritten.map(unscoped).map((key, index) => [key, typeof values[index] === 'string' ? values[index].slice(0, 120) : null]));
    }
  } catch (error) {
    record.restoreError = error instanceof Error ? error.message.slice(0, 300) : String(error);
  } finally {
    await restoreContext.close();
  }
}

await context.close();
await browser.close();

const evidence = {
  run: 'RUN5',
  generatedAt: new Date().toISOString(),
  environment: { kind: 'local', baseUrl: BASE, note: 'Isolated local backend; no production data touched.' },
  method: 'Programmatic pointer/keyboard events inside each game frame. Only storage the game itself wrote is recorded; no key is written by this script.',
  account: USERNAME,
  games: results,
  summary: {
    total: results.length,
    storageWriteObserved: results.filter((entry) => entry.outcome === 'storage-write-observed').length,
    noStorageObserved: results.filter((entry) => entry.outcome === 'no-storage-observed').length,
    failed: results.filter((entry) => ['load-failed', 'error'].includes(entry.outcome)).length,
    restoredInNewSession: results.filter((entry) => entry.restoredInNewSession).length,
  },
};
mkdirSync(new URL('../../docs/evidence/run5/', import.meta.url), { recursive: true });
writeFileSync(new URL('../../docs/evidence/run5/gameplay-probe.json', import.meta.url), `${JSON.stringify(evidence, null, 2)}\n`);
console.log(JSON.stringify(evidence.summary));
