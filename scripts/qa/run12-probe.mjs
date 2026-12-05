// Run 12 browser probe.
//
// Reproducible measurement of what the owner reported: the GUST-backed cards
// (GUST Browser, Everythingle, Krillion, Krillion Backup) take too long to open,
// and parts of the interface render incorrectly.
//
// Usage: node scripts/qa/run12-probe.mjs [baseUrl] [outDir]
// Requires the dev server (or a built preview) to be running.

import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';

const base = process.argv[2] ?? 'http://127.0.0.1:5173';
const outDir = process.argv[3] ?? '/tmp/geegle-run12';
const VIEWPORTS = [
  { name: 'desktop-1440x900', width: 1440, height: 900 },
  { name: 'chromebook-1366x768', width: 1366, height: 768 },
  { name: 'small-1024x600', width: 1024, height: 600 },
  { name: 'mobile-390x844', width: 390, height: 844 },
];
const APPS = ['Everythingle', 'Krillion', 'Krillion Backup', 'GUST Browser'];

await mkdir(outDir, { recursive: true });
const browser = await chromium.launch({ headless: true });
const report = { base, startedAt: new Date().toISOString(), viewports: [], apps: [] };

async function newPage(viewport) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
  });
  // The entry gate is a convenience screen, not access control: its own
  // persisted flag and the once-per-visit notice are dismissed up front.
  await context.addInitScript(() => {
    try {
      localStorage.setItem('geegle-entry-ok', '1');
      localStorage.setItem('geegle-library-notice-dismissed', '1');
      localStorage.setItem('geegle-announcement-dismissed:guest', '1');
    } catch { /* storage blocked */ }
  });
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 400));
  });
  page.on('pageerror', (error) => pageErrors.push(String(error).slice(0, 400)));
  page.on('requestfailed', (request) => {
    failedRequests.push({ url: request.url().slice(0, 200), error: request.failure()?.errorText ?? '' });
  });
  page.on('dialog', (dialog) => {
    pageErrors.push(`unexpected native ${dialog.type()}(): ${dialog.message().slice(0, 200)}`);
    void dialog.dismiss();
  });
  return { context, page, consoleErrors, pageErrors, failedRequests };
}

async function openLibrary(page) {
  await page.goto(base + '/', { waitUntil: 'networkidle', timeout: 90_000 });
  const field = page.getByRole('combobox', { name: /search the web/i }).first();
  await field.fill('games');
  await field.press('Enter');
  await page.waitForFunction(
    () => !document.querySelector('main')?.classList.contains('invisible'),
    null,
    { timeout: 30_000 },
  );
  // The once-per-visit library notice covers the catalog until dismissed.
  await page.getByRole('button', { name: /^got it$/i }).first().click({ timeout: 5_000 }).catch(() => undefined);
  await page.waitForTimeout(400);
}

async function inspectLayout(page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const hidden = [...document.querySelectorAll('button, a, h1, h2, p, span, img')]
      .filter((node) => {
        const rect = node.getBoundingClientRect();
        if (rect.width < 2 || rect.height < 2) return false;
        const style = getComputedStyle(node);
        return style.visibility === 'hidden' || Number(style.opacity) < 0.05;
      })
      .slice(0, 12)
      .map((node) => ({
        tag: node.tagName,
        text: (node.textContent ?? '').trim().slice(0, 60),
        opacity: getComputedStyle(node).opacity,
        visibility: getComputedStyle(node).visibility,
      }));
    const clipped = [...document.querySelectorAll('button, h1, h2, img')]
      .filter((node) => node.scrollWidth > node.clientWidth + 2 && node.clientWidth > 0)
      .slice(0, 10)
      .map((node) => (node.textContent ?? node.getAttribute('alt') ?? '').trim().slice(0, 60));
    return {
      scrollWidth: doc.scrollWidth,
      innerWidth: window.innerWidth,
      scrollHeight: doc.scrollHeight,
      horizontalOverflow: doc.scrollWidth > window.innerWidth + 1,
      hidden,
      clipped,
      brokenImages: [...document.images]
        .filter((image) => image.complete && image.naturalWidth === 0)
        .map((image) => image.currentSrc.slice(-90))
        .slice(0, 10),
    };
  });
}

for (const viewport of VIEWPORTS) {
  const { context, page, consoleErrors, pageErrors, failedRequests } = await newPage(viewport);
  const entry = { viewport: viewport.name };
  try {
    await openLibrary(page);
    entry.landingShot = `landing-${viewport.name}.png`;
    await page.screenshot({ path: `${outDir}/library-${viewport.name}.png` });
    entry.library = await inspectLayout(page);
    await page.locator('[data-tab="apps"]').first().click();
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${outDir}/apps-${viewport.name}.png` });
    entry.appsGrid = await inspectLayout(page);
    entry.appCards = await page.evaluate(() =>
      [...document.querySelectorAll('[data-card-id], [data-game-card]')].map((node) =>
        (node.getAttribute('data-card-id') ?? node.textContent ?? '').trim().slice(0, 40)).slice(0, 30));
  } catch (error) {
    entry.error = String(error).slice(0, 500);
  }
  entry.consoleErrors = consoleErrors.slice(0, 15);
  entry.pageErrors = pageErrors.slice(0, 15);
  entry.failedRequests = failedRequests.slice(0, 15);
  report.viewports.push(entry);
  await context.close();
}

// Open each bundled app once at the desktop size and record honest timings.
for (let run = 0; run < 3; run += 1) {
  const { context, page, consoleErrors, pageErrors, failedRequests } =
    await newPage(VIEWPORTS[0]);
  const pass = { pass: run + 1, apps: [] };
  try {
    await openLibrary(page);
    await page.locator('[data-tab="apps"]').first().click();
    await page.waitForTimeout(500);
    for (const name of APPS) {
      const measurement = { app: name };
      const card = page.locator('[data-card-id]').filter({ hasText: name }).first();
      if (!(await card.count())) {
        measurement.found = false;
        pass.apps.push(measurement);
        continue;
      }
      measurement.found = true;
      const started = Date.now();
      const requested = { start: -1, end: -1, bytes: 0 };
      const onRequest = (request) => {
        if (!/\/apps\/gust\//.test(request.url())) return;
        if (requested.start < 0) requested.start = Date.now() - started;
      };
      const onFinished = (request) => {
        if (!/\/apps\/gust\//.test(request.url())) return;
        requested.end = Date.now() - started;
        requested.bytes = Number(request.headers()['content-length'] ?? 0);
      };
      page.on('request', onRequest);
      page.on('requestfinished', onFinished);
      await card.click();
      measurement.playerVisibleMs = await page
        .waitForSelector('[data-external-player]', { timeout: 30_000 })
        .then(() => Date.now() - started)
        .catch(() => -1);
      measurement.readyMs = await page
        .waitForFunction(() => {
          const player = document.querySelector('[data-external-player]');
          const frame = player?.querySelector('iframe');
          return Boolean(frame) && !player?.querySelector('.animate-spin');
        }, null, { timeout: 60_000 })
        .then(() => Date.now() - started)
        .catch(() => -1);
      // The child document's own readyState, read inside its frame: the parent
      // frame's "load" event is not proof that the application started.
      measurement.frameInteractiveMs = await (async () => {
        for (let waited = 0; waited < 30_000; waited += 250) {
          const frames = page.frames().filter((frame) => /\/apps\/gust\//.test(frame.url()));
          for (const frame of frames) {
            const ready = await frame
              .evaluate(() => document.readyState !== 'loading')
              .catch(() => false);
            if (ready) return Date.now() - started;
          }
          await page.waitForTimeout(250);
        }
        return -1;
      })();
      measurement.documentRequest = requested;
      page.off('request', onRequest);
      page.off('requestfinished', onFinished);
      measurement.frame = await page.evaluate(() => {
        const player = document.querySelector('[data-external-player]');
        const frame = player?.querySelector('iframe');
        return {
          src: frame?.getAttribute('src') ?? null,
          kind: player?.getAttribute('data-frame-kind') ?? null,
          sandbox: frame?.getAttribute('sandbox') ?? null,
          slowNotice: Boolean(player?.textContent?.match(/taking longer|did not answer/i)),
        };
      });
      await page.screenshot({ path: `${outDir}/app-${name.replace(/\W+/g, '-').toLowerCase()}-pass${run + 1}.png` });
      measurement.frameTitle = await (async () => {
        const frame = page.frames().find((candidate) => /\/apps\/gust\//.test(candidate.url()));
        if (!frame) return null;
        return { url: frame.url(), title: await frame.title().catch(() => null) };
      })();
      await page.getByRole('button', { name: /back to library/i }).first().click({ timeout: 5_000 }).catch(() => undefined);
      await page.waitForTimeout(500);
      measurement.backToLibrary = await page.evaluate(() =>
        Boolean(document.querySelector('main') && !document.querySelector('[data-external-player]')));
      pass.apps.push(measurement);
    }
  } catch (error) {
    pass.error = String(error).slice(0, 600);
  }
  pass.consoleErrors = consoleErrors.slice(0, 20);
  pass.pageErrors = pageErrors.slice(0, 20);
  pass.failedRequests = failedRequests.slice(0, 20);
  report.apps.push(pass);
  await context.close();
}

await browser.close();
await writeFile(`${outDir}/report.json`, JSON.stringify(report, null, 2));
const summary = report.apps.map((pass) => ({
  pass: pass.pass,
  error: pass.error,
  apps: (pass.apps ?? []).map((app) => ({
    app: app.app, found: app.found, playerVisibleMs: app.playerVisibleMs,
    readyMs: app.readyMs, frameInteractiveMs: app.frameInteractiveMs,
    request: app.documentRequest, frame: app.frame, title: app.frameTitle, back: app.backToLibrary,
  })),
  pageErrors: pass.pageErrors,
  consoleErrors: pass.consoleErrors,
}));
console.log(JSON.stringify({ viewports: report.viewports.map((v) => ({ viewport: v.viewport, error: v.error, library: v.library, appsGrid: v.appsGrid, pageErrors: v.pageErrors, consoleErrors: v.consoleErrors, failedRequests: v.failedRequests })), apps: summary }, null, 2));
