// Confirms that low-end device mode really lowers the mounted-card budget and
// still renders a presentable library.
import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, reducedMotion: 'no-preference' });
await page.goto('http://127.0.0.1:4173', { waitUntil: 'load' });
await page.evaluate(() => {
  const raw = localStorage.getItem('geegle-appearance');
  const current = raw ? JSON.parse(raw) : {};
  current.performance = { ...(current.performance ?? {}), lowEndMode: true };
  localStorage.setItem('geegle-appearance', JSON.stringify(current));
});
await page.reload({ waitUntil: 'load' });
await page.waitForSelector('.gl-page');
await page.fill('.gl-field input', 'games');
await page.keyboard.press('Enter');
await page.waitForSelector('[data-card]');
await page.waitForTimeout(4200);
for (const label of ['Got it', 'Continue as guest']) {
  const button = page.getByRole('button', { name: label });
  if (await button.count()) await button.first().click({ timeout: 3000 }).catch(() => undefined);
  await page.waitForTimeout(200);
}
const counts = [];
for (const fraction of [0, 0.3, 0.6, 0.9]) {
  await page.evaluate((value) => window.scrollTo(0, Math.round((document.documentElement.scrollHeight - window.innerHeight) * value)), fraction);
  await page.waitForTimeout(350);
  counts.push(await page.evaluate(() => document.querySelectorAll('[data-card]').length));
}
await page.screenshot({ path: 'scripts/perf/results/lowend-mode.png' });
const state = await page.evaluate(() => ({
  ambient: Boolean(document.querySelector('[data-ambient]')),
  wallpaper: Boolean(document.querySelector('[data-wallpaper]')),
  blur: getComputedStyle(document.documentElement).getPropertyValue('--geegle-surface-blur').trim(),
}));
console.log(JSON.stringify({ mountedWhileScrolling: counts, ...state }, null, 2));
await browser.close();
