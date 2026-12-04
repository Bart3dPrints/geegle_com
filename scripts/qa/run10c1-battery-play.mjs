// Run 10C.1: play the Game Boy title with real keyboard input and report the
// battery-save storage the runtime writes.
//
// The plan is a comma-separated list of `<key>x<count>` steps, e.g. `z*8,Enter,ArrowDown`.
// A screenshot is taken after each step so the game's own screen can be read.
//
// What this tool has shown: a fixed plan does not converge on this title. The
// attract loop runs a variable number of frames, so the same plan lands seconds
// earlier or later each run and the presses are consumed by different screens —
// one run reached Mom's clock request in the player's room, the identical repeat
// reached Oak's `……` box. A reliable route has to read the screen (a frame
// signature per screen) before pressing, not count presses. Until then this file
// proves the title boots and plays, and prints what the battery storage holds at
// each step; it asserts nothing, so it is not evidence of a save.
//
// Run: GEEGLE_AUTH_BASE=http://127.0.0.1:4174 \
//        node --env-file=.env.local scripts/qa/run10c1-battery-play.mjs <tag> [plan]

import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const BASE = process.env.GEEGLE_AUTH_BASE ?? 'http://127.0.0.1:4174';
const A = { username: 'qauser1', password: 'GeegleTest123!' };
const ROM = 'clpokemongold';
const OUT = 'docs/run10c1/shots';
const tag = process.argv[2] ?? 'play';
const plan = (process.argv[3] ?? 'x*10').split(',').map((step) => {
  const [key, count] = step.split('*');
  return { key, count: Number(count ?? 1) };
});
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(error.message));

/** What battery-save storage the runtime holds right now. */
async function batteryStorage(frame) {
  return frame.evaluate(async () => {
    const names = (await indexedDB.databases().catch(() => [])).map((entry) => entry.name).filter(Boolean);
    const states = names.find((name) => name.endsWith('EmulatorJS-states'));
    if (!states) return { states: false, databases: names };
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(states);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const stores = [...db.objectStoreNames];
    const result = {};
    for (const store of stores) {
      result[store] = await new Promise((resolve) => {
        try {
          const objectStore = db.transaction(store, 'readonly').objectStore(store);
          const names = objectStore.getAllKeys();
          const values = objectStore.getAll();
          names.onsuccess = () => {
            const keys = names.result.map(String);
            const done = () => resolve(keys.map((key, index) => ({
              key,
              bytes: values.result?.[index]?.data?.length ?? null,
            })));
            if (values.readyState === 'done') done();
            else values.onsuccess = done;
            values.onerror = () => resolve(keys.map((key) => ({ key, bytes: null })));
          };
          names.onerror = () => resolve([]);
        } catch {
          resolve([]);
        }
      });
    }
    db.close();
    return { states: true, name: states, stores: result };
  });
}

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
  const play = frame.getByRole('button', { name: 'PLAY' });
  if (await play.count()) await play.click();
  await page.waitForTimeout(9000);

  // The runtime's own control mapping, so this presses the same keys a player
  // would press for A, B and START.
  const controls = await frame.evaluate(() => {
    const stored = localStorage.getItem('controlSettings') ?? localStorage.getItem('EJS_controlSettings');
    const defaults = window.EJS_defaultControls ?? null;
    const emulator = window.EJS_emulator;
    const keys = emulator && typeof emulator === 'object' ? Object.keys(emulator) : [];
    let mapping = null;
    try {
      mapping = emulator?.controls ? JSON.parse(JSON.stringify(emulator.controls)) : null;
    } catch {
      mapping = null;
    }
    return {
      stored: stored ? stored.slice(0, 900) : null,
      defaults,
      emulatorKeys: keys.filter((key) => /control|key|bind/i.test(key)),
      mapping,
    };
  });
  console.log('controls:', JSON.stringify(controls).slice(0, 1400));

  // Real key events: clicking the frame first moves keyboard focus into the
  // emulator's own document, so every press is a player's press.
  await page.bringToFront();
  await frame.locator('canvas').first().click({ position: { x: 620, y: 450 } });

  for (const [index, step] of plan.entries()) {
    if (step.key === 'wait') {
      // Let the game's own intro play; no input is sent.
      await page.waitForTimeout(step.count * 1000);
    } else {
      for (let i = 0; i < step.count; i += 1) {
        await page.keyboard.press(step.key);
        await page.waitForTimeout(650);
      }
    }
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${OUT}/${tag}-step${index + 1}-${step.key}x${step.count}.png` });
    const storage = await batteryStorage(frame);
    console.log(`step ${index + 1} ${step.key}x${step.count}: battery ${JSON.stringify(storage)}`);
  }

  console.log('errors:', JSON.stringify(errors.slice(0, 4)));
} catch (error) {
  console.log('play threw:', error instanceof Error ? error.message.split('\n')[0] : String(error));
} finally {
  await context.close();
  await browser.close();
}
