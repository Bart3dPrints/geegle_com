// Run 12: real GUST application launches through the Geegle player.
//
// The four cards are opened the way a visitor opens them (library -> apps ->
// card -> guest), and an application is only counted as usable when the
// destination document inside the player has real content and controls. Prints
// one line per launch. Usage: node scripts/qa/run12-apps.mjs [baseUrl]
//
// The GUST proxy needs a second origin (see src/lib/externalFrame.ts), so start
// the shell with VITE_GUST_APP_ORIGIN pointing at a second dev server:
//   npm run dev -- --port 5174
//   VITE_GUST_APP_ORIGIN=http://127.0.0.1:5174 npm run dev
import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';

const base = process.argv[2] ?? 'http://127.0.0.1:5173';
const outDir = '/tmp/geegle-run12';
const SCHEDULE = [
  { app: 'Everythingle', viewports: [[1440, 900], [1366, 768], [1024, 600], [390, 844]] },
  { app: 'Krillion', viewports: [[1440, 900], [1366, 768], [1024, 600], [390, 844]] },
  { app: 'Krillion Backup', viewports: [[1440, 900]] },
  { app: 'GUST Browser', viewports: [[1440, 900]] },
];

await mkdir(outDir, { recursive: true });
const browser = await chromium.launch({ headless: true });
const report = [];

/**
 * The destination document: the frame GUST mounts inside the player. It is a
 * blob: document for a remote destination and an about:srcdoc document for the
 * GUST Browser's own start page, so both count.
 */
async function destination(page) {
  return page.frames().find((frame) =>
    frame.url().startsWith('blob:') || frame.url() === 'about:srcdoc');
}

/** The GUST application document itself. */
async function application(page) {
  return page.frames().find((frame) => /\/apps\/gust\//.test(frame.url()));
}

/** True once GUST's own launch overlay has left the screen. */
async function overlayGone(page) {
  const frame = await application(page);
  if (!frame) return false;
  return frame
    .evaluate(() => {
      const overlay = document.getElementById('overlay');
      const launch = document.getElementById('gust-launch-overlay');
      return Boolean(overlay?.classList.contains('hidden') && !launch);
    })
    .catch(() => false);
}

async function enterLibrary(page) {
  await page.goto(base + '/', { waitUntil: 'networkidle', timeout: 90_000 });
  await page.waitForTimeout(500);
  // The landing page hands the visitor to the library through its search
  // field; a build that opens straight into the library has no landing.
  const field = page.getByRole('combobox', { name: /search the web/i }).first();
  if (await field.count()) {
    await field.fill('games');
    await field.press('Enter');
  }
  await page.waitForFunction(
    () => !document.querySelector('main')?.classList.contains('invisible'),
    null,
    { timeout: 30_000 },
  );
  await page.getByRole('button', { name: /^got it$/i }).first().click({ timeout: 5_000 }).catch(() => undefined);
  await page.locator('[data-tab="apps"]').first().click({ timeout: 10_000 });
  await page.waitForTimeout(400);
}

for (const { app, viewports } of SCHEDULE) {
  for (const [width, height] of viewports) {
    const context = await browser.newContext({ viewport: { width, height } });
    await context.addInitScript(() => {
      try {
        localStorage.setItem('geegle-entry-ok', '1');
        localStorage.setItem('geegle-library-notice-dismissed', '1');
        localStorage.setItem('geegle-announcement-dismissed:guest', '1');
      } catch { /* blocked */ }
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(`page: ${String(error).slice(0, 180)}`));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(`console: ${message.text().slice(0, 180)}`);
    });
    await enterLibrary(page);
    const card = page.locator('[data-card-id]').filter({ hasText: app }).first();
    const entry = { app, viewport: `${width}x${height}`, found: Boolean(await card.count()) };
    if (!entry.found) {
      console.log(JSON.stringify({ ...entry, errors }));
      report.push(entry);
      await context.close();
      continue;
    }
    const started = Date.now();
    let firstRequestMs = -1;
    page.on('request', (request) => {
      if (firstRequestMs < 0 && /\/apps\/gust\//.test(request.url())) firstRequestMs = Date.now() - started;
    });
    await card.click();
    const guest = page.getByRole('button', { name: /continue as guest/i }).first();
    if (await guest.count()) await guest.click({ timeout: 5_000 }).catch(() => undefined);
    entry.playerVisibleMs = await page
      .waitForSelector('[data-external-player]', { timeout: 20_000 })
      .then(() => Date.now() - started)
      .catch(() => -1);
    // Usable: the destination document has controls and text, not just a frame.
    let usableMs = -1;
    for (let waited = 0; waited < 30_000; waited += 250) {
      const inner = await destination(page);
      if (inner) {
        const state = await inner
          .evaluate(() => ({
            interactive: document.querySelectorAll('button, a, [role=button], input').length,
            text: (document.body.innerText ?? '').replace(/\s+/g, ' ').trim().length,
          }))
          .catch(() => null);
        if (state && state.interactive > 0 && state.text > 40) {
          usableMs = Date.now() - started;
          entry.destinationText = (await inner.evaluate(
            () => (document.body.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 120),
          )) ?? null;
          entry.destinationControls = state.interactive;
          break;
        }
      }
      await page.waitForTimeout(250);
    }
    entry.requestMs = firstRequestMs;
    entry.usableMs = usableMs;
    // Screenshot only once GUST's own launch overlay is gone, so the image
    // shows the destination instead of a loading notice.
    for (let waited = 0; waited < 20_000 && usableMs > 0; waited += 250) {
      if (await overlayGone(page)) {
        entry.overlayGoneMs = Date.now() - started;
        break;
      }
      await page.waitForTimeout(250);
    }
    entry.brokenImages = await page.evaluate(() =>
      [...document.querySelectorAll('iframe')].filter((frame) => !frame.getAttribute('src')).length);
    await page.screenshot({ path: `${outDir}/app-${app.replace(/\W+/g, '-').toLowerCase()}-${width}x${height}.png` });
    const back = page.getByRole('button', { name: /back to library/i }).first();
    entry.exit = Boolean(await back.count());
    if (entry.exit) await back.click({ timeout: 5_000 }).catch(() => undefined);
    await page.waitForTimeout(400);
    entry.backToLibrary = await page.evaluate(() =>
      Boolean(document.querySelector('[data-tab="apps"]') && !document.querySelector('[data-external-player]')));
    entry.errors = errors.filter((line) => !/content security policy|favicon|icon-192|apple-touch/i.test(line)).slice(0, 6);
    console.log(JSON.stringify(entry));
    report.push(entry);
    await context.close();
  }
}

await browser.close();
await writeFile(`${outDir}/apps.json`, JSON.stringify(report, null, 2));
