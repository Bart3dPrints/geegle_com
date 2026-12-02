// Run 8 external-application check against the production build served locally.
//
// Each entry is opened from the library exactly as a user would, and then the
// application's own document is read inside its frame. A frame element that
// merely exists is never a pass: the check needs the destination's own body
// text, so a loader, an error page or a blank document fails.
//
//   node scripts/qa/run8-apps-check.mjs [url]

import { chromium } from 'playwright';

const BASE = process.argv[2] ?? process.env.AUDIT_URL ?? 'http://127.0.0.1:4320';
const results = [];
let failed = 0;
const EXPECTED_CHECKS = 14;

function check(name, ok, detail = '') {
  results.push({ name, ok });
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
await context.addInitScript(() => {
  localStorage.setItem('geegle-account-reminder-off', '1');
  localStorage.setItem('geegle-entry-ok', '1');
  sessionStorage.setItem('geegle-account-reminder-dismissed', '1');
});
const page = await context.newPage();
const consoleErrors = [];
const failedRequests = [];
page.on('console', (message) => {
  // Only Geegle's own document counts. An embedded destination reports its own
  // policy notices here too, and those are the destination's, not this build's.
  if (message.type() !== 'error') return;
  const from = message.location().url;
  if (!from || from.startsWith(BASE)) consoleErrors.push(`${message.text()} @ ${from || 'inline'}`);
});
page.on('pageerror', (error) => consoleErrors.push(String(error)));
page.on('response', (response) => {
  if (response.status() >= 400) failedRequests.push(`${response.status()} ${response.url()}`);
});

let entry = 0;
async function enterLibrary() {
  entry += 1;
  await page.goto(`${BASE}/?entry=${entry}`, { waitUntil: 'networkidle' });
  await page.getByRole('combobox', { name: /search the web/i }).fill('games');
  await page.getByRole('button', { name: /geegle search/i }).click();
  await page.locator('[data-card]').first().waitFor({ state: 'visible', timeout: 20000 });
  // The startup wordmark covers the library briefly; wait for it to leave.
  try {
    await page.locator('[data-startup-animation]').waitFor({ state: 'hidden', timeout: 12000 });
  } catch {
    /* no animation on this entry */
  }
}

async function openEntry(id, query) {
  await enterLibrary();
  const search = page.locator('input[aria-label="Search games, apps and proxies"]');
  await search.fill(query);
  await search.press('Enter');
  const card = page.locator(`[data-card-id="${id}"]`).first();
  await card.waitFor({ state: 'visible', timeout: 8000 });
  await card.click();
  await page.waitForTimeout(1000);
  const frame = page.locator('iframe').first();
  await frame.waitFor({ state: 'attached', timeout: 15000 });
  return frame;
}

async function frameText(frame) {
  try {
    const handle = await frame.elementHandle();
    const content = await handle.contentFrame();
    if (!content) return '';
    await content.locator('body').waitFor({ state: 'attached', timeout: 20000 });
    // Give the destination's own scripts a moment to paint real content.
    await page.waitForTimeout(3500);
    return (await content.locator('body').innerText({ timeout: 15000 })) ?? '';
  } catch {
    return '';
  }
}

// --- Krillion: the official embed must start a real round -------------------
let frame = await openEntry('clkrillion', 'Krillion');
let text = await frameText(frame);
check('Krillion opens in the player', (await page.locator('iframe[title="Krillion"]').count()) === 1);
// Krillion's own screen is deliberately terse (a title and the round), so the
// useful signals are its text and that a round actually started below.
check('Krillion renders its own page', text.trim().length > 20, `${text.trim().length} chars`);
check(
  'Krillion offers a playable round',
  /daily|unlimited|dive|guess|answer|trivia/i.test(text),
  text.trim().slice(0, 80).replace(/\s+/g, ' '),
);

// --- Everythingle: its own catalogue, not a loader --------------------------
frame = await openEntry('everythingle', 'Everythingle');
text = await frameText(frame);
check('Everythingle opens in the player', (await page.locator('iframe').count()) >= 1);
check('Everythingle renders its own page', text.trim().length > 40, `${text.trim().length} chars`);
check(
  'Everythingle lists its games',
  /game|play|puzzle|arcade|action/i.test(text),
  text.trim().slice(0, 80).replace(/\s+/g, ' '),
);

// --- Krillion Backup: an independent site, labelled as a backup -------------
frame = await openEntry('clkrillion-backup', 'Krillion');
text = await frameText(frame);
check('Krillion Backup opens in the player', (await page.locator('iframe').count()) >= 1);
check('Krillion Backup renders its own page', text.trim().length > 40, `${text.trim().length} chars`);
check(
  'Krillion Backup serves trivia, not an error page',
  /krillion|unlimited|trivia|dive|guess|answer/i.test(text),
  text.trim().slice(0, 80).replace(/\s+/g, ' '),
);

// --- GUST: the address serves the Patcher, and the card must say so ---------
await enterLibrary();
const proxyTab = page
  .getByRole('tab', { name: /^proxies$/i })
  .or(page.getByRole('button', { name: /^proxies$/i }));
await proxyTab.first().click();
const proxies = page.locator('section[aria-label="Proxies"]');
await proxies.waitFor({ state: 'visible', timeout: 8000 });
const proxyText = await proxies.innerText();
check('GUST remains listed', /GUST/.test(proxyText));
check(
  'GUST explains that the address serves the Patcher',
  /patcher/i.test(proxyText),
  (proxyText.match(/.{0,50}patcher.{0,50}/i)?.[0] ?? 'no notice').replace(/\s+/g, ' '),
);
const gustCard = page.locator('section[aria-label="Proxies"] > div > *').filter({ hasText: /^GUST/ }).first();
const gustOpen = gustCard.getByRole('button', { name: /open/i });
check(
  'GUST cannot be launched as a browser',
  (await gustOpen.count()) === 1 && (await gustOpen.isDisabled()),
  `${await gustOpen.count()} open button(s)`,
);

// --- the withdrawn service is gone -----------------------------------------
check('Bull-33 is not offered anywhere', (await page.getByText('Bull-33', { exact: false }).count()) === 0);

check('no console errors during the run', consoleErrors.length === 0, consoleErrors.slice(0, 2).join(' | '));
check('no failed requests during the run', failedRequests.length === 0, failedRequests.slice(0, 2).join(' | '));

await browser.close();
console.log(`\n${results.filter((r) => r.ok).length}/${EXPECTED_CHECKS} checks passed`);
if (results.length < EXPECTED_CHECKS) {
  console.error(`only ${results.length} checks ran, expected ${EXPECTED_CHECKS}`);
  process.exit(2);
}
process.exit(failed === 0 ? 0 : 1);
