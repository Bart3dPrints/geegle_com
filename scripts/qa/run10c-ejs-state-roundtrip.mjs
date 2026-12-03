// Run 10C — EmulatorJS save-state round trip through the runtime's own API.
import { chromium } from 'playwright';

const base = 'http://127.0.0.1:4174';
const game = 'cl1942nes';
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
await context.addInitScript(() => {
  localStorage.setItem('geegle-library-notice-dismissed', 'true');
  localStorage.setItem('geegle-account-reminder-off', '1');
});
const page = await context.newPage();
async function open() {
  await page.goto(base + '/', { waitUntil: 'load' });
  const landing = page.getByRole('combobox', { name: /search the web/i });
  const search = page.getByRole('combobox', { name: /search games, apps and proxies/i });
  await Promise.race([landing.waitFor({ timeout: 20000 }), search.waitFor({ timeout: 20000 })]);
  if (await landing.isVisible().catch(() => false)) { await landing.fill('games'); await landing.press('Enter'); }
  await search.waitFor({ timeout: 20000 });
  await search.fill('1942');
  await search.press('Enter');
  await page.locator(`[data-card-id="${game}"]`).first().waitFor({ timeout: 20000 });
  await page.locator(`[data-card-id="${game}"]`).getByRole('button').first().click();
  let frame;
  for (let i = 0; i < 60 && !frame; i += 1) {
    frame = page.frames().find((candidate) => candidate.url().includes(`${game}.html`));
    if (!frame) await page.waitForTimeout(500);
  }
  for (let i = 0; i < 90; i += 1) {
    if (await frame.evaluate(() => Boolean(window.EJS_emulator?.started)).catch(() => false)) break;
    await page.waitForTimeout(1000);
  }
  return frame;
}
const files = (frame) => frame.evaluate(() => {
  const manager = window.EJS_emulator.gameManager;
  const fs = manager.FS;
  const walk = (dir, depth = 0) => {
    if (depth > 3) return [];
    let names = [];
    try { names = fs.readdir(dir).filter((name) => name !== '.' && name !== '..'); } catch { return []; }
    return names.flatMap((name) => {
      const path = `${dir}/${name}`;
      let stat = null;
      try { stat = fs.stat(path); } catch { /* not a file */ }
      if (stat?.isDirectory?.()) return [{ path, dir: true }, ...walk(path, depth + 1)];
      return [{ path, size: stat?.size ?? null }];
    });
  };
  return { supportsStates: manager.supportsStates?.(), tree: walk('/data/saves') };
});
const dbCount = () => page.evaluate(async () => {
  const names = (await indexedDB.databases()).map((entry) => entry.name);
  const wanted = names.filter((name) => /EmulatorJS-states|\/data\/saves/.test(name ?? ''));
  const counts = {};
  for (const name of wanted) {
    counts[name] = await new Promise((resolve) => {
      const request = indexedDB.open(name);
      request.onerror = () => resolve('open failed');
      request.onsuccess = () => {
        const db = request.result;
        const stores = [...db.objectStoreNames];
        if (!stores.length) { db.close(); resolve({ stores }); return; }
        const tx = db.transaction(stores, 'readonly');
        const result = {};
        let pending = stores.length;
        for (const store of stores) {
          const count = tx.objectStore(store).count();
          count.onsuccess = () => {
            result[store] = count.result;
            pending -= 1;
            if (!pending) { db.close(); resolve({ stores, counts: result }); }
          };
          count.onerror = () => {
            result[store] = 'count failed';
            pending -= 1;
            if (!pending) { db.close(); resolve({ stores, counts: result }); }
          };
        }
      };
    });
  }
  return counts;
});

let frame = await open();
console.log('BEFORE', JSON.stringify(await dbCount()));
console.log('SUPPORTS', JSON.stringify(await files(frame)));
const saved = await frame.evaluate(() => {
  try {
    const state = window.EJS_emulator.gameManager.getState();
    window.__run10cState = state;
    window.EJS_emulator.gameManager.quickSave();
    return { getState: state ? (state.length ? `${state.length} bytes` : 'empty') : 'null', quickSave: 'called' };
  } catch (error) { return { error: String(error).slice(0, 200) }; }
});
console.log('SAVED', JSON.stringify(saved));
await page.waitForTimeout(4000);
console.log('AFTER_TREE', JSON.stringify(await files(frame)));
console.log('AFTER_DB', JSON.stringify(await dbCount()));

// Reopen the game and load the captured state through the runtime.
await page.getByRole('button', { name: 'Back to library' }).click();
await page.waitForTimeout(1500);
frame = await open();
console.log('REOPEN_TREE', JSON.stringify(await files(frame)));
const loaded = await frame.evaluate(async () => {
  const manager = window.EJS_emulator.gameManager;
  const state = window.__run10cState;
  try {
    if (state) { manager.loadState(state); return { via: 'getState bytes', size: state.length }; }
    manager.loadState();
    return { via: 'no argument' };
  } catch (error) { return { error: String(error).slice(0, 200) }; }
});
console.log('LOADED', JSON.stringify(loaded));
await page.waitForTimeout(2000);
await page.screenshot({ path: 'docs/run10c/apps/emulator-state-roundtrip.png' });
await browser.close();
