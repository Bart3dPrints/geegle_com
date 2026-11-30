// Run 4.3A: the public landing page and the signed-in library have independent
// appearance systems. This drives a real browser through the transitions and
// asserts computed styles, not just source text.
//
// Usage: start the app on 5176, then
//   bun scripts/qa/run43a-landing-isolation.mjs

import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const BASE = process.env.GEEGLE_BASE ?? 'http://127.0.0.1:5176';
const OUT = 'docs/evidence/run43a';
mkdirSync(OUT, { recursive: true });

let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
};

async function dismiss(page) {
  for (let i = 0; i < 4; i += 1) {
    const overlay = page.locator('div.fixed.inset-0.z-50').first();
    if (!(await overlay.waitFor({ state: 'visible', timeout: 900 }).then(() => true).catch(() => false))) return;
    await overlay.locator('button').last().click().catch(() => {});
    await page.waitForTimeout(250);
  }
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (error) => errors.push(String(error)));

await page.goto(BASE, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.gl-page', { timeout: 15000 });
await page.waitForTimeout(900);

const surface = () => page.evaluate(() => ({
  attr: document.documentElement.dataset.geegleSurface,
  mode: document.documentElement.dataset.geegleLandingMode,
  bodyBg: getComputedStyle(document.body).backgroundColor,
  bodyImage: getComputedStyle(document.body).backgroundImage,
  pageBg: getComputedStyle(document.querySelector('.gl-page')).backgroundColor,
  pageText: getComputedStyle(document.querySelector('.gl-page')).color,
  ambient: document.querySelectorAll('[data-ambient], .geegle-ambient').length,
  pageMode: document.querySelector('.gl-page').dataset.mode,
}));

const before = await surface();
check('landing owns the document surface', before.attr === 'landing', String(before.attr));
check('landing does not render the authenticated ambient layer', before.ambient === 0);
check('landing body has no wallpaper', before.bodyImage === 'none', before.bodyImage);
check('default landing is light', before.pageBg === 'rgb(255, 255, 255)' && before.mode === 'light', `${before.pageBg} / ${before.mode}`);

// Simulate the strongest possible leak: a custom purple preset, dark mode class,
// themed body and a wallpaper written at the document level.
await page.evaluate(() => {
  const root = document.documentElement;
  root.dataset.geegleTheme = 'purple';
  for (const [name, value] of Object.entries({
    '--geegle-bg': '#3b0764',
    '--geegle-text': '#f5d0fe',
    '--geegle-accent': '#a855f7',
    '--geegle-card': '#581c87',
  })) root.style.setProperty(name, value);
  root.classList.add('dark');
  document.body.style.backgroundImage = 'linear-gradient(#a855f7, #22c55e)';
  document.body.style.backgroundColor = '#3b0764';
});
await page.waitForTimeout(120);
const afterLeak = await surface();
check('a purple authenticated preset does not repaint the landing', afterLeak.pageBg === before.pageBg, afterLeak.pageBg);
check('authenticated ink does not repaint the landing text', afterLeak.pageText === before.pageText, afterLeak.pageText);
check('a document wallpaper cannot reach the landing body', afterLeak.bodyImage === 'none', afterLeak.bodyImage);

// The landing's own dark preference must still work after the leak attempt.
await page.getByRole('button', { name: /Customize appearance/i }).click();
await page.waitForSelector('.gl-editor', { timeout: 5000 });
const darkButton = page.locator('.gl-segments button', { hasText: /^dark$/ });
await darkButton.click();
await page.waitForTimeout(250);
const darkPreview = await surface();
check('landing dark mode is its own preference', darkPreview.pageBg === 'rgb(32, 33, 36)' && darkPreview.pageMode === 'dark' && darkPreview.mode === 'dark', `${darkPreview.pageBg}/${darkPreview.pageMode}/${darkPreview.mode}`);
check('dark landing uses light ink', darkPreview.pageText === 'rgb(232, 234, 237)', darkPreview.pageText);
await page.locator('.gl-editor footer button').last().click();
await page.waitForTimeout(400);
await page.screenshot({ path: `${OUT}/landing-dark-1440.png` });

// Back to light and open the library: the app theme is applied again there.
await page.getByRole('button', { name: /Customize appearance/i }).click();
await page.waitForSelector('.gl-editor');
await page.locator('.gl-segments button', { hasText: /^light$/ }).click();
await page.locator('.gl-editor footer button').last().click();
await page.waitForTimeout(300);

await page.locator('.gl-field input').fill('games');
await page.locator('.gl-field input').press('Enter');
await page.waitForSelector('.geegle-header', { timeout: 10000 });
await page.waitForTimeout(700);
await dismiss(page);
await page.waitForTimeout(300);
const appSurface = await page.evaluate(() => ({
  attr: document.documentElement.dataset.geegleSurface,
  theme: document.documentElement.dataset.geegleTheme,
}));
check('library owns the document surface again', appSurface.attr === 'app', String(appSurface.attr));

// Persist a real purple preset for the library, then reload so the transition
// is the one a returning visitor gets, not an inline test write.
await page.evaluate(() => {
  localStorage.setItem('geegle-appearance', JSON.stringify({ mode: 'system', theme: 'purple', ambient: true }));
  localStorage.setItem('geegle-theme', 'light');
});
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('.geegle-header', { timeout: 10000 });
await page.waitForTimeout(900);
await dismiss(page);
await page.waitForTimeout(300);
const purple = await page.evaluate(() => ({
  theme: document.documentElement.dataset.geegleTheme,
  bg: getComputedStyle(document.documentElement).getPropertyValue('--geegle-bg').trim(),
}));
check('library applies the persisted purple preset', purple.theme === 'purple', String(purple.theme));
await page.screenshot({ path: `${OUT}/library-purple-1440.png` });

// Return to the public page: it must be light and untouched by purple.
await page.locator('.geegle-wordmark').click();
await page.waitForSelector('.gl-page', { timeout: 10000 });
await page.waitForTimeout(500);
const returned = await surface();
check('landing after leaving the purple library is unchanged', returned.pageBg === 'rgb(255, 255, 255)', returned.pageBg);
check('landing mode after leaving the dark library is unchanged', returned.mode === 'light', String(returned.mode));
check('landing body is wallpaper-free after the transition', returned.bodyImage === 'none', returned.bodyImage);
await page.screenshot({ path: `${OUT}/landing-after-library-1440.png` });

// A page reload from the library must not flash or retain the app surface.
await page.goto(`${BASE}/#games`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1200);
await dismiss(page);
await page.locator('.geegle-wordmark').click();
await page.waitForSelector('.gl-page');
await page.waitForTimeout(400);
const reloaded = await surface();
check('reload → library → landing keeps the independent surface', reloaded.attr === 'landing' && reloaded.pageBg === 'rgb(255, 255, 255)', `${reloaded.attr}/${reloaded.pageBg}`);

check('no page errors', errors.length === 0, errors.join(' | '));
await browser.close();
if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nAll landing isolation checks passed');
