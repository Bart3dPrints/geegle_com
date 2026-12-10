// Run 14 live Krillion round on the built app (`npm start`, port 5091).
//
// Opens the official https://krillion.cc/embed/ through the real Apps card,
// starts a dive, types an answer and records the game's own verdict. Saves two
// screenshots and a JSON result under docs/evidence/run14/apps/.

import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const baseUrl = process.argv[2] || 'http://127.0.0.1:5091/';
const outDir = resolve(process.argv[3] || 'docs/evidence/run14/apps');
await mkdir(outDir, { recursive: true });

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.addInitScript(() => {
  try {
    localStorage.setItem('geegle-entry-ok', '1');
    localStorage.setItem('geegle-owner-announcement:owner-2026-12', 'never');
    sessionStorage.setItem('geegle-owner-announcement-session:owner-2026-12', 'closed');
  } catch { /* storage is optional */ }
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(String(error).slice(0, 200)));
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text().slice(0, 200));
});

const visibleText = (frame) => frame.locator('body').evaluate((body) => {
  const copy = body.cloneNode(true);
  copy.querySelectorAll('script, style, noscript').forEach((node) => node.remove());
  return copy.textContent ?? '';
});

const started = Date.now();
await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
const search = page.locator('input[placeholder="Search the web"]').first();
await search.waitFor({ state: 'visible', timeout: 25000 });
await search.fill('games');
await search.press('Enter');
await page.locator('[data-tutorial="game-card"]').first().waitFor({ state: 'visible', timeout: 30000 });
const clickIfVisible = async (locator) => {
  if (await locator.count().catch(() => 0) && await locator.first().isVisible().catch(() => false)) {
    await locator.first().click().catch(() => {});
    await page.waitForTimeout(250);
    return true;
  }
  return false;
};
for (let attempt = 0; attempt < 8; attempt += 1) {
  if (!(await clickIfVisible(page.getByRole('button', { name: 'Got it' })))) break;
}
await page.locator('[data-tab="apps"]').first().click({ timeout: 10000 });
await page.waitForTimeout(500);
const card = page.locator('[data-card-id]').filter({ hasText: 'Krillion' }).filter({ hasNotText: 'Backup' }).first();
await card.scrollIntoViewIfNeeded().catch(() => {});
await card.locator('[data-card-focus]').first().click();
// The card can queue a progress/sign-in dialog and a "please wait" notice.
// Both cover the player; clear each until the embed mounts.
let game = null;
for (let attempt = 0; attempt < 80; attempt += 1) {
  game = page.frames().find((frame) => frame.url().includes('krillion'));
  if (game) break;
  await clickIfVisible(page.getByRole('button', { name: /continue as guest/i }));
  await clickIfVisible(page.getByRole('button', { name: 'Got it' }));
  await page.waitForTimeout(100);
}

const openedMs = Date.now() - started;
check('the official Krillion embed opens from the real Apps card',
  Boolean(game), game ? game.url().slice(0, 140) : 'no krillion frame');
if (!game) {
  await page.screenshot({ path: resolve(outDir, 'krillion-missing.png') });
  console.log('FRAMES', page.frames().map((frame) => frame.url().slice(0, 140)));
  console.log('TEXT', (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 500));
  console.log('DIALOGS', await page.locator('[role="dialog"]').allInnerTexts().catch(() => []));
}

if (game) {
  let text = '';
  for (let attempt = 0; attempt < 150; attempt += 1) {
    text = await visibleText(game).catch(() => '');
    if (/BEGIN DESCENT/i.test(text)) break;
    await page.waitForTimeout(100);
  }
  const readyMs = Date.now() - started;
  check('the official home screen renders', /BEGIN DESCENT/i.test(text),
    `${openedMs} ms to frame, ${readyMs} ms to home; ${text.replace(/\s+/g, ' ').slice(0, 140)}`);
  await page.waitForTimeout(2200);
  await page.screenshot({ path: resolve(outDir, 'krillion-home.png') });

  await game.locator('button', { hasText: /BEGIN DESCENT/i }).first().click({ timeout: 10000 });
  let prompt = '';
  for (let attempt = 0; attempt < 150; attempt += 1) {
    prompt = await visibleText(game).catch(() => '');
    if (/PROMPT\s+1 OF 7/i.test(prompt)) break;
    await page.waitForTimeout(100);
  }
  check('BEGIN DESCENT starts a real dive', /PROMPT\s+1 OF 7/i.test(prompt),
    prompt.replace(/\s+/g, ' ').slice(0, 160));

  const input = game.locator('input').first();
  let enabled = false;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    enabled = await input.isVisible().catch(() => false) && await input.isEditable().catch(() => false);
    if (enabled) break;
    await page.waitForTimeout(100);
  }
  let verdict = '';
  let value = '';
  if (enabled) {
    await input.fill('pizza');
    value = await input.inputValue();
    await input.press('Enter');
    for (let attempt = 0; attempt < 120; attempt += 1) {
      verdict = await visibleText(game).catch(() => '');
      if (/no echo|try again|\+\d+\s*PTS|PROMPT\s+2 OF 7|NOTHING LANDED/i.test(verdict)) break;
      await page.waitForTimeout(100);
    }
  }
  const verdictFlat = verdict.replace(/\s+/g, ' ');
  const verdictMatch = verdictFlat.match(/(?:no echo[\.!]?\s*try again|try again|\+\d+\s*PTS|PROMPT\s+2 OF 7|NOTHING LANDED)/i);
  check('typing “pizza” returns the game\'s own verdict',
    enabled && value === 'pizza' && Boolean(verdictMatch),
    `${enabled ? 'input enabled' : 'no input'} | typed “${value}” | ${verdictMatch
      ? verdictFlat.slice(Math.max(0, (verdictMatch.index ?? 0) - 60), (verdictMatch.index ?? 0) + 140)
      : verdictFlat.slice(0, 180)}`);
  await page.screenshot({ path: resolve(outDir, 'krillion-answered.png') });

  await page.mouse.move(24, 24);
  await page.waitForTimeout(500);
  const back = page.locator('button[aria-label="Back to library"]:visible').first();
  const backVisible = await back.count().catch(() => 0);
  await back.click({ force: true, timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(1200);
  const cardBack = await page.locator('[data-card-id]').count();
  const searchBack = await page.locator('input[placeholder="Search games, apps and proxies"]').count();
  if (cardBack === 0) {
    await page.screenshot({ path: resolve(outDir, 'krillion-return-failed.png') });
    console.log('BACK_BUTTON', backVisible, 'FRAMES', page.frames().map((frame) => frame.url().slice(0, 100)));
  }
  check('closing the player returns to the library', cardBack > 0 && searchBack > 0,
    `${cardBack} cards visible, search box ${searchBack}`);
}

const summary = {
  generatedAt: new Date().toISOString(),
  baseUrl,
  viewport: '1440x900',
  openedMs: Date.now() - started,
  results,
  errors: [...new Set(errors)].slice(0, 12),
  passed: results.filter((entry) => entry.ok).length,
  failed: results.filter((entry) => !entry.ok).length,
};
await writeFile(resolve(outDir, 'krillion-live.json'), `${JSON.stringify(summary, null, 2)}\n`);
console.log(`\n${summary.passed} passed, ${summary.failed} failed`);
await browser.close();
process.exit(summary.failed === 0 ? 0 : 1);
