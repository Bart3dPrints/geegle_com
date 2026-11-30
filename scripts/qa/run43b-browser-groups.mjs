#!/usr/bin/env node
// Run 4.3B browser verification, split into independent feature groups.
//
// Each group gets its own browser context and page. A group that fails or gets
// stuck cannot stop the groups after it, and its failure is reported once
// instead of cascading into every later check.
//
// The dev server must be ours: pass BASE_URL to the port this branch's server
// actually listens on. Another worktree owning that port silently tests the
// wrong application, which is how the previous 27/47 run was produced.
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:5210';
const USER_A = process.env.ACCOUNT_A ?? 'relalice1';
const USER_B = process.env.ACCOUNT_B ?? 'relbob1';
const PASSWORD = process.env.PASSWORD ?? 'Run43b!pass123';
const SHOTS = process.env.SHOTS ?? '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const results = [];
let failures = 0;
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}
async function shot(page, name) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

async function dismissNotices(page) {
  for (const label of ['Got it', 'Dismiss', 'Dismiss release notes', 'Start exploring', 'Continue', 'Not now']) {
    const button = page.getByRole('button', { name: label });
    if (await button.count()) await button.first().click({ force: true }).catch(() => {});
  }
}

async function openLibrary(page) {
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.locator('input').first().fill('games');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1200);
  await page.keyboard.press('Escape');
  await dismissNotices(page);
  await page.waitForSelector('[data-card]', { timeout: 20000 });
  // Run 4.3C plays the startup wordmark on entry; controls are usable after it.
  await page.locator('[data-startup-animation]').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
}

async function openSection(page, section) {
  const tab = page.locator(`nav[aria-label="Sections"] [data-tab="${section}"]`);
  await tap(tab);
  await page.waitForTimeout(1000);
  const label = section.charAt(0).toUpperCase() + section.slice(1);
  await page.locator(`main section[aria-label="${label}"]`).waitFor({ timeout: 8000 });
}

async function signIn(page, username) {
  const signInButton = page.getByRole('button', { name: 'Sign in' });
  if (!(await signInButton.count())) return false;
  await signInButton.first().click({ force: true });
  const dialog = page.getByRole('dialog');
  await dialog.locator('input[placeholder="3-32 characters"]').fill(username);
  await dialog.locator('input[placeholder="At least 8 characters"]').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForTimeout(2600);
  await dismissNotices(page);
  return (await page.getByRole('button', { name: 'Account' }).count()) > 0;
}

async function openSettings(page) {
  const dialog = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Settings' }) });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    // A sign-in announcement or reminder can be covering the header.
    if (await page.getByRole('dialog').count()) {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      for (const label of ['Got it', 'Dismiss', 'Dismiss release notes', 'Start exploring', 'Continue', 'Close', 'Not now']) {
        const button = page.getByRole('button', { name: label });
        if (await button.count()) await button.first().click({ force: true }).catch(() => {});
      }
    }
    await page.getByRole('button', { name: 'Settings', exact: true }).click({ force: true });
    if (await dialog.waitFor({ timeout: 4000 }).then(() => true).catch(() => false)) return dialog;
  }
  throw new Error('Settings dialog did not open');
}

async function closeSettings(page) {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
}

async function clearDialogs(page) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if ((await page.getByRole('dialog').count()) === 0) return;
    await dismissNotices(page);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(250);
    const close = page.getByRole('button', { name: /^Close/ }).first();
    if (await close.count()) await close.click({ force: true }).catch(() => {});
    await page.waitForTimeout(250);
  }
}

async function openInfoMenu(page, index = 0) {
  await clearDialogs(page);
  const card = page.locator('[data-card]').nth(index);
  await card.locator('[data-tutorial="card-info-menu"]').click({ force: true });
  const menu = page.getByRole('dialog').filter({ hasText: 'Play game' });
  if (!(await menu.waitFor({ timeout: 5000 }).then(() => true).catch(() => false))) {
    await page.locator('[data-tutorial="card-info-menu"]').nth(index).evaluate((el) => el.click());
    await menu.waitFor({ timeout: 5000 });
  }
  return menu;
}

/** Click that survives a control moving while React re-renders around it. */
async function tap(locator) {
  await locator.evaluate((el) => el.click());
}

async function rootVar(page, name) {
  return page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
}
async function rootData(page, name) {
  return page.evaluate((n) => document.documentElement.getAttribute(n), name);
}

// A real image file so the wallpaper layer exists and its filter is measurable.
const WALLPAPER = join(tmpdir(), 'geegle-run43b-wallpaper.png');
writeFileSync(
  WALLPAPER,
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAFElEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC',
    'base64',
  ),
);

const ONLY = process.env.GROUPS ? process.env.GROUPS.split(',') : null;

const browser = await chromium.launch();

async function group(name, viewport, fn) {
  if (ONLY && !ONLY.includes(name)) return;
  const context = await browser.newContext({ viewport });
  await context.addInitScript(() => {
    localStorage.setItem('geegle-entry-ok', '1');
    window.__copied = [];
    try {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (text) => { window.__copied.push(String(text)); } },
      });
    } catch { /* clipboard override unavailable */ }
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('response', (response) => {
    if (response.status() >= 400 && response.url().includes('/rest/v1/')) {
      const line = `${response.status()} ${response.request().method()} ${response.url()} ${response.request().postData()?.slice(0, 120) ?? ''}`;
      errors.push(line);
      if (response.status() >= 500) {
        void response.text().then((body) => console.log(`  server-error body: ${body.slice(0, 300)}`)).catch(() => {});
      }
    }
  });
  try {
    await fn(page, context);
  } catch (error) {
    check(`${name} group completed`, false, `threw: ${error.message.split('\n')[0]}`);
  } finally {
    await context.close();
  }
  const realErrors = errors.filter(
    (line) =>
      !/realtime\/v1\/websocket|WebSocket connection|Failed to load resource: the server responded with a status of 404/i.test(line) &&
      // The local stack does not have these optional presence/chat RPCs.
      !/geegle_chat_overview|geegle_visitor_count/.test(line),
  );
  if (realErrors.length) check(`${name} group console clean`, false, realErrors.slice(0, 2).join(' / '));
}

// ---------------------------------------------------------------------------
// 1. Themes: 22 presets, distinct surfaces, contrast, mode backdrops, Black.
// ---------------------------------------------------------------------------
await group('theme', { width: 1440, height: 900 }, async (page) => {
  await openLibrary(page);
  const settings = await openSettings(page);
  const presets = await settings.locator('[data-theme-preset]').evaluateAll((els) =>
    els.map((el) => el.getAttribute('data-theme-preset')),
  );
  check('all 22 theme presets are present', presets.length === 22, `found ${presets.length}`);

  const surfaces = {};
  for (const id of ['white', 'gray', 'black', 'purple']) {
    await tap(settings.locator(`[data-theme-preset="${id}"]`));
    await page.waitForTimeout(300);
    surfaces[id] = await rootVar(page, '--geegle-card');
    if (['white', 'gray', 'black'].includes(id)) await shot(page, `03-theme-${id}`);
  }
  check(
    'White, Gray and Black are distinct presets',
    new Set(Object.values(surfaces)).size === 4,
    JSON.stringify(surfaces),
  );
  // Black is deliberately a white-surface palette in light mode: only its
  // accent is black. Its near-black surfaces are the dark-mode variant.
  check(
    'Black keeps white cards in light mode by design',
    surfaces.black === 'hsl(0 0% 100%)',
    surfaces.black,
  );

  await tap(settings.locator('[data-theme-preset="black"]'));
  await page.waitForTimeout(200);
  await tap(settings.getByRole('group', { name: 'Appearance mode' }).getByRole('button', { name: 'dark', exact: true }));
  await page.waitForTimeout(1200);
  const darkCard = await rootVar(page, '--geegle-card');
  check('Black uses near-black cards in dark mode', /hsl\(0 0% 5\.5%\)/.test(darkCard), darkCard);
  await shot(page, '03-theme-black-dark');

  // Contrast of body text on the page surface for a light and the dark palette.
  const contrast = async () =>
    page.evaluate(async () => {
      const parse = (value) => {
        const probe = document.createElement('span');
        probe.style.color = value;
        document.body.appendChild(probe);
        const rgb = getComputedStyle(probe).color.match(/[\d.]+/g).map(Number);
        probe.remove();
        return rgb.slice(0, 3);
      };
      const lum = ([r, g, b]) => {
        const c = [r, g, b].map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      };
      const card = document.querySelector('[data-card]');
      const fg = getComputedStyle(card).color;
      const bg = getComputedStyle(card).backgroundColor;
      const [l1, l2] = [lum(parse(fg)), lum(parse(bg))].sort((a, b) => b - a);
      return Number(((l1 + 0.05) / (l2 + 0.05)).toFixed(2));
    });
  const darkContrast = await contrast();
  await tap(settings.getByRole('group', { name: 'Appearance mode' }).getByRole('button', { name: 'light', exact: true }));
  await page.waitForTimeout(900);
  const lightContrast = await contrast();
  check('card text meets 4.5:1 contrast in light mode', lightContrast >= 4.5, String(lightContrast));
  check('card text meets 4.5:1 contrast in dark mode', darkContrast >= 4.5, String(darkContrast));

  // The modal backdrop must be a real scrim in both modes.
  const backdropOf = () =>
    page.evaluate(() => {
      const dialog = [...document.querySelectorAll('[role="dialog"]')].find((d) => d.textContent?.includes('Settings'));
      return dialog ? getComputedStyle(dialog).backgroundColor : null;
    });
  const lightBackdrop = await backdropOf();
  await tap(settings.getByRole('group', { name: 'Appearance mode' }).getByRole('button', { name: 'dark', exact: true }));
  await page.waitForTimeout(500);
  const darkBackdrop = await backdropOf();
  const alpha = (value) => Number(value?.match(/[\d.]+/g)?.at(-1) ?? 1);
  check(
    'light and dark dialogs use different scrims',
    Boolean(lightBackdrop && darkBackdrop) && lightBackdrop !== darkBackdrop && alpha(lightBackdrop) < 1 && alpha(darkBackdrop) < 1,
    `${lightBackdrop} / ${darkBackdrop}`,
  );
  await closeSettings(page);
});

// ---------------------------------------------------------------------------
// 2. Advanced appearance controls, measured as computed style, not labels.
// ---------------------------------------------------------------------------
await group('appearance', { width: 1280, height: 900 }, async (page) => {
  await openLibrary(page);
  await clearDialogs(page);
  const settings = await openSettings(page);
  await tap(settings.getByRole('tab', { name: 'Appearance', exact: true }));
  await page.waitForTimeout(400);
  const before = {
    radius: await rootVar(page, '--geegle-radius-card'),
    space: await rootVar(page, '--geegle-space'),
    font: await rootVar(page, '--geegle-font-scale'),
    rootFont: await page.evaluate(() => getComputedStyle(document.documentElement).fontSize),
  };

  const nudge = async (id, times) => {
    const slider = page.locator(`[data-slider="${id}"] input[type=range]`).first();
    await slider.focus();
    for (let i = 0; i < times; i += 1) await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(250);
  };
  await nudge('radius', 6);
  await nudge('spacing', 4);
  await nudge('font-scale', 3);
  const after = {
    radius: await rootVar(page, '--geegle-radius-card'),
    space: await rootVar(page, '--geegle-space'),
    font: await rootVar(page, '--geegle-font-scale'),
    rootFont: await page.evaluate(() => getComputedStyle(document.documentElement).fontSize),
  };
  check('corner roundness changes the card radius', before.radius !== after.radius, `${before.radius} → ${after.radius}`);
  check('interface spacing changes the spacing variable', before.space !== after.space, `${before.space} → ${after.space}`);
  check('font scale changes the root font size', before.font !== after.font && before.rootFont !== after.rootFont, `${before.font}/${before.rootFont} → ${after.font}/${after.rootFont}`);

  await nudge('transparency-card', 5);
  check('component transparency changes the card variable', (await rootVar(page, '--geegle-card-transparency')) !== '0%', await rootVar(page, '--geegle-card-transparency'));

  const styles = {};
  for (const style of ['glass', 'transparent', 'solid']) {
    await page.getByRole('group', { name: 'Interface style' }).getByRole('button', { name: style, exact: true }).click({ force: true });
    await page.waitForTimeout(350);
    styles[style] = await page.evaluate(() => ({
      attribute: document.documentElement.getAttribute('data-geegle-surface'),
      backdrop: getComputedStyle(document.querySelector('[data-card]')).backdropFilter,
      background: getComputedStyle(document.querySelector('[data-card]')).backgroundColor,
    }));
  }
  check('glass applies blur to cards', /blur/.test(styles.glass.backdrop) && styles.glass.attribute === 'glass', JSON.stringify(styles.glass));
  check('transparent lets the wallpaper show through', styles.transparent.attribute === 'transparent' && /rgba|0\.\d+/.test(styles.transparent.background), JSON.stringify(styles.transparent));
  check('solid removes blur again', styles.solid.attribute === 'solid' && styles.solid.backdrop === 'none', JSON.stringify(styles.solid));

  await page.getByRole('checkbox', { name: /gradient behind the interface/i }).check({ force: true });
  await page.waitForTimeout(350);
  check('optional gradient writes a real gradient', /linear-gradient/.test(await rootVar(page, '--geegle-gradient')), await rootVar(page, '--geegle-gradient'));

  const fileInput = settings.locator('input[type=file]').first();
  await fileInput.setInputFiles(WALLPAPER);
  await page.waitForTimeout(1800);
  const wallpaperBefore = await rootVar(page, '--geegle-card');
  const filterBefore = await page.evaluate(() => {
    const layer = document.querySelector('[data-wallpaper]');
    return layer ? getComputedStyle(layer).filter : null;
  });
  await nudge('wallpaper-brightness', 3);
  await nudge('wallpaper-blur', 4);
  const filterAfter = await page.evaluate(() => {
    const layer = document.querySelector('[data-wallpaper]');
    return layer ? getComputedStyle(layer).filter : null;
  });
  check(
    'wallpaper brightness and blur reach the wallpaper layer',
    filterBefore !== null && filterBefore !== filterAfter && /brightness|blur/.test(filterAfter ?? ''),
    `before=${filterBefore} after=${filterAfter} card=${wallpaperBefore}`,
  );
  await nudge('ambient-intensity', 3);
  await nudge('ambient-spread', 3);
  await nudge('ambient-speed', 3);
  const ambient = await page.evaluate(() => {
    const s = getComputedStyle(document.documentElement);
    return {
      intensity: s.getPropertyValue('--geegle-ambient-intensity').trim(),
      spread: s.getPropertyValue('--geegle-ambient-spread').trim(),
      duration: s.getPropertyValue('--geegle-ambient-duration').trim(),
      brightness: s.getPropertyValue('--geegle-wallpaper-brightness').trim(),
      blur: s.getPropertyValue('--geegle-wallpaper-blur').trim(),
    };
  });
  check('ambient intensity, spread and speed reach the interface', Boolean(ambient.intensity && ambient.spread && ambient.duration), JSON.stringify(ambient));
  await shot(page, '05-appearance-controls');
  await closeSettings(page);
});

// ---------------------------------------------------------------------------
// 3. Performance toggles change rendering, and simplified appearance restores.
// ---------------------------------------------------------------------------
await group('performance', { width: 1280, height: 900 }, async (page) => {
  await openLibrary(page);
  // Give simplified appearance something custom to restore.
  let settings = await openSettings(page);
  await tap(settings.getByRole('tab', { name: 'Appearance', exact: true }));
  const radius = page.locator('[data-slider="radius"] input[type=range]').first();
  await radius.focus();
  for (let i = 0; i < 6; i += 1) await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(300);
  const customRadius = await rootVar(page, '--geegle-radius-card');
  await tap(settings.getByRole('tab', { name: 'Performance', exact: true }));
  await page.waitForTimeout(400);
  for (const label of ['Disable nonessential animations', 'Reduce expensive blur', 'Disable ambient lighting', 'Disable custom wallpaper rendering', 'Prioritise visible artwork', 'Defer offscreen sections', 'Simplified appearance']) {
    check(`performance control "${label}" exists`, (await settings.getByText(label, { exact: true }).count()) > 0);
  }
  const toggle = (label) => settings.locator('label', { hasText: label }).locator('input[type=checkbox]').first();
  const states = {};
  states.animationsBefore = await rootData(page, 'data-geegle-animations');
  await toggle('Disable nonessential animations').check({ force: true });
  await page.waitForTimeout(400);
  states.animationsAfter = await rootData(page, 'data-geegle-animations');
  await toggle('Reduce expensive blur').check({ force: true });
  await page.waitForTimeout(400);
  states.blur = await rootData(page, 'data-geegle-blur');
  states.surface = await rootData(page, 'data-geegle-surface');
  await toggle('Defer offscreen sections').check({ force: true });
  await page.waitForTimeout(400);
  states.defer = await rootData(page, 'data-geegle-defer-paint');
  check('disabling animations changes rendering state', states.animationsBefore === 'on' && states.animationsAfter === 'off', JSON.stringify(states));
  check('reducing blur changes rendering state', states.blur === 'off' && states.surface === 'solid', JSON.stringify(states));
  check('deferring offscreen sections changes rendering state', states.defer === 'on', JSON.stringify(states));

  await toggle('Simplified appearance').check({ force: true });
  await page.waitForTimeout(500);
  const simplifiedRadius = await rootVar(page, '--geegle-radius-card');
  const simplifiedAnimations = await rootData(page, 'data-geegle-animations');
  check('simplified appearance draws the default shape', simplifiedRadius !== customRadius, `${customRadius} → ${simplifiedRadius}`);
  check('simplified appearance stops animations', simplifiedAnimations === 'off', simplifiedAnimations);
  await toggle('Simplified appearance').uncheck({ force: true });
  await page.waitForTimeout(500);
  check('turning simplified appearance off restores the custom radius', (await rootVar(page, '--geegle-radius-card')) === customRadius, await rootVar(page, '--geegle-radius-card'));

  await page.getByRole('button', { name: /Measure frame timing/ }).click();
  await page.waitForTimeout(4000);
  const status = await settings.getByRole('status').first().innerText().catch(() => '');
  check('frame timing is measured and reported', /\d+ frames/.test(status) && /\d+(\.\d+)? ms/.test(status), status.replace(/\n/g, ' '));
  await shot(page, '06-performance');
  await closeSettings(page);
});

// ---------------------------------------------------------------------------
// 4. Views, sizes and responsive layout.
// ---------------------------------------------------------------------------
await group('views', { width: 1440, height: 900 }, async (page) => {
  await openLibrary(page);
  await page.getByRole('button', { name: 'List', exact: true }).click({ force: true });
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'Large', exact: true }).click({ force: true });
  await page.waitForTimeout(400);
  const layout = await page.evaluate(() => {
    const card = document.querySelector('[data-card]');
    const image = card?.querySelector('img');
    const title = [...(card?.querySelectorAll('*') ?? [])].find((el) => el.textContent?.trim().length && el.children.length === 0);
    if (!card || !image || !title) return null;
    return {
      imageLeft: image.getBoundingClientRect().left,
      titleLeft: title.getBoundingClientRect().left,
      width: card.getBoundingClientRect().width,
    };
  });
  check('list view keeps the thumbnail left of the name', Boolean(layout) && layout.imageLeft <= layout.titleLeft, JSON.stringify(layout));
  await shot(page, '08-list-large');
  await page.getByRole('button', { name: 'Grid', exact: true }).click({ force: true });
  await page.getByRole('button', { name: 'Compact', exact: true }).click({ force: true });
  await page.waitForTimeout(400);
  await shot(page, '09-grid-compact');
  const compact = await page.evaluate(() => document.querySelector('[data-card]')?.getBoundingClientRect().width ?? 0);
  await page.getByRole('button', { name: 'Large', exact: true }).click({ force: true });
  await page.waitForTimeout(400);
  const large = await page.evaluate(() => document.querySelector('[data-card]')?.getBoundingClientRect().width ?? 0);
  check('compact cards are narrower than large cards', compact > 0 && large > compact, `${compact} vs ${large}`);
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.waitForTimeout(500);
  await shot(page, '15-chromebook');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(700);
  await shot(page, '16-mobile');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check('mobile layout has no horizontal page overflow', overflow <= 1, `overflow=${overflow}px`);
});

// ---------------------------------------------------------------------------
// 5. Favourites: Games and Apps, every neutral theme, reload, second browser,
//    and a second account that must not inherit them.
// ---------------------------------------------------------------------------
await group('favourites', { width: 1280, height: 900 }, async (page, context) => {
  await openLibrary(page);
  check('account A signed in', await signIn(page, USER_A));

  for (const theme of [
    { label: 'light', preset: 'white', mode: 'light' },
    { label: 'gray', preset: 'gray', mode: 'light' },
    { label: 'black', preset: 'black', mode: 'dark' },
  ]) {
    console.log(`stage: favourite theme ${theme.label}`);
    let settings = await openSettings(page);
    await tap(settings.getByRole('tab', { name: 'Theme', exact: true }));
    await page.waitForTimeout(300);
    const preset = settings.locator(`[data-theme-preset="${theme.preset}"]`);
    await preset.waitFor({ timeout: 6000 });
    await preset.click({ force: true, timeout: 6000 }).catch(async () => { await tap(preset); });
    await page.waitForTimeout(300);
    await tap(settings.getByRole('group', { name: 'Appearance mode' }).getByRole('button', { name: theme.mode, exact: true }));
    await page.waitForTimeout(400);
    await closeSettings(page);
    const star = page.locator('[data-tutorial="card-favorite"]').first();
    const was = await star.getAttribute('aria-label');
    await tap(star);
    await page.waitForTimeout(1800);
    const is = await page.locator('[data-tutorial="card-favorite"]').first().getAttribute('aria-label');
    const toggled = was?.startsWith('Add') ? is?.startsWith('Remove') : is?.startsWith('Add');
    check(`favourite toggles in ${theme.label} theme`, Boolean(toggled), `${was} → ${is}`);
    if (was?.startsWith('Add')) {
      const fill = await page.locator('[data-tutorial="card-favorite"]').first().locator('svg').getAttribute('class');
      check(`favourite star is yellow when filled in ${theme.label} theme`, /amber/.test(fill ?? ''), fill ?? '');
      if (theme.label === 'light') await shot(page, '07-favourite');
    }
  }

  // Leave one favourite on, then reload: the account, not the tab, owns it.
  const star = page.locator('[data-tutorial="card-favorite"]').first();
  if ((await star.getAttribute('aria-label'))?.startsWith('Add')) {
    await tap(star);
    await page.waitForTimeout(1800);
  }
  check('favourite is stored for the account', (await page.locator('[data-tutorial="card-favorite"]').first().getAttribute('aria-label'))?.startsWith('Remove'));
  console.log('stage: reload');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-card]', { timeout: 15000 });
  await dismissNotices(page);
  await page.waitForFunction(
    () => document.querySelector('[data-tutorial="card-favorite"]')?.getAttribute('aria-label')?.startsWith('Remove'),
    null,
    { timeout: 8000 },
  ).catch(() => {});
  check(
    'favourite survives a reload',
    (await page.locator('[data-tutorial="card-favorite"]').first().getAttribute('aria-label'))?.startsWith('Remove'),
  );

  // Apps have their own cards and the same favourite control.
  console.log('stage: apps');
  await openSection(page, 'apps');
  const appStar = page.locator('[data-tutorial="card-favorite"]').first();
  const appsCard = (await appStar.count()) > 0;
  check('Apps cards expose the same favourite control', appsCard);
  if (appsCard) {
    const before = await appStar.getAttribute('aria-label');
    await tap(appStar);
    await page.waitForTimeout(1800);
    const after = await page.locator('[data-tutorial="card-favorite"]').first().getAttribute('aria-label');
    check('favourite toggles for an app', before?.startsWith('Add') ? after?.startsWith('Remove') : after?.startsWith('Add'), `${before} → ${after}`);
  }
  await openSection(page, 'games');

  const secondContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const second = await secondContext.newPage();
  await openLibrary(second);
  await signIn(second, USER_A);
  await second.waitForTimeout(800);
  check(
    'favourite follows the account to a second browser',
    (await second.locator('[data-tutorial="card-favorite"]').first().getAttribute('aria-label'))?.startsWith('Remove'),
  );
  await secondContext.close();

  const otherContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const other = await otherContext.newPage();
  await openLibrary(other);
  await signIn(other, USER_B);
  await other.waitForTimeout(1000);
  check(
    'a second account does not see the first account favourite',
    (await other.locator('[data-tutorial="card-favorite"]').first().getAttribute('aria-label'))?.startsWith('Add'),
  );
  await otherContext.close();
});

// ---------------------------------------------------------------------------
// 6. Three-second menu, keyboard access and proxy exclusion.
// ---------------------------------------------------------------------------
await group('info-menu', { width: 1440, height: 900 }, async (page) => {
  await openLibrary(page);
  const card = page.locator('[data-card]').nth(1);
  await card.hover();
  await page.waitForTimeout(900);
  check('menu does not appear before three seconds', (await page.getByRole('dialog').filter({ hasText: 'Play game' }).count()) === 0);
  await page.mouse.move(4, 4);
  await page.waitForTimeout(2600);
  check('leaving the card cancels the timer', (await page.getByRole('dialog').filter({ hasText: 'Play game' }).count()) === 0);
  await card.hover();
  await page.waitForTimeout(3400);
  check('menu appears after three seconds of hover', (await page.getByRole('dialog').filter({ hasText: 'Play game' }).count()) === 1);
  await shot(page, '10-info-menu');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  const details = page.locator('[data-tutorial="card-info-menu"]').first();
  await details.focus();
  await page.keyboard.press('Enter');
  check('keyboard opens the information menu', (await page.getByRole('dialog').filter({ hasText: 'Play game' }).count()) === 1);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  await openSection(page, 'proxies');
  const proxy = page.locator('main section[aria-label="Proxies"] > div > *').first();
  if (await proxy.count()) {
    await proxy.hover();
    await page.waitForTimeout(3400);
    check('proxy cards never open a three-second information menu', (await page.getByRole('dialog').filter({ hasText: 'Play game' }).count()) === 0);
  } else {
    check('proxy cards render', false, 'proxies section not found');
  }
});

// ---------------------------------------------------------------------------
// 7. Ratings, nicknames, notes and the queue.
// ---------------------------------------------------------------------------
await group('account-library', { width: 1280, height: 900 }, async (page, context) => {
  await openLibrary(page);
  check('account A signed in', await signIn(page, USER_A));
  let menu = await openInfoMenu(page, 0);
  await page.waitForTimeout(1200);
  const rateGroup = menu.getByRole('group', { name: 'Rate this game' });
  await rateGroup.getByRole('button', { name: '4 stars' }).click({ force: true });
  await page.waitForTimeout(2200);
  check('rating is saved for the account', (await rateGroup.getByRole('button', { name: '4 stars' }).getAttribute('aria-pressed')) === 'true');
  await rateGroup.getByRole('button', { name: '2 stars' }).click({ force: true });
  await page.waitForTimeout(2200);
  const pressed = await rateGroup.getByRole('button', { name: '2 stars' }).getAttribute('aria-pressed');
  check('rating can be updated', pressed === 'true', `aria-pressed=${pressed}`);
  await rateGroup.getByRole('button', { name: 'Remove' }).click({ force: true });
  await page.waitForTimeout(1800);
  check('rating can be removed', (await rateGroup.getByRole('button', { name: '2 stars' }).getAttribute('aria-pressed')) === 'false');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  menu = await openInfoMenu(page, 0);
  const nickname = menu.locator('input').first();
  await nickname.fill('Run43b Nickname');
  const save = menu.getByRole('button', { name: /Save/ }).first();
  if (await save.count()) await save.click({ force: true });
  await page.waitForTimeout(1000);
  const note = menu.locator('textarea').first();
  if (await note.count()) {
    await note.fill('Private note for verification');
    const saveNote = menu.getByRole('button', { name: /Save/ }).last();
    if (await saveNote.count()) await saveNote.click({ force: true });
    await page.waitForTimeout(900);
  }
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const search = page.locator('input').first();
  await search.fill('Run43b Nickname');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1000);
  check('search finds the game by personal nickname', (await page.locator('[data-card]').count()) >= 1, `cards=${await page.locator('[data-card]').count()}`);
  const clear = page.getByRole('button', { name: 'Clear search' });
  if (await clear.count()) await clear.first().click({ force: true });
  else { await search.fill(''); await page.keyboard.press('Enter'); }
  await page.waitForTimeout(900);

  const detailsLabel = await page.locator('[data-card]').first().locator('[data-tutorial="card-info-menu"]').getAttribute('aria-label');
  const queuedTitle = (detailsLabel ?? '').replace(/^Details for /, '');
  menu = await openInfoMenu(page, 0);
  const add = menu.getByRole('button', { name: /Add to queue|In queue/ }).first();
  if (await add.count()) await add.click({ force: true });
  await page.waitForTimeout(700);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: /Queue/ }).first().click({ force: true });
  await page.waitForTimeout(800);
  const queueText = await page.getByRole('dialog').filter({ hasText: /queue/i }).innerText();
  check('queued game appears in the queue', queueText.includes(queuedTitle), `${queuedTitle} :: ${queueText.slice(0, 120).replace(/\n/g, ' ')}`);
  await shot(page, '11-queue');
  await page.keyboard.press('Escape');

  const secondContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const second = await secondContext.newPage();
  await openLibrary(second);
  await signIn(second, USER_A);
  await second.getByRole('button', { name: /Queue/ }).first().click({ force: true });
  await second.waitForTimeout(900);
  const secondQueue = await second.getByRole('dialog').filter({ hasText: /queue/i }).innerText();
  check('queue follows the account to a second browser', secondQueue.includes(queuedTitle), secondQueue.slice(0, 120).replace(/\n/g, ' '));
  await secondContext.close();

  const otherContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const other = await otherContext.newPage();
  await openLibrary(other);
  await signIn(other, USER_B);
  await other.getByRole('button', { name: /Queue/ }).first().click({ force: true });
  await other.waitForTimeout(800);
  const otherQueue = await other.getByRole('dialog').filter({ hasText: /queue/i }).innerText();
  check('a second account starts with an empty queue', !otherQueue.includes(queuedTitle), otherQueue.slice(0, 100).replace(/\n/g, ' '));
  check('a second account cannot see the first nickname', (await other.locator('[data-card]').filter({ hasText: 'Run43b Nickname' }).count()) === 0);
  await otherContext.close();
});

// ---------------------------------------------------------------------------
// 8. History, share payload, report link, collections and YouTube.
// ---------------------------------------------------------------------------
await group('history-and-integrations', { width: 1280, height: 900 }, async (page) => {
  await openLibrary(page);
  const signed = await signIn(page, USER_A);
  check('history account signed in', signed);
  const detailsLabel = await page.locator('[data-card]').first().locator('[data-tutorial="card-info-menu"]').getAttribute('aria-label');
  const title = (detailsLabel ?? '').replace(/^Details for /, '');
  console.log('stage: playing', title);
  const launchMenu = await openInfoMenu(page, 0);
  await launchMenu.getByRole('button', { name: /^Play game/ }).click({ force: true });
  await page.waitForTimeout(3000);
  console.log('stage: launched', await page.getByRole('button', { name: /Exit/i }).count());
  const exit = page.getByRole('button', { name: /Exit/i });
  if (await exit.count()) await exit.first().click({ force: true });
  await page.waitForTimeout(1200);
  console.log('stage: after exit url', page.url(), 'history', await page.getByRole('button', { name: 'History', exact: true }).count());
  const historyDialog = page.getByRole('dialog').filter({ hasText: 'Gameplay history' });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await tap(page.getByRole('button', { name: 'History', exact: true }).first());
    if (await historyDialog.waitFor({ timeout: 3000 }).then(() => true).catch(() => false)) break;
    await page.waitForTimeout(600);
  }
  let history = await historyDialog.innerText();
  for (let attempt = 0; attempt < 4 && !history.includes(title); attempt += 1) {
    await page.waitForTimeout(1200);
    history = await historyDialog.innerText();
  }
  check('launched game appears in gameplay history', history.includes(title), `${title} :: ${history.slice(0, 100).replace(/\n/g, ' ')}`);
  check('history explains it only contains real launches', /actually launched/i.test(history));
  await shot(page, '13-history');
  const closeHistory = page.getByRole('button', { name: /Close history|Close/ }).first();
  if (await closeHistory.count()) await closeHistory.click({ force: true });
  else await page.keyboard.press('Escape');
  await page.waitForTimeout(500);

  let menu = await openInfoMenu(page, 0);
  const share = menu.getByRole('button', { name: /Share/ }).first();
  if (await share.count()) {
    await share.click({ force: true });
    await page.waitForTimeout(700);
    const copyButton = page.getByRole('button', { name: 'Copy reference' });
    if (await copyButton.count()) await copyButton.click({ force: true });
    await page.waitForTimeout(400);
    const copied = await page.evaluate(() => window.__copied ?? []);
    check('share copies a stable game payload', copied.some((text) => /geegle-game:/.test(text)), JSON.stringify(copied));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
  } else {
    check('share control exists', false);
  }
  menu = await openInfoMenu(page, 0);
  const report = menu.getByRole('button', { name: /Report/ }).first();
  if (await report.count()) {
    await report.click({ force: true });
    await page.waitForTimeout(700);
    const href = await page.getByRole('dialog').filter({ hasText: 'Report an issue' }).locator('a').first().getAttribute('href');
    check('report link carries the game identifier', Boolean(href && href.includes('suggestions.html?game=')), href ?? '');
    await page.keyboard.press('Escape');
  } else {
    check('report control exists', false);
  }
  await page.waitForTimeout(300);

  await page.getByRole('button', { name: /Collections/ }).first().click({ force: true });
  await page.waitForTimeout(800);
  const collections = page.getByRole('dialog').filter({ hasText: /collection/i });
  const nameInput = collections.getByRole('textbox', { name: 'New collection name' });
  if (await nameInput.count()) {
    await nameInput.fill('Run 4.3B Picks');
    await collections.getByRole('button', { name: 'Add', exact: true }).click({ force: true });
    await page.waitForTimeout(1200);
  }
  const collectionText = await collections.innerText().catch(() => '');
  check('collection is created and listed', collectionText.includes('Run 4.3B Picks'), collectionText.slice(0, 120).replace(/\n/g, ' '));
  await shot(page, '12-collections');
  await page.keyboard.press('Escape');

  await openSection(page, 'apps');
  const youtube = page.locator('[data-card]').filter({ hasText: /YouTube/ }).first();
  if (await youtube.count()) {
    await youtube.getByRole('button', { name: /^Open/ }).first().click({ force: true });
    await page.waitForTimeout(1800);
    const text = await page.locator('body').innerText();
    check('YouTube reports the missing search key honestly', /key|API/i.test(text) && /unavailable|not configured|missing/i.test(text), text.slice(0, 140).replace(/\n/g, ' '));
    const urlInput = page.locator('input').first();
    await urlInput.fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    await urlInput.press('Enter');
    await page.waitForTimeout(1800);
    const frame = await page.locator('iframe[src*="youtube"]').getAttribute('src').catch(() => null);
    check('pasted YouTube link still plays in the existing player', Boolean(frame && /embed/.test(frame)), frame ?? 'no iframe');
    await shot(page, '17-youtube');
  } else {
    check('YouTube app card exists', false, 'not found after opening Apps');
  }
});

// ---------------------------------------------------------------------------
// Release groups: signed-in library flows on disposable accounts, driven with
// pointer input rather than DOM handlers alone.
// ---------------------------------------------------------------------------
async function signedInLibrary(page, user) {
  await openLibrary(page);
  if (!(await signIn(page, user))) throw new Error(`sign-in failed for ${user}`);
  await clearDialogs(page);
  await page.waitForSelector('[data-card]', { timeout: 20000 });
}

async function openDetails(page, index = 0) {
  await openInfoMenu(page, index);
  const details = page.getByRole('dialog').filter({ has: page.locator('textarea') });
  await details.waitFor({ timeout: 8000 });
  return details;
}

await group('notes-settings', { width: 1280, height: 900 }, async (page) => {
  await signedInLibrary(page, USER_A);
  let details = await openDetails(page, 0);
  const note = `Release note ${Date.now()}`;
  await page.evaluate(() => {
    window.__menuEvents = [];
    document.addEventListener('scroll', (e) => window.__menuEvents.push(`scroll:${e.target?.nodeName}:${e.target?.className ?? ''}`), true);
    document.addEventListener('pointerdown', (e) => window.__menuEvents.push(`down:${(e.target?.textContent ?? '').slice(0, 16)}`), true);
  });
  await details.locator('textarea').fill(note);
  await details.getByRole('button', { name: 'Save note' }).click();
  await page.waitForTimeout(700);
  const liveText = await details.locator('[aria-live="polite"]').innerText().catch(() => '');
  const panelStillOpen = await details.count();
  if (SHOTS) await shot(page, '20-note-save-state');
  check(
    'private note saves and the panel stays open as the note is written',
    panelStillOpen === 1 && /note saved/i.test(liveText),
    `open=${panelStillOpen} live=${liveText}`,
  );
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2200);
  await clearDialogs(page);
  page.on('response', (r) => { if (r.url().includes('geegle_user_settings') && r.request().method() === 'GET') void r.text().then((b) => { if (r.url().includes('appearance')) console.log(`  appearance body => ${b.slice(0, 700)}`); }).catch(() => {}); });
  let loadedNote = '';
  for (let attempt = 0; attempt < 4 && loadedNote !== note; attempt += 1) {
    await clearDialogs(page);
    try {
      const again = await openDetails(page, 0);
      loadedNote = await again.locator('textarea').inputValue();
    } catch {
      await page.waitForTimeout(600);
    }
  }
  check('private note survives a reload', loadedNote.trim() === note.trim(), `value=${loadedNote.slice(0, 40)}`);
  await page.keyboard.press('Escape');

  // The settings writer is a read-modify-write with a timestamp check; a burst
  // of quick changes must end with the last choice stored, not a 406.
  await openLibrary(page);
  const settings = await openSettings(page);
  await settings.locator('[data-theme-preset="gray"]').click({ force: true });
  await page.waitForTimeout(500);
  await settings.locator('[data-theme-preset="black"]').click({ force: true });
  await page.waitForTimeout(1800);
  await closeSettings(page);
  await page.waitForTimeout(1200);
  const applied = await page.evaluate(() => document.documentElement.getAttribute('data-geegle-theme'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(6000);
  const persisted = await page.evaluate(() => document.documentElement.getAttribute('data-geegle-theme'));
  check('final appearance choice in a quick burst is stored', persisted === 'black' && applied === 'black', `applied=${applied} persisted=${persisted}`);
});

await group('collections', { width: 1280, height: 900 }, async (page) => {
  await signedInLibrary(page, USER_A);
  const name = `Release Picks ${Date.now().toString().slice(-4)}`;
  await page.getByRole('button', { name: /Collections/ }).first().click({ force: true });
  const panel = page.getByRole('dialog', { name: 'Collections' });
  await panel.waitFor({ timeout: 6000 });
  await panel.getByRole('textbox', { name: 'New collection name' }).fill(name);
  await panel.getByRole('button', { name: 'Add', exact: true }).click({ force: true });
  await page.waitForTimeout(1400);
  check('collection is created through the dialog', (await panel.innerText()).includes(name), '');
  await panel.getByRole('button', { name: 'Close collections' }).click({ force: true });
  await page.waitForTimeout(400);

  await page.waitForTimeout(500);
  const details = await openDetails(page, 0);
  const title = (await details.innerText()).split('\n').map((line) => line.trim()).find(Boolean) || '';
  await details.getByRole('combobox', { name: 'Add to a collection' }).selectOption({ label: name });
  await page.waitForTimeout(1500);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  await openLibrary(page);
  await clearDialogs(page);
  await page.getByRole('button', { name: /Collections/ }).first().click({ force: true });
  const panel2 = page.getByRole('dialog', { name: 'Collections' });
  await panel2.waitFor({ timeout: 6000 });
  const listText = await panel2.innerText();
  check('collection and its game survive a reload', listText.includes(name) && listText.includes(title), listText.slice(0, 140).replace(/\n/g, ' '));
  await shot(page, '21-collection');
  await page.keyboard.press('Escape');
});

await group('layouts', { width: 1280, height: 900 }, async (page) => {
  await signedInLibrary(page, USER_A);
  await page.getByRole('button', { name: /^Layout/ }).first().click({ force: true });
  const editor = page.getByRole('dialog', { name: 'Layout editor' });
  await editor.waitFor({ timeout: 6000 });
  const toggle = editor.getByRole('checkbox', { name: 'Show Starred games' });
  const initial = await toggle.isChecked();
  await toggle.click();
  await page.waitForTimeout(400);
  check('layout change hides a section', (await toggle.isChecked()) !== initial, '');
  const undo = editor.getByRole('button', { name: 'Undo layout change' });
  await undo.click();
  await page.waitForTimeout(400);
  check('undo restores the previous layout', (await toggle.isChecked()) === initial, '');
  const redo = editor.getByRole('button', { name: 'Redo layout change' });
  await redo.click();
  await page.waitForTimeout(400);
  check('redo reapplies the layout change', (await toggle.isChecked()) !== initial, '');
  await undo.click();
  await page.waitForTimeout(300);

  const name = `Release layout ${Date.now().toString().slice(-4)}`;
  await editor.getByRole('textbox', { name: 'New layout name' }).fill(name);
  await editor.getByRole('button', { name: 'Save as new' }).click();
  await page.waitForTimeout(1600);
  await shot(page, '22-layout-editor');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(7000);
  await openLibrary(page);
  await clearDialogs(page);
  await page.getByRole('button', { name: /^Layout/ }).first().click({ force: true });
  const reopened = page.getByRole('dialog', { name: 'Layout editor' });
  await reopened.waitFor({ timeout: 6000 });
  check('saved layout persists for the account', (await reopened.innerText()).includes(name), '');
  await page.keyboard.press('Escape');
});

await group('dock', { width: 1280, height: 900 }, async (page) => {
  await signedInLibrary(page, USER_A);
  const labels = [];
  for (const index of [0, 1]) {
    const details = await openDetails(page, index);
    labels.push((await details.getByRole('heading').first().innerText()).trim());
    await details.getByRole('button', { name: 'Add to the quick dock' }).click();
    await page.waitForTimeout(900);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }
  const dock = page.locator('[data-quick-dock]');
  await dock.waitFor({ timeout: 8000 });
  const dockText = await dock.innerText();
  check('games added from details appear in the quick-access dock', labels.every((label) => dockText.includes(label)), dockText.replace(/\n/g, ' '));
  await dock.getByRole('button', { name: 'Manage dock' }).click({ force: true });
  const editor = page.getByRole('dialog', { name: 'Edit dock' });
  await editor.waitFor({ timeout: 6000 });
  const first = labels[0];
  const down = editor.getByRole('button', { name: `Move ${first} down` });
  if (await down.count()) await down.first().click({ force: true });
  await page.waitForTimeout(1200);
  await editor.getByRole('button', { name: 'Close dock editor' }).click({ force: true });
  await page.waitForTimeout(400);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  await openLibrary(page);
  await clearDialogs(page);
  const order = await page.locator('[data-quick-dock]').innerText({ timeout: 8000 });
  check('dock order persists after a reload', order.indexOf(labels[1]) < order.indexOf(labels[0]), order.replace(/\n/g, ' '));
  await shot(page, '23-dock');
});

await group('daynight', { width: 1280, height: 900 }, async (page) => {
  const noon = new Date('2026-06-15T12:00:00-04:00');
  const night = new Date('2026-06-15T23:30:00-04:00');
  await page.clock.setFixedTime(noon);
  await signedInLibrary(page, USER_A);
  await openLibrary(page);
  await clearDialogs(page);
  const settings = await openSettings(page);
  await tap(settings.getByRole('tab', { name: 'Appearance', exact: true }));
  await page.waitForTimeout(400);
  const auto = settings.getByRole('checkbox', { name: 'Automatic day and night appearance' });
  if (!(await auto.isChecked())) await auto.check({ force: true });
  await settings.getByRole('combobox', { name: 'Daytime theme' }).selectOption('gray');
  await settings.getByRole('combobox', { name: 'Nighttime theme' }).selectOption('black');
  await page.waitForTimeout(1600);
  check('automatic day and night reports daytime at noon', /Now:\s*daytime/i.test(await settings.innerText()), '');
  await closeSettings(page);
  await page.waitForTimeout(900);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2000);
  const dayTheme = await page.evaluate(() => document.documentElement.getAttribute('data-geegle-theme'));
  await page.clock.setFixedTime(night);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2000);
  const nightTheme = await page.evaluate(() => document.documentElement.getAttribute('data-geegle-theme'));
  check('daytime clock selects the daytime theme', dayTheme === 'gray', String(dayTheme));
  check('night clock selects the nighttime theme', nightTheme === 'black', String(nightTheme));

  // Leave the account on the manual theme so later groups are predictable.
  const again = await openSettings(page);
  await tap(again.getByRole('tab', { name: 'Appearance', exact: true }));
  await page.waitForTimeout(300);
  await again.getByRole('checkbox', { name: 'Automatic day and night appearance' }).uncheck({ force: true });
  await page.waitForTimeout(1400);
  await closeSettings(page);
});

await group('sharing', { width: 1280, height: 900 }, async (page) => {
  await signedInLibrary(page, USER_A);
  const details = await openDetails(page, 0);
  await details.locator('[data-card-share]').click();
  const dialog = page.getByRole('dialog', { name: /^Share / });
  await dialog.waitFor({ timeout: 6000 });
  await dialog.getByRole('button', { name: 'Copy reference' }).click();
  await page.waitForTimeout(500);
  const copied = await page.evaluate(() => window.__copied ?? []);
  check('share copies the stable game reference', copied.some((value) => /^geegle-game:[^\s|]+(?:\|[^\n]+)?$/.test(value)), JSON.stringify(copied).slice(0, 120));
  await shot(page, '24-share');
  await page.keyboard.press('Escape');
});

await group('queue-drag', { width: 1280, height: 900 }, async (page) => {
  await signedInLibrary(page, USER_A);
  const added = [];
  for (const index of [0, 1]) {
    const details = await openDetails(page, index);
    added.push((await details.getByRole('heading').first().innerText()).trim());
    const add = details.getByRole('button', { name: 'Add to queue' });
    if (await add.count()) await add.click();
    await page.waitForTimeout(900);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }
  await page.getByRole('button', { name: /^Queue/ }).first().click({ force: true });
  const dialog = page.getByRole('dialog', { name: 'Game queue' });
  await dialog.waitFor({ timeout: 6000 });
  const items = dialog.locator('ol[aria-label="Queued games, in order"] > li');
  const count = await items.count();
  check('two games are queued', count >= 2, `found ${count}`);
  const before = (await items.first().innerText()).trim();
  const titles = await items.evaluateAll((nodes) => nodes.map((node) => node.textContent?.trim() ?? ''));
  // Real pointer drag: first queued game onto the second one.
  await items.nth(0).dragTo(items.nth(1));
  await page.waitForTimeout(1400);
  const after = (await items.first().innerText()).trim();
  check('dragging a queued game reorders the visible queue', after !== before, `${before.slice(0, 24)} → ${after.slice(0, 24)}`);
  await shot(page, '25-queue-drag');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  await openLibrary(page);
  await clearDialogs(page);
  await page.getByRole('button', { name: /^Queue/ }).first().click({ force: true });
  const reopened = page.getByRole('dialog', { name: 'Game queue' });
  await reopened.waitFor({ timeout: 6000 });
  const persisted = (await reopened.locator('ol[aria-label="Queued games, in order"] > li').first().innerText()).trim();
  check('queue order persists after a reload', persisted === after, `${persisted.slice(0, 24)} vs ${after.slice(0, 24)}`);
  await page.keyboard.press('Escape');
});


await browser.close();
console.log(`\n${results.filter((row) => row.ok).length}/${results.length} checks passed, ${failures} failed.`);
if (failures) process.exitCode = 1;
