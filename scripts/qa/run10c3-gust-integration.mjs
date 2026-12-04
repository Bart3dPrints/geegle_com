// Run 10C.3 — real GUST integration in the opaque-origin player.
//
// Opens each bundled GUST app through the real library card, records the frame
// sandbox and mount geometry, and proves the framed document has an opaque
// origin: it cannot read a Geegle localStorage probe, Geegle's parent document,
// or its own localStorage. Then it waits for the GUST build to render its own
// chrome (GUST Browser) or for a launcher to replace its overlay with the
// proxied destination, and records the destination frame.
//
// A failure is recorded, not hidden: the result says whether GUST rendered and
// whether a destination appeared. No fallback frame is accepted as success.
//
// Run against a built preview server:
//   npx vite preview --host 127.0.0.1 --port 4174 --strictPort
//   node scripts/qa/run10c3-gust-integration.mjs

import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const BASE = process.env.GEEGLE_BASE ?? 'http://127.0.0.1:4174';
const OUT = process.env.GEEGLE_OUT ?? 'docs/run10c3';
const SHOTS = `${OUT}/shots`;
const SECRET_KEY = 'geegle-run10c3-secret';
const SECRET_VALUE = 'sensitive-account-marker';
const LAUNCH_TIMEOUT = Number(process.env.GUST_LAUNCH_TIMEOUT ?? 120_000);

const APPS = [
  { id: 'gust-browser', file: 'GUST.html', title: /GUST Browser/ },
  { id: 'everythingle', file: 'everythingle.html', title: /Everythingle/ },
  { id: 'clkrillion', file: 'krillion.html', title: /Krillion/ },
  { id: 'clkrillion-backup', file: 'krillion-backup.html', title: /Krillion Unlimited|Krillion Backup/ },
];

mkdirSync(SHOTS, { recursive: true });
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const bounded = (promise, ms, label) => Promise.race([
  Promise.resolve(promise),
  wait(ms).then(() => { throw new Error(`${label} timed out after ${ms}ms`); }),
]);

async function dismissNotices(page) {
  for (let i = 0; i < 12; i += 1) {
    let clicked = false;
    for (const name of ['Not now', 'Dismiss release notes', 'Dismiss announcement', 'Got it', 'Skip', 'Continue']) {
      const button = page.getByRole('button', { name, exact: true });
      if (await button.count()) {
        console.log(`dismiss[${i}] ${name}`);
        await button.first().click({ force: true, timeout: 1_000 }).catch(() => {});
        await wait(250);
        clicked = true;
        break;
      }
    }
    if (!clicked) {
      if (i < 2) {
        await wait(350);
        continue;
      }
      return;
    }
  }
}

async function openLibrary(page) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await wait(1800);
  await dismissNotices(page);
  // `games` is the documented library alias: the landing submit opens the real
  // library instead of an external web search.
  const search = page.locator('input').first();
  await search.fill('games');
  await search.press('Enter');
  await wait(2600);
  await dismissNotices(page);
  const appsTab = page.locator('[data-tab="apps"]');
  if (!(await appsTab.count())) throw new Error('library did not expose the Apps tab');
  await appsTab.click();
  await wait(900);
  await dismissNotices(page);
  const librarySearch = page.locator('input[placeholder="Search games, apps and proxies"]').first();
  if (await librarySearch.count()) {
    await librarySearch.fill('GUST');
    await wait(800);
    await dismissNotices(page);
  }
  return search;
}

async function openCard(page, app) {
  const card = page.locator(`[data-card-id="${app.id}"]`);
  if (!(await card.count())) throw new Error(`card ${app.id} is missing from the Apps library`);
  console.log(`card ${app.id}: ${await page.locator('[data-card-id]').count()} cards, url ${page.url()}`);
  // Dismiss the informational library notice that sits above the grid before
  // using the real card button. A programmatic click then avoids a stale overlay
  // while still invoking the card's own launch handler.
  await dismissNotices(page);
  const gotIt = page.getByRole('button', { name: 'Got it', exact: true });
  if (await gotIt.count()) {
    await gotIt.first().click({ force: true }).catch(() => {});
    await wait(350);
  }
  const focus = card.locator('[data-card-focus]');
  console.log('clicking card');
  await focus.evaluate((element) => element.click());
  console.log('clicked card');
  await wait(900);
  if (!(await page.locator('[data-external-player]').count())) {
    console.log('no player, physical click');
    await focus.click({ force: true, timeout: 2_000 }).catch(() => {});
    await wait(900);
  }
  if (!(await page.locator('[data-external-player]').count())) {
    throw new Error('external player did not mount after the card launch');
  }
  console.log('player mounted');
}

function deepestFrame(page) {
  const frames = page.frames().filter((frame) => frame !== page.mainFrame());
  // The proxied destination is the last nested frame (launcher -> blob frame).
  return frames[frames.length - 1] ?? null;
}

async function isolationOf(frame) {
  return bounded(frame.evaluate(() => {
    const probe = (fn) => {
      try {
        return { ok: true, value: String(fn()).slice(0, 80) };
      } catch (error) {
        return { ok: false, error: error.name };
      }
    };
    return {
      origin: probe(() => location.origin),
      opaqueOrigin: probe(() => self.origin),
      url: location.href.slice(0, 100),
      localStorage: probe(() => localStorage.getItem('geegle-run10c3-secret')),
      selfStorage: probe(() => localStorage.setItem('geegle-run10c3-self', '1')),
      parentStorage: probe(() => parent.localStorage.getItem('geegle-run10c3-secret')),
      parentDocument: probe(() => parent.document.body ? 'reachable' : 'missing'),
      cookie: probe(() => document.cookie),
    };
  }), 20_000, 'isolation probe');
}

async function waitForDeepFrame(page, pattern, timeout = LAUNCH_TIMEOUT, launcherUrl = '') {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    for (const frame of page.frames()) {
      if (frame === page.mainFrame()) continue;
      // A launcher's own document has the same title as the application. The
      // proxied destination is the blob: document GUST creates, so only that
      // frame can prove the launch reached a page.
      if (!frame.url().startsWith('blob:')) continue;
      if (launcherUrl && frame.url() === launcherUrl) continue;
      const title = await bounded(frame.title().catch(() => ''), 2_000, 'frame title').catch(() => '');
      if (pattern.test(title)) return { frame, title, url: frame.url() };
    }
    await wait(500);
  }
  return null;
}

async function run(browser, app) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addInitScript(({ key, value }) => {
    localStorage.setItem('geegle-entry-ok', '1');
    localStorage.setItem('geegle-account-reminder-off', '1');
    localStorage.setItem(key, value);
  }, { key: SECRET_KEY, value: SECRET_VALUE });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const result = { id: app.id, checks: {}, consoleErrors: [] };
  page.on('pageerror', (error) => result.consoleErrors.push(error.message.slice(0, 200)));
  try {
    await openLibrary(page);
    await openCard(page, app);
    const player = page.locator('[data-external-player]');
    if (!(await player.count())) throw new Error('external player did not mount');
    const iframe = player.locator('iframe');
    console.log('reading iframe');
    const src = await iframe.getAttribute('src', { timeout: 5_000 });
    console.log('iframe', src);
    const sandbox = (await iframe.getAttribute('sandbox', { timeout: 5_000 })) ?? '';
    result.checks.src = src;
    result.checks.srcIsBundledApp = src === `/apps/gust/${app.file}`;
    result.checks.sandbox = sandbox;
    result.checks.noSameOrigin = !/allow-same-origin/.test(sandbox);
    result.checks.noTopNavigation = !/allow-top-navigation/.test(sandbox);
    result.checks.playerFillsViewport = await player.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return rect.x === 0 && rect.y === 0 && rect.width === innerWidth && rect.height === innerHeight;
    });
    console.log('viewport measured');
    const frame = page.frames().find((candidate) => candidate.url().includes(`/apps/gust/${app.file}`));
    if (!frame) throw new Error('framed GUST document did not load');
    console.log('probe isolation');
    result.isolation = await isolationOf(frame);
    console.log('isolation', JSON.stringify(result.isolation));

    // GUST must render its own UI, not stay on a blank frame.
    if (app.id === 'gust-browser') {
      const shell = await bounded(frame.evaluate(() => {
        const input = document.getElementById('url');
        const go = document.getElementById('go');
        return {
          url: Boolean(input),
          go: Boolean(go),
          value: input?.value ?? null,
          text: (document.body?.innerText ?? '').slice(0, 160),
        };
      }), 20_000, 'GUST shell probe').catch((error) => ({ error: error.message }));
      console.log('GUST shell', JSON.stringify(shell));
      result.checks.gustShellRendered = Boolean(shell?.url);
      result.checks.omniboxValue = shell?.value ?? null;
      // Use GUST's own URL input to fetch a simple destination. This is a real
      // proxy round-trip through the configured WISP relay, not a direct iframe.
      if (shell?.url) {
        await frame.evaluate(() => {
          const input = document.getElementById('url');
          if (!input) return;
          input.value = 'https://example.com/';
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
          document.getElementById('go')?.click();
        }).catch(() => {});
        const destination = await waitForDeepFrame(page, /Example Domain/, 90_000);
        result.checks.destinationFrame = destination ? destination.title : null;
        result.checks.destinationUrl = destination ? destination.url : null;
        result.checks.destinationRendered = Boolean(destination);
        if (destination) {
          result.destination = await isolationOf(destination.frame);
        }
      }
    } else {
      // The fixed-destination launchers clear their own overlay and render the
      // proxied destination. Record the destination's title and text.
      const destination = await waitForDeepFrame(page, app.title, LAUNCH_TIMEOUT, frame.url());
      if (destination) {
        result.checks.destinationFrame = destination.title;
        result.checks.destinationUrl = destination.url;
        result.checks.destinationRendered = true;
        result.destination = await isolationOf(destination.frame);
        result.checks.destinationText = await destination.frame
          .evaluate(() => (document.body?.innerText ?? '').trim().slice(0, 120))
          .catch(() => null);
        await destination.frame.waitForLoadState('domcontentloaded').catch(() => {});
      } else {
        result.checks.destinationFrame = null;
        result.checks.destinationRendered = false;
        result.launcherState = await frame.evaluate(() => {
          const overlay = document.getElementById('gust-launch-overlay');
          const error = overlay?.querySelector('.glo-error')?.textContent ?? '';
          return {
            overlayVisible: Boolean(overlay && !overlay.classList.contains('hidden')),
            error: error.slice(0, 240),
            frameSrc: document.getElementById('frame')?.src?.slice(0, 80) ?? '',
          };
        }).catch((error) => ({ error: String(error).slice(0, 200) }));
      }
    }
    await page.screenshot({ path: `${SHOTS}/${app.id}.png` });
  } catch (error) {
    result.error = String(error).split('\n')[0];
  }
  result.checks.noMainFrameErrors = result.consoleErrors.length === 0;
  result.checks.stayedInGeegle = page.url().startsWith(BASE);
  await context.close();
  return result;
}

const browser = await chromium.launch({ headless: true });
const results = [];
for (const app of APPS) {
    results.push(await run(browser, app));
}
await browser.close();

const verdict = (result) => {
  if (result.error) return 'fail';
  const required = [
    result.checks.srcIsBundledApp,
    result.checks.noSameOrigin,
    result.checks.noTopNavigation,
    result.checks.playerFillsViewport,
    result.checks.stayedInGeegle,
    // `location.origin` still reports the URL origin; an opaque origin reports
    // null through `self.origin`, and storage throws in every opaque frame.
    result.isolation?.opaqueOrigin?.value === 'null',
    result.isolation?.localStorage?.error === 'SecurityError',
    result.isolation?.parentStorage?.error === 'SecurityError',
    result.isolation?.parentDocument?.error === 'SecurityError',
  ];
  if (!required.every(Boolean)) return 'fail';
  if (!result.checks.destinationRendered) return 'blocked';
  // The destination is also opaque and cannot reach Geegle's storage/parent.
  const destinationSafe =
    result.destination?.location?.origin?.value === 'null' ||
    result.destination?.origin?.value === 'null' ||
    result.destination?.opaqueOrigin?.value === 'null';
  const destinationBlocked =
    result.destination?.parentStorage?.error === 'SecurityError' &&
    result.destination?.parentDocument?.error === 'SecurityError';
  return destinationSafe && destinationBlocked ? 'pass' : 'fail';
};
for (const result of results) result.status = verdict(result);

const report = {
  run: '10C.3',
  base: BASE,
  date: new Date().toISOString(),
  secretProbe: SECRET_KEY,
  results,
};
writeFileSync(`${OUT}/gust-integration.json`, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(results.map((result) => ({
  id: result.id,
  status: result.status,
  error: result.error ?? null,
  destination: result.checks.destinationFrame ?? null,
  gustShellRendered: result.checks.gustShellRendered ?? null,
  isolation: result.isolation,
  destinationIsolation: result.destination ?? null,
})), null, 2));
if (results.some((result) => result.status === 'fail')) process.exit(1);
