// Run 7A layout verification.
//
// Drives the production build through the scenes the optimization touches and
// checks geometry rather than trusting a successful build: row spacing is
// uniform, nothing overlaps, the logical scroll height is preserved and the
// mounted card count stays bounded. Screenshots are saved for a visual check.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const out = 'scripts/perf/results';
mkdirSync(out, { recursive: true });
const url = process.argv[2] ?? 'http://127.0.0.1:4173';

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, reducedMotion: 'no-preference' });
const problems = [];
page.on('pageerror', (error) => problems.push(`pageerror: ${String(error).slice(0, 200)}`));

await page.goto(url, { waitUntil: 'load' });
await page.waitForSelector('.gl-page');
await page.fill('.gl-field input', 'games');
await page.keyboard.press('Enter');

// The wordmark must own a painted frame before the catalog mounts.
await page.waitForTimeout(150);
const early = await page.evaluate(() => ({
  overlay: Boolean(document.querySelector('[data-startup-animation]')),
  cards: document.querySelectorAll('[data-card]').length,
}));
await page.waitForSelector('[data-card]');
await page.screenshot({ path: `${out}/scene-wordmark.png` });

await page.waitForTimeout(4200);
await page.screenshot({ path: `${out}/scene-library-top.png` });

// Dismiss the entry notice and the guest reminder so the grid can be driven.
for (const label of ['Got it', 'Continue as guest', 'Not now']) {
  const button = page.getByRole('button', { name: label });
  if (await button.count()) {
    await button.first().click({ timeout: 3000 }).catch(() => undefined);
    await page.waitForTimeout(250);
  }
}

const geometry = async (label) => {
  const data = await page.evaluate(() => {
    const container = document.querySelector('[data-library-virtual]');
    const cards = [...document.querySelectorAll('[data-library-virtual] [data-card-id]')];
    const boxes = cards.map((card) => {
      const rect = card.getBoundingClientRect();
      return { top: Math.round(rect.top), bottom: Math.round(rect.bottom), height: Math.round(rect.height) };
    });
    const rows = new Map();
    for (const box of boxes) {
      const row = rows.get(box.top) ?? { bottom: 0 };
      row.bottom = Math.max(row.bottom, box.bottom);
      rows.set(box.top, row);
    }
    const tops = [...rows.keys()].sort((a, b) => a - b);
    const overlaps = [];
    for (let index = 1; index < tops.length; index += 1) {
      const previous = rows.get(tops[index - 1]);
      if (tops[index] < previous.bottom) overlaps.push({ previousTop: tops[index - 1], previousBottom: previous.bottom, top: tops[index] });
    }
    return {
      cards: cards.length,
      containerHeight: container ? Math.round(container.getBoundingClientRect().height) : null,
      scrollHeight: document.documentElement.scrollHeight,
      rowCount: tops.length,
      cardHeights: [...new Set(boxes.map((box) => box.height))],
      rowDeltas: [...new Set(tops.slice(1).map((top, index) => top - tops[index]))].slice(0, 8),
      overlaps,
      firstRowTop: tops[0] - (container?.getBoundingClientRect().top ?? 0),
    };
  });
  return { label, ...data };
};

const scenes = [await geometry('top')];
for (const fraction of [0.25, 0.55, 0.9]) {
  await page.evaluate((value) => {
    window.scrollTo(0, Math.round((document.documentElement.scrollHeight - window.innerHeight) * value));
  }, fraction);
  await page.waitForTimeout(350);
  scenes.push(await geometry(`scroll-${fraction}`));
  await page.screenshot({ path: `${out}/scene-scroll-${String(fraction).replace('.', '-')}.png` });
}

// Search, category, letter rail and layout switches must all keep working.
await page.evaluate(() => window.scrollTo(0, 0));
const searchBox = page.locator('#library-search');
await searchBox.fill('minecraft');
await searchBox.press('Enter');
await page.waitForTimeout(700);
const search = await page.evaluate(() => ({
  cards: document.querySelectorAll('[data-card]').length,
  count: document.querySelector('[data-library-count]')?.textContent ?? null,
}));
await page.screenshot({ path: `${out}/scene-search.png` });

await searchBox.fill('');
await searchBox.press('Enter');
await page.waitForTimeout(600);
const toggle = page.locator('[data-category-toggle]');
if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click({ force: true });
await page.waitForTimeout(300);
const categories = page.locator('[role="tablist"] [role="tab"]');
if (await categories.count() > 2) await categories.nth(2).click({ force: true });
await page.waitForTimeout(400);
const category = await page.evaluate(() => ({
  cards: document.querySelectorAll('[data-card]').length,
  count: document.querySelector('[data-library-count]')?.textContent ?? null,
}));
await page.screenshot({ path: `${out}/scene-category.png` });

// Letter jump (alphabetical navigation) on the virtualized list.
await page.evaluate(() => {
  const button = [...document.querySelectorAll('nav[aria-label="Alphabetical navigation"] button')]
    .find((entry) => entry.textContent?.trim() === 'S');
  button?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
});
await page.waitForTimeout(900);
const jump = await page.evaluate(() => ({
  scrollY: Math.round(window.scrollY),
  heading: document.querySelector('[data-library-virtual] h2')?.textContent?.trim() ?? null,
  cards: document.querySelectorAll('[data-card]').length,
}));
await page.screenshot({ path: `${out}/scene-jump.png` });

// Responsive layouts.
const layouts = [];
for (const [width, label] of [[1024, 'md'], [768, 'sm'], [480, 'xs']]) {
  await page.setViewportSize({ width, height: 768 });
  await page.waitForTimeout(400);
  layouts.push(await page.evaluate((name) => ({
    label: name,
    cards: document.querySelectorAll('[data-card]').length,
    columns: new Set([...document.querySelectorAll('[data-library-virtual] [data-card-id]')]
      .map((card) => Math.round(card.getBoundingClientRect().left))).size,
  }), label));
}
await page.setViewportSize({ width: 1366, height: 768 });
await page.waitForTimeout(300);
await page.screenshot({ path: `${out}/scene-responsive.png` });

// Memory after repeated scrolling and searching.
await page.evaluate(async () => {
  for (let round = 0; round < 3; round += 1) {
    window.scrollTo(0, document.documentElement.scrollHeight);
    await new Promise((resolve) => setTimeout(resolve, 80));
    window.scrollTo(0, 0);
    await new Promise((resolve) => setTimeout(resolve, 80));
  }
});
const heap = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);

console.log(JSON.stringify({ early, scenes, search, category, jump, layouts, heap, problems }, null, 2));
await browser.close();
