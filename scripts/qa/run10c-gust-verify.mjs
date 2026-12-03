// Run 10C — verify the owner-supplied GUST launchers as standalone files.
//
// The supplied documents are complete GUST Browser v4.0 builds with a
// fixed-destination auto-launch bootstrap. This harness opens each one from a
// real file:// URL in Chromium, waits for the launcher's own success condition
// (a blob:-backed frame after GUST's proxy produced a page), records the
// geometry and chrome state, plays one observable interaction per destination,
// and then proves the failure path does not fall back to a direct frame.
//
// It does not install anything into Geegle and it is not evidence that Geegle
// launches a destination through GUST: that adoption is BLOCKED (see
// docs/run10c/gust-assessment.md).

import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { chromium } from 'playwright';

const dir = process.env.GUST_DIR ?? '/Users/hobartwang/Downloads/freebuff-gust-kriion-everythingle';
const outDir = process.env.GUST_OUT ?? 'docs/run10c/apps';
const engine = process.env.GUST_ENGINE ?? 'chromium';
const only = process.env.GUST_ONLY;
const timeout = Number(process.env.GUST_TIMEOUT ?? 110_000);

const apps = [
  {
    file: 'everythingle-gust.html',
    label: 'Everythingle',
    title: /Everythingle/,
    interact: async (frame) => {
      const link = frame.locator('a', { hasText: /Wordle Unlimited/i }).first();
      await link.click({ timeout: 20_000 });
      await frame.waitForLoadState('domcontentloaded').catch(() => {});
      await frame.waitForFunction(
        () => /wordle/i.test(location.pathname) || document.title.toLowerCase().includes('wordle'),
        null,
        { timeout: 30_000 },
      );
      const typed = await frame.evaluate(() => {
        const rows = document.querySelectorAll('div[class*="row"], div[class*="Row"]');
        return { rows: rows.length, title: document.title };
      });
      return { step: 'Wordle opened', ...typed, url: frame.url().slice(0, 80) };
    },
  },
  {
    file: 'krillion-gust.html',
    label: 'Krillion',
    title: /Krillion/,
    interact: async (frame) => {
      const start = frame.getByText(/DIVE IN|BEGIN DESCENT/i).first();
      if (!(await start.count())) return { step: 'no start control', text: (await frame.textContent('body'))?.slice(0, 120) };
      const before = await frame.textContent('body');
      await start.click({ timeout: 20_000 });
      await frame.waitForFunction(
        (text) => !document.body || document.body.innerText !== text,
        before,
        { timeout: 20_000 },
      ).catch(() => {});
      const text = (await frame.textContent('body')) ?? '';
      return { step: 'start pressed', prompt: /PROMPT\s*\d\s*(\/|OF)\s*\d/i.exec(text)?.[0] ?? null };
    },
  },
  {
    file: 'krillion-backup-gust.html',
    label: 'Krillion Backup',
    title: /Krillion/i,
    interact: async (frame) => {
      const start = frame.getByText(/DIVE IN/i).first();
      if (!(await start.count())) return { step: 'no start control', text: (await frame.textContent('body'))?.slice(0, 120) };
      const before = await frame.textContent('body');
      await start.click({ timeout: 20_000 });
      await frame.waitForFunction(
        (text) => !document.body || document.body.innerText !== text,
        before,
        { timeout: 20_000 },
      ).catch(() => {});
      const text = (await frame.textContent('body')) ?? '';
      return { step: 'DIVE IN pressed', prompt: /PROMPT\s*\d\s*(\/|OF)\s*\d/i.exec(text)?.[0] ?? null };
    },
  },
];

const results = [];
const markup = {
  hasDiscord: async (file) => {
    const { readFile } = await import('node:fs/promises');
    const html = await readFile(file, 'utf8');
    // Strict: the removed Discord Anywhere client stored a user token under
    // `dtoken` and called discord.com/api. A bare word match would flag
    // unrelated text, so only these markers count.
    return {
      bakedToken: /BAKED_TOKEN/.test(html),
      dtoken: /['"]dtoken['"]/.test(html),
      discordApi: /discord\.com\/api/.test(html),
      gateway: /gateway\.discord/i.test(html),
    };
  },
};

async function launch(browser, app) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const consoleErrors = [];
  const requests = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 200));
  });
  page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${String(error).slice(0, 200)}`));
  page.on('request', (request) => requests.push(request.url().slice(0, 160)));
  const url = pathToFileURL(path.join(dir, app.file)).href;
  const started = Date.now();
  const record = { file: app.file, label: app.label, url, checks: {} };
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    const deadline = Date.now() + timeout;
    let overlayState = null;
    while (Date.now() < deadline) {
      overlayState = await page.evaluate(() => {
        const overlay = document.getElementById('gust-launch-overlay');
        const frame = document.getElementById('frame');
        let src = '';
        try { src = frame?.src ?? ''; } catch { src = ''; }
        return {
          removed: !overlay,
          error: overlay?.classList.contains('error') ?? false,
          errorText: overlay?.querySelector('.glo-error')?.textContent ?? '',
          src,
          started: Boolean(window.__gustLaunchStarted),
          libcurl: typeof window.libcurl,
        };
      });
      if (overlayState.removed) break;
      await page.waitForTimeout(400);
    }
    record.checks.overlayCleared = Boolean(overlayState?.removed && !overlayState?.error);
    record.checks.overlaySeconds = Math.round((Date.now() - started) / 1000);
    record.checks.error = overlayState?.error ?? null;
    record.checks.errorText = overlayState?.errorText || null;
    record.checks.libcurl = overlayState?.libcurl ?? null;
    record.checks.frameSrcScheme = overlayState?.src?.split(':')[0] ?? null;

    const frameElement = page.locator('#frame');
    // GUST itself has a second iframe (a preview surface in its hidden UI); the
    // player frame is #frame, so the player is counted by that id.
    record.checks.oneFrame = (await page.locator('#frame').count()) === 1;
    record.checks.iframeTotal = await page.locator('iframe').count();
    record.checks.chromeHidden = await page.evaluate(() => {
      const hidden = (selector) => {
        const element = document.querySelector(selector);
        return !element || getComputedStyle(element).display === 'none' || getComputedStyle(element).visibility === 'hidden';
      };
      return {
        titlebar: hidden('.titlebar'),
        navbar: hidden('.navbar'),
        omnibox: hidden('#url'),
        overflow: getComputedStyle(document.body).overflow,
        scroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
        viewport: [innerWidth, innerHeight],
      };
    });
    const box = await frameElement.boundingBox().catch(() => null);
    record.checks.frameRect = box
      ? [Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height)]
      : null;
    record.checks.frameFillsViewport = Boolean(box && box.x === 0 && box.y === 0
      && Math.round(box.width) === 1280 && Math.round(box.height) === 800);

    if (record.checks.overlayCleared) {
      const frame = page.frames().find((candidate) => candidate !== page.mainFrame());
      record.checks.frameTitle = frame ? await frame.title().catch(() => null) : null;
      record.checks.frameTitleMatches = app.title.test(record.checks.frameTitle ?? '');
      if (frame) {
        await frame.waitForLoadState('domcontentloaded').catch(() => {});
        record.checks.interaction = await app.interact(frame).catch((error) => ({ error: String(error).slice(0, 300) }));
        record.checks.frameTitleAfter = await frame.title().catch(() => null);
      }
      await page.screenshot({ path: path.join(outDir, `gust-${app.file.replace('.html', '')}.png`) });
    } else {
      await page.screenshot({ path: path.join(outDir, `gust-${app.file.replace('.html', '')}-failure.png`) });
    }

    const destinationRequests = requests.filter((request) => /everythingle\.com|krillion\.cc|krillionunlimited\.org/.test(request));
    record.checks.directDestinationRequests = destinationRequests;
    record.checks.consoleErrors = consoleErrors.slice(0, 6);
    record.markup = await markup.hasDiscord(path.join(dir, app.file));
  } catch (error) {
    record.checks.harnessError = String(error).slice(0, 400);
    await page.screenshot({ path: path.join(outDir, `gust-${app.file.replace('.html', '')}-error.png`) }).catch(() => {});
  }
  await context.close();
  return record;
}

async function failurePath() {
  // With no reachable relay the launcher must show its own error and must not
  // fall back to a direct destination frame or a direct navigation. Offline
  // emulation and routeWebSocket did not block the relay in the first pass, so
  // this browser resolves every name to NOTFOUND: no socket can resolve.
  const browser = await chromium.launch({
    headless: true,
    args: ['--host-resolver-rules=MAP * ~NOTFOUND'],
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const requests = [];
  page.on('request', (request) => requests.push(request.url().slice(0, 160)));
  const url = pathToFileURL(path.join(dir, 'everythingle-gust.html')).href;
  const record = { test: 'relay blocked', url };
  const started = Date.now();
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    const deadline = Date.now() + timeout;
    let state = null;
    while (Date.now() < deadline) {
      state = await page.evaluate(() => {
        const overlay = document.getElementById('gust-launch-overlay');
        const frame = document.getElementById('frame');
        let src = '';
        try { src = frame?.src ?? ''; } catch { src = ''; }
        return {
          removed: !overlay,
          error: overlay?.classList.contains('error') ?? false,
          errorText: overlay?.querySelector('.glo-error')?.textContent ?? '',
          src,
          navigate: location.href,
        };
      });
      if (state.removed || state.error) break;
      await page.waitForTimeout(500);
    }
    record.errorShown = Boolean(state?.error);
    record.errorText = state?.errorText || null;
    record.removed = Boolean(state?.removed);
    record.overlaySeconds = Math.round((Date.now() - started) / 1000);
    record.remainedOnLauncher = /everythingle-gust\.html/.test(state?.navigate ?? '');
    record.frameSrcEmpty = !state?.src;
    record.directRequests = requests.filter((request) => /everythingle\.com/.test(request));
    record.iframeCount = await page.locator('iframe').count();
    await page.screenshot({ path: path.join(outDir, 'gust-relay-blocked.png') });
  } catch (error) {
    record.harnessError = String(error).slice(0, 400);
  }
  await context.close();
  await browser.close();
  return record;
}

async function main() {
  await mkdir(outDir, { recursive: true });
  const browserType = chromium;
  const browser = await browserType.launch({ headless: true });
  const selected = only ? apps.filter((app) => app.file.includes(only)) : apps;
  for (const app of selected) results.push(await launch(browser, app));
  if (!only) results.push(await failurePath());
  await browser.close();
  const summary = { engine, dir, ranAt: new Date().toISOString(), results };
  await writeFile(path.join(outDir, 'gust-verify.json'), `${JSON.stringify(summary, null, 2)}\n`);
  console.log(JSON.stringify(summary, null, 2));
  const failed = results.some((record) => record.checks
    && (record.checks.harnessError || !record.checks.overlayCleared
      || !record.checks.frameFillsViewport || !record.checks.oneFrame
      || record.checks.frameSrcScheme !== 'blob'));
  if (failed) process.exitCode = 1;
}

await main();
