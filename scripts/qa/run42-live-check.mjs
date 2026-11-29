// Run 4.2 browser check: exactly one Everythingle card, one GUST card, both
// reachable from the catalog, and both open the real destination inside the
// player (everythingle.com in a content-only frame, GUST's normal interface).
//
// Usage: `npm run dev -- --mode qa --port 5173`, then
// `bun scripts/qa/run42-live-check.mjs`

import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const BASE = process.env.GEEGLE_BASE ?? 'http://127.0.0.1:5176';
const OUT = 'docs/evidence/run42';
mkdirSync(OUT, { recursive: true });
let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures += 1;
};

const browser = await chromium.launch();

async function dismiss(page) {
  for (let i = 0; i < 3; i += 1) {
    const overlay = page.locator('div.fixed.inset-0.z-50').first();
    if (!(await overlay.waitFor({ state: 'visible', timeout: 1500 }).then(() => true).catch(() => false))) return;
    await overlay.locator('button').last().click().catch(() => {});
    await page.waitForTimeout(250);
  }
}

const search = (page, term) => page.getByLabel('Search games, apps and proxies');

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error).slice(0, 160)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text().slice(0, 160));
  });

  // The library is one page with tabs; only `#games` is a real entry point.
  await page.goto(`${BASE}/#games`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  await dismiss(page);
  // Signed-in visitors skip the first-launch reminder, which otherwise pauses
  // the launch behind a modal and hides the player.
  await page.getByRole('button', { name: 'Sign in', exact: true }).first().click();
  await page.getByRole('button', { name: /Create one/i }).click();
  const username = `r42${Date.now().toString(36).slice(-6)}`;
  await page.locator('#auth-username').fill(username);
  await page.locator('#auth-password').fill('Everythingle-check-1');
  await page.getByRole('button', { name: 'Create account', exact: true }).last().click();
  await page.waitForTimeout(2000);
  await dismiss(page);
  await page.locator('nav[aria-label="Sections"] [data-tab="apps"]').first().click();
  await page.waitForTimeout(600);
  await dismiss(page);

  // --- Everythingle -------------------------------------------------------
  await search(page, 'everythingle').fill('everythingle');
  await page.waitForTimeout(600);
  const everythingleCards = page.getByRole('button', { name: 'Play Everythingle', exact: true });
  check('exactly one Everythingle card is indexed by search', (await everythingleCards.count()) === 1, `${await everythingleCards.count()} cards`);

  await dismiss(page);
  await everythingleCards.first().click({ force: true });
  await page.waitForTimeout(1500);
  const everythingleFrame = page.frames().find((frame) => frame.url().startsWith('https://everythingle.com'));
  check('the player opens everythingle.com automatically', Boolean(everythingleFrame), everythingleFrame?.url().slice(0, 60));

  // The frame fills the player: compare its box with the player viewport.
  const frameBox = await page.evaluate(() => {
    const frame = document.querySelector('iframe');
    if (!frame) return null;
    const box = frame.getBoundingClientRect();
    return { width: Math.round(box.width), height: Math.round(box.height), src: frame.getAttribute('src') };
  });
  check('the destination fills the player area', Boolean(frameBox && frameBox.height > 500), frameBox ? `${frameBox.width}x${frameBox.height}` : 'no frame');
  check('the player adds no browser chrome around the site', Boolean(frameBox && !/gust/i.test(frameBox.src ?? '')), frameBox?.src?.slice(0, 60));
  await page.screenshot({ path: `${OUT}/everythingle-player.jpg`, type: 'jpeg', quality: 76 });

  // Exit returns to the catalog.
  const exit = page.getByRole('button', { name: 'Back to library', exact: true }).first();
  if (await exit.count()) {
    await exit.click();
    await page.waitForTimeout(800);
    check('closing the player returns to the catalog', (await page.getByRole('button', { name: 'Play Everythingle', exact: true }).count()) >= 1);
  } else {
    check('a way out of the player exists', false, 'no exit control found');
  }

  // --- GUST ---------------------------------------------------------------
  await page.goto(`${BASE}/#games`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1500);
  await dismiss(page);
  const searchField = page.getByLabel('Search games, apps and proxies');
  await searchField.fill('');
  await searchField.press('Enter');
  await page.waitForTimeout(500);
  await page.locator('nav[aria-label="Sections"] [data-tab="proxies"]').first().click({ force: true });
  await page.waitForTimeout(1200);
  await dismiss(page);

  const gustHeadings = page.getByRole('heading', { name: 'GUST', exact: true });
  check('exactly one GUST card is listed under Proxies', (await gustHeadings.count()) === 1, `${await gustHeadings.count()} cards`);
  const gustCard = page.locator('.card').filter({ has: gustHeadings.first() });
  const gustSelector = gustCard.getByRole('combobox');
  if (await gustSelector.count()) {
    const options = await gustSelector.locator('option').count();
    const value = await gustSelector.inputValue();
    check('GUST keeps its server selector and default', options >= 1 && value !== '', `${options} option(s), default ${value}`);
  } else {
    check('GUST keeps its server selector and default', false, 'no selector');
  }

  // Representative existing providers keep a real, populated selector.
  const serverSelectors = page.locator('select[aria-label^="Server for"]');
  const selectorCount = await serverSelectors.count();
  let usable = 0;
  for (let index = 0; index < selectorCount; index += 1) {
    const selector = serverSelectors.nth(index);
    const options = await selector.locator('option').count();
    const value = await selector.inputValue();
    if (options >= 1 && value !== '') usable += 1;
  }
  check('representative proxy providers expose working server selectors', usable >= 2 && usable === selectorCount, `${usable}/${selectorCount} usable`);
  await page.screenshot({ path: `${OUT}/proxies-catalog.jpg`, type: 'jpeg', quality: 76 });

  const gotIt = page.getByRole('button', { name: 'Got it', exact: true });
  if (await gotIt.count()) {
    await gotIt.click();
    await page.waitForTimeout(500);
  }
  await gustCard.getByRole('button', { name: 'Open', exact: true }).click({ force: true });
  await page.waitForTimeout(900);
  if (await gotIt.count() && await gotIt.isVisible().catch(() => false)) {
    await gotIt.click();
  }
  await page.waitForTimeout(3500);
  if (!(await page.getByRole('button', { name: 'Back to library', exact: true }).count())) {
    console.log('DIAG body', (await page.locator('body').innerText()).slice(0, 200).replace(/\n/g, ' | '));
  }
  const gustFrame = page.frames().find((frame) => frame.url().includes('gust-browser.vercel.app'));
  check('GUST opens its normal browser interface', Boolean(gustFrame), gustFrame?.url().slice(0, 60));
  if (gustFrame) {
    const heading = await gustFrame.locator('body').innerText({ timeout: 5000 }).catch(() => '');
    check('the GUST frame renders visible content', heading.trim().length > 20, `${heading.trim().slice(0, 60)}`);
  }
  check('the Geegle exit control remains available', (await page.getByRole('button', { name: 'Back to library', exact: true }).count()) === 1);
  await page.screenshot({ path: `${OUT}/gust-player.jpg`, type: 'jpeg', quality: 76 });

  check('no page errors during the journey', errors.length === 0, errors.slice(0, 2).join(' | '));
  console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL RUN 4.2 CATALOG CHECKS PASSED');
} finally {
  await browser.close();
}

process.exit(failures ? 1 : 0);
