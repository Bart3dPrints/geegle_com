#!/usr/bin/env node
// Run 5 gameplay batch probe.
//
// For each game: launch it in the real player, interact through the page's own
// input events, and record observable facts:
//   * the wrapper opened a frame;
//   * the frame rendered something and its pixels changed after input;
//   * the GAME itself wrote account-scoped localStorage or IndexedDB.
//
// The script writes no storage key. "Active rendering" is not "playable": a
// game can animate a menu forever. A game is only counted as saving when its
// own code wrote data, and only as save-compatible when a second account
// session receives that data.
//
// Usage:
//   BASE_URL=http://127.0.0.1:5199 node scripts/qa/run5-gameplay-probe.mjs
//   GAMES=cladarkroom,clcoreball node scripts/qa/run5-gameplay-probe.mjs
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:5199';
const PASSWORD = process.env.RUN5_PASSWORD ?? `Probe!${Date.now().toString(36)}`;
const USERNAME = `run5p${Date.now().toString(36)}`.slice(0, 32);

// Candidates whose own shipped code contains persistence calls, mapped from
// public/games/*.html by scripts/qa persistence scan. A hit is still only a
// hit; each one must write during play.
const DEFAULT_GAMES = [
  { id: 'cladarkroom', title: 'A Dark Room', runtime: 'html5' },
  { id: 'clquantumclicker', title: 'Quantum Clicker', runtime: 'html5' },
  { id: 'clcoreball', title: 'Core Ball', runtime: 'html5' },
  { id: 'clbasketbros', title: 'Basket Bros', runtime: 'html5' },
  { id: 'clbaseballbros', title: 'Baseball Bros', runtime: 'html5' },
  { id: 'clescaperoad3', title: 'Escape Road 3', runtime: 'html5' },
  { id: 'clmonkeymartenc', title: 'Monkey Mart Enc', runtime: 'html5' },
  { id: 'cloppositeday', title: 'Opposite Day', runtime: 'html5' },
  { id: 'clobby456', title: 'Obby 456', runtime: 'html5' },
  { id: 'clbrainrot', title: 'Brain Rot', runtime: 'html5' },
  { id: 'cldyingdreams', title: 'Dying Dreams', runtime: 'html5' },
  { id: 'clunonomercy', title: 'UNO No Mercy', runtime: 'html5' },
];

const GAMES = process.env.GAMES
  ? DEFAULT_GAMES.filter((game) => process.env.GAMES.split(',').includes(game.id))
  : DEFAULT_GAMES;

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

const scopedDatabases = (page, id) =>
  page.evaluate(async (gameId) => {
    if (!indexedDB.databases) return [];
    const prefix = `geegle-game:${gameId}:`;
    return (await indexedDB.databases()).map((entry) => entry.name ?? '').filter((name) => name.startsWith(prefix));
  }, id);

const unscoped = (key) => key.split(':').slice(3).join(':');

// Vendor/analytics keys are written by ad or SDK bundles, not by game progress.
const VENDOR_KEY = /^(vms--|gd_|gmsdk|google|_g|__g|fb_|sentry|AMP_|_ga|vmsd)/i;
const gameKeysOf = (keys) => keys.map(unscoped).filter((key) => !VENDOR_KEY.test(key));

async function launch(page, game) {
  // A previous failed launch can leave the player open; close it first.
  if (await page.locator('iframe[title]').count()) await exit(page);
  await page.locator('#library-search').fill(game.title);
  const play = page.getByRole('button', { name: `Play ${game.title}`, exact: true }).first();
  await play.waitFor({ timeout: 10000 });
  const started = Date.now();
  await play.click({ timeout: 10000 }).catch(() => play.click({ timeout: 5000, force: true }));
  await page.waitForSelector(`iframe[title="${game.title}"]`, { timeout: 30000 });
  const wanted = game.id.toLowerCase();
  let frame = null;
  for (let attempt = 0; attempt < 20 && !frame; attempt += 1) {
    frame = page.frames().find((entry) => entry.url().toLowerCase().includes(wanted));
    if (!frame) await page.waitForTimeout(300);
  }
  // Some wrappers load the game in a nested frame whose URL omits the id; use
  // the player's only child frame in that case.
  frame ??= page.frames().find((entry) => entry !== page.mainFrame()) ?? null;
  if (!frame) return { frame: null, loadMs: Date.now() - started };
  await frame.waitForLoadState('domcontentloaded').catch(() => undefined);
  await frame.locator('body').waitFor({ timeout: 20000 }).catch(() => undefined);
  return { frame, loadMs: Date.now() - started };
}

/** Screenshot of the game frame; used only as a change detector. */
async function frameHash(frame) {
  try {
    const png = await frame.locator('body').screenshot({ timeout: 5000 });
    return createHash('sha256').update(png).digest('hex').slice(0, 16);
  } catch {
    return null;
  }
}

async function interact(frame) {
  // Real clicks: many games gate audio/pointer lock/progress behind a gesture,
  // and DOM-driven games only react to clicks on their own controls.
  await frame.locator('canvas').first().click({ timeout: 3000 }).catch(() => undefined);
  const buttons = frame.locator('button:visible, [role="button"]:visible');
  const buttonCount = Math.min(await buttons.count().catch(() => 0), 3);
  for (let index = 0; index < buttonCount; index += 1) {
    for (let press = 0; press < 8; press += 1) {
      await buttons.nth(index).click({ timeout: 1500, force: true }).catch(() => undefined);
    }
  }
  await frame.page().waitForTimeout(1000);
  await frame.evaluate(() => {
    const target = document.querySelector('canvas') || document.body;
    const rect = target.getBoundingClientRect();
    for (let step = 0; step < 12; step += 1) {
      const x = rect.left + rect.width * (0.2 + (step % 6) * 0.12);
      const y = rect.top + rect.height * (0.3 + (step % 4) * 0.15);
      for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
        target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
      }
    }
    for (let press = 0; press < 12; press += 1) {
      for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowUp', ' ', 'Enter']) {
        for (const type of ['keydown', 'keyup']) {
          window.dispatchEvent(new KeyboardEvent(type, { bubbles: true, key, code: key === ' ' ? 'Space' : key }));
        }
      }
    }
  }).catch(() => undefined);
  await frame.page().waitForTimeout(4000);
}

async function exit(page) {
  const back = page.getByRole('button', { name: 'Back to library' });
  if (await back.count()) await back.first().click({ timeout: 8000 }).catch(() => undefined);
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
  const record = {
    ...game,
    launch: 'ok',
    loadMs: null,
    canvas: false,
    renderingChanged: false,
    audioElements: 0,
    keysAtLoad: [],
    keysWritten: [],
    databasesAtLoad: [],
    databasesWritten: [],
    keys: {},
    errors: [],
    outcome: 'loaded',
  };
  try {
    const { frame, loadMs } = await launch(page, game);
    record.loadMs = loadMs;
    if (!frame) {
      record.outcome = 'load-failed';
      record.launch = 'no-frame';
      await exit(page);
    } else {
      const keysBefore = await scopedKeys(page, game.id);
      const databasesBefore = await scopedDatabases(page, game.id);
      const hashBefore = await frameHash(frame);
      await interact(frame);
      const hashAfter = await frameHash(frame);
      const keysAfter = await scopedKeys(page, game.id);
      const databasesAfter = await scopedDatabases(page, game.id);
      record.canvas = await frame.locator('canvas').count().then((count) => count > 0).catch(() => false);
      record.audioElements = await frame.locator('audio, video').count().catch(() => 0);
      record.renderingChanged = Boolean(hashBefore && hashAfter && hashBefore !== hashAfter);
      record.gameKeysAtLoad = gameKeysOf(keysBefore);
      record.keysAtLoad = keysBefore;
      record.keysWritten = gameKeysOf(keysAfter).filter((key) => !record.gameKeysAtLoad.includes(key));
      record.databasesAtLoad = databasesBefore;
      record.databasesWritten = databasesAfter.filter((name) => !databasesBefore.includes(name));
      for (const key of keysAfter) {
        const name = unscoped(key);
        if (VENDOR_KEY.test(name)) continue;
        const value = await page.evaluate((storageKey) => localStorage.getItem(storageKey), key).catch(() => null);
        record.keys[name] = typeof value === 'string' ? value.slice(0, 120) : null;
      }
      record.outcome = record.keysWritten.length || record.gameKeysAtLoad.length || record.databasesWritten.length
        ? 'storage-write-observed'
        : record.renderingChanged
          ? 'active-rendering-no-save'
          : 'loaded-no-change';
      await exit(page);
    }
  } catch (error) {
    record.outcome = 'error';
    record.launch = 'error';
    record.errors.push(error instanceof Error ? error.message.slice(0, 300) : String(error));
    await exit(page).catch(() => undefined);
  }
  record.errors.push(...consoleErrors.slice(before).slice(0, 4));
  results.push(record);
  console.log(`${game.id} ${record.outcome} changed=${record.renderingChanged} keys=${record.keysWritten.length} idb=${record.databasesWritten.length} load=${record.loadMs}ms`);
}

// Second independent session, only for games that wrote their own data.
const saveCandidates = (entry) => [...new Set([...(entry.gameKeysAtLoad ?? []), ...entry.keysWritten])];
for (const record of results.filter((entry) => saveCandidates(entry).length || entry.databasesWritten.length)) {
  const restoreContext = await browser.newContext();
  const restorePage = await restoreContext.newPage();
  restorePage.on('dialog', (dialog) => dialog.accept());
  try {
    await openLibrary(restorePage);
    await signIn(restorePage);
    const { frame } = await launch(restorePage, record);
    if (frame) {
      const keys = saveCandidates(record);
      const values = await frame.evaluate((entries) => entries.map((key) => localStorage.getItem(key)), keys);
      const dbs = await scopedDatabases(restorePage, record.id);
      record.restoredInNewSession = keys.every((key, index) => typeof values[index] === 'string' && values[index] === record.keys[key])
        && record.databasesWritten.every((name) => dbs.includes(name));
      record.restoredKeys = Object.fromEntries(keys.map((key, index) => [key, typeof values[index] === 'string' ? values[index].slice(0, 120) : null]));
    }
  } catch (error) {
    record.restoreError = error instanceof Error ? error.message.slice(0, 300) : String(error);
  } finally {
    await restoreContext.close();
  }
}

await context.close();
await browser.close();

const summary = {
  total: results.length,
  wrapperLoaded: results.filter((entry) => entry.outcome !== 'load-failed' && entry.outcome !== 'error').length,
  activeRendering: results.filter((entry) => entry.renderingChanged).length,
  gameStorageObserved: results.filter((entry) => (entry.gameKeysAtLoad?.length || entry.keysWritten.length || entry.databasesWritten.length)).length,
  activeRenderingWithNoSave: results.filter((entry) => entry.outcome === 'active-rendering-no-save').length,
  noVisibleChange: results.filter((entry) => entry.outcome === 'loaded-no-change').length,
  failed: results.filter((entry) => ['load-failed', 'error'].includes(entry.outcome)).length,
  restoredInNewSession: results.filter((entry) => entry.restoredInNewSession).length,
};

const evidence = {
  run: 'RUN5',
  batch: 2,
  generatedAt: new Date().toISOString(),
  environment: { kind: 'local', baseUrl: BASE, note: 'Isolated local backend; no production data touched.' },
  method: 'Playwright pointer and keyboard events inside each real game frame. The probe writes no storage key. Rendering change is detected from frame screenshots; it proves activity, not playability.',
  account: USERNAME,
  games: results,
  summary,
};
mkdirSync(new URL('../../docs/evidence/run5/', import.meta.url), { recursive: true });
writeFileSync(new URL('../../docs/evidence/run5/gameplay-probe.json', import.meta.url), `${JSON.stringify(evidence, null, 2)}\n`);
console.log(JSON.stringify(summary));
