// Run 7B browser audit: external destinations, isolation, honest failures and
// the disabled GUST card.
//
// One headless Chromium instance, sequential contexts. Writes
// docs/evidence/run7b/browser-audit.json and screenshots. Run against a built
// preview server:
//
//   npm run build
//   npx vite preview --port 5199 --host 127.0.0.1
//   node scripts/qa/run7b-browser-audit.mjs --url=http://127.0.0.1:5199

import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';

const args = process.argv.slice(2);
const URL = (args.find((a) => a.startsWith('--url=')) || '').split('=')[1] || 'http://127.0.0.1:5199';
const OUT = 'docs/evidence/run7b';
const SHOTS = path.join(OUT, 'screenshots');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function newSession(browser, viewport) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript(() => {
    localStorage.setItem('geegle-entry-ok', '1');
    localStorage.setItem('geegle-account-reminder-off', '1');
  });
  const page = await context.newPage();
  const record = { mainFrameErrors: [], thirdPartyErrors: [], externalPlayerChunks: [] };
  page.on('request', (request) => {
    if (/ExternalAppPlayer/.test(request.url())) record.externalPlayerChunks.push(request.url());
  });
  page.on('pageerror', (error) => {
    const stack = error.stack || '';
    // Third-party embeds run their own frameworks; only Geegle's own script
    // errors count against the application.
    const thirdParty = /krillion\.cc|everythingle\.com|krillionunlimited\.org|googletagmanager|faceless-reels/.test(stack);
    (thirdParty ? record.thirdPartyErrors : record.mainFrameErrors).push({
      message: error.message.slice(0, 200),
      source: (stack.split('\n').find((line) => line.includes('http')) || '').trim().slice(0, 200),
    });
  });
  return { context, page, record };
}

async function dismissNotices(page) {
  for (let i = 0; i < 8; i += 1) {
    const dialog = page.locator('[role="dialog"]');
    if (!(await dialog.count())) {
      // A notice can render a moment after the section switch.
      if (i < 2) {
        await wait(400);
        continue;
      }
      return;
    }
    const gotIt = dialog.getByRole('button', { name: 'Got it', exact: true });
    const skip = dialog.getByRole('button', { name: 'Skip', exact: true });
    if (await gotIt.count()) {
      await gotIt.first().click({ force: true });
      await wait(250);
      continue;
    }
    if (await skip.count()) {
      await skip.first().click({ force: true });
      await wait(250);
      continue;
    }
    return;
  }
}

async function enterLibrary(page) {
  await page.goto(URL, { waitUntil: 'networkidle' });
  await wait(2200);
  const search = page.locator('input').first();
  await search.fill('games');
  await search.press('Enter');
  await wait(3500);
  await dismissNotices(page);
  if (!(await page.locator('[data-tab]').count())) throw new Error('library did not open');
}

function verdict(result) {
  // A case that threw before recording a single check has proved nothing. The
  // empty list used to satisfy every(Boolean), so a missing card was reported as
  // "pass". Require at least one recorded check and all of them true.
  const checks = Object.values(result.checks);
  if (result.error || checks.length === 0) return 'fail';
  return checks.every(Boolean) ? 'pass' : 'fail';
}

async function openCard(page, tab, cardId) {
  await page.locator(`[data-tab="${tab}"]`).click();
  await wait(900);
  await dismissNotices(page);
  const card = page.locator(`[data-card-id="${cardId}"]`);
  if (!(await card.count())) throw new Error(`card ${cardId} is missing`);
  await card.locator('[data-card-focus]').click();
  await wait(900);
  // No post-launch clicks: they would land on the newly mounted destination.
}

async function rectOf(locator) {
  return locator.boundingBox();
}

async function runEverythingle(browser, viewport, label) {
  const { context, page, record } = await newSession(browser, viewport);
  const result = { case: `everythingle-${label}`, viewport, checks: {} };
  try {
    await enterLibrary(page);
    result.externalPlayerChunksBeforeLaunch = record.externalPlayerChunks.length;
    await openCard(page, 'apps', 'everythingle');
    await wait(6000);
    result.externalPlayerChunksAfterLaunch = record.externalPlayerChunks.length;
    result.checks.lazyLoadedOnFirstLaunch =
      result.externalPlayerChunksBeforeLaunch === 0 && result.externalPlayerChunksAfterLaunch > 0;
    const player = page.locator('[data-external-player]');
    const iframe = player.locator('iframe');
    result.checks.playerMounted = (await player.count()) === 1;
    result.checks.frameCount = await iframe.count();
    result.checks.src = await iframe.getAttribute('src');
    result.checks.sandbox = await iframe.getAttribute('sandbox');
    result.checks.referrer = await iframe.getAttribute('referrerpolicy');
    result.checks.noTopNavigation = !/allow-top-navigation/.test(result.checks.sandbox || '');
    result.checks.remoteOrigin = (result.checks.sandbox || '').includes('allow-same-origin');
    const playerBox = await rectOf(player);
    const frameBox = await rectOf(iframe);
    result.playerBox = playerBox;
    result.checks.fullViewport =
      !!playerBox && Math.abs(playerBox.x) < 1 && Math.abs(playerBox.y) < 1 &&
      Math.abs(playerBox.width - viewport.width) < 1 && Math.abs(playerBox.height - viewport.height) < 1;
    result.checks.frameFullViewport =
      !!frameBox && Math.abs(frameBox.width - viewport.width) < 1 && Math.abs(frameBox.height - viewport.height) < 1;
    result.checks.noGeegleChrome = await page.evaluate(() => {
      const header = document.querySelector('header');
      if (!header) return true;
      const rect = header.getBoundingClientRect();
      const top = document.elementFromPoint(rect.left + 20, rect.top + 20);
      return !top || !header.contains(top);
    });
    const frame = page.frames().find((f) => f.url().startsWith('https://everythingle.com'));
    result.frame = frame ? { url: frame.url(), title: await frame.title() } : null;
    result.checks.destinationLoaded =
      Boolean(frame) &&
      (result.frame?.url || '').startsWith('https://everythingle.com/') &&
      (result.frame?.title || '').length > 0;
    result.checks.realContent = frame
      ? (await frame.locator('body').innerText()).trim().length > 50
      : false;
    await page.screenshot({ path: path.join(SHOTS, `everythingle-${label}.png`) });

    // A destination cannot navigate the Geegle tab away.
    if (frame) {
      result.topNavigation = await frame.evaluate(() => {
        try {
          window.top.location.href = 'https://example.com/';
          return 'navigation-allowed';
        } catch (error) {
          return 'blocked: ' + error.name;
        }
      });
      await wait(500);
      result.checks.topNavigationBlocked =
        result.topNavigation !== 'navigation-allowed' && page.url().startsWith(URL);
    }

    await page.getByRole('button', { name: 'Back to library' }).first().click();
    await wait(1000);
    result.checks.releasedOnExit = (await player.count()) === 0 && (await page.locator('iframe').count()) === 0;
    result.checks.noMainFrameErrors = record.mainFrameErrors.length === 0;
  } catch (error) {
    result.error = String(error).split('\n')[0];
  }
  result.record = record;
  result.status = verdict(result);
  await context.close();
  return result;
}

async function runKrillionOfficial(browser) {
  const { context, page, record } = await newSession(browser, { width: 1440, height: 900 });
  const result = { case: 'krillion-official', checks: {} };
  try {
    await enterLibrary(page);
    await openCard(page, 'apps', 'clkrillion');
    await wait(7000);
    const wrapper = page.frames().find((f) => f.url().includes('/games/krillion.html'));
    result.frames = page.frames().map((f) => f.url());
    result.checks.wrapperLoaded = Boolean(wrapper);
    result.checks.embedDaily = Boolean(page.frames().find((f) => f.url().includes('krillion.cc/embed/?mode=daily')));
    if (wrapper) {
      result.statusBefore = await wrapper.locator('#status').innerText();
      await wrapper.locator('button[data-mode="unlimited"]').click();
      await wait(5000);
      result.statusAfter = await wrapper.locator('#status').innerText();
      result.embedAfter = await wrapper.locator('#krillion-frame').getAttribute('src');
      result.checks.modeSwitched = String(result.embedAfter).includes('mode=unlimited');
      const embed = page.frames().find((f) => f.url().includes('krillion.cc/embed'));
      result.checks.embedRendered = Boolean(embed) && (await embed.title()).length > 0;
    }
    await page.screenshot({ path: path.join(SHOTS, 'krillion-embed.png') });
    result.checks.noMainFrameErrors = record.mainFrameErrors.length === 0;
    // The embed's own React runtime logs hydration errors; they are third-party.
    result.thirdPartyErrors = record.thirdPartyErrors;
  } catch (error) {
    result.error = String(error).split('\n')[0];
  }
  result.status = verdict(result);
  await context.close();
  return result;
}

async function runBackup(browser) {
  const { context, page, record } = await newSession(browser, { width: 1440, height: 900 });
  const result = { case: 'krillion-backup', checks: {} };
  try {
    await enterLibrary(page);
    await openCard(page, 'apps', 'clkrillion-backup');
    await wait(7000);
    const player = page.locator('[data-external-player]');
    const iframe = player.locator('iframe');
    result.checks.playerMounted = (await player.count()) === 1;
    result.checks.remote = (await iframe.getAttribute('src')) === 'https://krillionunlimited.org/';
    const frame = page.frames().find((f) => f.url().startsWith('https://krillionunlimited.org'));
    result.frame = frame ? { title: await frame.title(), body: (await frame.locator('body').innerText()).slice(0, 120) } : null;
    result.checks.destinationLoaded = Boolean(frame) && /krillion unlimited/i.test(result.frame.title || '');
    result.checks.ownOrigin = ((await iframe.getAttribute('sandbox')) || '').includes('allow-same-origin');
    await page.screenshot({ path: path.join(SHOTS, 'krillion-backup.png') });
    result.checks.noMainFrameErrors = record.mainFrameErrors.length === 0;
  } catch (error) {
    result.error = String(error).split('\n')[0];
  }
  result.status = verdict(result);
  await context.close();
  return result;
}

async function runGustCard(browser) {
  const { context, page } = await newSession(browser, { width: 1440, height: 900 });
  const result = { case: 'gust-card', checks: {} };
  try {
    await enterLibrary(page);
    await page.locator('[data-tab="proxies"]').click();
    await wait(800);
    await dismissNotices(page);
    const heading = page.getByRole('heading', { name: 'GUST', exact: true });
    result.checks.cardPresent = (await heading.count()) === 1;
    if (await heading.count()) {
      const card = heading.locator('xpath=../..');
      const text = await card.innerText();
      result.cardText = text;
      result.checks.disabled = await card.getByRole('button', { name: 'Open' }).isDisabled();
      result.checks.patcherReason = /GUST Patcher/.test(text) && /not a browser/.test(text);
      result.checks.licenceDisclosed = /AGPL-3\.0/.test(text);
      result.checks.notLaunched = !(await page.locator('[data-external-player]').count());
    }
    await page.screenshot({ path: path.join(SHOTS, 'gust-disabled.png') });
  } catch (error) {
    result.error = String(error).split('\n')[0];
  }
  result.status = verdict(result);
  await context.close();
  return result;
}

async function runNoticeGuard(browser) {
  const { context, page } = await newSession(browser, { width: 1440, height: 900 });
  const result = { case: 'proxy-notice-guard', checks: {} };
  try {
    await enterLibrary(page);
    await page.locator('[data-tab="proxies"]').click();
    await wait(800);
    await dismissNotices(page);
    const card = page.getByRole('heading', { name: 'Helios Proxy', exact: true }).locator('xpath=../..');
    const open = card.getByRole('button', { name: 'Open' });
    const box = await open.boundingBox();
    // A real double-click: the second press lands where the newly rendered
    // confirmation button sits, so the notice must not be dismissible yet.
    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
    await wait(150);
    const notices = page.locator('[role="dialog"]').filter({ hasText: 'third-party sites' });
    result.checks.singleNotice = (await notices.count()) === 1;
    const confirm = notices.getByRole('button', { name: 'Got it', exact: true });
    result.checks.confirmInitiallyDisabled = await confirm.isDisabled();
    await wait(700);
    result.checks.confirmArmed = !(await confirm.isDisabled());
    result.checks.noFrameBeforeConfirm = (await page.locator('[data-external-player]').count()) === 0;
    await page.screenshot({ path: path.join(SHOTS, 'proxy-notice.png') });
    await confirm.click();
    await wait(4000);
    result.checks.openedOnce = (await page.locator('[data-external-player]').count()) === 1;
    result.checks.remoteIsolated = ((await page.locator('[data-external-player] iframe').getAttribute('sandbox')) || '').includes('allow-same-origin');
  } catch (error) {
    result.error = String(error).split('\n')[0];
  }
  result.status = verdict(result);
  await context.close();
  return result;
}

async function runBlockedFallback(browser) {
  const { context, page } = await newSession(browser, { width: 1440, height: 900 });
  const result = { case: 'blocked-destination', checks: {} };
  try {
    await context.route('https://everythingle.com/**', (route) => route.abort());
    await enterLibrary(page);
    await openCard(page, 'apps', 'everythingle');
    await wait(3500);
    const player = page.locator('[data-external-player]');
    result.text = (await player.innerText()).slice(0, 400);
    result.checks.fallbackShown = /did not answer|taking longer than expected/.test(result.text);
    result.checks.retryOffered = (await player.getByRole('button', { name: 'Retry' }).count()) === 1;
    result.checks.backOffered = (await player.getByRole('button', { name: 'Back to library' }).count()) >= 1;
    result.checks.noFalseSuccess = !/loaded|ready/i.test(result.text);
    await page.screenshot({ path: path.join(SHOTS, 'blocked-destination.png') });
  } catch (error) {
    result.error = String(error).split('\n')[0];
  }
  result.status = verdict(result);
  await context.close();
  return result;
}

async function main() {
  await fs.mkdir(SHOTS, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const report = {
    generatedAt: new Date().toISOString(),
    url: URL,
    chromium: browser.version(),
    viewports: { desktop: { width: 1440, height: 900 }, chromebook: { width: 1366, height: 768 }, mobile: { width: 390, height: 844 } },
    results: [],
  };
  try {
    report.results.push(await runEverythingle(browser, { width: 1440, height: 900 }, 'desktop'));
    report.results.push(await runEverythingle(browser, { width: 1366, height: 768 }, 'chromebook'));
    report.results.push(await runEverythingle(browser, { width: 390, height: 844 }, 'mobile'));
    report.results.push(await runKrillionOfficial(browser));
    report.results.push(await runBackup(browser));
    report.results.push(await runGustCard(browser));
    report.results.push(await runNoticeGuard(browser));
    report.results.push(await runBlockedFallback(browser));
  } finally {
    await browser.close();
  }
  await fs.writeFile(path.join(OUT, 'browser-audit.json'), JSON.stringify(report, null, 2));
  for (const result of report.results) {
    console.log(`${result.status.toUpperCase().padEnd(5)} ${result.case}${result.error ? ' :: ' + result.error : ''}`);
  }
  console.log(`\nwrote ${OUT}/browser-audit.json`);
  if (report.results.some((result) => result.status !== 'pass')) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
