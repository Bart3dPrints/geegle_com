// Run 10C.1 battery boot evidence: records, in a tracked file, exactly what the
// runtime loaded for the battery-backed Game Boy title — so the report's claims
// about the core, the ROM and the storage databases can be checked out and
// reviewed instead of living only in a terminal.
//
// Run: GEEGLE_AUTH_BASE=http://127.0.0.1:4174 node --env-file=.env.local scripts/qa/run10c1-battery-boot.mjs

import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const BASE = process.env.GEEGLE_AUTH_BASE ?? 'http://127.0.0.1:4174';
const A = { username: 'qauser1', password: 'GeegleTest123!' };
const ROM = 'clpokemongold';
const OUT = 'docs/run10c1';
mkdirSync(`${OUT}/shots`, { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));

const evidence = { rom: ROM, base: BASE, at: new Date().toISOString(), errors };

try {
  await page.goto(`${BASE}/#games`, { waitUntil: 'networkidle' });
  const notice = page.locator('[aria-labelledby="library-notice-text"]');
  if (await notice.count()) await notice.getByRole('button', { name: 'Got it' }).click();
  await page.getByRole('button', { name: /Sign in/ }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Sign in' });
  await dialog.getByLabel('Username').fill(A.username);
  await dialog.getByLabel('Password', { exact: true }).fill(A.password);
  await dialog.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForTimeout(2500);

  const search = page.getByRole('combobox', { name: /Search games/ });
  await search.fill('Pokemon Gold');
  await page.waitForTimeout(400);
  await search.press('Enter');
  await page.waitForTimeout(800);
  await page.locator(`[data-card-id="${ROM}"]`).first().locator('[data-card-focus]').first().click();
  await page.waitForSelector('iframe', { timeout: 30_000 });
  await page.waitForTimeout(3000);

  const frame = page.frames().find((candidate) => candidate.url().includes(ROM));
  if (!frame) throw new Error('no game frame');
  evidence.frameUrl = frame.url();

  const play = frame.getByRole('button', { name: 'PLAY' });
  if (await play.count()) await play.click();
  await page.waitForTimeout(9000);

  evidence.runtime = await frame.evaluate(async () => {
    const databases = (await indexedDB.databases().catch(() => [])).map((entry) => entry.name).filter(Boolean);
    const coreKeys = await new Promise((resolve) => {
      const request = indexedDB.open('EmulatorJS-core');
      request.onerror = () => resolve([]);
      request.onsuccess = () => {
        const db = request.result;
        const keys = db.transaction('core', 'readonly').objectStore('core').getAllKeys();
        keys.onsuccess = () => { db.close(); resolve(keys.result.map(String)); };
        keys.onerror = () => { db.close(); resolve([]); };
      };
    });
    const romKeys = await new Promise((resolve) => {
      const request = indexedDB.open('EmulatorJS-roms');
      request.onerror = () => resolve([]);
      request.onsuccess = () => {
        const db = request.result;
        const keys = db.transaction('rom', 'readonly').objectStore('rom').getAllKeys();
        keys.onsuccess = () => { db.close(); resolve(keys.result.map(String)); };
        keys.onerror = () => { db.close(); resolve([]); };
      };
    });
    const canvas = document.querySelector('canvas');
    return {
      core: window.EJS_core ?? null,
      hasEmulator: Boolean(window.EJS_emulator),
      canvas: canvas ? { width: canvas.width, height: canvas.height } : null,
      databases,
      coreKeys,
      romKeys,
      hasBatteryDatabase: databases.some((name) => name.endsWith('EmulatorJS-states')),
    };
  });

  await page.screenshot({ path: `${OUT}/shots/${ROM}-boot.png` });
  // No claim about a battery save: `hasBatteryDatabase` is measured, and this run
  // stops at boot, where no game has saved yet.
  evidence.note = 'Boot state only. Battery-save data appears after the game '
    + 'itself saves; hasBatteryDatabase is read from indexedDB, not asserted.';
  console.log(JSON.stringify(evidence.runtime, null, 2));
} catch (error) {
  evidence.error = error instanceof Error ? error.message.split('\n')[0] : String(error);
  console.log('boot evidence threw:', evidence.error);
} finally {
  writeFileSync(`${OUT}/battery-boot.json`, `${JSON.stringify(evidence, null, 2)}\n`);
  await context.close();
  await browser.close();
}
