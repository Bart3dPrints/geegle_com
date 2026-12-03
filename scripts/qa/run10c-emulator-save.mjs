// Run 10C — EmulatorJS save-state round trip in a real browser.
//
// The pinned runtime (EmulatorJS 4.2.3) keeps progress in the account-scoped
// `EmulatorJS-states` database. This probe boots the real ROM from the catalog
// in the real player, creates a save state through the runtime's own control,
// reopens the game, and loads that state back. It reports the databases and
// byte counts it actually observed. A battery save written by the game itself
// is a different mechanism and is reported separately.

import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://127.0.0.1:4174';
const game = process.argv[3] ?? 'cl1942nes';
const out = 'docs/run10c/apps';
await mkdir(out, { recursive: true });

const report = { game, base, checks: {} };

async function open(page) {
  await page.goto(base + '/', { waitUntil: 'load' });
  const landing = page.getByRole('combobox', { name: /search the web/i });
  const librarySearch = page.getByRole('combobox', { name: /search games, apps and proxies/i });
  await Promise.race([landing.waitFor({ timeout: 20000 }), librarySearch.waitFor({ timeout: 20000 })]);
  if (await landing.isVisible().catch(() => false)) {
    await landing.fill('games');
    await landing.press('Enter');
  }
  await librarySearch.waitFor({ timeout: 20000 });
  await librarySearch.fill('1942');
  await librarySearch.press('Enter');
  const card = page.locator(`[data-card-id="${game}"]`);
  await card.first().waitFor({ timeout: 20000 });
  await card.getByRole('button').first().click();
  let frame;
  for (let attempt = 0; attempt < 60 && !frame; attempt += 1) {
    frame = page.frames().find((candidate) => candidate.url().includes(`/games/${game}.html`));
    if (!frame) await page.waitForTimeout(500);
  }
  if (!frame) throw new Error('player frame did not open');
  return frame;
}

async function boot(frame) {
  for (let attempt = 0; attempt < 90; attempt += 1) {
    const state = await frame.evaluate(() => ({
      started: Boolean(window.EJS_emulator?.started),
      canvas: Boolean(document.querySelector('canvas')),
    })).catch(() => null);
    if (state?.started && state.canvas) return true;
    await frame.page().waitForTimeout(1000);
  }
  return false;
}

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
await context.addInitScript(() => {
  localStorage.setItem('geegle-library-notice-dismissed', 'true');
  localStorage.setItem('geegle-account-reminder-off', '1');
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(String(error).slice(0, 200)));

try {
  let frame = await open(page);
  report.checks.booted = await boot(frame);
  report.checks.runtime = await frame.evaluate(() => ({
    emulator: typeof window.EJS_emulator,
    core: window.EJS_core ?? window.EJS_emulator?.config?.EJS_core ?? null,
    manager: typeof window.EJS_emulator?.gameManager,
    quickSave: typeof window.EJS_emulator?.gameManager?.quickSave,
    saveSaveFiles: typeof window.EJS_emulator?.gameManager?.saveSaveFiles,
    loadState: typeof window.EJS_emulator?.gameManager?.loadState,
    getState: typeof window.EJS_emulator?.gameManager?.getState,
  })).catch((error) => ({ error: String(error).slice(0, 300) }));
  report.checks.databasesBefore = await page.evaluate(() => indexedDB.databases().then((list) => list.map((entry) => entry.name)));
  await page.screenshot({ path: `${out}/emulator-boot.png` });

  if (report.checks.booted) {
    // The runtime's own save-state control, not a synthetic file write.
    report.checks.quickSaveResult = await frame.evaluate(() => {
      try {
        window.EJS_emulator.gameManager.quickSave();
        return 'quickSave() called';
      } catch (error) {
        return `quickSave failed: ${String(error).slice(0, 160)}`;
      }
    }).catch((error) => String(error).slice(0, 200));
    await page.waitForTimeout(2500);
    report.checks.databasesAfter = await page.evaluate(() => indexedDB.databases().then((list) => list.map((entry) => entry.name)));
    report.checks.stateCount = await page.evaluate(async () => {
      const found = await indexedDB.databases();
      const names = found.map((entry) => entry.name).filter((name) => /EmulatorJS-states|data\/saves/i.test(name ?? ''));
      const counts = {};
      for (const name of names) {
        counts[name] = await new Promise((resolve) => {
          const request = indexedDB.open(name);
          request.onerror = () => resolve('open failed');
          request.onsuccess = () => {
            const db = request.result;
            const stores = [...db.objectStoreNames];
            let pending = stores.length;
            const sizes = {};
            if (!pending) { db.close(); resolve({ stores, sizes }); return; }
            for (const store of stores) {
              const tx = db.transaction(store, 'readonly');
              const count = tx.objectStore(store).count();
              count.onsuccess = () => {
                sizes[store] = count.result;
                pending -= 1;
                if (!pending) { db.close(); resolve({ stores, sizes }); }
              };
              count.onerror = () => {
                sizes[store] = 'count failed';
                pending -= 1;
                if (!pending) { db.close(); resolve({ stores, sizes }); }
              };
            }
          };
        });
      }
      return counts;
    });

    // Reopen the game: the player tears the old core down and mounts a new one.
    await page.getByRole('button', { name: 'Back to library' }).click();
    await page.waitForTimeout(1200);
    frame = await open(page);
    report.checks.rebooted = await boot(frame);
    report.checks.stateCountAfterReopen = await page.evaluate(() => indexedDB.databases().then((list) => list.map((entry) => entry.name)));
    report.checks.loadStateResult = await frame.evaluate(() => {
      try {
        window.EJS_emulator.gameManager.loadState();
        return 'loadState() called';
      } catch (error) {
        return `loadState failed: ${String(error).slice(0, 160)}`;
      }
    }).catch((error) => String(error).slice(0, 200));
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `${out}/emulator-state-reloaded.png` });
  }
} catch (error) {
  report.checks.error = String(error).slice(0, 400);
}
report.checks.pageErrors = errors.slice(0, 6);
await writeFile(`${out}/emulator-save.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
await browser.close();
