// Run 4 final UI corrections: theme-aware favorite star, collapsible category
// row (persisted, animated, responsive) and individual appearance settings
// synchronised to a second independent session of the same account.
//
// Usage: start the app on 5176 with the local stack, then
//   bun scripts/qa/run44-ui-corrections.mjs

import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const BASE = process.env.GEEGLE_BASE ?? 'http://127.0.0.1:5176';
const OUT = 'docs/evidence/run44';
mkdirSync(OUT, { recursive: true });

const password = 'Ui-correction-1';
const tag = () => `${Date.now().toString(36).slice(-4)}${Math.floor(Math.random() * 1e4)}`;
let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
};

const browser = await chromium.launch();

async function dismiss(page) {
  for (let i = 0; i < 3; i += 1) {
    const overlay = page.locator('div.fixed.inset-0.z-50').first();
    if (!(await overlay.waitFor({ state: 'visible', timeout: 1200 }).then(() => true).catch(() => false))) return;
    await overlay.locator('button').last().click().catch(() => {});
    await page.waitForTimeout(200);
  }
}

async function clickSignIn(page) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await dismiss(page);
    try {
      await page.getByRole('button', { name: 'Sign in', exact: true }).first().click({ timeout: 4000 });
      return;
    } catch {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(700);
    }
  }
  await page.getByRole('button', { name: 'Sign in', exact: true }).first().click();
}

async function register(page, username) {
  await page.goto(`${BASE}/#games`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1800);
  await dismiss(page);
  if (!(await page.locator('#auth-username').isVisible().catch(() => false))) {
    await clickSignIn(page);
  }
  await page.getByRole('button', { name: /Create one/i }).click();
  await page.locator('#auth-username').fill(username);
  await page.locator('#auth-password').fill(password);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await page.waitForTimeout(2000);
  await dismiss(page);
}

async function login(page, username) {
  await page.goto(`${BASE}/#games`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(900);
  await dismiss(page);
  if (!(await page.locator('#auth-username').isVisible().catch(() => false))) {
    await clickSignIn(page);
  }
  await page.locator('#auth-username').fill(username);
  await page.locator('#auth-password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).last().click();
  await page.waitForTimeout(2200);
  await dismiss(page);
}

async function openSettings(page, tab = 'Theme') {
  await dismiss(page);
  await page.getByLabel('Settings').first().click();
  await page.locator('[data-theme-preset]').first().waitFor({ state: 'visible', timeout: 8000 });
  if (tab !== 'Theme') {
    await page.getByRole('tab', { name: tab, exact: true }).click();
  }
  await page.waitForTimeout(300);
}

async function closeSettings(page) {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1200);
}

const vars = (page) =>
  page.evaluate(() => {
    const s = getComputedStyle(document.documentElement);
    const probe = document.createElement('span');
    document.body.appendChild(probe);
    const norm = (value) => {
      if (!value) return value;
      probe.style.color = '';
      probe.style.color = value;
      return getComputedStyle(probe).color;
    };
    const read = (name) => norm(s.getPropertyValue(`--geegle-${name}`).trim());
    const result = {
      theme: document.documentElement.dataset.geegleTheme,
      dark: document.documentElement.classList.contains('dark'),
      bg: read('bg'),
      header: read('header'),
      card: read('card'),
      field: read('field'),
      fieldText: read('field-text'),
      text: read('text'),
      muted: read('muted'),
      chat: read('chat'),
      bubbleOut: read('bubble-out'),
      bubbleIn: read('bubble-in'),
      accent: read('accent'),
    };
    probe.remove();
    return result;
  });

const cssColor = (page, value) =>
  page.evaluate((input) => {
    const probe = document.createElement('span');
    document.body.appendChild(probe);
    probe.style.color = input;
    const out = getComputedStyle(probe).color;
    probe.remove();
    return out;
  }, value);

const luminance = (color) => {
  const hex = color.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const value = hex[1];
    return 0.2126 * parseInt(value.slice(0, 2), 16) + 0.7152 * parseInt(value.slice(2, 4), 16) + 0.0722 * parseInt(value.slice(4, 6), 16);
  }
  const match = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (!match) return null;
  return 0.2126 * Number(match[1]) + 0.7152 * Number(match[2]) + 0.0722 * Number(match[3]);
};

async function starState(page) {
  const button = page.locator('button[aria-pressed][aria-label*="favorites"]').first();
  await button.waitFor({ state: 'visible', timeout: 10000 });
  return button.evaluate((el) => {
    const svg = el.querySelector('svg');
    return {
      pressed: el.getAttribute('aria-pressed'),
      background: getComputedStyle(el).backgroundColor,
      border: getComputedStyle(el).borderColor,
      starColor: getComputedStyle(svg).color,
      starFill: getComputedStyle(svg).fill,
      label: el.getAttribute('aria-label'),
    };
  });
}

try {
  const user = `ui${tag()}`;
  const ctx1 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx1.newPage();
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message.slice(0, 200)));
  await register(page, user);

  // --- collapsible category selector ------------------------------------
  const header = page.locator('header');
  const expandedHeight = (await header.boundingBox()).height;
  const toggle = page.locator('[data-category-toggle]');
  check('the category toggle is present', (await toggle.count()) === 1);
  check('categories start expanded', (await page.locator('#geegle-category-panel').count()) === 1);
  await page.getByRole('tab', { name: 'Horror', exact: true }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/categories-expanded-1440.jpg`, type: 'jpeg', quality: 76 });

  await toggle.click();
  await page.waitForTimeout(500);
  const collapsedHeight = (await header.boundingBox()).height;
  check('collapsing hides the category controls', (await page.locator('#geegle-category-panel').count()) === 0);
  check('collapsing reclaims the category vertical space', expandedHeight - collapsedHeight > 20, `${Math.round(expandedHeight)} -> ${Math.round(collapsedHeight)}px`);
  check('the collapsed row still names the active category', (await page.locator('[data-active-category]').textContent())?.trim() === 'Horror');
  check('the toggle reports its state', (await toggle.getAttribute('aria-expanded')) === 'false');
  await page.screenshot({ path: `${OUT}/categories-collapsed-1440.jpg`, type: 'jpeg', quality: 76 });

  await toggle.click();
  await page.waitForTimeout(400);
  check(
    'expanding keeps the active category selected',
    (await page.getByRole('tab', { name: 'Horror', exact: true }).getAttribute('aria-selected')) === 'true',
  );
  await toggle.click();
  await page.waitForTimeout(300);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  await dismiss(page);
  if (!(await page.locator('[data-category-toggle]').count())) {
    await page.goto(`${BASE}/#games`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(900);
    await dismiss(page);
  }
  check('the collapsed state survives a reload', (await page.locator('#geegle-category-panel').count()) === 0);
  await page.waitForTimeout(600);
  await dismiss(page);
  await page.locator('[data-category-toggle]').click();
  await page.waitForTimeout(400);

  await page.setViewportSize({ width: 1366, height: 768 });
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/categories-1366.jpg`, type: 'jpeg', quality: 74 });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  check('the toggle remains reachable on a phone viewport', await page.locator('[data-category-toggle]').isVisible());
  await page.screenshot({ path: `${OUT}/categories-390.jpg`, type: 'jpeg', quality: 74, fullPage: false });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(300);

  // --- the favorite star follows bright and dark themes -----------------
  await openSettings(page);
  const presetCount = await page.locator('[data-theme-preset]').count();
  check('all 22 theme presets are available', presetCount === 22, `${presetCount}`);
  await page.locator('[data-theme-preset="black"]').click();
  await page.getByRole('button', { name: 'dark', exact: true }).click();
  await page.waitForTimeout(500);
  await closeSettings(page);

  let star = await starState(page);
  check('the unfavorited star has a dark button in a dark theme', luminance(star.background) < 90, star.background);
  check('the unfavorited star outline stays readable on dark', luminance(star.starColor) > 120, star.starColor);
  await page.screenshot({ path: `${OUT}/star-dark-unfavorited.jpg`, type: 'jpeg', quality: 76 });
  await page.locator('button[aria-pressed][aria-label*="favorites"]').first().click();
  await page.waitForTimeout(500);
  star = await starState(page);
  check('the favorited star fills yellow on dark', star.pressed === 'true' && /251,\s*191,\s*36|245,\s*158,\s*11/.test(star.starFill + star.starColor), `${star.starFill} / ${star.starColor}`);
  await page.screenshot({ path: `${OUT}/star-dark-favorited.jpg`, type: 'jpeg', quality: 76 });
  await page.locator('button[aria-pressed][aria-label*="favorites"]').first().click();
  await page.waitForTimeout(300);

  await openSettings(page);
  await page.locator('[data-theme-preset="white"]').click();
  await page.getByRole('button', { name: 'light', exact: true }).click();
  await page.waitForTimeout(500);
  await closeSettings(page);
  star = await starState(page);
  check('the button is light in a bright theme', luminance(star.background) > 220, star.background);
  check('the unfavorited outline is dark on a bright theme', luminance(star.starColor) < 150, star.starColor);
  await page.screenshot({ path: `${OUT}/star-white-unfavorited.jpg`, type: 'jpeg', quality: 76 });

  // Bright, gray and dark presets must be visibly distinct.
  const bright = await vars(page);
  await openSettings(page);
  await page.locator('[data-theme-preset="gray"]').click();
  await page.waitForTimeout(400);
  await closeSettings(page);
  const gray = await vars(page);
  await openSettings(page);
  await page.locator('[data-theme-preset="black"]').click();
  await page.getByRole('button', { name: 'dark', exact: true }).click();
  await page.waitForTimeout(400);
  await closeSettings(page);
  const dark = await vars(page);
  const lightLevel = (v) => luminance(v);
  check(
    'white, gray and black presets stay visibly distinct',
    lightLevel(bright.bg) > lightLevel(gray.bg) + 15 && lightLevel(gray.bg) > lightLevel(dark.bg) + 40,
    `${bright.bg} / ${gray.bg} / ${dark.bg}`,
  );

  // --- individual colours synchronise to a second session ---------------
  await openSettings(page);
  await page.locator('[data-theme-preset="white"]').click();
  await page.getByRole('button', { name: 'light', exact: true }).click();
  await page.getByRole('tab', { name: 'Appearance', exact: true }).click();
  await page.waitForTimeout(300);
  const chosen = {
    header: '#123456',
    background: '#f0e8d8',
    card: '#fff4e0',
    field: '#ddeeff',
    'field-text': '#002244',
    text: '#101010',
    muted: '#445566',
    chat: '#eef2f7',
    bubble: '#d92662',
    'bubble-in': '#e6f4ea',
  };
  for (const [row, value] of Object.entries(chosen)) {
    const input = page.locator(`[data-color-row="${row}"] input[aria-label$="hex value"]`);
    await input.scrollIntoViewIfNeeded();
    await input.fill(value);
    await input.press('Tab');
    await page.waitForTimeout(180);
  }
  await page.getByRole('tab', { name: 'Theme', exact: true }).click();
  await page.waitForTimeout(300);
  const ambientBefore = await page.locator('[data-ambient-toggle]').getAttribute('aria-checked');
  if (ambientBefore === 'true') {
    await page.locator('[data-ambient-toggle]').click();
    await page.waitForTimeout(300);
  }
  await closeSettings(page);
  const expected = {};
  for (const [key, value] of Object.entries(chosen)) expected[key] = await cssColor(page, value);
  const local = await vars(page);
  check('the chosen header colour is applied locally', local.header === expected.header, local.header);
  check('the chosen search field colour is applied locally', local.field === expected.field, local.field);
  check('the chosen card colour is applied locally', local.card === expected.card, local.card);
  await page.screenshot({ path: `${OUT}/appearance-custom-1440.jpg`, type: 'jpeg', quality: 76 });

  // A second independent browser session, signed into the same account.
  const ctx2 = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page2 = await ctx2.newPage();
  await login(page2, user);
  const remote = await vars(page2);
  check('the theme preset synchronises to another device', remote.theme === 'white', remote.theme);
  check('the light mode synchronises to another device', remote.dark === false);
  check('the header colour synchronises to another device', remote.header === expected.header, remote.header);
  check('the page background synchronises to another device', remote.bg === expected.background, remote.bg);
  check('the card colour synchronises to another device', remote.card === expected.card, remote.card);
  check('the search field colour synchronises to another device', remote.field === expected.field, remote.field);
  check('the search text colour synchronises to another device', remote.fieldText === expected['field-text'], remote.fieldText);
  check('the primary text colour synchronises to another device', remote.text === local.text, remote.text);
  check('the secondary text colour synchronises to another device', remote.muted === expected.muted, remote.muted);
  check('the chat sidebar colour synchronises to another device', remote.chat === expected.chat, remote.chat);
  check('the outgoing bubble colour synchronises to another device', remote.bubbleOut === expected.bubble, remote.bubbleOut);
  check('the incoming bubble colour synchronises to another device', remote.bubbleIn === expected['bubble-in'], remote.bubbleIn);
  check('Ambient off synchronises to another device', (await page2.locator('[data-ambient="on"]').count()) === 0);
  await page2.screenshot({ path: `${OUT}/appearance-second-device-1366.jpg`, type: 'jpeg', quality: 74 });

  // The second device changes one field; the first must merge, not clobber.
  await openSettings(page2, 'Appearance');
  const bubbleIn = page2.locator('[data-color-row="bubble-in"] input[aria-label$="hex value"]');
  await bubbleIn.scrollIntoViewIfNeeded();
  await bubbleIn.fill('#123123');
  await bubbleIn.press('Tab');
  await page2.waitForTimeout(400);
  await closeSettings(page2);
  await page.waitForTimeout(500);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1800);
  await dismiss(page);
  const merged = await vars(page);
  const mergedExpected = await cssColor(page, '#123123');
  check('one device changing a field keeps the other overrides', merged.bubbleIn === mergedExpected && merged.header === expected.header, `${merged.bubbleIn} / ${merged.header}`);

  // System mode follows a dark-preferring session.
  await openSettings(page);
  await page.getByRole('button', { name: 'system', exact: true }).click();
  await page.waitForTimeout(400);
  await closeSettings(page);
  const ctx3 = await browser.newContext({ viewport: { width: 1366, height: 768 }, colorScheme: 'dark' });
  const page3 = await ctx3.newPage();
  await login(page3, user);
  const systemDark = await vars(page3);
  check('system mode resolves to dark for a dark-preferring session', systemDark.dark === true, String(systemDark.dark));

  console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL UI AND APPEARANCE CHECKS PASSED');
} finally {
  await browser.close();
}
process.exit(failures ? 1 : 0);
