// Run 7A memory and cleanup check.
//
// Uses CDP heap metrics (not the coarse performance.memory buckets) around the
// navigation the owner described as slow: scrolling the whole library repeatedly,
// searching, opening and closing a game, entering the library again.
import { chromium } from 'playwright';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, reducedMotion: 'no-preference' });
const cdp = await page.context().newCDPSession(page);
await cdp.send('Performance.enable');

const heap = async () => {
  const { metrics } = await cdp.send('Performance.getMetrics');
  const value = metrics.find((metric) => metric.name === 'JSHeapUsedSize');
  return Math.round((value?.value ?? 0) / 1024);
};

await page.goto('http://127.0.0.1:4173', { waitUntil: 'load' });
await page.waitForSelector('.gl-page');
await page.waitForTimeout(500);
const samples = { landing: await heap() };

await page.fill('.gl-field input', 'games');
await page.keyboard.press('Enter');
await page.waitForSelector('[data-card]');
await page.waitForTimeout(4200);
for (const label of ['Got it', 'Continue as guest', 'Not now']) {
  const button = page.getByRole('button', { name: label });
  if (await button.count()) await button.first().click({ timeout: 3000 }).catch(() => undefined);
  await page.waitForTimeout(200);
}
samples.library = await heap();

const cycles = async (count) => {
  for (let round = 0; round < count; round += 1) {
    await page.evaluate(async () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      for (let step = 0; step <= 10; step += 1) {
        window.scrollTo(0, Math.round((max * step) / 10));
        await new Promise((resolve) => requestAnimationFrame(resolve));
      }
      window.scrollTo(0, 0);
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    await page.waitForTimeout(150);
  }
};

await cycles(3);
samples.afterScrollCycles = await heap();

const searchBox = page.locator('#library-search');
for (const term of ['minecraft', 'slope', 'mario', 'chess', '2048', 'zombie']) {
  await searchBox.fill(term);
  await searchBox.press('Enter');
  await page.waitForTimeout(250);
}
await searchBox.fill('');
await searchBox.press('Enter');
await page.waitForTimeout(400);
samples.afterSearches = await heap();

// Open a game and close it: the player (and its iframe) must be fully released.
const opened = await page.evaluate(() => {
  const card = document.querySelector('[data-card-id] [data-card-focus]');
  const before = window.scrollY;
  card?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  return before;
});
await page.waitForTimeout(600);
for (const label of ['Continue as guest']) {
  const guest = page.getByRole('button', { name: label });
  if (await guest.count()) await guest.first().click({ timeout: 3000 }).catch(() => undefined);
}
await page.waitForTimeout(2500);
const gameState = await page.evaluate(() => ({
  iframe: document.querySelectorAll('iframe').length,
  player: Boolean(document.querySelector('[data-game-player], [data-player]')),
}));
const back = page.getByRole('button', { name: 'Back to library' });
if (await back.count()) await back.first().click({ timeout: 3000 }).catch(() => undefined);
await page.waitForTimeout(1500);
const afterClose = await page.evaluate(() => ({
  iframe: document.querySelectorAll('iframe').length,
  scrollY: Math.round(window.scrollY),
  cards: document.querySelectorAll('[data-card]').length,
}));
samples.afterGame = await heap();

await page.evaluate(() => window.scrollTo(0, 0));
await cycles(3);
samples.afterSecondPass = await heap();

console.log(JSON.stringify({
  heapKb: samples,
  growthAfterCyclesKb: samples.afterScrollCycles - samples.library,
  growthAfterSecondPassKb: samples.afterSecondPass - samples.afterScrollCycles,
  openedAtScrollY: opened,
  gameState,
  afterClose,
}, null, 2));
await browser.close();
