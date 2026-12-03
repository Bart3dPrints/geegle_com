// Run 10C — discover the pinned runtime's save-state API, then use it.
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
console.log('API', JSON.stringify(await frame.evaluate(() => {
  const manager = window.EJS_emulator.gameManager;
  const names = new Set();
  let proto = manager;
  while (proto && proto !== Object.prototype) {
    Object.getOwnPropertyNames(proto).forEach((name) => { if (typeof manager[name] === 'function') names.add(name); });
    proto = Object.getPrototypeOf(proto);
  }
  return { methods: [...names].filter((name) => /save|state|load|fs|file/i.test(name)).sort() };
}), null, 2));
const attempt = async (label, code) => {
  const result = await frame.evaluate(code).catch((error) => `threw: ${String(error).slice(0, 160)}`);
  await page.waitForTimeout(1500);
  const count = await page.evaluate(async () => {
    const open = indexedDB.open('/data/saves');
    return new Promise((resolve) => {
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('FILE_DATA', 'readonly');
        const count = tx.objectStore('FILE_DATA').count();
        count.onsuccess = () => { resolve(count.result); db.close(); };
      };
      open.onerror = () => resolve('open failed');
    });
  });
  console.log(label, JSON.stringify(result), 'FILE_DATA', count);
};
await attempt('saveState("1")', '(() => { window.EJS_emulator.gameManager.saveState("1"); return "called"; })()');
await attempt('quickSave()', '(() => { window.EJS_emulator.gameManager.quickSave(); return "called"; })()');
console.log('FILES', JSON.stringify(await frame.evaluate(() => {
  try {
    const fs = window.EJS_emulator.gameManager.FS;
    return { files: fs.readdir?.('/data/saves') ?? null, data: fs.readdir?.('/data') ?? null };
  } catch (error) { return String(error).slice(0, 160); }
})));
await page.screenshot({ path: 'docs/run10c/apps/emulator-api.png' });
await browser.close();
