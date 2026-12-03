// Run 10C — the real save adapter around a real EmulatorJS save state.
//
// The adapter is the code the player uses. This harness:
//   1. plays the real ROM in the real wrapper, under an account, and creates a
//      save state through the runtime's own storage;
//   2. captures it with adapterFor(...).capture() in the unshimmed platform
//      page, and reports the databases and bytes it read;
//   3. restores it with adapterFor(...).restore() in a brand-new browser
//      context, then opens the game and checks the runtime reads the state;
//   4. opens the game under a second account and checks it sees nothing.
//
// A rendered page is not accepted as proof: every claim below comes from the
// adapter's own returned values and the runtime's own storage API.

import { mkdir, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://127.0.0.1:4174';
const game = 'cl1942nes';
const path = `/games/${game}.html`;
const userA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const userB = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const out = 'docs/run10c/apps';
await mkdir(out, { recursive: true });

const { outputFiles: [{ text }] } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: "export { adapterFor } from './src/lib/saveAdapters.ts';",
  },
  bundle: true,
  write: false,
  platform: 'browser',
  format: 'iife',
  globalName: 'GeegleSave',
});
const adapterSource = text;
const report = { game, path, base, userA, userB, checks: {} };

const browser = await chromium.launch({ headless: true });

async function context() {
  return browser.newContext({ viewport: { width: 1280, height: 800 } });
}

async function openGame(ctx, user) {
  const page = await ctx.newPage();
  await page.goto(`${base}${path}?geegle_profile=${user}&geegle_game=${game}`);
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (await page.evaluate(() => Boolean(window.EJS_emulator?.started)).catch(() => false)) break;
    await page.waitForTimeout(1000);
  }
  return page;
}

async function platform(page) {
  await page.goto(`${base}/`, { waitUntil: 'load' });
  await page.addScriptTag({ content: adapterSource });
  return {
    capture: (user) => page.evaluate(([id, path, user]) => GeegleSave.adapterFor(id, path).capture(user), [game, path, user]),
    restore: (user, snapshot) => page.evaluate(([id, path, user, snapshot]) => GeegleSave.adapterFor(id, path).restore(user, snapshot), [game, path, user, snapshot]),
  };
}

const stateName = '1942 (NES).state';

try {
  // 1. Play under account A and create a state through the runtime.
  const ctxA = await context();
  const gameA = await openGame(ctxA, userA);
  report.checks.booted = await gameA.evaluate(() => Boolean(window.EJS_emulator?.started));
  report.checks.setting = await gameA.evaluate(() => window.EJS_emulator.getSettingValue('save-state-location'));
  report.checks.created = await gameA.evaluate(async (name) => {
    const emulator = window.EJS_emulator;
    const state = emulator.gameManager.getState();
    await emulator.storage.states.put(name, state);
    return state.length;
  }, stateName);
  report.checks.databaseNamesInGame = await gameA.evaluate(() => indexedDB.databases().then((list) => list.map((entry) => entry.name).filter((name) => /EmulatorJS/.test(name ?? ''))));

  // 2. Capture with the real adapter, in the unshimmed platform page.
  const platformA = await platform(await ctxA.newPage());
  const snapshot = await platformA.capture(userA);
  report.checks.captured = snapshot ? {
    format: snapshot.format,
    gameId: snapshot.gameId,
    localStorageKeys: Object.keys(snapshot.localStorage ?? {}).length,
    databases: (snapshot.indexedDB ?? []).map((database) => ({
      name: database.name,
      stores: database.stores.map((store) => ({ name: store.name, records: store.records.length })),
    })),
  } : null;
  report.checks.captureIsNull = snapshot === null;
  await ctxA.close();

  // 3. Restore into a brand-new browser context, then open the game.
  if (snapshot) {
    const ctxB = await context();
    const platformB = await platform(await ctxB.newPage());
    await platformB.restore(userA, snapshot);
    const gameB = await openGame(ctxB, userA);
    report.checks.restoredGame = await gameB.evaluate(async (name) => {
      const value = await window.EJS_emulator.storage.states.get(name);
      if (!value) return { found: false };
      const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
      try {
        window.EJS_emulator.gameManager.loadState(bytes);
      } catch (error) {
        return { found: true, size: bytes.length, error: String(error).slice(0, 160) };
      }
      return { found: true, size: bytes.length, loaded: true };
    }, stateName);
    report.checks.databaseNamesAfterRestore = await gameB.evaluate(() => indexedDB.databases().then((list) => list.map((entry) => entry.name).filter((name) => /EmulatorJS/.test(name ?? ''))));
    await gameB.screenshot({ path: `${out}/cloud-save-restored.png` });
    await ctxB.close();

    // 4. Another account must not see account A's state.
    const ctxC = await context();
    const gameC = await openGame(ctxC, userB);
    report.checks.otherAccount = await gameC.evaluate(async (name) => {
      const value = await window.EJS_emulator.storage.states.get(name);
      return value ? (value.length ?? value.byteLength ?? 'present') : null;
    }, stateName);
    await ctxC.close();
  }
} catch (error) {
  report.checks.error = String(error).slice(0, 500);
}

await writeFile(`${out}/cloud-save-adapter.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
await browser.close();
