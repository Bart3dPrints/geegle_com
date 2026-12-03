// Run 10C — the real save adapter around a real EmulatorJS save state, driven
// the way the application launches a game.
//
//   1. open the platform at `/`, which registers the service worker that
//      injects the per-account storage shim into every `/games/*.html`
//      navigation (the pre-existing mechanism; no wrapper file is edited for it);
//   2. compute the game URL with the player's own `launchPath(user)` and open
//      it, so the game document is the one the signed-in player receives;
//   3. play the real ROM, create a 13,832-byte state through the runtime's
//      own storage;
//   4. capture it with `adapterFor(...).capture()` on the platform page,
//      restore it in a brand-new browser context, reopen the game and check the
//      runtime reads and loads the state;
//   5. open the game under a second account and check it sees nothing.
//
// A rendered page is not accepted as proof: every claim comes from the
// adapter's own returned values and the runtime's own storage API.

import { mkdir, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://127.0.0.1:4174';
const game = 'cl1942nes';
const path = `/games/${game}.html`;
const userA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const userB = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const stateName = '1942 (NES).state';
const out = 'docs/run10c/apps';
await mkdir(out, { recursive: true });

const { outputFiles: [{ text: adapterSource }] } = await build({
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

const report = { game, path, base, userA, userB, checks: {} };
const browser = await chromium.launch({ headless: true });

/** A fresh context with the platform loaded and its service worker in control. */
async function platform(ctx) {
  const page = await ctx.newPage();
  await page.goto(`${base}/`, { waitUntil: 'load' });
  report.checks.controlled = await page.evaluate(async () => {
    const ready = await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve) => {
        navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true });
        setTimeout(resolve, 8000);
      });
    }
    return Boolean(ready.active) && Boolean(navigator.serviceWorker.controller);
  });
  await page.addScriptTag({ content: adapterSource });
  return {
    page,
    capture: (user) => page.evaluate(([id, path, user]) => GeegleSave.adapterFor(id, path).capture(user), [game, path, user]),
    restore: (user, snapshot) => page.evaluate(([id, path, user, snapshot]) => GeegleSave.adapterFor(id, path).restore(user, snapshot), [game, path, user, snapshot]),
    launchPath: (user) => page.evaluate(([id, path, user]) => GeegleSave.adapterFor(id, path).launchPath(user), [game, path, user]),
  };
}

/** Open the game through the player's own launch URL and wait for boot. */
async function play(platformPage, user) {
  const launched = `${base}${await platformPage.launchPath(user)}`;
  const page = platformPage.page ? platformPage.page : platformPage;
  await page.goto(launched, { waitUntil: 'load' });
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (await page.evaluate(() => Boolean(window.EJS_emulator?.started)).catch(() => false)) break;
    await page.waitForTimeout(1000);
  }
  report.checks.shim = await page.evaluate(() => Boolean(window.__geegleStorageShim));
  return page;
}

try {
  // 1–3. Play under account A and create a state through the runtime.
  const ctxA = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const platformA = await platform(ctxA);
  const gameA = await play(platformA, userA);
  report.checks.booted = await gameA.evaluate(() => Boolean(window.EJS_emulator?.started));
  report.checks.setting = await gameA.evaluate(() => window.EJS_emulator.getSettingValue('save-state-location'));
  report.checks.created = await gameA.evaluate(async (name) => {
    const emulator = window.EJS_emulator;
    const state = emulator.gameManager.getState();
    await emulator.storage.states.put(name, state);
    return state.length;
  }, stateName);

  // 4. Capture on the platform page, then restore in a new browser context.
  const capture = await platform(ctxA);
  const snapshot = await capture.capture(userA);
  report.checks.captured = snapshot ? {
    format: snapshot.format,
    gameId: snapshot.gameId,
    databases: (snapshot.indexedDB ?? []).map((database) => ({
      name: database.name,
      stores: database.stores.map((store) => ({ name: store.name, records: store.records.length })),
    })),
  } : null;
  await ctxA.close();

  if (snapshot) {
    const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const restore = await platform(ctxB);
    await restore.restore(userA, snapshot);
    const gameB = await play(restore, userA);
    report.checks.restoredGame = await gameB.evaluate(async (name) => {
      const value = await window.EJS_emulator.storage.states.get(name);
      if (!value) return { found: false };
      const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
      try {
        window.EJS_emulator.gameManager.loadState(bytes);
      } catch (error) {
        return { found: true, size: bytes.length, error: String(error).slice(0, 160) };
      }
      return { found: true, size: bytes.length, loaded: true, shim: Boolean(window.__geegleStorageShim) };
    }, stateName);
    await gameB.screenshot({ path: `${out}/cloud-save-restored.png` });
    await ctxB.close();

    // 5. Another account must not see account A's state.
    const ctxC = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const other = await platform(ctxC);
    const gameC = await play(other, userB);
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
