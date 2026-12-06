#!/usr/bin/env node
// Run 12.8 production probe. It drives the real controls instead of reading
// source, so it can be pointed at the production URL after a deployment and at
// a production-shaped local build during development.
//
//   node scripts/qa/run128-production.mjs <url> [--expect=fallback|notice|any]
//
// fallback: a single-origin build must open https://everythingle.com/ directly
// notice:   the pre-repair production build must explain the missing second origin
// any:      only report what happened (the default)
//
// It always checks the official Krillion embed, which is independent of GUST.

import { chromium } from '@playwright/test';

const url = process.argv[2] ?? 'https://g8gkdg9rh3509290f2ljdfhvu4g5fuikwlf34590.onrender.com/';
const expectArg = process.argv.find((arg) => arg.startsWith('--expect='));
const expectation = expectArg?.slice('--expect='.length) ?? 'any';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const pageErrors = [];
const failedRequests = [];
page.on('pageerror', (error) => pageErrors.push(error.message));
page.on('response', (response) => {
  if (response.status() >= 400 && !/favicon/.test(response.url())) {
    failedRequests.push(`${response.status()} ${response.url().slice(0, 160)}`);
  }
});

async function dismissDialogs() {
  // The safety notice can appear after a card click and can cover the account
  // prompt. Dismiss that dialog first, then the prompt, so a forced click can
  // never land on the destination behind them.
  const safety = page
    .getByRole('dialog')
    .filter({ hasText: /Please wait if you see nothing/i })
    .first();
  if (await safety.isVisible().catch(() => false)) {
    await safety.getByRole('button', { name: /^Got it$/i }).click({ force: true }).catch(() => {});
    await sleep(300);
  }
  const release = page
    .getByRole('dialog')
    .filter({ hasText: /V1\.5\.0|NEW IN THIS RELEASE/i })
    .first();
  if (await release.isVisible().catch(() => false)) {
    await release.getByRole('button', { name: /^Not now$/i }).click({ force: true }).catch(() => {});
    await sleep(250);
  }
  const guest = page.getByRole('button', { name: /Continue as guest/i }).first();
  if (await guest.isVisible().catch(() => false)) {
    await guest.click({ force: true }).catch(() => {});
    await sleep(300);
  }
}

async function closePlayer() {
  const back = page.getByRole('button', { name: /Back to library/i }).first();
  if (await back.isVisible().catch(() => false)) {
    await back.click({ force: true }).catch(() => {});
  } else {
    await page.keyboard.press('Escape').catch(() => {});
  }
  await sleep(600);
}

async function openApps() {
  const search = page.getByRole('combobox').first();
  await search.waitFor({ timeout: 30_000 });
  await search.fill('games');
  await search.press('Enter');
  await sleep(1_200);
  await dismissDialogs();
  const close = page.locator('button[aria-label="Dismiss"], button[aria-label="Close"]');
  for (let index = 0; index < await close.count(); index += 1) {
    if (await close.nth(index).isVisible().catch(() => false)) {
      await close.nth(index).click({ force: true }).catch(() => {});
    }
  }
  await page.locator('[data-tab="apps"]').first().click();
  for (let attempt = 0; attempt < 10; attempt += 1) {
    await sleep(500);
    if (await page.locator('[data-card-id="everythingle"]').first().isVisible().catch(() => false)) return;
    await dismissDialogs();
    const close = page.locator('button[aria-label="Dismiss"], button[aria-label="Close"]');
    for (let index = 0; index < await close.count(); index += 1) {
      if (await close.nth(index).isVisible().catch(() => false)) {
        await close.nth(index).click({ force: true }).catch(() => {});
      }
    }
    const apps = page.locator('[data-tab="apps"]').first();
    if (await apps.isVisible().catch(() => false)) await apps.click({ force: true }).catch(() => {});
  }
  throw new Error('Apps cards did not render');
}

async function launch(cardId) {
  const card = page.locator(`[data-card-id="${cardId}"]`).first();
  await card.waitFor({ timeout: 15_000 });
  await card.getByRole('button').first().click();
  await sleep(900);
  await dismissDialogs();
  await sleep(700);
}

async function waitForFrame(pattern, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const frame = page.frames().find((candidate) => pattern.test(candidate.url()));
    if (frame) return frame;
    await sleep(200);
  }
  return null;
}

const report = { url, expectation, everythingle: null, krillion: null, pageErrors, failedRequests };
const KNOWN_DATABASE_GAPS = [
  /\/rpc\/geegle_game_rating_summary$/,
  /\/rpc\/geegle_visitor_count$/,
];

try {
  const shellStarted = Date.now();
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await openApps();
  report.shellReadyMs = Date.now() - shellStarted;
  report.everythingleCards = await page.locator('[data-card-id="everythingle"]').count();
  report.krillionCards = await page.locator('[data-card-id="clkrillion"]').count();

  const everythingleStarted = Date.now();
  await launch('everythingle');
  const notice = page.getByText(/does not configure that second origin/i).first();
  const noticeShown = await notice.waitFor({ timeout: 1_200 }).then(() => true).catch(() => false);
  const everythingleFrame = noticeShown ? null : await waitForFrame(/everythingle\.com/, 3_000);
  if (everythingleFrame) {
    const title = await everythingleFrame.title().catch(() => '');
    const images = await everythingleFrame.locator('img').count().catch(() => 0);
    report.everythingle = {
      mode: 'direct',
      frameMs: Date.now() - everythingleStarted,
      title,
      images,
      body: (await everythingleFrame.locator('body').innerText().catch(() => ''))
        .replace(/\s+/g, ' ')
        .slice(0, 180),
    };
    const game = everythingleFrame.getByText('Krillion Unlimited', { exact: true }).first();
    if (await game.count().catch(() => 0)) {
      await game.click({ force: true }).catch(() => {});
      await sleep(1_500);
      report.everythingle.game = {
        url: everythingleFrame.url().slice(0, 160),
        body: (await everythingleFrame.locator('body').innerText().catch(() => ''))
          .replace(/\s+/g, ' ')
          .slice(0, 180),
      };
    }
  } else {
    report.everythingle = {
      mode: 'notice',
      noticeMs: Date.now() - everythingleStarted,
      body: (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 420),
      frames: page.frames().map((frame) => frame.url().slice(0, 160)),
    };
  }
  await closePlayer();

  const krillionStarted = Date.now();
  await launch('clkrillion');
  const krillionFrame = await waitForFrame(/krillion\.cc\/embed/, 10_000);
  if (krillionFrame) {
    const title = await krillionFrame.title().catch(() => '');
    const begin = krillionFrame.getByText('BEGIN DESCENT', { exact: false }).first();
    const hasBegin = await begin.count();
    if (hasBegin) {
      await begin.click({ force: true }).catch(() => {});
      await sleep(2_500);
    }
    report.krillion = {
      mode: 'official-embed',
      frameMs: Date.now() - krillionStarted,
      title,
      began: Boolean(hasBegin),
      prompt: (await krillionFrame.locator('body').innerText().catch(() => ''))
        .replace(/\s+/g, ' ')
        .slice(0, 220),
    };
  } else {
    report.krillion = {
      mode: 'missing',
      frameMs: Date.now() - krillionStarted,
      body: (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 320),
      frames: page.frames().map((frame) => frame.url().slice(0, 160)),
    };
  }

  const failures = [];
  const knownDatabaseGaps = failedRequests.filter((request) =>
    KNOWN_DATABASE_GAPS.some((pattern) => pattern.test(request)),
  );
  const unexpectedFailedRequests = failedRequests.filter((request) => !knownDatabaseGaps.includes(request));
  report.knownDatabaseGaps = knownDatabaseGaps;
  report.unexpectedFailedRequests = unexpectedFailedRequests;
  if (pageErrors.length) failures.push(`${pageErrors.length} page error(s)`);
  if (unexpectedFailedRequests.length) {
    failures.push(`${unexpectedFailedRequests.length} unexpected failed request(s)`);
  }
  if (report.everythingleCards !== 1) failures.push('Everythingle card missing');
  if (report.krillionCards !== 1) failures.push('Krillion card missing');
  if (report.krillion?.mode !== 'official-embed') failures.push('official Krillion did not open');
  if (report.krillion && !/PROMPT 1 OF 7/i.test(report.krillion.prompt)) {
    failures.push('official Krillion did not reach prompt 1');
  }
  if (expectation === 'fallback' && report.everythingle?.mode !== 'direct') {
    failures.push('expected the direct Everythingle fallback, got a notice');
  }
  if (expectation === 'fallback') {
    if (!/Everythingle/.test(report.everythingle?.title ?? '')) {
      failures.push('direct Everythingle frame has no Everythingle title');
    }
    if ((report.everythingle?.images ?? 0) < 20) {
      failures.push('direct Everythingle frame has too few catalogue images');
    }
    if (!/PROMPT 1 OF 7/i.test(report.everythingle?.game?.body ?? '')) {
      failures.push('Everythingle catalogue did not reach a playable game');
    }
  }
  if (expectation === 'notice' && report.everythingle?.mode !== 'notice') {
    failures.push('expected the missing-second-origin notice, got a direct frame');
  }
  if (expectation === 'notice' && !/does not configure that second origin/i.test(report.everythingle?.body ?? '')) {
    failures.push('notice does not explain the missing second origin');
  }
  report.failures = failures;
  console.log(JSON.stringify(report, null, 2));
  if (failures.length) process.exitCode = 1;
} catch (error) {
  report.error = error instanceof Error ? error.message : String(error);
  report.body = await page.locator('body').innerText().catch(() => '');
  report.frames = page.frames().map((frame) => frame.url().slice(0, 160));
  report.failures = [report.error];
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = 1;
} finally {
  await browser.close();
}
