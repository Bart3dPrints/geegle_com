// Verify the file:// build: open dist-local/index.html straight from disk in
// Chromium, Firefox and WebKit, then check that the library actually renders,
// that a local game launches from its catalog card, and that no page script
// failed. A rendered shell alone is not enough: the game frame must resolve to
// a file that exists next to the document.
//
//   bun run build:local
//   node scripts/qa/run91-file-check.mjs [chromium|firefox|webkit]

import { chromium, firefox, webkit } from 'playwright';
import { pathToFileURL } from 'node:url';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const url = pathToFileURL(join(process.cwd(), 'dist-local', 'index.html')).href;
const outDir = join(process.cwd(), 'docs', 'run91', 'local-file');
mkdirSync(outDir, { recursive: true });

const engines = { chromium, firefox, webkit };
const only = process.argv[2];
const results = [];

/** Modals that appear once per visitor and intercept clicks. */
async function dismissOverlays(page) {
  for (const name of [/continue as guest/i, /^got it$/i]) {
    const button = page.getByRole('button', { name });
    if (await button.count()) {
      await button.first().click({ timeout: 2000 }).catch(() => {});
      await page.waitForTimeout(250);
    }
  }
}

for (const [name, engine] of Object.entries(engines)) {
  if (only && only !== name) continue;
  const browser = await engine.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const shellErrors = [];
  const gameErrors = [];
  const failed = [];
  // Only the shell phase proves the local build works. Once a game is opened,
  // its own missing assets are catalog-content problems: the same file 404s
  // when the site is served over http (e.g. the "1" game has no /js/main.js).
  let launched = false;
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const from = message.location().url ?? '';
    (launched || from.includes('/games/') ? gameErrors : shellErrors).push(message.text());
  });
  page.on('pageerror', (error) => {
    const text = `pageerror: ${error.message}`;
    const stack = error.stack ?? '';
    const fromShell = stack.includes(url + ':') || !launched;
    (fromShell ? shellErrors : gameErrors).push(text);
  });
  page.on('requestfailed', (request) => {
    // Only requests the page serves itself must work from disk. Cross-origin
    // services (Supabase, embedded games' own CDNs) are expected to be absent.
    if (request.url().startsWith('file:')) {
      const entry = `${request.url()} (${request.failure()?.errorText ?? 'failed'})`;
      if (launched) gameErrors.push(entry);
      else failed.push(entry);
    }
  });

  await page.addInitScript(() => {
    try {
      localStorage.setItem('geegle-library-notice-dismissed', 'true');
      localStorage.setItem('geegle-account-reminder-off', '1');
      sessionStorage.setItem('geegle-account-reminder-dismissed', '1');
    } catch { /* storage may be unavailable on file:// */ }
  });

  const result = {
    engine: name,
    url,
    landingRendered: false,
    cards: 0,
    launched: null,
    frameFileExists: false,
    shellErrors: [],
    gameErrors: [],
    failedRequests: [],
  };

  try {
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForTimeout(2500);
    result.landingRendered = (await page.locator('#root').innerText()).includes('Geegle');
    await page.screenshot({ path: join(outDir, `${name}.png`) });

    await dismissOverlays(page);

    // The real library flow: search from the landing page.
    await page.getByRole('combobox', { name: /search the web/i }).fill('games');
    await page.getByRole('button', { name: /geegle search/i }).click({ timeout: 8000 });
    await page.waitForSelector('[data-card]', { timeout: 15000 }).catch(() => {});
    await dismissOverlays(page);
    result.cards = await page.locator('[data-card]').count();

    if (result.cards > 0) {
      // The card's first button is its launch control (aria-label "Play …").
      launched = true;
      await page.locator('[data-card]').first().getByRole('button').first().click({ timeout: 8000 });
      await page.waitForTimeout(3000);
      const frame = page.locator('iframe').first();
      if (await frame.count()) {
        result.launched = await frame.getAttribute('src');
        if (result.launched) {
          const resolved = new URL(result.launched, url);
          result.frameFileExists = existsSync(decodeURIComponent(resolved.pathname));
        }
      }
      await page.screenshot({ path: join(outDir, `${name}-game.png`) });
    }
  } catch (error) {
    result.error = error instanceof Error ? error.message.split('\n')[0] : String(error);
  }

  result.shellErrors = [...new Set(shellErrors)].slice(0, 10);
  result.gameErrors = [...new Set(gameErrors)].slice(0, 10);
  result.failedRequests = [...new Set(failed)].slice(0, 10);
  results.push(result);
  await browser.close();
}

console.log(JSON.stringify(results, null, 2));

const bad = results.filter(
  (result) =>
    !result.landingRendered ||
    result.cards === 0 ||
    !result.frameFileExists ||
    result.shellErrors.length > 0 ||
    result.failedRequests.length > 0,
);
process.exit(bad.length === 0 ? 0 : 1);
