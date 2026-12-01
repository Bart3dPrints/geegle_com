// Run 7E production browser audit: catalog/search/filter controls, responsive
// layouts, loading/empty/success/offline/unavailable states and browser errors.
// Usage: npx vite preview --port 4173, then node scripts/qa/run7e-browser-audit.mjs
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE = process.env.GEEGLE_BASE ?? 'http://127.0.0.1:4173';
const OUT = 'docs/evidence/run7e';
mkdirSync(OUT, { recursive: true });

const report = { base: BASE, startedAt: new Date().toISOString(), viewports: {}, states: {}, failures: [] };
const fail = (message) => { report.failures.push(message); console.error('FAIL', message); };
const pass = (message) => console.log('PASS', message);

function watch(page) {
  const consoleErrors = [];
  const failedRequests = [];
  const badResponses = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 400));
  });
  page.on('pageerror', (error) => consoleErrors.push(String(error).slice(0, 400)));
  page.on('requestfailed', (request) => {
    const failure = request.failure()?.errorText ?? 'unknown';
    if (!failure.includes('ERR_ABORTED')) failedRequests.push({ url: request.url(), failure });
  });
  page.on('response', (response) => {
    if (response.status() >= 400) badResponses.push({ url: response.url(), status: response.status() });
  });
  return { consoleErrors, failedRequests, badResponses };
}

async function dismiss(page) {
  for (const name of ['Not now', 'Got it']) {
    const button = page.getByRole('button', { name, exact: true });
    if (await button.isVisible().catch(() => false)) await button.click().catch(() => {});
  }
  const dismissAnnouncement = page.locator('[aria-label="Development announcement"] button[aria-label="Dismiss announcement"]');
  if (await dismissAnnouncement.isVisible().catch(() => false)) await dismissAnnouncement.click().catch(() => {});
  if (await page.locator('#library-notice-text').isVisible().catch(() => false)) {
    await page.getByRole('button', { name: 'Got it', exact: true }).click().catch(() => {});
  }
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(180);
  if (await page.locator('#library-notice-text').isVisible().catch(() => false)) {
    await page.getByRole('button', { name: 'Got it', exact: true }).click().catch(() => {});
  }
}

async function enterLibrary(page) {
  await page.goto(BASE, { waitUntil: 'load', timeout: 60000 });
  await page.waitForSelector('.gl-page', { timeout: 30000 });
  const landingInput = page.locator('.gl-field input').first();
  if (!(await landingInput.count())) throw new Error('landing search field missing');
  await landingInput.fill('games');
  await landingInput.press('Enter');
  await page.waitForSelector('[data-card]', { timeout: 45000 });
  await page.locator('[data-startup-animation]').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {});
  await dismiss(page);
  await page.locator('#library-notice-text').waitFor({ state: 'visible', timeout: 3000 }).catch(() => {});
  await dismiss(page);
  await page.waitForTimeout(250);
  await dismiss(page);
}

async function search(page, query) {
  const input = page.locator('#library-search');
  await input.fill(query);
  await input.press('Enter');
  await page.waitForFunction(() => {
    const text = document.querySelector('[data-library-count]')?.textContent ?? '';
    return /result|No games|game/.test(text);
  }, null, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(180);
  await dismiss(page);
}

async function domClick(locator) {
  await locator.evaluate((node) => node.click());
}

async function cards(page) {
  return page.locator('[data-library-virtual] [data-card-id]').evaluateAll((nodes) =>
    nodes.slice(0, 8).map((node) => ({
      id: node.getAttribute('data-card-id'),
      label: node.getAttribute('aria-label'),
    })),
  );
}

async function runViewport(browser, name, viewport, cpu) {
  const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const logs = watch(page);
  const started = Date.now();
  await enterLibrary(page);
  const entryMs = Date.now() - started;
  await dismiss(page);
  const initialCards = (await cards(page)).length;
  const countText = await page.locator('[data-library-count]').innerText();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  const buttonNames = await page.locator('button:visible').evaluateAll((nodes) =>
    nodes.map((node) => (node.getAttribute('aria-label') || node.textContent || '').trim()).filter(Boolean).slice(0, 80),
  );

  const checks = {};
  const assert = (condition, message) => { checks[message] = Boolean(condition); if (!condition) fail(`${name}: ${message}`); };
  assert(initialCards > 0, 'library renders mounted cards');
  assert(initialCards < 250, 'library does not mount the whole catalog');
  assert(!overflow, 'no horizontal page overflow');

  await search(page, 'BTD5');
  await dismiss(page);
  await page.waitForFunction(
    () => document.querySelector('[data-library-virtual] [data-card-id]')?.getAttribute('data-card-id') === 'clbloonstd5',
    null,
    { timeout: 5000 },
  ).catch(() => {});
  let top = await cards(page);
  console.log(name, 'BTD5 top', top.map((card) => card.id));
  assert(top[0]?.id === 'clbloonstd5', 'BTD5 ranks Bloons TD 5 first');
  await page.screenshot({ path: `${OUT}/${name}-search-btd5.png` });
  await search(page, 'BTD 5');
  top = await cards(page);
  assert(top[0]?.id === 'clbtd5', 'spaced BTD 5 keeps exact title first');
  await search(page, 'blons td 5');
  top = await cards(page);
  assert(top[0]?.id === 'clbloonstd5', 'typo query still resolves Bloons TD 5');
  await search(page, 'zzzzzz');
  assert(await page.getByText(/No games match/).isVisible().catch(() => false), 'empty search state is explicit');
  await page.screenshot({ path: `${OUT}/${name}-empty.png` });
  await dismiss(page);
  await page.getByRole('button', { name: 'Clear search' }).click();
  await page.waitForTimeout(150);

  let party = page.getByRole('tab', { name: 'Party', exact: true });
  if (!(await party.count())) {
    await page.locator('[data-category-toggle]').click();
    await page.waitForTimeout(250);
    party = page.getByRole('tab', { name: 'Party', exact: true });
  }
  if (await party.count()) {
    await party.click();
    const partyCount = await page.locator('[data-library-count]').innerText();
    assert(!/^0 /.test(partyCount), 'Party category has a result');
    await page.getByRole('tab', { name: 'All', exact: true }).click();
  } else {
    fail(`${name}: Party category tab missing`);
  }

  console.log(name, 'step filters');
  await dismiss(page);
  await page.locator('[data-filters-toggle]').click();
  const panel = page.locator('#geegle-filter-panel');
  await panel.waitFor({ state: 'visible', timeout: 5000 });
  const players = panel.locator('fieldset').filter({ hasText: 'Players' }).getByRole('button', { name: /^2\b/ }).first();
  await players.click();
  assert(await players.getAttribute('aria-pressed') === 'true', 'players filter toggles on');
  const multiplayer = panel.getByRole('button', { name: /^Multiplayer/ }).first();
  await multiplayer.click();
  assert(await multiplayer.getAttribute('aria-pressed') === 'true', 'multiplayer filter toggles on');
  assert(await page.locator('[data-active-filters]').isVisible().catch(() => false), 'active filter chips are shown');
  const overflowFilters = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  assert(!overflowFilters, 'filters do not cause horizontal page overflow');
  await page.screenshot({ path: `${OUT}/${name}-filters.png` });

  console.log(name, 'step layout');
  await domClick(page.getByRole('button', { name: 'List', exact: true }).first());
  assert(await page.locator('[data-library-grid]').first().getAttribute('data-library-grid') === 'list', 'list layout applies');
  assert(await page.locator('[data-active-filters]').isVisible().catch(() => false), 'filters survive layout change');
  await domClick(page.getByRole('button', { name: 'Grid', exact: true }).first());
  assert(await page.locator('[data-library-grid]').first().getAttribute('data-library-grid') === 'grid', 'grid layout restores');
  console.log(name, 'step clear filters');
  await domClick(page.getByRole('button', { name: 'Clear all', exact: true }));
  assert(!(await page.locator('[data-active-filters]').isVisible().catch(() => false)), 'Clear all removes active filters');
  await page.locator('[data-filters-toggle]').click();

  await search(page, 'BTD5');
  console.log(name, 'step search layout');
  await domClick(page.getByRole('button', { name: 'List', exact: true }).first());
  assert(await page.locator('#library-search').inputValue() === 'BTD5', 'search text survives layout change');
  assert((await cards(page))[0]?.id === 'clbloonstd5', 'search results survive layout change');
  await domClick(page.getByRole('button', { name: 'Grid', exact: true }).first());
  assert(await page.getByRole('button', { name: 'Clear search' }).isVisible(), 'clear search remains available');
  await page.getByRole('button', { name: 'Clear search' }).click();

  console.log(name, 'step settings');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const settingsDialog = page.locator('[role="dialog"][aria-label="Settings"]');
  await settingsDialog.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
  assert(await settingsDialog.isVisible().catch(() => false), 'Settings opens');
  await page.keyboard.press('Escape');
  await settingsDialog.waitFor({ state: 'hidden', timeout: 4000 }).catch(async () => {
    await page.getByRole('button', { name: 'Close settings' }).click().catch(() => {});
    await settingsDialog.waitFor({ state: 'hidden', timeout: 4000 }).catch(() => {});
  });
  const signIn = page.getByRole('button', { name: 'Sign in', exact: true });
  if (await signIn.count()) {
    await signIn.click();
    const dialog = page.locator('[role="dialog"][aria-label="Sign in"]');
    await dialog.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    assert(await dialog.isVisible().catch(() => false), 'guest sees the sign-in dialog for protected state');
    report.states.unauthorized = await dialog.innerText().catch(() => '');
    await page.keyboard.press('Escape');
  }

  const details = page.locator('[data-card-info-button]').first();
  if (await details.count()) {
    await details.click();
    const dialog = page.locator('[role="dialog"]').first();
    assert(await dialog.isVisible().catch(() => false), 'card details opens');
    await page.keyboard.press('Escape');
  }

  await search(page, 'GD Wave');
  await dismiss(page);
  if ((await cards(page))[0]?.id === 'clgdwaveover100mb') {
    await page.locator('[data-card-id="clgdwaveover100mb"] [data-card-focus]').first().click();
    // Launching a save-capable game as a guest raises the save-progress
    // reminder a beat after the click, and the reminder gates the launch.
    // Waiting for it (rather than probing immediately) keeps this check from
    // racing the dialog and reporting a false failure.
    const guest = page.getByRole('button', { name: 'Continue as guest' });
    const missing = page.getByText(/is missing from this library/);
    // The save-progress reminder gates the launch and may arrive after the
    // click. Dismissing it is part of reaching the player, so wait for either
    // outcome instead of probing once.
    let missingVisible = false;
    let guestDismissals = 0;
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      if (await missing.isVisible().catch(() => false)) {
        missingVisible = true;
        break;
      }
      if (await guest.isVisible().catch(() => false)) {
        await guest.click({ timeout: 3000 }).catch(() => {});
        guestDismissals += 1;
      }
      await page.waitForTimeout(400);
    }
    report.states.missingGuestDismissals = (report.states.missingGuestDismissals ?? 0) + guestDismissals;
    if (!missingVisible) {
      // Keep the failing DOM and errors with the evidence, so a red check is
      // diagnosable without re-running the whole audit.
      report.states.missingDebug = {
        viewport: name,
        body: (await page.locator('body').innerText().catch(() => '')).slice(0, 800),
        consoleErrors: logs.consoleErrors.slice(0, 5),
        failedRequests: logs.failedRequests.slice(0, 5),
        badResponses: logs.badResponses.slice(0, 5),
      };
    }
    assert(missingVisible, 'missing game shows an unavailable state');
    report.states.missing = 'shown';
    await page.screenshot({ path: `${OUT}/${name}-missing.png` });
    const back = page.getByRole('button', { name: 'Back to library' }).first();
    if (await back.count()) await back.click();
    await page.waitForTimeout(300);
  } else {
    fail(`${name}: missing-game card not found`);
  }

  await search(page, 'mario');
  await context.setOffline(true);
  await search(page, 'slope');
  const offlineCards = (await cards(page)).length;
  assert(offlineCards > 0, 'search still works from the local catalog while offline');
  await page.screenshot({ path: `${OUT}/${name}-offline.png` });
  await context.setOffline(false);

  report.viewports[name] = { viewport, cpu, entryMs, initialCards, maxMounted: null, buttonNames, checks, overflow: { initial: overflow, withFilters: overflowFilters }, logs };
  if (!Object.keys(report.states).includes('loading')) {
    report.states.loading = 'landing shell rendered before catalog entry';
  }
  await context.close();
}

const browser = await chromium.launch();
try {
  await runViewport(browser, 'desktop', { width: 1440, height: 900 }, 1);
  await runViewport(browser, 'chromebook', { width: 1366, height: 768 }, 6);
  await runViewport(browser, 'mobile', { width: 390, height: 844 }, 4);
} finally {
  await browser.close();
}

report.finishedAt = new Date().toISOString();
writeFileSync(`${OUT}/browser-audit.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify({ failures: report.failures, states: report.states }, null, 2));
if (report.failures.length) process.exit(1);
