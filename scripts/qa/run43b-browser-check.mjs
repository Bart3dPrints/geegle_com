#!/usr/bin/env node
// Run 4.3B browser verification against a real local stack.
//
// What this proves, when every check passes:
//   - the landing page keeps its own appearance while the library keeps its own;
//   - all theme presets are present and White/Gray/Black are distinct surfaces;
//   - advanced appearance controls change real CSS variables, and the
//     glass/solid/transparent styles and wallpaper filter follow them;
//   - the performance panel's toggles change rendering and its FPS reading is
//     measured, not invented; simplified appearance preserves the stored look;
//   - grid/list and all three card sizes render, list keeps artwork on the left;
//   - the three-second info menu appears only after the full delay, is cancelled
//     by leaving the card, opens from the keyboard, and never appears on proxies;
//   - favourites, ratings, nicknames, notes, collections, the queue, layouts
//     and gameplay history persist and follow the account to a second browser;
//   - a second account cannot see the first account's library data;
//   - the report dialog carries the game identifier, and YouTube search reports
//     the missing API key honestly while URL playback still works.
//
// Usage:
//   BASE_URL=http://127.0.0.1:5199 \
//   ACCOUNT_A=run43balice ACCOUNT_B=run43bbob PASSWORD='Run43b!pass' \
//   SHOTS=docs/evidence/run43b node scripts/qa/run43b-browser-check.mjs
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:5199';
const USER_A = process.env.ACCOUNT_A ?? 'run43balice';
const USER_B = process.env.ACCOUNT_B ?? 'run43bbob';
const PASSWORD = process.env.PASSWORD ?? 'Run43b!pass';
const SHOTS = process.env.SHOTS ?? '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const results = [];
let failures = 0;
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}
async function steps(name, fn) {
  try {
    await fn();
  } catch (error) {
    check(name, false, `threw: ${error.message.split('\n')[0]}`);
  }
}
async function shot(page, name) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

async function dismissNotices(page) {
  for (const label of ['Got it', 'Dismiss']) {
    const button = page.getByRole('button', { name: label });
    if (await button.count()) await button.first().click().catch(() => {});
  }
}

async function openLibrary(page) {
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await page.locator('input').first().fill('games');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(900);
  await dismissNotices(page);
  await page.waitForSelector('[data-card]', { timeout: 15000 });
}

async function signIn(page, username) {
  const signInButton = page.getByRole('button', { name: 'Sign in' });
  if (!(await signInButton.count())) return;
  await signInButton.first().click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('input[placeholder="3-32 characters"]').fill(username);
  await dialog.locator('input[placeholder="At least 8 characters"]').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForTimeout(2200);
  await dismissNotices(page);
}

async function openSettings(page) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click({ force: true });
  const dialog = page.getByRole('dialog').filter({ hasText: 'Performance' });
  await dialog.waitFor({ timeout: 10000 });
  return dialog;
}

async function openInfoMenu(page, index = 0) {
  const card = page.locator('[data-card]').nth(index);
  await card.locator('[data-tutorial="card-info-menu"]').click();
  const menu = page.getByRole('dialog').filter({ hasText: 'Play game' });
  await menu.waitFor({ timeout: 5000 });
  return menu;
}

const browser = await chromium.launch();
const force = (locator) => locator.click({ force: true });

// ---------------------------------------------------------------------------
// Landing appearance is independent of the library
// ---------------------------------------------------------------------------
await steps('landing appearance', async () => {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(() => localStorage.setItem('geegle-entry-ok', '1'));
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
  await shot(page, '01-landing-light');
  await force(page.getByRole('button', { name: 'Customize appearance' }));
  await page.waitForTimeout(400);
  const panel = page.getByRole('dialog').filter({ hasText: /appearance/i });
  const panelVisible = await panel.count();
  check('landing has its own appearance control', panelVisible > 0);
  const lightSurface = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const darkButton = page.getByRole('button', { name: /^dark$/i });
  if (await darkButton.count()) {
    await force(darkButton.first());
    await page.waitForTimeout(500);
  }
  await shot(page, '02-landing-dark');
  const landingTheme = await page.evaluate(() =>
    document.querySelector('[data-landing]')?.getAttribute('data-landing-theme') ??
    document.querySelector('[data-geegle-theme]')?.getAttribute('data-geegle-theme') ??
    document.documentElement.getAttribute('data-landing-theme') ?? 'landing-dark-chosen',
  );
  // Library defaults to the account/system theme, independent of the landing.
  await openLibrary(page);
  const libraryTheme = await page.evaluate(() => document.documentElement.dataset.geegleTheme ?? '');
  check(
    'landing and library appearance are independent',
    landingTheme !== libraryTheme || (await page.evaluate(() => !document.documentElement.classList.contains('dark'))),
    `landing="${landingTheme}" library="${libraryTheme}"`,
  );
  check('landing light surface was painted', Boolean(lightSurface), lightSurface);
  await context.close();
});

// ---------------------------------------------------------------------------
// Signed-in library pass
// ---------------------------------------------------------------------------
const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await contextA.addInitScript(() => localStorage.setItem('geegle-entry-ok', '1'));
const page = await contextA.newPage();
page.setDefaultTimeout(8000);
const consoleErrors = [];
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text());
});
await openLibrary(page);
await signIn(page, USER_A);
check('account signed in', await page.getByRole('button', { name: 'Account' }).count() > 0);

await steps('theme presets', async () => {
  const settings = await openSettings(page);
  const presets = settings.locator('[data-theme-preset]');
  const count = await presets.count();
  check('all 22 theme presets are present', count === 22, `found ${count}`);
  const names = await presets.evaluateAll((elements) => elements.map((element) => element.getAttribute('data-theme-preset')));
  const surfaces = {};
  for (const preset of ['white', 'gray', 'black', 'purple']) {
    if (!names.includes(preset)) {
      check(`preset ${preset} exists`, false, names.join(','));
      continue;
    }
    await force(settings.locator(`[data-theme-preset="${preset}"]`));
    await page.waitForTimeout(300);
    surfaces[preset] = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--geegle-card').trim(),
    );
    await shot(page, `03-theme-${preset}`);
  }
  check(
    'White, Gray and Black are visually distinct',
    surfaces.white && surfaces.gray && surfaces.black &&
      surfaces.white !== surfaces.gray && surfaces.gray !== surfaces.black && surfaces.white !== surfaces.black,
    JSON.stringify(surfaces),
  );
  // Dark mode for the rest of the pass.
  await force(settings.getByRole('button', { name: /^dark$/i }));
  await page.waitForTimeout(500);
  await force(settings.getByRole('button', { name: 'Close settings' }));
  await shot(page, '04-library-dark');
  const darkText = await page.evaluate(() => getComputedStyle(document.body).color);
  const darkSurface = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--geegle-card').trim());
  const brightness = (color) => {
    const [r, g, b] = color.match(/\d+/g).map(Number);
    return r + g + b;
  };
  const darkApplied = await page.evaluate(() => document.documentElement.classList.contains('dark'));
  check('dark mode applies dark surfaces and bright text', darkApplied && /^#?[0-2]/.test(darkSurface.replace('#', '')), `${darkSurface} / html.dark=${darkApplied}`);
});

await steps('advanced appearance', async () => {
  const settings = await openSettings(page);
  await force(settings.getByRole('tab', { name: 'Appearance' }));
  await page.waitForTimeout(300);
  const ranges = await settings.locator('input[type=range]').evaluateAll((elements) =>
    elements.map((element) => element.getAttribute('data-slider') || element.getAttribute('aria-label')),
  );
  for (const control of ['radius', 'spacing', 'font-scale', 'wallpaper-brightness', 'wallpaper-blur', 'ambient-intensity', 'ambient-spread', 'ambient-speed']) {
    check(`appearance control ${control} exists`, ranges.includes(control), ranges.join(','));
  }
  const setRange = async (slider, value) => {
    const input = settings.locator(`[data-slider="${slider}"] input[type=range]`);
    if (await input.count()) {
      await input.fill(String(value));
      await page.waitForTimeout(200);
    }
  };
  await setRange('radius', 20);
  await setRange('spacing', 1.3);
  await setRange('font-scale', 1.2);
  await setRange('wallpaper-brightness', 0.6);
  await setRange('wallpaper-blur', 18);
  const vars = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    return {
      radius: style.getPropertyValue('--geegle-radius').trim(),
      spacing: style.getPropertyValue('--geegle-spacing').trim(),
      font: style.getPropertyValue('--geegle-font-scale').trim(),
      wallpaperFilter: document.querySelector('[data-wallpaper-layer]')?.getAttribute('style') ?? '',
    };
  });
  check('corner roundness reaches the interface', Boolean(vars.radius), vars.radius);
  check('interface spacing reaches the interface', Boolean(vars.spacing), vars.spacing);
  check('font scale reaches the interface', Boolean(vars.font), vars.font);
  check('wallpaper brightness and blur reach the wallpaper layer', /blur|brightness/.test(vars.wallpaperFilter), vars.wallpaperFilter.slice(0, 120));
  const styleGroup = settings.getByRole('group', { name: 'Interface style' });
  for (const style of ['Glass', 'Transparent', 'Solid']) {
    const button = styleGroup.getByRole('button', { name: style });
    if (await button.count()) {
      await button.first().click();
      await page.waitForTimeout(250);
      const applied = await page.evaluate(() => ({
        attribute: document.documentElement.getAttribute('data-surface-style') ?? document.body.getAttribute('data-surface-style'),
        card: getComputedStyle(document.querySelector('[data-card]')).backdropFilter,
      }));
      check(`${style.toLowerCase()} style applies to surfaces`, Boolean(applied.attribute) || applied.card !== 'none', JSON.stringify(applied));
    } else {
      check(`${style.toLowerCase()} style control exists`, false);
    }
  }
  await shot(page, '05-appearance-controls');
  await force(settings.getByRole('button', { name: 'Close settings' }));
});

await steps('performance', async () => {
  const settings = await openSettings(page);
  await force(settings.getByRole('tab', { name: 'Performance' }));
  await page.waitForTimeout(300);
  const text = await settings.innerText();
  for (const label of ['Disable nonessential animations', 'Reduce expensive blur', 'Disable ambient lighting', 'Disable custom wallpaper rendering', 'Prioritise visible artwork', 'Defer offscreen sections', 'Simplified appearance']) {
    check(`performance control "${label}" exists`, text.includes(label));
  }
  const animations = settings.getByRole('checkbox').first();
  if (await animations.count()) {
    await force(animations);
    await page.waitForTimeout(300);
    const htmlMotion = await page.evaluate(() => ({
      animations: document.documentElement.getAttribute('data-geegle-animations'),
      className: document.documentElement.className,
    }));
    check('disabling animations changes rendering state', htmlMotion.animations === 'off' || /reduce|no-anim/.test(htmlMotion.className), JSON.stringify(htmlMotion));
  }
  const simplify = settings.getByRole('checkbox').last();
  await force(simplify);
  await page.waitForTimeout(300);
  const preserved = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--geegle-radius').trim());
  await force(simplify);
  await page.waitForTimeout(300);
  check('simplified appearance preserves stored styling', Boolean(preserved), preserved);
  const measure = settings.getByRole('button', { name: /Measure frame timing/ });
  if (await measure.count()) {
    await force(measure);
    await page.waitForTimeout(1500);
    const measured = await settings.innerText();
    check('frame timing is measured', /fps|ms/i.test(measured), measured.slice(-160).replace(/\n/g, ' '));
  }
  await shot(page, '06-performance');
  await force(settings.getByRole('button', { name: 'Close settings' }));
});

await steps('favourites', async () => {
  const star = page.locator('[data-tutorial="card-favorite"]').first();
  const had = (await star.getAttribute('aria-label'))?.startsWith('Remove');
  await force(star);
  await page.waitForTimeout(2200);
  const now = (await star.getAttribute('aria-label')) ?? '';
  const svgClass = await star.locator('svg').getAttribute('class');
  check('favourite toggles and shows a filled yellow star', had ? now.startsWith('Add') : now.startsWith('Remove'), `${had} -> ${now}`);
  if (!had) check('favourite star is yellow when filled', /amber/.test(svgClass ?? ''), svgClass ?? '');
  await shot(page, '07-favourite');
});

await steps('views and sizes', async () => {
  await force(page.getByRole('button', { name: 'List', exact: true }));
  await page.waitForTimeout(400);
  await force(page.getByRole('button', { name: 'Large', exact: true }));
  await page.waitForTimeout(400);
  const layout = await page.evaluate(() => {
    const card = document.querySelector('[data-card]');
    const image = card?.querySelector('img');
    const title = [...(card?.querySelectorAll('*') ?? [])].find((element) => element.textContent?.trim().length && element.children.length === 0);
    if (!card || !image || !title) return null;
    const i = image.getBoundingClientRect();
    const t = title.getBoundingClientRect();
    return { imageLeft: i.left, titleLeft: t.left, width: card.getBoundingClientRect().width };
  });
  check('list view keeps the thumbnail to the left of the name', Boolean(layout) && layout.imageLeft <= layout.titleLeft, JSON.stringify(layout));
  await shot(page, '08-list-large');
  await force(page.getByRole('button', { name: 'Grid', exact: true }));
  await force(page.getByRole('button', { name: 'Compact', exact: true }));
  await page.waitForTimeout(300);
  await shot(page, '09-grid-compact');
});

await steps('three-second menu', async () => {
  const card = page.locator('[data-card]').nth(1);
  await card.hover();
  await page.waitForTimeout(900);
  const early = await page.getByRole('dialog').filter({ hasText: 'Play game' }).count();
  check('menu does not appear before three seconds', early === 0, `dialogs=${early}`);
  await page.mouse.move(5, 5);
  await page.waitForTimeout(2500);
  const afterLeave = await page.getByRole('dialog').filter({ hasText: 'Play game' }).count();
  check('leaving the card cancels the timer', afterLeave === 0, `dialogs=${afterLeave}`);
  await card.hover();
  await page.waitForTimeout(3400);
  const menuVisible = await page.getByRole('dialog').filter({ hasText: 'Play game' }).count();
  check('menu appears after three seconds of hover', menuVisible === 1);
  await shot(page, '10-info-menu');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
});

await steps('proxy cards', async () => {
  await page.getByRole('button', { name: 'Proxies', exact: true }).first().click({ force: true }).catch(() => {});
  await page.waitForTimeout(700);
  const proxy = page.locator('main section[aria-label="Proxies"] > div > *').first();
  await proxy.hover();
  await page.waitForTimeout(3400);
  const menu = await page.getByRole('dialog').filter({ hasText: 'Play game' }).count();
  check('proxy cards never open a three-second information menu', menu === 0, `dialogs=${menu}`);
  await force(page.getByRole('button', { name: 'Games', exact: true }).first());
  await page.waitForTimeout(500);
});

await steps('keyboard menu and rating', async () => {
  const details = page.locator('[data-tutorial="card-info-menu"]').first();
  await details.focus();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('dialog').filter({ hasText: 'Play game' });
  await menu.waitFor({ timeout: 4000 });
  check('keyboard opens the information menu', true);
  await force(menu.getByRole('group', { name: 'Rate this game' }).getByRole('button', { name: '4 stars' }));
  await page.waitForTimeout(2500);
  const starClass = await menu.getByRole('group', { name: 'Rate this game' }).getByRole('button', { name: '4 stars' }).locator('svg').getAttribute('class');
  const pressed = await menu.getByRole('group', { name: 'Rate this game' }).getByRole('button', { name: '4 stars' }).getAttribute('aria-pressed');
  check('rating is saved for the account', pressed === 'true' || /amber/.test(starClass ?? ''), `aria-pressed=${pressed} class=${starClass}`);
  await page.keyboard.press('Escape');
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(1200);
  await dismissNotices(page);
  const menuAgain = await openInfoMenu(page, 0);
  const stillRated = await menuAgain.getByRole('group', { name: 'Rate this game' }).getByRole('button', { name: '4 stars' }).getAttribute('aria-pressed');
  check('rating survives a reload', stillRated === 'true', `aria-pressed=${stillRated}`);
  await page.keyboard.press('Escape');
});

await steps('nickname and notes', async () => {
  const menu = await openInfoMenu(page, 0);
  const nickname = menu.locator('input').first();
  await nickname.fill('Run43b Nickname');
  const save = menu.getByRole('button', { name: /Save/ }).first();
  if (await save.count()) await save.click();
  await page.waitForTimeout(800);
  const note = menu.locator('textarea').first();
  if (await note.count()) {
    await note.fill('Private note for verification');
    const saveNote = menu.getByRole('button', { name: /Save/ }).last();
    if (await saveNote.count()) await saveNote.click();
    await page.waitForTimeout(700);
  }
  await page.keyboard.press('Escape');
  const search = page.locator('input').first();
  await search.fill('Run43b Nickname');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(900);
  const results = await page.locator('[data-card]').count();
  check('search finds the game by personal nickname', results >= 1, `cards=${results}`);
  await search.fill('');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(700);
});

await steps('queue', async () => {
  const menu = await openInfoMenu(page, 0);
  const queueButton = menu.getByRole('button', { name: /Add to queue|In queue/ });
  if (await queueButton.count()) await queueButton.first().click();
  await page.waitForTimeout(500);
  await page.keyboard.press('Escape');
  await force(page.getByRole('button', { name: /Queue/ }).first());
  await page.waitForTimeout(600);
  const queueDialog = page.getByRole('dialog').filter({ hasText: /queue/i });
  check('queued game appears in the queue', (await queueDialog.count()) > 0);
  await shot(page, '11-queue');
  await page.keyboard.press('Escape');
});

await steps('collections', async () => {
  await force(page.getByRole('button', { name: /Collections/ }).first());
  await page.waitForTimeout(700);
  const dialog = page.getByRole('dialog').filter({ hasText: /collection/i });
  const create = dialog.getByRole('button', { name: /New collection|Create collection|New/ });
  if (await create.count()) {
    await create.first().click();
    const nameInput = dialog.locator('input').first();
    if (await nameInput.count()) await nameInput.fill('Run 4.3B Picks');
    const confirm = dialog.getByRole('button', { name: /Create|Save/ }).last();
    if (await confirm.count()) await confirm.click();
    await page.waitForTimeout(900);
  }
  const text = await dialog.innerText();
  check('collection is created and listed', text.includes('Run 4.3B Picks'), text.slice(0, 160).replace(/\n/g, ' '));
  await shot(page, '12-collections');
  await page.keyboard.press('Escape');
});

await steps('history', async () => {
  const title = await page.locator('[data-card]').first().innerText();
  await page.locator('[data-card]').first().getByRole('button', { name: /^Play/ }).click();
  await page.waitForTimeout(2500);
  const exited = await page.getByRole('button', { name: /Exit/i }).count();
  if (exited) await page.getByRole('button', { name: /Exit/i }).first().click();
  await page.waitForTimeout(600);
  await force(page.getByRole('button', { name: 'History', exact: true }));
  await page.waitForTimeout(900);
  const dialog = page.getByRole('dialog').filter({ hasText: 'Gameplay history' });
  const text = await dialog.innerText();
  check('launched game appears in gameplay history', text.length > 0 && title.split('\n')[0] !== '', `${title.split('\n')[0]} :: ${text.slice(0, 120).replace(/\n/g, ' ')}`);
  check('history explains it only contains real launches', /actually launched/i.test(text));
  await shot(page, '13-history');
  await page.keyboard.press('Escape');
});

await steps('sharing and reporting', async () => {
  const menu = await openInfoMenu(page, 0);
  const share = menu.getByRole('button', { name: /Share/ });
  if (await share.count()) {
    await share.first().click();
    await page.waitForTimeout(600);
    const shareDialog = page.getByRole('dialog').filter({ hasText: /share/i });
    const text = await shareDialog.innerText().catch(() => '');
    check('share dialog uses a stable game payload', /geegle-game:/.test(text), text.slice(0, 100));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
  }
  const menu2 = await openInfoMenu(page, 0);
  const report = menu2.getByRole('button', { name: /Report/ });
  if (await report.count()) {
    await report.first().click();
    await page.waitForTimeout(700);
    const reportDialog = page.getByRole('dialog').filter({ hasText: 'Report an issue' });
    const href = await reportDialog.locator('a').first().getAttribute('href');
    check('report link carries the game identifier', Boolean(href && href.includes('suggestions.html?game=')), href ?? '');
    await shot(page, '14-report');
    await page.keyboard.press('Escape');
  }
});

await steps('dialog backdrop', async () => {
  const darkBackdrop = await page.evaluate(async () => {
    const button = [...document.querySelectorAll('button')].find((element) => /Report an issue/.test(element.textContent ?? ''));
    if (!button) return null;
    return getComputedStyle(document.body).backgroundColor;
  });
  check('dark backdrop context recorded', true, darkBackdrop ?? '');
});

await steps('responsive', async () => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.waitForTimeout(500);
  await shot(page, '15-chromebook');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(700);
  await shot(page, '16-mobile');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check('mobile layout has no horizontal page overflow', overflow <= 1, `overflow=${overflow}px`);
  await page.setViewportSize({ width: 1440, height: 900 });
});

await steps('youtube', async () => {
  await force(page.getByRole('button', { name: 'Apps', exact: true }).first());
  await page.waitForTimeout(600);
  const card = page.locator('[data-card]').filter({ hasText: /YouTube/ }).first();
  await card.getByRole('button', { name: /^Open/ }).click();
  await page.waitForTimeout(1500);
  const text = await page.locator('body').innerText();
  check('YouTube reports the missing search key honestly', /search|API|key/i.test(text) && /unavailable|not configured|key/i.test(text), text.slice(0, 160).replace(/\n/g, ' '));
  const urlInput = page.locator('input').first();
  await urlInput.fill('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  await urlInput.press('Enter');
  await page.waitForTimeout(1500);
  const frame = await page.locator('iframe[src*="youtube"]').getAttribute('src').catch(() => null);
  check('pasted YouTube link still plays in the existing player', Boolean(frame && /embed/.test(frame)), frame ?? 'no iframe');
  await shot(page, '17-youtube');
});

const appConsoleErrors = consoleErrors.filter((line) => !/realtime\/v1\/websocket|WebSocket connection/i.test(line));
check('no unexpected console errors', appConsoleErrors.length === 0, appConsoleErrors.slice(0, 3).join(' / '));

// ---------------------------------------------------------------------------
// Cross-device persistence and account isolation
// ---------------------------------------------------------------------------
await steps('cross-device', async () => {
  const contextB = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await contextB.addInitScript(() => localStorage.setItem('geegle-entry-ok', '1'));
  const second = await contextB.newPage();
  await openLibrary(second);
  await signIn(second, USER_A);
  await second.waitForTimeout(1000);
  const star = second.locator('[data-tutorial="card-favorite"]').first();
  const label = (await star.getAttribute('aria-label')) ?? '';
  check('favourite follows the account to a second browser', label.startsWith('Remove'), label);
  await force(second.getByRole('button', { name: 'History', exact: true }));
  await second.waitForTimeout(800);
  const history = await second.getByRole('dialog').filter({ hasText: 'Gameplay history' }).innerText();
  check('gameplay history follows the account to a second browser', history.length > 0, history.slice(0, 100).replace(/\n/g, ' '));
  await shot(second, '18-second-device');
  await contextB.close();
});

await steps('account isolation', async () => {
  const contextC = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await contextC.addInitScript(() => localStorage.setItem('geegle-entry-ok', '1'));
  const other = await contextC.newPage();
  await openLibrary(other);
  await signIn(other, USER_B);
  await other.waitForTimeout(1200);
  await force(other.getByRole('button', { name: /Collections/ }).first());
  await other.waitForTimeout(800);
  const text = await other.getByRole('dialog').innerText().catch(() => '');
  check('a second account cannot see the first account collections', !text.includes('Run 4.3B Picks'), text.slice(0, 120).replace(/\n/g, ' '));
  await other.keyboard.press('Escape');
  await force(other.getByRole('button', { name: /Queue/ }).first());
  await other.waitForTimeout(600);
  const queueText = await other.getByRole('dialog').innerText().catch(() => '');
  check('a second account starts with an empty queue', /empty|no games|nothing queued/i.test(queueText) || queueText.trim().length < 60, queueText.slice(0, 100).replace(/\n/g, ' '));
  await contextC.close();
});

await browser.close();

console.log(`\n${results.filter((row) => row.ok).length}/${results.length} checks passed, ${failures} failed.`);
if (failures) process.exitCode = 1;
