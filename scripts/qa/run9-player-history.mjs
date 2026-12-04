// Run 9: player history and interactive-background lifecycle regression check.
//
// Reproduces the three defects found by the first independent audit and fails
// if they return:
//   1. the background frame loop must resume after a player closes;
//   2. browser Back must close only the player and keep the searched library;
//   3. the Static preset must draw one frame, not run continuously;
//   4. repeated launches must not grow the history stack;
//   5. a device reporting two cores renders a still frame automatically.
//
// Usage: node scripts/qa/run9-player-history.mjs [baseUrl]
// The server must already be running (npm run dev -- --host 127.0.0.1).

import { chromium } from 'playwright';

const BASE = process.argv[2] ?? process.env.GEEGLE_BASE ?? 'http://127.0.0.1:4319';
const browser = await chromium.launch();
const results = [];
const record = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

async function makePage(interactive, extraInit) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await context.addInitScript((settings) => {
    localStorage.setItem('geegle-library-notice-dismissed', 'true');
    localStorage.setItem('geegle-account-reminder-off', '1');
    localStorage.setItem('geegle-entry-ok', '1');
    sessionStorage.setItem('geegle-account-reminder-dismissed', '1');
    localStorage.setItem('geegle-startup-animation', 'off');
    if (settings) localStorage.setItem('geegle-appearance', JSON.stringify({ interactive: settings }));
  }, interactive);
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.__arcs = 0;
    const orig = CanvasRenderingContext2D.prototype.arc;
    CanvasRenderingContext2D.prototype.arc = function (...args) {
      window.__arcs += 1;
      return orig.apply(this, args);
    };
  });
  if (extraInit) await context.addInitScript(extraInit);
  await page.goto(`${BASE}/#games`, { waitUntil: 'networkidle' });
  await page.locator('[data-card-id]').first().waitFor({ state: 'visible', timeout: 20000 });
  return { context, page };
}

async function arcsPerSecond(page, ms = 1000) {
  return page.evaluate(async (wait) => {
    const start = window.__arcs;
    await new Promise((resolve) => setTimeout(resolve, wait));
    return window.__arcs - start;
  }, ms);
}

const particles = {
  enabled: true, preset: 'particles', intensity: 0.8, speed: 0.55,
  density: 0.6, cursor: true, opacity: 0.9, accent: '#9ca3af', background: null,
};

// --- A. Background pauses during a game and resumes after exit -----------------
{
  const { context, page } = await makePage(particles);
  await page.waitForTimeout(1200);
  const running = await arcsPerSecond(page);
  record('particles draw while the library is idle', running > 50, `${running} arc/s`);

  const baseHistoryLength = await page.evaluate(() => history.length);
  const search = page.locator('input[aria-label="Search games, apps and proxies"]');
  await search.fill('1 (Classic)');
  await search.press('Enter');
  await page.waitForTimeout(700);
  await page.locator('[data-card-id]').first().click();
  await page.waitForSelector('[data-game-player]', { timeout: 15000 });
  await page.waitForTimeout(1500);
  const during = await arcsPerSecond(page);
  const pausedAttr = await page.getAttribute('[data-interactive-background]', 'data-interactive-paused');
  record('background is paused during the game', during === 0 && pausedAttr === 'true', `${during} arc/s, paused=${pausedAttr}`);

  await page.locator('[data-player-exit]').click();
  await page.waitForSelector('[data-game-player]', { state: 'detached', timeout: 15000 });
  await page.waitForTimeout(700);
  const after = await arcsPerSecond(page);
  const resumed = await page.getAttribute('[data-interactive-background]', 'data-interactive-paused');
  record('background resumes after exit', after > 50 && resumed === 'false', `${after} arc/s, paused=${resumed}`);

  const historyAfterExit = await page.evaluate(() => history.state);
  record('exit leaves a library history entry, no player', historyAfterExit?.geegleView === 'library' && !historyAfterExit?.geeglePlayer, JSON.stringify(historyAfterExit));

  const cards = await page.locator('[data-card-id]').count();
  record('exit restores the searched library', cards > 0 && (await search.inputValue()) === '1 (Classic)', `${cards} cards`);

  // Exit consumes the player entry. The first launch leaves one consumed
  // forward entry, so length settles at base+1 and must stay there; before the
  // fix it grew by one on every cycle.
  const lengths = [await page.evaluate(() => history.length)];
  for (let cycle = 0; cycle < 2; cycle += 1) {
    await page.locator('[data-card-id]').first().click();
    await page.waitForSelector('[data-game-player]', { timeout: 15000 });
    await page.waitForTimeout(300);
    await page.locator('[data-player-exit]').click();
    await page.waitForSelector('[data-game-player]', { state: 'detached', timeout: 15000 });
    await page.waitForTimeout(500);
    lengths.push(await page.evaluate(() => history.length));
  }
  const stableLength = lengths.every((length) => length === lengths[0]) && lengths[0] <= baseHistoryLength + 1;
  record('repeated launch/exit does not grow history', stableLength, `base ${baseHistoryLength}, cycles ${lengths.join(',')}`);
  await context.close();
}

// --- B. Static preset draws no continuous frames ------------------------------
{
  const { context, page } = await makePage({ ...particles, preset: 'static' });
  await page.waitForTimeout(700);
  const before = await page.evaluate(() => window.__arcs);
  const still = await page.getAttribute('[data-interactive-background]', 'data-interactive-still');
  const tail = await arcsPerSecond(page, 2000);
  record('static preset reports still', still === 'true', `still=${still}`);
  record('static preset draws once, not continuously', before > 0 && tail === 0, `${before} initial arcs, ${tail} arcs over 2s`);
  await context.close();
}

// --- C. Browser Back closes only the player ----------------------------------
{
  const { context, page } = await makePage(particles);
  const search = page.locator('input[aria-label="Search games, apps and proxies"]');
  await search.fill('1 (Classic)');
  await search.press('Enter');
  await page.waitForTimeout(700);
  await page.locator('[data-card-id]').first().click();
  await page.waitForSelector('[data-game-player]', { timeout: 15000 });
  record('player opened for Back test', true);

  await page.goBack();
  await page.waitForTimeout(900);
  const playerGone = (await page.locator('[data-game-player]').count()) === 0;
  const cardsAfterBack = await page.locator('[data-card-id]').count();
  const searchAfterBack = await search.inputValue();
  const stateAfterBack = await page.evaluate(() => history.state);
  record('Back closes the player', playerGone);
  record('Back keeps the library and its search', cardsAfterBack > 0 && searchAfterBack === '1 (Classic)', `${cardsAfterBack} cards, search=${searchAfterBack}`);
  record('Back did not navigate to the landing page', stateAfterBack?.geegleView === 'library', JSON.stringify(stateAfterBack));

  await page.goForward();
  await page.waitForTimeout(700);
  const stateForward = await page.evaluate(() => history.state);
  const playerForward = await page.locator('[data-game-player]').count();
  record('Forward stays in the library without a ghost player', playerForward === 0 && stateForward?.geegleView === 'library' && !stateForward?.geeglePlayer, `${playerForward} players, ${JSON.stringify(stateForward)}`);

  await page.locator('[data-card-id]').first().click();
  await page.waitForSelector('[data-game-player]', { timeout: 15000 });
  await page.waitForTimeout(500);
  await page.locator('[data-player-exit]').click();
  await page.waitForSelector('[data-game-player]', { state: 'detached', timeout: 15000 });
  await page.waitForTimeout(500);
  const stateReopenExit = await page.evaluate(() => history.state);
  record('reopen and exit keeps history clean', stateReopenExit?.geegleView === 'library' && !stateReopenExit?.geeglePlayer, JSON.stringify(stateReopenExit));
  await context.close();
}

// --- D. Weak hardware gets a still frame automatically -----------------------
{
  const { context, page } = await makePage(particles, () => {
    Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 2 });
  });
  await page.waitForTimeout(700);
  const weak = await page.getAttribute('[data-interactive-background]', 'data-interactive-weak');
  const stillWeak = await page.getAttribute('[data-interactive-background]', 'data-interactive-still');
  const arcs = await arcsPerSecond(page, 1000);
  record('weak hardware renders a still frame', weak === 'true' && stillWeak === 'true' && arcs === 0, `weak=${weak}, still=${stillWeak}, ${arcs} arc/s`);
  await context.close();
}

await browser.close();
const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) process.exitCode = 1;
