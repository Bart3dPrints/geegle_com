// Run 7F appearance verification in a real browser: White/Gray/Black are
// visibly distinct, dialogs and the search field use the active palette, and
// automatic day/night chooses both the palette and light/dark mode. A fixed
// Date is installed before the app loads so noon, midnight and the DST change
// are reproducible without waiting for the clock.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = process.env.BASE ?? 'http://127.0.0.1:5287/';
const shots = process.env.SHOTS ?? new URL('./shots-run7f/', import.meta.url).pathname;
const browser = await chromium.launch();

function fakeClock(iso) {
  const fixed = Date.parse(iso);
  const RealDate = Date;
  class FixedDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(fixed);
      else super(...args);
    }
    static now() { return fixed; }
  }
  globalThis.Date = FixedDate;
}

async function contextAt(iso, seed) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(({ iso, seed }) => {
    const fixed = Date.parse(iso);
    const RealDate = Date;
    class FixedDate extends RealDate {
      constructor(...args) {
        if (args.length === 0) super(fixed);
        else super(...args);
      }
      static now() { return fixed; }
    }
    globalThis.Date = FixedDate;
    localStorage.setItem('geegle-library-notice-dismissed', 'true');
    if (seed) {
      localStorage.setItem('geegle-appearance', seed.appearance);
      localStorage.setItem('geegle-theme', seed.theme);
    }
  }, { iso, seed: seed ?? null });
  return context;
}

async function openLibrary(context) {
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByPlaceholder('Search the web').fill('games');
  await page.getByRole('button', { name: 'Geegle Search' }).click();
  await page.waitForSelector('[data-primary-dock] [data-tab]', { timeout: 20000 });
  const notice = page.locator('[role="dialog"]').filter({ hasText: 'Please wait' });
  try {
    await notice.waitFor({ timeout: 4000 });
    await page.getByRole('button', { name: 'Got it' }).click();
    await notice.waitFor({ state: 'detached', timeout: 4000 });
  } catch { /* no notice */ }
  await page.waitForTimeout(400);
  return { page, errors };
}

async function openThemeSettings(page) {
  await page.locator('[data-tutorial="settings-open"]').click();
  await page.waitForSelector('[data-tutorial="settings-tab-theme"]', { timeout: 5000 });
  await page.locator('[data-tutorial="settings-tab-theme"]').click();
  await page.waitForSelector('[data-tutorial="theme-presets"]', { timeout: 5000 });
}

async function palette(page) {
  return page.evaluate(() => {
    const root = document.documentElement;
    const css = getComputedStyle(root);
    const body = getComputedStyle(document.body);
    const field = document.querySelector('[data-tutorial="library-search"] .geegle-field');
    const settings = document.querySelector('[role="dialog"][aria-label="Settings"] .card');
    return {
      theme: root.dataset.geegleTheme,
      auto: root.dataset.geegleAutoTheme,
      dark: root.classList.contains('dark'),
      bg: css.getPropertyValue('--geegle-bg').trim(),
      card: css.getPropertyValue('--geegle-card').trim(),
      field: css.getPropertyValue('--geegle-field').trim(),
      accent: css.getPropertyValue('--geegle-accent').trim(),
      bodyBg: body.backgroundColor,
      searchBg: field ? getComputedStyle(field).backgroundColor : null,
      dialogBg: settings ? getComputedStyle(settings).backgroundColor : null,
    };
  });
}

const report = {};
const day = await contextAt('2026-06-21T16:00:00Z');
const { page, errors } = await openLibrary(day);
await openThemeSettings(page);

// Manual presets: each one must change the real surfaces, including the search
// field and the open dialog, not only the swatch preview.
const palettes = {};
for (const preset of ['white', 'gray', 'black']) {
  await page.locator(`[data-theme-preset="${preset}"]`).click();
  await page.waitForTimeout(450);
  palettes[preset] = await palette(page);
  assert.equal(palettes[preset].theme, preset);
  assert.notEqual(palettes[preset].searchBg, 'rgba(0, 0, 0, 0)', `${preset} search field is painted`);
  assert.ok(palettes[preset].dialogBg, `${preset} dialog has a painted surface`);
  await page.screenshot({ path: `${shots}/appearance-${preset}-light.png` });
}
assert.notEqual(palettes.white.bg, palettes.gray.bg, 'White and Gray pages differ');
assert.notEqual(palettes.white.card, palettes.gray.card, 'White and Gray cards differ');
assert.notEqual(palettes.black.bg, palettes.white.bg, 'Black and White pages differ');
assert.notEqual(palettes.black.searchBg, palettes.white.searchBg, 'Black and White search fields differ');
report.lightPalettes = { white: palettes.white.bg, gray: palettes.gray.bg, black: palettes.black.bg, blackField: palettes.black.field };

// Dark mode with Black is near-black; the dialog and search field follow it.
await page.getByRole('group', { name: 'Appearance mode' }).getByRole('button', { name: 'dark' }).click();
await page.waitForTimeout(450);
await page.locator('[data-theme-preset="black"]').click();
await page.waitForTimeout(500);
const blackDark = await palette(page);
assert.equal(blackDark.dark, true);
assert.equal(blackDark.theme, 'black');
assert.notEqual(blackDark.searchBg, 'rgba(0, 0, 0, 0)', 'search field follows the dark palette');
await page.screenshot({ path: `${shots}/appearance-black-dark.png` });
report.blackDark = { bg: blackDark.bg, card: blackDark.card, searchBg: blackDark.searchBg };

// A real image file goes through the wallpaper pipeline and paints the body;
// removing it clears the image again.
await page.locator('[data-tutorial="settings-tab-appearance"]').click();
await page.waitForSelector('[data-tutorial="appearance-wallpaper"]', { timeout: 5000 });
const wallpaperInput = page.locator('[data-tutorial="appearance-wallpaper"] input[type="file"]');
await wallpaperInput.setInputFiles(new URL('./shots-run7f/library-1440.png', import.meta.url).pathname);
await page.waitForSelector('[data-tutorial="appearance-wallpaper"] button:has-text("Remove")', { timeout: 10000 });
await page.waitForTimeout(800);
const wallpaperOn = await page.evaluate(() => {
  const layer = document.querySelector('[data-wallpaper]');
  return layer ? getComputedStyle(layer).backgroundImage : 'none';
});
assert.match(wallpaperOn, /url\(/i, 'the chosen wallpaper paints the page');
await page.locator('[data-tutorial="appearance-wallpaper"] button:has-text("Remove")').click();
await page.waitForTimeout(600);
const wallpaperOff = await page.evaluate(() => {
  const layer = document.querySelector('[data-wallpaper]');
  return layer ? getComputedStyle(layer).backgroundImage : 'none';
});
assert.equal(wallpaperOff, 'none', 'removing the wallpaper clears the image');
report.wallpaper = { painted: /url\(/i.test(wallpaperOn), removed: wallpaperOff === 'none' };
await page.locator('[data-tutorial="settings-tab-theme"]').click();
await page.waitForSelector('[data-tutorial="theme-presets"]', { timeout: 5000 });

// Automatic day/night: at noon the daytime theme wins, and the manual mode
// controls are disabled because the schedule owns mode and palette.
await page.getByRole('group', { name: 'Appearance mode' }).getByRole('button', { name: 'light' }).click();
await page.waitForTimeout(300);
await page.getByLabel('Automatic day and night appearance').check();
await page.getByLabel('Daytime theme').selectOption('white');
await page.getByLabel('Nighttime theme').selectOption('black');
await page.waitForTimeout(700);
const autoDay = await palette(page);
assert.equal(autoDay.auto, 'day');
assert.equal(autoDay.theme, 'white');
assert.equal(autoDay.dark, false);
assert.equal(await page.getByRole('group', { name: 'Appearance mode' }).getByRole('button', { name: 'dark' }).isDisabled(), true, 'manual mode is disabled under the schedule');
assert.equal(await page.locator('[data-theme-preset="gray"]').isDisabled(), true, 'manual preset is disabled under the schedule');
report.autoDay = { auto: autoDay.auto, theme: autoDay.theme, dark: autoDay.dark };
await page.screenshot({ path: `${shots}/appearance-auto-day.png` });

const saved = await page.evaluate(() => ({
  appearance: localStorage.getItem('geegle-appearance'),
  theme: localStorage.getItem('geegle-theme') ?? 'light',
}));
assert.ok(saved.appearance, 'the automatic schedule is saved');
const savedJson = JSON.parse(saved.appearance);
assert.equal(savedJson.advanced.autoTheme.enabled, true);
assert.equal(savedJson.advanced.autoTheme.dayTheme, 'white');
assert.equal(savedJson.advanced.autoTheme.nightTheme, 'black');

// Midnight in New York (a new local date) selects night and the dark ramp.
const night = await contextAt('2026-06-22T04:05:00Z', saved);
const nightPage = await openLibrary(night);
const autoNight = await palette(nightPage.page);
assert.equal(autoNight.auto, 'night');
assert.equal(autoNight.theme, 'black');
assert.equal(autoNight.dark, true);
assert.notEqual(autoNight.bodyBg, autoDay.bodyBg, 'night is genuinely dark');
report.autoNight = { auto: autoNight.auto, theme: autoNight.theme, dark: autoNight.dark, bg: autoNight.bg };
await nightPage.page.screenshot({ path: `${shots}/appearance-auto-night.png` });

// The DST change on 2026-03-08: 03:05 EDT is still before sunrise, so the
// schedule must read night even though the UTC hour is 07:05.
const dst = await contextAt('2026-03-08T07:05:00Z', saved);
const dstPage = await openLibrary(dst);
const autoDst = await palette(dstPage.page);
assert.equal(autoDst.auto, 'night');
assert.equal(autoDst.dark, true);
report.autoDst = { auto: autoDst.auto, theme: autoDst.theme, dark: autoDst.dark };

// Winter noon is daylight even though it is 17:00 UTC.
const winter = await contextAt('2026-12-21T17:00:00Z', saved);
const winterPage = await openLibrary(winter);
const autoWinter = await palette(winterPage.page);
assert.equal(autoWinter.auto, 'day');
assert.equal(autoWinter.dark, false);
report.autoWinter = { auto: autoWinter.auto, theme: autoWinter.theme, dark: autoWinter.dark };

for (const [name, result] of [['day', errors], ['night', nightPage.errors], ['dst', dstPage.errors], ['winter', winterPage.errors]]) {
  assert.deepEqual(result, [], `${name} browser console is clean`);
}
console.log(JSON.stringify({ report, errors }, null, 2));
await browser.close();