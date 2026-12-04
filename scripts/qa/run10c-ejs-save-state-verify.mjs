// Run 10C — verify the EmulatorJS save-state path the cloud adapter captures.
//
// Before this change every wrapper inherited EmulatorJS 4.2.3's default
// `save-state-location: "download"`, so a save state was downloaded and the
// `EmulatorJS-states` database stayed empty. This harness boots the real game
// in the real player, checks the runtime now reads "browser", stores a state
// through the runtime's own storage object, reopens the game, loads it back,
// and reports the byte counts it actually observed.

import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://127.0.0.1:4174';
const game = 'cl1942nes';
const userId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const out = 'docs/run10c/apps';
await mkdir(out, { recursive: true });
const report = { game, userId, base, checks: {} };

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

try {
  let frame = await open();
  report.checks.booted = await frame.evaluate(() => Boolean(window.EJS_emulator?.started));
  report.checks.setting = await frame.evaluate(() => window.EJS_emulator.getSettingValue('save-state-location'));
  report.checks.storageApi = await frame.evaluate(() => ({
    states: typeof window.EJS_emulator.storage?.states?.put,
    baseName: window.EJS_emulator.getBaseFileName?.() ?? null,
  }));

  const saved = await frame.evaluate(async () => {
    const emulator = window.EJS_emulator;
    const name = `${emulator.getBaseFileName()}.state`;
    // The Save State button's own browser branch: getState(), then
    // storage.states.put(name, state).
    const state = emulator.gameManager.getState();
    await emulator.storage.states.put(name, state);
    return { name, size: state.length };
  });
  report.checks.saved = saved;
  report.checks.storageAfterSave = await frame.evaluate(async (name) => {
    const value = await window.EJS_emulator.storage.states.get(name);
    return value ? value.length ?? value.byteLength ?? 'unknown' : null;
  }, saved.name).catch((error) => String(error).slice(0, 200));
  await page.screenshot({ path: `${out}/emulator-save-state-saved.png` });

  // Reopen the game through EXIT and the card: a fresh core in the same account.
  await page.getByRole('button', { name: 'Back to library' }).click();
  await page.waitForTimeout(1500);
  frame = await open();
  report.checks.rebooted = await frame.evaluate(() => Boolean(window.EJS_emulator?.started));
  const loaded = await frame.evaluate(async (name) => {
    const emulator = window.EJS_emulator;
    const value = await emulator.storage.states.get(name);
    if (!value) return { found: false };
    const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
    try {
      emulator.gameManager.loadState(bytes);
    } catch (error) {
      return { found: true, size: bytes.length, error: String(error).slice(0, 160) };
    }
    return { found: true, size: bytes.length, loaded: true };
  }, saved.name).catch((error) => ({ error: String(error).slice(0, 300) }));
  report.checks.loaded = loaded;
  report.checks.stateAfterLoad = await frame.evaluate(() => {
    try { return window.EJS_emulator.gameManager.getState()?.length ?? null; } catch (error) { return String(error).slice(0, 120); }
  });
  await page.waitForTimeout(2000);
  await page.screenshot({ path: `${out}/emulator-save-state-loaded.png` });
} catch (error) {
  report.checks.error = String(error).slice(0, 400);
}
await writeFile(`${out}/emulator-save-state.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
await browser.close();
