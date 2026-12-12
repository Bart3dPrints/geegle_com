// Run 14 app-level background probe.
//
// Measures the real InteractiveBackground inside the built app, not the
// renderer in isolation: draw rate through CanvasRenderingContext2D.clearRect,
// browser frame cadence, long tasks, heap, visible animation, pause while the
// settings dialog is open, pause while a game covers the library, stop while
// the tab is hidden, and the reduced-motion still frame.
//
// Imported by run10d-backgrounds.mjs so one run writes all numbers into
// docs/evidence/run14/backgrounds.json.

import { resolve } from 'node:path';

const HASH_LAYER = () => {
  const host = document.querySelector(
    '[data-interactive-background]:not([data-interactive-preview])',
  );
  const canvas = host?.querySelector('canvas');
  if (!canvas) return null;
  const context = canvas.getContext('2d');
  const width = Math.min(320, canvas.width);
  const height = Math.min(180, canvas.height);
  const data = context.getImageData(
    Math.floor((canvas.width - width) / 2),
    Math.floor((canvas.height - height) / 2),
    width,
    height,
  ).data;
  let hash = 2166136261;
  let ink = 0;
  for (let index = 0; index < data.length; index += 16) {
    hash = Math.imul(hash ^ data[index], 16777619) >>> 0;
    if (data[index + 3]) ink += 1;
  }
  return { hash, ink };
};

async function hashLayer(page) {
  return page.evaluate(HASH_LAYER).catch(() => null);
}

async function counter(page) {
  return page.evaluate(() => ({ draws: window.__bgDraws ?? 0, raf: window.__raf ?? 0 }));
}

async function dismissLibraryNotice(page) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const got = page.getByRole('button', { name: 'Got it' });
    if ((await got.count()) > 0 && (await got.first().isVisible().catch(() => false))) {
      await got.first().click().catch(() => {});
    }
    await page.waitForTimeout(200);
  }
}

async function openLibrary(page, appUrl) {
  await page.goto(appUrl, { waitUntil: 'domcontentloaded' });
  const search = page.locator('input[placeholder="Search the web"]').first();
  await search.waitFor({ state: 'visible', timeout: 25000 });
  await search.fill('games');
  await search.press('Enter');
  await page.locator('[data-tutorial="game-card"]').first().waitFor({ state: 'visible', timeout: 30000 });
  await dismissLibraryNotice(page);
}

async function enableBackground(page) {
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.locator('[data-tutorial="settings-tab-appearance"]').click();
  await page.waitForTimeout(400);
  const enable = page.getByLabel('Enable interactive background');
  await enable.waitFor({ state: 'visible', timeout: 15000 });
  if (!(await enable.isChecked())) await enable.evaluate((element) => element.click());
  await page.getByRole('button', { name: 'Particle Network', exact: true }).click().catch(() => {});
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Close settings' }).click().catch(async () => {
    await page.keyboard.press('Escape');
  });
  await page.waitForTimeout(900);
}

async function newProbeContext(browser, { reducedMotion = false } = {}) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: reducedMotion ? 'reduce' : 'no-preference',
  });
  await context.addInitScript(() => {
    try {
      localStorage.setItem('geegle-entry-ok', '1');
      localStorage.setItem('geegle-owner-announcement:owner-2026-12', 'never');
      sessionStorage.setItem('geegle-owner-announcement-session:owner-2026-12', 'closed');
    } catch {
      // Storage is optional in this local probe.
    }
  });
  // Count app draws: the renderer calls clearRect once per frame on the page
  // layer. Preview canvases are excluded. Count rAF callbacks too.
  await context.addInitScript(() => {
    window.__bgDraws = 0;
    window.__raf = 0;
    const clear = CanvasRenderingContext2D.prototype.clearRect;
    CanvasRenderingContext2D.prototype.clearRect = function patched(...args) {
      const host = this.canvas?.parentElement;
      if (host?.hasAttribute('data-interactive-background')
        && !host.hasAttribute('data-interactive-preview')) {
        window.__bgDraws += 1;
      }
      return clear.apply(this, args);
    };
    const frame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => frame((time) => {
      window.__raf += 1;
      return callback(time);
    });
  });
  const page = await context.newPage();
  const errors = [];
  const notFound = [];
  page.on('response', (response) => {
    if (response.status() === 404) notFound.push(response.url().slice(0, 200));
  });
  page.on('pageerror', (error) => errors.push(String(error).slice(0, 200)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text().slice(0, 200));
  });
  return { context, page, errors, notFound };
}

export async function probeBackgroundApp(browser, appUrl, outDir = 'docs/evidence/run14/backgrounds') {
  const result = {
    url: appUrl,
    viewport: '1440x900',
    errors: [],
  };

  // --- normal motion -------------------------------------------------------
  const main = await newProbeContext(browser);
  const page = main.page;
  await openLibrary(page, appUrl);
  await enableBackground(page);
  const visibleHost = page.locator('[data-interactive-background]:not([data-interactive-preview])');
  result.preset = await visibleHost.getAttribute('data-interactive-background').catch(() => null);
  result.enabledCanvases = await page.locator(
    '[data-interactive-background]:not([data-interactive-preview]) canvas',
  ).count();

  const before = await counter(page);
  const started = Date.now();
  const longTasks = await page.evaluate(() => new Promise((resolve) => {
    let count = 0;
    let observer = null;
    try {
      observer = new PerformanceObserver((list) => { count += list.getEntries().length; });
      observer.observe({ entryTypes: ['longtask'] });
    } catch {
      // No long-task support: report zero and keep the timing fields.
    }
    setTimeout(() => {
      observer?.disconnect();
      resolve(count);
    }, 2000);
  }));
  const elapsed = (Date.now() - started) / 1000;
  const after = await counter(page);
  const firstHash = await hashLayer(page);
  await page.waitForTimeout(500);
  const secondHash = await hashLayer(page);
  result.seconds = Number(elapsed.toFixed(2));
  result.drawsPerSecond = Number(((after.draws - before.draws) / elapsed).toFixed(1));
  result.rafPerSecond = Number(((after.raf - before.raf) / elapsed).toFixed(1));
  result.longTasks = longTasks;
  result.heapMb = await page.evaluate(() => (
    performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null
  ));
  result.visibleHashChanged = Boolean(
    firstHash && secondHash && firstHash.hash !== secondHash.hash && secondHash.ink > 0,
  );

  // --- pause while settings is open ---------------------------------------
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.waitForTimeout(500);
  result.settingsPause = {
    paused: (await page.locator('[data-interactive-background][data-interactive-paused="true"]:not([data-interactive-preview])').count()) === 1,
    preview: (await page.locator('[data-interactive-preview="true"] canvas').count()) === 1,
  };
  const settingsBefore = await counter(page);
  const settingsHash1 = await hashLayer(page);
  await page.waitForTimeout(700);
  const settingsAfter = await counter(page);
  const settingsHash2 = await hashLayer(page);
  result.settingsPause.draws = settingsAfter.draws - settingsBefore.draws;
  result.settingsPause.hashStable = Boolean(
    settingsHash1 && settingsHash2 && settingsHash1.hash === settingsHash2.hash,
  );
  await page.keyboard.press('Escape');
  await page.waitForTimeout(700);
  const resumedBefore = await counter(page);
  await page.waitForTimeout(500);
  result.settingsPause.resumedDraws =
    (await counter(page)).draws - resumedBefore.draws;

  // --- hidden tab ----------------------------------------------------------
  // Headless Chromium does not hide a page just because another page is in
  // front, so use the DevTools visibility override. If that method is not
  // available, dispatch the same visibilitychange the browser would send and
  // record which method was used.
  result.hiddenTab = { method: 'cdp' };
  let visibilitySession = null;
  let cdpError = null;
  try {
    visibilitySession = await main.context.newCDPSession(page);
    await visibilitySession.send('Emulation.setPageVisibilityOverride', { visibilityState: 'hidden' });
    await page.waitForTimeout(300);
    if ((await page.evaluate(() => document.visibilityState)) !== 'hidden') {
      throw new Error('CDP override did not hide the page');
    }
  } catch (error) {
    cdpError = String(error?.message ?? error).slice(0, 200);
    result.hiddenTab.method = 'synthetic';
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
  }
  await page.waitForTimeout(500);
  result.hiddenTab.visibility = await page.evaluate(() => document.visibilityState);
  const hiddenBefore = await counter(page);
  const hiddenHash1 = await hashLayer(page);
  await page.waitForTimeout(700);
  const hiddenAfter = await counter(page);
  const hiddenHash2 = await hashLayer(page);
  result.hiddenTab.draws = hiddenAfter.draws - hiddenBefore.draws;
  result.hiddenTab.raf = hiddenAfter.raf - hiddenBefore.raf;
  result.hiddenTab.hashStable = Boolean(
    hiddenHash1 && hiddenHash2 && hiddenHash1.hash === hiddenHash2.hash,
  );
  if (result.hiddenTab.method === 'cdp') {
    await visibilitySession.send('Emulation.setPageVisibilityOverride', { visibilityState: 'visible' }).catch(() => {});
  } else {
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      document.dispatchEvent(new Event('visibilitychange'));
    });
  }
  await page.waitForTimeout(700);
  const visibleAgainBefore = await counter(page);
  await page.waitForTimeout(500);
  result.hiddenTab.resumedDraws =
    (await counter(page)).draws - visibleAgainBefore.draws;
  result.hiddenTab.cdpError = cdpError;

  // --- pause while a game covers the library ------------------------------
  // The first rendered card is enough to test the rule: any open player must
  // pause the page layer. Identifying a specific virtualized card would add a
  // search dependency without testing more.
  try {
    const card = page.locator('[data-tutorial="game-card"]').first();
    await card.locator('[data-card-focus]').first().click();
    const guest = page.getByRole('button', { name: /continue as guest/i }).first();
    if (await guest.count().catch(() => 0)) await guest.click().catch(() => {});
    await page.locator('[data-game-player], [data-external-player]').first().waitFor({ state: 'visible', timeout: 25000 });
    await page.waitForTimeout(800);
    result.gamePause = {
      player: true,
      paused: (await page.locator('[data-interactive-background][data-interactive-paused="true"]:not([data-interactive-preview])').count()) === 1,
    };
    const gameBefore = await counter(page);
    const gameHash1 = await hashLayer(page);
    await page.waitForTimeout(700);
    const gameAfter = await counter(page);
    const gameHash2 = await hashLayer(page);
    result.gamePause.draws = gameAfter.draws - gameBefore.draws;
    result.gamePause.hashStable = Boolean(
      gameHash1 && gameHash2 && gameHash1.hash === gameHash2.hash,
    );
    await page.getByRole('button', { name: 'Back to library' }).click().catch(() => {});
    await page.waitForTimeout(600);
  } catch (error) {
    result.gamePause = {
      player: false,
      error: String(error?.message ?? error).slice(0, 240),
      dialogs: await page.locator('[role="dialog"]').allInnerTexts().catch(() => []),
      text: (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300),
    };
    await page.screenshot({ path: resolve(outDir, 'game-open-failure.png') }).catch(() => {});
  }
  result.errors.push(...main.errors);
  result.notFound = [...new Set(main.notFound)].slice(0, 8);
  await main.context.close();

  // --- reduced motion ------------------------------------------------------
  const reduced = await newProbeContext(browser, { reducedMotion: true });
  await openLibrary(reduced.page, appUrl);
  await enableBackground(reduced.page);
  const stillHost = reduced.page.locator('[data-interactive-background]:not([data-interactive-preview])');
  result.reducedMotion = {
    still: (await stillHost.getAttribute('data-interactive-still').catch(() => null)) === 'true',
  };
  const stillBefore = await counter(reduced.page);
  const stillHash1 = await hashLayer(reduced.page);
  await reduced.page.waitForTimeout(800);
  const stillAfter = await counter(reduced.page);
  const stillHash2 = await hashLayer(reduced.page);
  result.reducedMotion.draws = stillAfter.draws - stillBefore.draws;
  result.reducedMotion.hashStable = Boolean(
    stillHash1 && stillHash2 && stillHash1.hash === stillHash2.hash,
  );
  result.errors.push(...reduced.errors);
  await reduced.context.close();

  result.errors = [...new Set(result.errors)].slice(0, 12);
  result.ok = Boolean(
    result.enabledCanvases === 1
    && result.drawsPerSecond >= 20 && result.drawsPerSecond <= 35
    && result.longTasks === 0
    && result.settingsPause?.paused
    && result.settingsPause.draws === 0
    && result.settingsPause.hashStable
    && result.settingsPause.resumedDraws > 0
    && result.gamePause?.player && result.gamePause.paused
    && result.gamePause.draws === 0 && result.gamePause.hashStable
    && result.hiddenTab?.visibility === 'hidden'
    && result.hiddenTab.draws === 0 && result.hiddenTab.raf === 0
    && result.hiddenTab.hashStable && result.hiddenTab.resumedDraws > 0
    && result.reducedMotion?.still
    && result.reducedMotion.draws === 0 && result.reducedMotion.hashStable,
  );
  return result;
}
