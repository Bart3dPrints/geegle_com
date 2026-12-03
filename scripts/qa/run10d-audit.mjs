// Run 10D browser audit: the interactive background in the running app, its
// controls and persistence, the startup wordmark switch, the information menu,
// dock uniqueness, BTD5 ranking, search persistence and the pause/resume cycle
// around a real game.
//
// Run against a production preview:
//   BASE=http://127.0.0.1:41730/ node scripts/qa/run10d-audit.mjs
//
// Every check reads observable DOM state. Screenshots are evidence for the
// visual review, not the assertion itself.

import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const base = process.env.BASE ?? 'http://127.0.0.1:41730/';
const outDir = resolve('docs/evidence/run10');
const shotDir = resolve(outDir, 'shots');
await mkdir(shotDir, { recursive: true });

const browser = await chromium.launch();
const report = { base, startedAt: new Date().toISOString(), checks: {}, screenshots: [] };
const failures = [];
const consoleErrors = [];

async function check(name, run) {
  try {
    report.checks[name] = (await run()) ?? true;
  } catch (error) {
    failures.push(`${name}: ${error.message}`);
    report.checks[name] = { error: error.message };
  }
}

async function open({
  width = 1440,
  height = 900,
  reducedMotion = 'no-preference',
  appearance = null,
  startup = false,
  weak = false,
} = {}) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion });
  if (weak) {
    // Emulate the class of device the still-frame fallback exists for. This is
    // hardware-capability emulation, not a physical low-end device claim.
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'hardwareConcurrency', { configurable: true, get: () => 1 });
      Object.defineProperty(navigator, 'deviceMemory', { configurable: true, get: () => 1 });
    });
  }
  await context.addInitScript(
    ({ appearance, startup }) => {
      // The init script also runs on about:blank, where storage is denied.
      try {
        localStorage.setItem('geegle-library-notice-dismissed', 'true');
        localStorage.setItem('geegle-startup-animation', String(startup));
        // Suppress the once-per-release modal so it cannot cover a control
        // under test. Its own behaviour is covered by the Run 9 suite.
        localStorage.setItem('geegle-release-ack:guest', JSON.stringify('1.5.0'));
        if (appearance) localStorage.setItem('geegle-appearance', JSON.stringify(appearance));
      } catch {
        /* the real document runs this again with an origin */
      }
    },
    { appearance, startup },
  );
  const page = await context.newPage();
  page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${String(error).slice(0, 200)}`));
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(`console: ${message.text().slice(0, 200)}`);
  });
  return { context, page };
}

async function dismiss(page) {
  // The development and release notices mount after the library's first
  // paint, so one pass immediately after entry can miss them.
  for (let pass = 0; pass < 3; pass += 1) {
    for (const label of ['Got it', 'Not now', 'Continue as guest']) {
      const button = page.getByRole('button', { name: label });
      if (await button.count()) await button.first().click({ timeout: 1500 }).catch(() => undefined);
    }
    for (const label of ['Dismiss announcement', 'Dismiss release notes']) {
      const button = page.locator(`button[aria-label="${label}"]`);
      if (await button.count()) await button.first().click({ timeout: 1500 }).catch(() => undefined);
    }
    await page.waitForTimeout(220);
  }
}

async function enter(page) {
  await page.goto(base, { waitUntil: 'load', timeout: 60000 });
  // A reload inside the same tab restores the library directly, so the landing
  // search is only used when it is actually there.
  if ((await page.locator('[data-primary-dock]').count()) === 0) {
    await page.locator('.gl-field input').first().fill('games');
    await page.keyboard.press('Enter');
  }
  await page.waitForSelector('[data-primary-dock]', { timeout: 60000 });
  await dismiss(page);
  await page.waitForTimeout(450);
}

async function openAppearance(page) {
  await page.locator('[data-tutorial="settings-open"]').click();
  await page.waitForSelector('[data-tutorial="settings-tab-appearance"]', { timeout: 5000 });
  await page.locator('[data-tutorial="settings-tab-appearance"]').click();
  await page.waitForSelector('[data-interactive-settings]', { timeout: 5000 });
}

const hostSelector = '[data-interactive-background]:not([data-interactive-preview])';
const previewSelector = '[data-interactive-background][data-interactive-preview]';

async function searchFor(page, text) {
  const search = page.locator('[data-tutorial="library-search"] input');
  await search.click();
  await search.fill('');
  await search.pressSequentially(text, { delay: 25 });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(600);
  return search;
}

async function signature(page, selector = hostSelector) {
  return page.evaluate((selector) => {
    const host = document.querySelector(selector);
    const canvas = host?.querySelector('canvas');
    if (!host || !canvas) return null;
    const context = canvas.getContext('2d');
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let hash = 2166136261;
    let ink = 0;
    // Colour, not just alpha: the accent control changes hue without changing
    // coverage, so an alpha-only digest would call that control inert.
    for (let index = 0; index < data.length; index += 16) {
      const alpha = data[index + 3];
      if (alpha) ink += 1;
      hash = Math.imul(hash ^ data[index], 16777619) >>> 0;
      hash = Math.imul(hash ^ data[index + 1], 16777619) >>> 0;
      hash = Math.imul(hash ^ data[index + 2], 16777619) >>> 0;
      hash = Math.imul(hash ^ alpha, 16777619) >>> 0;
    }
    return {
      hash,
      ink,
      width: canvas.width,
      height: canvas.height,
      preset: host.getAttribute('data-interactive-background'),
      paused: host.getAttribute('data-interactive-paused'),
      still: host.getAttribute('data-interactive-still'),
    };
  }, selector);
}

async function setRange(page, testId, value) {
  await page.locator(`[data-slider="${testId}"] input`).evaluate((element, next) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(element, String(next));
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
  await page.waitForTimeout(220);
}

await check('interactive background controls, persistence and guest reload', async () => {
  const { context, page } = await open({ appearance: null });
  await enter(page);
  const before = await page.locator(hostSelector).count();
  assert.equal(before, 0, 'default is off');

  await openAppearance(page);
  const toggle = page.getByLabel('Enable interactive background');
  assert.equal(await toggle.isChecked(), false);
  await toggle.check();
  await page.waitForSelector(hostSelector, { timeout: 5000 });
  await page.waitForSelector('[data-interactive-background][data-interactive-preview]', { timeout: 5000 });

  // Static is deterministic, so every visual control can be compared directly.
  await page.getByRole('button', { name: 'Static', exact: true }).click();
  await page.waitForTimeout(250);
  // The Settings preview is the same component with the draft applied, so the
  // control comparison happens there; the library layer is checked after the
  // draft is committed on close.
  const reset = await signature(page, previewSelector);
  assert.equal(reset.preset, 'static');

  await setRange(page, 'interactive-density', 0.2);
  const sparse = await signature(page, previewSelector);
  assert.notEqual(sparse.hash, reset.hash, 'density changes the pattern');
  await setRange(page, 'interactive-intensity', 0.3);
  const faint = await signature(page, previewSelector);
  assert.notEqual(faint.hash, sparse.hash, 'intensity changes the pattern');
  await page.locator('input[aria-label="Background accent colour"]').fill('#38bdf8');
  await page.waitForTimeout(250);
  const blue = await signature(page, previewSelector);
  assert.notEqual(blue.hash, faint.hash, 'accent changes the pattern');
  await setRange(page, 'interactive-opacity', 0.4);
  const opacity = await page.locator(hostSelector).evaluate((host) => getComputedStyle(host).opacity);
  assert.equal(opacity, '0.4');
  await page.locator('input[aria-label="Background base colour"]').fill('#101820');
  await page.waitForTimeout(250);
  const baseColor = await page.locator(hostSelector).evaluate((host) => getComputedStyle(host).backgroundColor);
  assert.equal(baseColor, 'rgb(16, 24, 32)');

  await page.locator('[data-interactive-settings]').getByRole('button', { name: 'Reset', exact: true }).click();
  await page.waitForTimeout(250);
  const resetAgain = await page.locator('[data-slider="interactive-density"] input').inputValue();
  assert.equal(resetAgain, '0.6', 'reset restores defaults');
  assert.equal(await page.getByLabel('Enable interactive background').isChecked(), true, 'reset keeps it on');

  // Static draws a single still frame; two samples must be identical. Reset
  // also restores the default preset, so select Static again first.
  await page.getByRole('button', { name: 'Static', exact: true }).click();
  await page.waitForTimeout(250);
  const stillA = await signature(page, previewSelector);
  await page.waitForTimeout(500);
  const stillB = await signature(page, previewSelector);
  assert.equal(stillA.hash, stillB.hash, 'static never animates');
  assert.equal(stillA.still, 'true');

  // An animated preset advances, and the speed control becomes enabled.
  await page.getByRole('button', { name: 'Particle Network', exact: true }).click();
  await page.waitForTimeout(250);
  assert.equal(await page.locator('[data-slider="interactive-speed"] input').isDisabled(), false);
  const moveA = await signature(page, previewSelector);
  await page.waitForTimeout(500);
  const moveB = await signature(page, previewSelector);
  assert.notEqual(moveA.hash, moveB.hash, 'animated preset advances');
  assert.equal(moveA.ink > 0 && moveB.ink > 0, true);

  await page.screenshot({ path: resolve(shotDir, 'settings-appearance.png'), fullPage: false });
  report.screenshots.push('shots/settings-appearance.png');

  // Disable stops and unmounts the layer entirely.
  await toggle.uncheck();
  await page.waitForTimeout(250);
  assert.equal(await page.locator(hostSelector).count(), 0, 'disable removes the canvas');

  await toggle.check();
  await page.waitForTimeout(1200);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('geegle-appearance') ?? 'null'));
  assert.equal(stored?.interactive?.enabled, true);
  assert.equal(stored?.interactive?.preset, 'particles');

  await page.locator('button[aria-label="Close settings"]').click();
  await page.waitForTimeout(300);
  await page.reload({ waitUntil: 'load' });
  await enter(page);
  const reloaded = await page.locator(hostSelector).getAttribute('data-interactive-background');
  assert.equal(reloaded, 'particles', 'guest choice survives reload');
  const persisted = await signature(page);
  assert.equal(persisted.ink > 0, true, 'persisted background actually draws');
  await context.close();
  return { before, presetAfterReload: reloaded, stored: stored.interactive };
});

await check('six presets draw in the app and are captured', async () => {
  const presets = [
    ['particles', '#7dd3fc'],
    ['aurora', '#818cf8'],
    ['contour', '#a3b8a0'],
    ['grid', '#93c5fd'],
    ['starfield', '#cbd5e1'],
    ['static', '#94a3b8'],
  ];
  const drawn = {};
  for (const [preset, accent] of presets) {
    const { context, page } = await open({
      appearance: {
        mode: 'dark',
        theme: 'black',
        interactive: { enabled: true, preset, accent, opacity: 0.85, density: 0.6, intensity: 0.8 },
      },
    });
    await enter(page);
    await page.waitForSelector(hostSelector, { timeout: 5000 });
    await page.waitForTimeout(700);
    const sample = await signature(page);
    assert.ok(sample, `${preset} host exists`);
    assert.equal(sample.preset, preset);
    assert.ok(sample.ink > 20, `${preset} draws ink, saw ${sample.ink}`);
    const path = resolve(outDir, 'backgrounds', `app-${preset}.png`);
    await page.screenshot({ path, fullPage: false });
    report.screenshots.push(`backgrounds/app-${preset}.png`);
    drawn[preset] = { ink: sample.ink, bytes: sample.width * sample.height };
    await context.close();
  }
  return drawn;
});

await check('reduced motion and the weak-device still frame', async () => {
  const { context, page } = await open({
    reducedMotion: 'reduce',
    appearance: { interactive: { enabled: true, preset: 'particles' } },
  });
  await enter(page);
  await page.waitForSelector(hostSelector, { timeout: 5000 });
  const host = await signature(page);
  assert.equal(host.still, 'true', 'reduced motion is a still frame');
  await page.waitForTimeout(600);
  const later = await signature(page);
  assert.equal(host.hash, later.hash, 'still frame does not advance');
  await context.close();
  return { still: host.still, ink: host.ink };
});

await check('hidden tabs and low-capacity devices stop the frame loop', async () => {
  const hidden = await open({ appearance: { interactive: { enabled: true, preset: 'particles' } } });
  await enter(hidden.page);
  await hidden.page.waitForSelector(hostSelector, { timeout: 5000 });
  await hidden.page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await hidden.page.waitForTimeout(300);
  const hiddenFrame = await signature(hidden.page);
  await hidden.page.waitForTimeout(600);
  const stillHidden = await signature(hidden.page);
  assert.equal(hiddenFrame.hash, stillHidden.hash, 'no frames advance while the tab is hidden');
  await hidden.page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await hidden.page.waitForTimeout(400);
  const visibleFrame = await signature(hidden.page);
  await hidden.page.waitForTimeout(500);
  const nextVisible = await signature(hidden.page);
  assert.notEqual(visibleFrame.hash, nextVisible.hash, 'frames resume when the tab is visible again');
  await hidden.context.close();

  const weak = await open({
    weak: true,
    appearance: { interactive: { enabled: true, preset: 'particles' } },
  });
  await enter(weak.page);
  await weak.page.waitForSelector(hostSelector, { timeout: 5000 });
  const weakHost = await signature(weak.page);
  const weakFlag = await weak.page.locator(hostSelector).getAttribute('data-interactive-weak');
  assert.equal(weakFlag, 'true', 'the low-capacity device is detected');
  assert.equal(weakHost.still, 'true', 'low-capacity devices get a still frame');
  await weak.page.waitForTimeout(600);
  const weakLater = await signature(weak.page);
  assert.equal(weakHost.hash, weakLater.hash, 'the fallback frame does not animate');
  assert.ok(weakHost.ink > 0, 'the fallback still paints the preset');
  await weak.context.close();
  return { hiddenPaused: hiddenFrame.hash === stillHidden.hash, weak: weakFlag, ink: weakHost.ink };
});

await check('startup animation is on by default, skippable, and respects reduced motion', async () => {
  const enabled = await open({ startup: true });
  await enabled.page.goto(base, { waitUntil: 'load' });
  await enabled.page.evaluate(() => {
    window.__startupSeen = false;
    const observer = new MutationObserver(() => {
      if (document.querySelector('[data-startup-animation]')) window.__startupSeen = true;
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
  await enabled.page.locator('.gl-field input').first().fill('games');
  await enabled.page.keyboard.press('Enter');
  await enabled.page.waitForSelector('[data-startup-animation]', { timeout: 5000 });
  const wordmark = await enabled.page.locator('[data-startup-animation] svg path').count();
  assert.ok(wordmark > 0, 'the handwritten wordmark paths are present');
  // Capture once the last stroke has finished (WORDMARK_WRITING_MS is 2640) and
  // the word is held before it fades. An earlier frame shows only the first
  // stroke, and an immediate one shows only the background.
  await enabled.page.waitForTimeout(2900);
  const painted = await enabled.page.locator('[data-startup-animation] svg').evaluate((svg) => {
    const box = svg.getBoundingClientRect();
    return { width: box.width, height: box.height, visible: box.width > 80 && box.height > 20 };
  });
  assert.equal(painted.visible, true, 'the wordmark occupies real space');
  await enabled.page.screenshot({ path: resolve(shotDir, 'startup-wordmark.png') });
  report.screenshots.push('shots/startup-wordmark.png');
  await enabled.page.waitForSelector('[data-startup-animation]', { state: 'detached', timeout: 12000 });
  const seen = await enabled.page.evaluate(() => window.__startupSeen);
  // The wordmark plays once per authorized unlock, never on an ordinary
  // reload of an already-unlocked session. A reload must keep the preference
  // enabled and must not start a second sequence.
  await enabled.page.reload({ waitUntil: 'load' });
  await enabled.page.waitForSelector('[data-primary-dock]', { timeout: 30000 });
  await enabled.page.waitForTimeout(900);
  const reloadMounted = (await enabled.page.locator('[data-startup-animation]').count()) > 0;
  const stillEnabled = await enabled.page.evaluate(() => localStorage.getItem('geegle-startup-animation') !== 'false');
  await enabled.context.close();

  const disabled = await open({ startup: false });
  await disabled.page.goto(base, { waitUntil: 'load' });
  await disabled.page.evaluate(() => {
    window.__startupSeen = false;
    const observer = new MutationObserver(() => {
      if (document.querySelector('[data-startup-animation]')) window.__startupSeen = true;
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
  await disabled.page.locator('.gl-field input').first().fill('games');
  await disabled.page.keyboard.press('Enter');
  await disabled.page.waitForSelector('[data-primary-dock]', { timeout: 60000 });
  await disabled.page.waitForTimeout(1200);
  const skipped = await disabled.page.evaluate(() => window.__startupSeen);
  await disabled.context.close();

  const reduced = await open({ startup: true, reducedMotion: 'reduce' });
  await reduced.page.goto(base, { waitUntil: 'load' });
  await reduced.page.evaluate(() => {
    window.__startupSeen = false;
    const observer = new MutationObserver(() => {
      if (document.querySelector('[data-startup-animation]')) window.__startupSeen = true;
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
  await reduced.page.locator('.gl-field input').first().fill('games');
  await reduced.page.keyboard.press('Enter');
  await reduced.page.waitForSelector('[data-primary-dock]', { timeout: 60000 });
  await reduced.page.waitForTimeout(1200);
  const reducedSeen = await reduced.page.evaluate(() => window.__startupSeen);
  await reduced.context.close();

  assert.equal(seen, true, 'the wordmark actually mounts by default');
  assert.equal(reloadMounted, false, 'an ordinary reload does not replay the one-per-unlock wordmark');
  assert.equal(stillEnabled, true, 'the enabled preference survives a reload');
  assert.ok(wordmark > 0, 'the handwritten wordmark is present');
  assert.equal(skipped, false, 'disabled skips the whole sequence');
  assert.equal(reducedSeen, false, 'reduced motion skips the sequence');
  return { wordmarkPaths: wordmark, painted, skipped, reducedSeen, reloadMounted, stillEnabled };
});

await check('the information menu stays on screen, does not launch, and limits guests', async () => {
  const { context, page } = await open();
  await enter(page);
  const card = page.locator('[data-card]').first();
  const infoButton = card.locator('[data-card-info-button]');
  await infoButton.focus();
  await page.keyboard.press('Enter');
  const menu = page.locator('[data-info-menu]');
  await menu.waitFor({ state: 'visible', timeout: 5000 });
  await page.waitForTimeout(120);
  const focusInside = await page.evaluate(() => {
    const panel = document.querySelector('[data-info-menu]');
    return Boolean(panel && document.activeElement && panel.contains(document.activeElement));
  });
  assert.equal(focusInside, true, 'focus moves into the dialog');
  for (let step = 0; step < 24; step += 1) {
    await page.keyboard.press('Tab');
    const trapped = await page.evaluate(() => {
      const panel = document.querySelector('[data-info-menu]');
      return Boolean(panel && document.activeElement && panel.contains(document.activeElement));
    });
    assert.equal(trapped, true, `Tab ${step + 1} stays inside the dialog`);
  }
  const box = await menu.boundingBox();
  const viewport = page.viewportSize();
  assert.ok(box && box.y >= 0 && box.x >= 0, 'menu starts inside the viewport');
  assert.ok(box.y + box.height <= viewport.height + 1, 'menu ends inside the viewport');
  assert.ok(box.x + box.width <= viewport.width + 1, 'menu ends inside the width');
  assert.equal(await page.locator('iframe').count(), 0, 'opening details never launches a game');
  assert.match(await menu.innerText(), /Sign in to rate games\./);
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'hidden', timeout: 5000 });
  const restored = await page.evaluate(() => document.activeElement?.hasAttribute('data-card-info-button') === true);
  assert.equal(restored, true, 'focus returns to the card details button');
  await context.close();
  return { box, viewport, focusInside, restored, tabPresses: 24 };
});

await check('a short viewport clamps the information menu', async () => {
  const { context, page } = await open({ width: 1000, height: 420 });
  await enter(page);
  await page.evaluate(() => window.scrollTo(0, 320));
  await page.waitForTimeout(350);
  const card = page.locator('[data-card]').nth(4);
  await card.scrollIntoViewIfNeeded();
  await card.locator('[data-card-info-button]').click();
  const menu = page.locator('[data-info-menu]');
  await menu.waitFor({ state: 'visible', timeout: 5000 });
  const box = await menu.boundingBox();
  assert.ok(box, 'menu measured');
  assert.ok(box.y >= 0, `top ${box.y}`);
  assert.ok(box.y + box.height <= 421, `bottom ${box.y + box.height} inside 420`);
  await page.screenshot({ path: resolve(shotDir, 'info-menu-short-viewport.png') });
  report.screenshots.push('shots/info-menu-short-viewport.png');
  await context.close();
  return { box, viewport: page.viewportSize() };
});

await check('one dock, one queue and one collections control', async () => {
  const { context, page } = await open();
  await enter(page);
  const counts = {
    dock: await page.locator('[data-primary-dock]').count(),
    queue: await page.locator('[data-tutorial="queue-open"]').count(),
    collections: await page.locator('[data-tutorial="collections-open"]').count(),
    libraryViewToggle: await page.locator('[data-tutorial="library-view-toggle"]').count(),
    librarySort: await page.locator('[data-tutorial="library-sort"]').count(),
  };
  assert.deepEqual(counts, { dock: 1, queue: 1, collections: 1, libraryViewToggle: 1, librarySort: 1 });
  await context.close();
  return counts;
});

await check('BTD5 ranks Bloons TD 5 first and search survives view changes', async () => {
  const { context, page } = await open();
  await enter(page);
  const search = await searchFor(page, 'btd5');
  const first = await page.locator('[data-card]').first().locator('[data-card-nickname]').innerText();
  assert.match(first, /Bloons TD 5/i, `first result was ${first}`);
  assert.equal(await page.locator('[data-card]').count() > 0, true);

  const query = 'bloons';
  await searchFor(page, query);
  await page.locator('[data-tutorial="library-view-toggle"]').getByRole('button', { name: 'List' }).click();
  await page.waitForTimeout(350);
  assert.equal(await search.inputValue(), query, 'list view keeps the query');
  assert.ok(await page.locator('[data-card]').count() > 0, 'list view still shows results');
  await page.locator('[data-tutorial="library-view-toggle"]').getByRole('button', { name: 'Grid' }).click();
  await page.waitForTimeout(350);
  assert.equal(await search.inputValue(), query, 'grid view keeps the query');
  await page.locator('[data-tutorial="library-sort"]').getByRole('button', { name: 'Highest rated' }).click();
  await page.waitForTimeout(350);
  assert.equal(await search.inputValue(), query, 'sorting keeps the query');
  await context.close();
  return { first, query };
});

await check('background pauses for a game and resumes after exit', async () => {
  const { context, page } = await open({
    appearance: { interactive: { enabled: true, preset: 'particles', opacity: 0.8 } },
  });
  await enter(page);
  const search = await searchFor(page, '2048');
  await page.getByRole('tab', { name: 'Puzzle', exact: true }).click();
  await page.waitForTimeout(300);
  const before = await signature(page);
  assert.equal(before.paused, 'false');
  await page.locator('[data-card]').first().getByRole('button', { name: /^Play / }).click();
  // A guest is asked to save progress once per session before the first
  // launch; that is the real path, so it is exercised rather than skipped.
  const guest = page.getByRole('button', { name: 'Continue as guest' });
  if (await guest.count()) await guest.first().click({ timeout: 3000 });
  await page.waitForSelector('[data-game-player]', { timeout: 20000 });
  await page.waitForTimeout(600);
  const paused = await signature(page);
  assert.equal(paused.paused, 'true', 'background pauses while the game is open');
  const pausedFrame = paused.hash;
  await page.waitForTimeout(500);
  const stillPaused = await signature(page);
  assert.equal(stillPaused.hash, pausedFrame, 'paused background does not draw');
  await page.locator('button[aria-label="Back to library"]').click();
  await page.waitForSelector('[data-game-player]', { state: 'detached', timeout: 20000 });
  await page.waitForTimeout(600);
  const resumedA = await signature(page);
  assert.equal(resumedA.paused, 'false');
  await page.waitForTimeout(500);
  const resumedB = await signature(page);
  assert.notEqual(resumedA.hash, resumedB.hash, 'animation resumes after closing the player');
  assert.equal(await search.inputValue(), '2048', 'player exit keeps the search term');
  assert.equal(
    await page.getByRole('tab', { name: 'Puzzle', exact: true }).getAttribute('aria-selected'),
    'true',
    'player exit keeps the category filter',
  );
  const recent = await page.evaluate(() => JSON.parse(localStorage.getItem('geegle-recently-played') ?? '[]'));
  assert.ok(recent.includes('cl2048'), `recently played recorded the launch, saw ${recent.slice(0, 3).join(', ')}`);
  await context.close();
  return { pausedFrame, resumed: true, query: '2048', recent: recent.slice(0, 3) };
});

await check('background never intercepts a click', async () => {
  const { context, page } = await open({
    appearance: { interactive: { enabled: true, preset: 'particles' } },
  });
  await enter(page);
  const hit = await page.evaluate(() => {
    const host = document.querySelector('[data-interactive-background]:not([data-interactive-preview])');
    const box = host.getBoundingClientRect();
    const element = document.elementFromPoint(box.width / 2, box.height / 2);
    return { inside: host.contains(element), pointerEvents: getComputedStyle(host).pointerEvents };
  });
  assert.equal(hit.pointerEvents, 'none');
  assert.equal(hit.inside, false, 'the background is not the hit target');
  await page.locator('[data-card]').first().locator('[data-card-info-button]').click();
  await page.waitForSelector('[data-info-menu]', { timeout: 5000 });
  await context.close();
  return hit;
});

await check('dark, gray and black library surfaces are distinct', async () => {
  const samples = {};
  for (const [name, mode, theme] of [
    ['white-light', 'light', 'white'],
    ['gray-light', 'light', 'gray'],
    ['gray-dark', 'dark', 'gray'],
    ['black-dark', 'dark', 'black'],
  ]) {
    const { context, page } = await open({ appearance: { mode, theme } });
    await enter(page);
    const colors = await page.evaluate(() => {
      const body = getComputedStyle(document.body);
      const card = document.querySelector('[data-card]');
      return {
        background: body.backgroundColor,
        color: body.color,
        surface: card ? getComputedStyle(card).backgroundColor : null,
        dark: document.documentElement.classList.contains('dark'),
      };
    });
    samples[name] = colors;
    await page.screenshot({ path: resolve(shotDir, `theme-${name}.png`) });
    report.screenshots.push(`shots/theme-${name}.png`);
    await context.close();
  }
  const surfaces = ['white-light', 'gray-light', 'gray-dark', 'black-dark'].map((name) => samples[name].background);
  assert.equal(new Set(surfaces).size, 4, `four distinct surfaces, saw ${surfaces.join(' | ')}`);
  assert.notEqual(samples['gray-dark'].surface, samples['black-dark'].surface);
  assert.equal(samples['black-dark'].dark, true);
  assert.equal(samples['white-light'].dark, false);
  return samples;
});

await check('guest favorites toggle and survive a reload', async () => {
  const { context, page } = await open();
  await enter(page);
  await searchFor(page, '2048');
  const card = page.locator('[data-card]').first();
  const id = await card.getAttribute('data-card-id');
  const star = card.locator('button[aria-label*="favorites"]');
  assert.equal(await star.getAttribute('aria-pressed'), 'false');
  await star.click();
  await page.waitForTimeout(250);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('geegle-favorites') ?? '[]'));
  assert.ok(saved.includes(id), 'the favorite is stored locally');
  assert.equal(await star.getAttribute('aria-pressed'), 'true');

  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('[data-primary-dock]', { timeout: 30000 });
  await searchFor(page, '2048');
  const reloaded = page.locator('[data-card]').first().locator('button[aria-label*="favorites"]');
  assert.equal(await reloaded.getAttribute('aria-pressed'), 'true', 'the favorite survives a reload');
  await reloaded.click();
  await page.waitForTimeout(250);
  const cleared = await page.evaluate(() => JSON.parse(localStorage.getItem('geegle-favorites') ?? '[]'));
  assert.equal(cleared.includes(id), false, 'unfavoriting removes it again');
  await context.close();
  return { id, saved: true, survivedReload: true, cleared: true };
});

await check('queue accepts two games and reorders them', async () => {
  const { context, page } = await open();
  await enter(page);
  const addToQueue = async (query) => {
    await searchFor(page, query);
    const card = page.locator('[data-card]').first();
    await card.locator('[data-card-info-button]').click();
    const menu = page.locator('[data-info-menu]');
    await menu.waitFor({ state: 'visible', timeout: 5000 });
    await menu.getByRole('button', { name: 'Add to queue' }).click();
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'hidden', timeout: 5000 });
  };
  await addToQueue('2048 Cupcakes');
  await addToQueue('2048');

  await page.locator('[data-tutorial="queue-open"]').click();
  const list = page.locator('ol[aria-label="Queued games, in order"]');
  await list.waitFor({ state: 'visible', timeout: 5000 });
  const before = await list.locator('li').allInnerTexts();
  assert.equal(before.length, 2, 'both games are in the queue');
  assert.match(before[0], /2048 Cupcakes/);
  await page.getByRole('button', { name: 'Move 2048 earlier' }).click();
  await page.waitForTimeout(200);
  const after = await list.locator('li').allInnerTexts();
  assert.match(after[0], /^1\s*2048\b/, 'the moved game is now first');
  await context.close();
  return { before, after };
});

await check('all 22 theme presets apply distinct site tokens', async () => {
  const ids = [
    'neutral', 'blue', 'sky', 'red', 'green', 'yellow', 'orange', 'purple', 'pink',
    'cyan', 'teal', 'indigo', 'navy', 'lime', 'mint', 'lavender', 'rose', 'brown',
    'beige', 'gray', 'white', 'black',
  ];
  const { context, page } = await open({ appearance: { mode: 'light', theme: 'neutral' } });
  await enter(page);
  await page.locator('[data-tutorial="settings-open"]').click();
  await page.waitForSelector('[data-tutorial="settings-tab-theme"]', { timeout: 5000 });
  await page.locator('[data-tutorial="settings-tab-theme"]').click();
  await page.waitForSelector('[data-theme-preset]', { timeout: 5000 });
  const samples = {};
  for (const theme of ids) {
    const button = page.locator(`[data-theme-preset="${theme}"]`);
    await button.scrollIntoViewIfNeeded();
    await button.click();
    await page.waitForTimeout(120);
    samples[theme] = await page.evaluate(() => {
      const root = document.documentElement;
      const style = getComputedStyle(root);
      return {
        applied: root.dataset.geegleTheme,
        selected: document.querySelector('[data-theme-preset][aria-checked="true"]')?.getAttribute('data-theme-preset'),
        bg: getComputedStyle(document.body).backgroundColor,
        card: style.getPropertyValue('--geegle-card').trim(),
        accent: style.getPropertyValue('--geegle-accent').trim(),
      };
    });
  }
  const pairs = new Set(Object.values(samples).map((sample) => `${sample.bg}|${sample.accent}`));
  assert.equal(Object.keys(samples).length, 22, 'all 22 presets were selected');
  for (const [theme, sample] of Object.entries(samples)) {
    assert.equal(sample.applied, theme, `${theme} is the applied theme`);
    assert.equal(sample.selected, theme, `${theme} is marked selected in the picker`);
  }
  assert.equal(pairs.size, 22, 'every preset produces a distinct background and accent');
  const neutrals = ['gray', 'white', 'black'].map((id) => samples[id].bg);
  assert.equal(new Set(neutrals).size, 3, 'gray, white and black surfaces differ');
  await context.close();
  return { sampled: Object.keys(samples).length, distinct: pairs.size, neutrals: samples };
});

await check('startup toggle is visible, checked, and writes the preference', async () => {
  const { context, page } = await open({ startup: true });
  await enter(page);
  await page.locator('[data-tutorial="settings-open"]').click();
  await page.waitForSelector('[data-tutorial="settings-tab-preferences"]', { timeout: 5000 });
  await page.locator('[data-tutorial="settings-tab-preferences"]').click();
  const label = page.locator('[data-tutorial="setting-startup-animation"]');
  await label.scrollIntoViewIfNeeded();
  await label.waitFor({ state: 'visible', timeout: 5000 });
  const box = await label.boundingBox();
  const checked = await label.locator('input[type="checkbox"]').isChecked();
  assert.ok(box && box.width > 100, 'the toggle has a real visible target');
  assert.equal(checked, true, 'startup animation defaults to on');
  await page.screenshot({ path: resolve(shotDir, 'startup-toggle.png') });
  report.screenshots.push('shots/startup-toggle.png');
  await label.locator('input[type="checkbox"]').uncheck();
  await page.waitForTimeout(250);
  const stored = await page.evaluate(() => localStorage.getItem('geegle-startup-animation'));
  assert.equal(stored, 'false', 'turning it off writes the preference immediately');
  await context.close();
  return { box, checked, stored };
});

await check('tutorial: library steps are live, keyboard works, and mobile keeps the card on screen', async () => {
  const { context, page } = await open({ width: 390, height: 844 });
  await enter(page);
  await page.locator('[data-tutorial="settings-open"]').click();
  await page.waitForSelector('[data-tutorial="settings-tab-tutorial"]', { timeout: 5000 });
  await page.locator('[data-tutorial="settings-tab-tutorial"]').click();
  const replay = page.getByRole('button', { name: 'Replay the Games library tutorial' });
  await replay.click();
  const card = page.locator('[data-tutorial-card]');
  await card.waitFor({ state: 'visible', timeout: 5000 });
  const box = await card.boundingBox();
  assert.ok(box && box.x >= 0 && box.y >= 0, 'tutorial card starts on screen');
  assert.ok(box.x + box.width <= 391, `card width ${box.width} inside 390`);
  assert.ok(box.y + box.height <= 845, `card bottom ${box.y + box.height} inside 844`);
  const first = (await card.locator('p').first().innerText()).trim();
  assert.match(first, /1\s+of\s+\d+/i, `progress shown: ${first}`);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(350);
  const second = (await card.locator('p').first().innerText()).trim();
  assert.notEqual(second, first, 'ArrowRight advances the tour');
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(350);
  assert.equal((await card.locator('p').first().innerText()).trim(), first, 'ArrowLeft returns');
  await page.screenshot({ path: resolve(shotDir, 'tutorial-mobile.png') });
  report.screenshots.push('shots/tutorial-mobile.png');
  await page.keyboard.press('Escape');
  await card.waitFor({ state: 'detached', timeout: 5000 });
  const focus = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent?.trim().slice(0, 60));
  await context.close();
  return { box, first, second, focusAfterEscape: focus };
});

await check('tutorial: a missing target falls back to a centered card', async () => {
  const { context, page } = await open({ width: 1280, height: 800 });
  await enter(page);
  // Hide the first library step's real target. The overlay retries briefly,
  // then must center the card instead of leaving it at a stale or off-screen
  // position.

  await page.locator('[data-tutorial="settings-open"]').click();
  await page.waitForSelector('[data-tutorial="settings-tab-tutorial"]', { timeout: 5000 });
  await page.locator('[data-tutorial="settings-tab-tutorial"]').click();
  await page.getByRole('button', { name: 'Replay the Games library tutorial' }).click();
  const card = page.locator('[data-tutorial-card]');
  await card.waitFor({ state: 'visible', timeout: 12000 });
  // Hide every step target, then advance. The next step cannot be located, so
  // the overlay must retry briefly and settle in the viewport centre.
  await page.addStyleTag({ content: '[data-tutorial] { display: none !important; }' });
  await card.getByRole('button', { name: 'Next' }).click();
  await page.waitForTimeout(5000);
  const box = await card.boundingBox();
  assert.ok(box, 'fallback card has a box');
  const centerX = box.x + box.width / 2;
  const centerY = box.y + box.height / 2;
  assert.ok(Math.abs(centerX - 640) < 160, `fallback center x ${Math.round(centerX)} near 640`);
  assert.ok(Math.abs(centerY - 400) < 160, `fallback center y ${Math.round(centerY)} near 400`);
  await context.close();
  return { box, centerX: Math.round(centerX), centerY: Math.round(centerY) };
});

report.consoleErrors = consoleErrors.filter(
  (message) => !/Failed to load resource|net::ERR|ERR_BLOCKED|the server responded with a status of 40[14]/i.test(message),
);
report.failures = failures;
report.finishedAt = new Date().toISOString();
await writeFile(resolve(outDir, 'audit.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ checks: Object.keys(report.checks), failures, consoleErrors: report.consoleErrors, screenshots: report.screenshots.length }, null, 2));
await browser.close();
if (failures.length) process.exitCode = 1;
