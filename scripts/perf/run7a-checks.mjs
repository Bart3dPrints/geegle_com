// Run 7A focused verification: row geometry at scroll positions, letter jumps,
// keyboard navigation and the mounted-card budget.
import { chromium } from 'playwright';

const out = 'scripts/perf/results';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, reducedMotion: 'no-preference' });
const errors = [];
page.on('pageerror', (error) => errors.push(String(error).slice(0, 200)));

await page.goto('http://127.0.0.1:4173', { waitUntil: 'load' });
await page.waitForSelector('.gl-page');
await page.fill('.gl-field input', 'games');
await page.keyboard.press('Enter');
await page.waitForSelector('[data-card]');
await page.waitForTimeout(4200);
for (const label of ['Got it', 'Continue as guest', 'Not now']) {
  const button = page.getByRole('button', { name: label });
  if (await button.count()) await button.first().click({ timeout: 3000 }).catch(() => undefined);
  await page.waitForTimeout(200);
}

const inspect = () => page.evaluate(() => {
  const viewportTop = 0;
  const viewportBottom = window.innerHeight;
  const cards = [...document.querySelectorAll('[data-library-virtual] [data-card-id]')].map((card) => {
    const rect = card.getBoundingClientRect();
    return { top: rect.top, bottom: rect.bottom, height: rect.height };
  });
  // Cards side by side in one grid row share a top and are not overlapping:
  // compare only cards stacked in the same column.
  const columns = new Map();
  for (const card of [...document.querySelectorAll('[data-library-virtual] [data-card-id]')]) {
    const rect = card.getBoundingClientRect();
    const key = Math.round(rect.left);
    const list = columns.get(key) ?? [];
    list.push({ top: rect.top, bottom: rect.bottom });
    columns.set(key, list);
  }
  const sorted = [];
  for (const list of columns.values()) {
    list.sort((a, b) => a.top - b.top);
    sorted.push(...list);
  }
  sorted.sort((a, b) => a.top - b.top);
  const visible = sorted.filter((row) => row.bottom > viewportTop && row.top < viewportBottom);
  const overlaps = [];
  for (const list of columns.values()) {
    for (let index = 1; index < list.length; index += 1) {
      if (list[index].top < list[index - 1].bottom - 0.5) {
        overlaps.push({ a: Math.round(list[index - 1].top), aBottom: Math.round(list[index - 1].bottom), b: Math.round(list[index].top) });
      }
    }
  }
  // The section whose heading is highest but still above the viewport anchor.
  const headings = [...document.querySelectorAll('[data-library-virtual] h2')]
    .map((heading) => ({ text: heading.textContent?.trim() ?? '', top: heading.getBoundingClientRect().top }))
    .sort((a, b) => a.top - b.top);
  const anchor = 130;
  const current = headings.filter((heading) => heading.top <= anchor).pop() ?? headings[0];
  return {
    mounted: cards.length,
    visibleRows: visible.length,
    overlaps: overlaps.slice(0, 4),
    gapBelowViewport: visible.length ? Math.round(visible[visible.length - 1].bottom - viewportBottom) : null,
    currentHeading: current ? current.text : null,
    currentHeadingTop: current ? Math.round(current.top) : null,
    railActive: document.querySelector('nav[aria-label="Alphabetical navigation"] [aria-current="true"]')?.textContent?.trim() ?? null,
    scrollY: Math.round(window.scrollY),
  };
});

const report = { scenes: [], jumps: [], keyboard: null, errors };
for (const fraction of [0, 0.2, 0.5, 0.8, 1]) {
  await page.evaluate((value) => window.scrollTo(0, Math.round((document.documentElement.scrollHeight - window.innerHeight) * value)), fraction);
  await page.waitForTimeout(400);
  report.scenes.push({ fraction, ...(await inspect()) });
}

await page.evaluate(() => window.scrollTo(0, 0));
await page.waitForTimeout(300);
for (const letter of ['M', 'S', 'Z']) {
  await page.evaluate((value) => {
    const button = [...document.querySelectorAll('nav[aria-label="Alphabetical navigation"] button')]
      .find((entry) => entry.textContent?.trim() === value);
    button?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  }, letter);
  await page.waitForTimeout(1000);
  const heading = await page.evaluate((value) => {
    const element = document.getElementById(`letter-heading-${value}`);
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    return { top: Math.round(rect.top), inViewport: rect.bottom > 0 && rect.top < window.innerHeight };
  }, letter);
  report.jumps.push({ letter, heading, ...(await inspect()) });
}

// Keyboard: focus the first card, then walk right/down.
await page.evaluate(() => window.scrollTo(0, 0));
await page.waitForTimeout(300);
await page.locator('[data-library-virtual] [data-card-id] [data-card-focus]').first().focus();
console.error('focus:', await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120)));
const keyboard = [];
for (const key of ['ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowDown', 'ArrowUp']) {
  await page.keyboard.press(key);
  await page.waitForTimeout(120);
  keyboard.push(await page.evaluate(() => ({
    id: document.activeElement?.closest('[data-card-id]')?.getAttribute('data-card-id') ?? null,
    focused: document.activeElement?.getAttribute('data-card-focus') !== null,
  })));
}
report.keyboard = keyboard;

console.log(JSON.stringify(report, null, 2));
await browser.close();
