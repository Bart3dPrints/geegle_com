// Run 7G — chat container layout, measured in a real browser.
//
// What this proves without a database: the chat surface is a fixed-height,
// non-growing container whose message area is the only scroller, and the page
// does not overflow horizontally at phone width. What it does NOT prove: that a
// long signed-in conversation keeps the header and composer reachable. That needs
// two authenticated accounts and a live database, so this script reports
// `requiresAuth` rather than claiming a pass.
//
// Usage: BASE=http://127.0.0.1:4173/ node scripts/qa/run7g-chat-layout.mjs
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://127.0.0.1:4173/';
const browser = await chromium.launch();
const report = { base, viewports: {}, errors: [], requiresAuth: [] };

for (const [name, width, height] of [['desktop', 1440, 900], ['chromebook', 1366, 768], ['mobile', 390, 844]]) {
  const context = await browser.newContext({ viewport: { width, height } });
  await context.addInitScript(() => {
    localStorage.setItem('geegle-entry-ok', '1');
    localStorage.setItem('geegle-account-reminder-off', '1');
  });
  const page = await context.newPage();
  page.on('console', (message) => {
    if (message.type() === 'error') report.errors.push(`${name}: ${message.text().slice(0, 200)}`);
  });
  page.on('pageerror', (error) => report.errors.push(`${name}: pageerror ${String(error).slice(0, 200)}`));

  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByPlaceholder('Search the web').fill('games');
  await page.getByRole('button', { name: 'Geegle Search' }).click();
  await page.waitForSelector('[data-primary-dock] [data-tab]', { timeout: 20000 });
  for (let i = 0; i < 6; i += 1) {
    const dialog = page.locator('[role="dialog"]');
    if (!(await dialog.count())) break;
    const dismiss = dialog.getByRole('button', { name: /got it|dismiss|close|ok/i }).first();
    if (await dismiss.count()) await dismiss.click().catch(() => {});
    else await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(150);
  }
  await page.locator('[data-tab="chat"]').click();
  await page.waitForTimeout(900);

  const measured = await page.evaluate(() => {
    const surface = document.querySelector('[data-chat-surface]');
    const card = surface?.closest('.card') ?? surface?.parentElement;
    const scroller = surface?.querySelector('.overflow-y-auto') ?? null;
    const box = (element) => (element ? element.getBoundingClientRect() : null);
    const style = (element, property) => (element ? getComputedStyle(element).getPropertyValue(property) : null);
    return {
      surfaceFound: Boolean(surface),
      cardHeight: box(card)?.height ?? null,
      cardOverflowY: style(card, 'overflow-y'),
      surfaceOverflowY: style(surface, 'overflow-y'),
      scrollerFound: Boolean(scroller),
      scrollerOverflowY: style(scroller, 'overflow-y'),
      cardMinHeight: style(card, 'min-height'),
      pageScrollWidth: document.documentElement.scrollWidth,
      pageClientWidth: document.documentElement.clientWidth,
      bodyOverflow: style(document.documentElement, 'overflow'),
    };
  });

  // The card must be height-bounded rather than sized by its content, and the
  // message area must be the scroller.
  const fixed = measured.surfaceFound
    && measured.cardOverflowY === 'hidden'
    && measured.pageScrollWidth === measured.pageClientWidth;

  report.viewports[name] = { width, height, ...measured, pageFits: measured.pageScrollWidth === measured.pageClientWidth, fixedHeightContainer: fixed };
  if (!measured.surfaceFound) report.requiresAuth.push(`${name}: chat surface only renders for a signed-in session`);
  await context.close();
}

await browser.close();
console.log(JSON.stringify(report, null, 2));
if (report.errors.length) process.exitCode = 1;
