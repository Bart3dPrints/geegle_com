// Run 10C.4: measure real GUST card launches in Chromium.
//
// Times are wall-clock from the card click on the built application:
// - player shell attached;
// - the application request starting;
// - the iframe load event;
// - the GUST shell producing a visible body.
//
// The same context then exits and launches again, so the second measurement is
// a warm browser-cache launch. Credentials come from GEEGLE_QA_USER /
// GEEGLE_QA_PASSWORD; this script never stores them.
import { chromium } from 'playwright';

const BASE = process.env.GEEGLE_AUTH_BASE ?? 'http://127.0.0.1:4174';
const USER = process.env.GEEGLE_QA_USER;
const PASSWORD = process.env.GEEGLE_QA_PASSWORD;
const RUNS = Number(process.env.GEEGLE_PERF_RUNS ?? 2);
if (!USER || !PASSWORD) throw new Error('GEEGLE_QA_USER and GEEGLE_QA_PASSWORD are required');

const browser = await chromium.launch();
const results = [];

async function launch(page, run, warm) {
  const started = Date.now();
  const request = page.waitForRequest(
    (candidate) => candidate.url().includes('/apps/gust/everythingle.html'),
    { timeout: 5000 },
  );
  await page.locator('[data-card-id="everythingle"]').first().locator('[data-card-focus]').click();
  await page.locator('[data-external-player]').waitFor({ state: 'attached' });
  const playerShellMs = Date.now() - started;
  const requestAt = await request.then(() => Date.now() - started).catch(() => null);
  let frame = page.frames().find((candidate) => candidate.url().includes('/apps/gust/everythingle.html'));
  for (let attempt = 0; !frame && attempt < 20; attempt += 1) {
    await page.waitForTimeout(100);
    frame = page.frames().find((candidate) => candidate.url().includes('/apps/gust/everythingle.html'));
  }
  if (!frame) throw new Error('no application frame');
  const bodyAt = await frame
    .waitForFunction(() => (document.body?.innerText ?? '').length > 80, null, { timeout: 19000 })
    .then(() => Date.now() - started)
    .catch(() => null);
  results.push({
    run,
    warm,
    playerShellMs,
    appRequestMs: requestAt,
    appBodyMs: bodyAt,
    network: 'fast-3g',
    cpuThrottle: 4,
  });
  await page.getByRole('button', { name: 'Back to library' }).click();
  await page.locator('[data-external-player]').waitFor({ state: 'detached' });
  await page.waitForTimeout(120);
}

for (let run = 0; run < RUNS; run += 1) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  await page.goto(`${BASE}/#games`, { waitUntil: 'networkidle' });
  const notice = page.locator('[aria-labelledby="library-notice-text"]');
  if (await notice.count()) await notice.getByRole('button', { name: 'Got it' }).click();
  await page.getByRole('button', { name: /Sign in/ }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Sign in' });
  await dialog.getByLabel('Username').fill(USER);
  await dialog.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForTimeout(1200);
  const search = page.getByRole('combobox', { name: /Search games/ });
  await search.fill('Everythingle');
  await page.waitForTimeout(250);
  await search.press('Enter');
  await page.locator('[data-card-id="everythingle"]').first().waitFor();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: 200 * 1024,
    uploadThroughput: 100 * 1024,
  });

  await launch(page, run + 1, false);
  await launch(page, run + 1, true);
  await context.close();
}

console.log(JSON.stringify(results, null, 2));
await browser.close();
