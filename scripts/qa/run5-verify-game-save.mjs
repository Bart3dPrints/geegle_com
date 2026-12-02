#!/usr/bin/env node
// Verify ONE game's own save end to end.
//
// This is deliberately narrow: the game must write its own progress key during
// play, Geegle must upload it, a second authenticated browser session must
// receive it before the game initializes, and a second account must not see it.
// The harness never writes a game key itself.
//
// Usage:
//   GAME=clquantumclicker TITLE="Quantum Clicker" KEY=qcSave \
//   API_URL=... ANON_KEY=... SERVICE_ROLE_KEY=... BASE_URL=http://127.0.0.1:5199 \
//   node scripts/qa/run5-verify-game-save.mjs
import { createClient } from '@supabase/supabase-js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:5199';
const GAME = process.env.GAME ?? 'clquantumclicker';
const TITLE = process.env.TITLE ?? 'Quantum Clicker';
const GAME_KEY = process.env.KEY ?? 'qcSave';
const API_URL = process.env.API_URL ?? '';
const ANON_KEY = process.env.ANON_KEY ?? '';
const SERVICE_ROLE_KEY = process.env.SERVICE_ROLE_KEY ?? '';
const passwordA = `A!${Date.now().toString(36)}`;
const passwordB = `B!${Date.now().toString(36)}`;
const nameA = `r5sa${Date.now().toString(36)}`.slice(0, 28);
const nameB = `r5sb${Date.now().toString(36)}`.slice(0, 28);
const checks = [];
const check = (name, ok, detail) => {
  checks.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ` — ${detail}`}`);
};

const browser = await chromium.launch({ headless: true });
const admin = API_URL && SERVICE_ROLE_KEY ? createClient(API_URL, SERVICE_ROLE_KEY) : null;

async function library(page) {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  const search = page.getByRole('combobox', { name: 'Search the web' });
  await search.fill('games');
  await search.press('Enter');
  await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor({ timeout: 15000 });
  const gotIt = page.getByRole('button', { name: 'Got it' });
  if (await gotIt.isVisible().catch(() => false)) await gotIt.click();
}

async function signUp(page, username, password) {
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: /Don't have an account/ }).click();
  await page.locator('#auth-username').fill(username);
  await page.locator('#auth-password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('button', { name: 'Account', exact: true }).waitFor({ timeout: 20000 });
}

async function userIdFor(username) {
  if (!admin) return null;
  // Read the profile row rather than the auth admin API: the local stack's
  // admin listing depends on identity rows that a SQL fixture can disturb.
  const { data, error } = await admin.from('geegle_profiles')
    .select('id,username').eq('username', username.toLowerCase()).maybeSingle();
  if (error) {
    console.log(`profile lookup failed: ${error.message}`);
    return null;
  }
  return data?.id ?? null;
}

async function signIn(page, username, password) {
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.locator('#auth-username').fill(username);
  await page.locator('#auth-password').fill(password);
  await page.locator('form').getByRole('button', { name: 'Sign in' }).click();
  try {
    await page.getByRole('button', { name: 'Account', exact: true }).waitFor({ timeout: 20000 });
  } catch (error) {
    const formText = await page.locator('form').innerText().catch(() => '');
    throw new Error(`sign-in did not complete: ${formText.replace(/\s+/g, ' ').slice(0, 300)}`);
  }
}

// Read through the game frame: its shim exposes exactly this account/game's
// storage, so the harness cannot accidentally read platform or another game's
// keys from the app page.
const scoped = (frame) => frame.evaluate(() => Object.fromEntries(
  Object.keys(localStorage)
    .map((key) => [key.replace(/^geegle-game:[^:]+:[^:]+:/, ''), localStorage.getItem(key)]),
));

async function dismissDialogs(page) {
  // Signing in can surface the account reminder / release notice, which covers
  // the grid with a modal. A real visitor would dismiss it before playing.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const overlay = page.locator('.fixed.inset-0.z-50').first();
    if (!(await overlay.count())) return;
    const dismiss = overlay
      .getByRole('button', { name: /got it|dismiss|close|later|skip|not now|ok/i })
      .first();
    if (await dismiss.count()) await dismiss.click({ timeout: 5000 }).catch(() => {});
    else await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(250);
  }
}

async function launch(page) {
  // The library applies the filter on submit, not on every keystroke, so the
  // title has to be committed with Enter before the card exists.
  await dismissDialogs(page);
  const search = page.locator('#library-search');
  await search.fill(TITLE);
  await search.press('Enter');
  const play = page.getByRole('button', { name: `Play ${TITLE}`, exact: true }).first();
  await play.waitFor({ timeout: 15000 });
  // The first launch of a session can pause behind the reminder; answer it and
  // let the pending launch continue rather than treating the overlay as a
  // failure of the game.
  await play.click({ timeout: 8000 }).catch(() => undefined);
  await page.waitForTimeout(500);
  await dismissDialogs(page);
  if (!(await page.locator(`iframe[title="${TITLE}"]`).count())) {
    await play.click({ timeout: 8000 }).catch(() => undefined);
  }
  await page.waitForSelector(`iframe[title="${TITLE}"]`, { timeout: 30000 });
  let frame = null;
  for (let attempt = 0; attempt < 20 && !frame; attempt += 1) {
    frame = page.frames().find((entry) => entry.url().toLowerCase().includes(GAME.toLowerCase()));
    if (!frame) await page.waitForTimeout(300);
  }
  frame ??= page.frames().filter((entry) => entry !== page.mainFrame()).pop() ?? null;
  if (!frame) throw new Error('game frame did not open');
  await frame.locator('body').waitFor({ timeout: 20000 }).catch(() => undefined);
  return frame;
}

async function exit(page) {
  const back = page.getByRole('button', { name: 'Back to library' });
  if (await back.count()) await back.first().click({ timeout: 8000 }).catch(() => undefined);
  await page.locator('iframe[title]').waitFor({ state: 'detached', timeout: 15000 }).catch(() => undefined);
}

function progress(value) {
  if (typeof value !== 'string') return null;
  try {
    const parsed = JSON.parse(value);
    return Number.isFinite(parsed?.c) ? parsed.c : null;
  } catch {
    return null;
  }
}

// ---- Session A: play, make progress, exit (which uploads) -----------------
// A real visitor dismisses the "Please wait" reminder once; the harness turns
// it off up front so a modal cannot sit between the test and the card it clicks.
async function freshContext() {
  const context = await browser.newContext();
  await context.addInitScript(() => {
    localStorage.setItem('geegle-account-reminder-off', '1');
    localStorage.setItem('geegle-entry-ok', '1');
    // The guest reminder gates the first launch of a session; pre-answer it.
    sessionStorage.setItem('geegle-account-reminder-dismissed', '1');
  });
  return context;
}

const contextA = await freshContext();
const pageA = await contextA.newPage();
pageA.on('dialog', (dialog) => dialog.accept());
await library(pageA);
await signUp(pageA, nameA, passwordA);
const userA = await userIdFor(nameA);
check('account A signs up with a UUID', Boolean(userA), userA ?? 'missing');

const frameA = await launch(pageA);
const before = await scoped(frameA);
const button = frameA.locator('button:visible').first();
const buttonCount = await button.count().catch(() => 0);
for (let press = 0; press < 25; press += 1) {
  if (buttonCount) await button.click({ timeout: 1500, force: true }).catch(() => undefined);
  await pageA.waitForTimeout(80);
}
await pageA.waitForTimeout(2500);
const after = await scoped(frameA);
const progressAfter = progress(after[GAME_KEY]);
check('the game writes its own save key', GAME_KEY in after, `${GAME_KEY}=${after[GAME_KEY]?.slice(0, 60)}`);
check('progress increased through real input', (progressAfter ?? 0) > (progress(before[GAME_KEY]) ?? 0), `c=${progressAfter}`);

// Use the player's own Save control first: it proves capture while the game is
// still open, independently of the exit path.
const saveButton = pageA.getByRole('button', { name: 'Save progress to cloud' });
if (await saveButton.count()) {
  await saveButton.first().click();
  await pageA.waitForTimeout(2500);
}

await exit(pageA);
await pageA.waitForTimeout(3000);

if (admin && userA) {
  const { data, error } = await admin.from('geegle_game_saves')
    .select('save_data, revision, epoch')
    .match({ user_id: userA, game_id: GAME, save_key: 'default' })
    .maybeSingle();
  check('the cloud row stored the game save', !error && Boolean(data), error?.message ?? data?.revision);
  const cloudValue = data?.save_data?.localStorage?.[GAME_KEY];
  check('the cloud payload carries the game key', typeof cloudValue === 'string', typeof cloudValue);
  check('the cloud value contains the played progress', progress(cloudValue) === progressAfter, `cloud c=${progress(cloudValue)}`);
}

await contextA.close();

// ---- Session B: same account, fresh browser ------------------------------
const contextB = await freshContext();
const pageB = await contextB.newPage();
pageB.on('dialog', (dialog) => dialog.accept());
await library(pageB);
await signIn(pageB, nameA, passwordA);
const frameB = await launch(pageB);
const restored = await scoped(frameB);
const currentFrame = async () => {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const found = pageB.frames().find((entry) => entry.url().toLowerCase().includes(GAME.toLowerCase()));
    if (found) return found;
    await pageB.waitForTimeout(250);
  }
  return null;
};
check('a new session receives the game key before play', GAME_KEY in restored, `${GAME_KEY}=${restored[GAME_KEY]?.slice(0, 60)}`);
check('the restored progress equals the played progress', progress(restored[ GAME_KEY]) === progressAfter, `restored c=${progress(restored[ GAME_KEY])}`);

// Reset and recovery for this same game, using the player's own controls.
const resetButton = pageB.getByRole('button', { name: "Reset this game's progress" });
let resetVerified = false;
let recoveryVerified = false;
if (await resetButton.count()) {
  await resetButton.first().click();
  await pageB.waitForTimeout(3000);
  const frameAfterReset = await currentFrame();
  const cleared = frameAfterReset ? await scoped(frameAfterReset) : {};
  resetVerified = progress(cleared[GAME_KEY]) !== progressAfter;
  check('reset clears this game\'s progress', resetVerified, `c=${progress(cleared[GAME_KEY])}`);

  const restorePrevious = pageB.getByRole('button', { name: 'Restore progress from before the reset' });
  if (await restorePrevious.count()) {
    await restorePrevious.first().click();
    await pageB.waitForTimeout(3500);
    const frameAfterRestore = await currentFrame();
    const recovered = frameAfterRestore ? await scoped(frameAfterRestore) : {};
    recoveryVerified = progress(recovered[GAME_KEY]) === progressAfter;
    check('recovery restores the pre-reset progress', recoveryVerified, `c=${progress(recovered[GAME_KEY])}`);
  } else {
    check('recovery restores the pre-reset progress', false, 'no recovery control was offered');
  }
}
await exit(pageB);
await contextB.close();

// ---- Account C: separate account must not see A's progress --------------
const contextC = await freshContext();
const pageC = await contextC.newPage();
pageC.on('dialog', (dialog) => dialog.accept());
await library(pageC);
await signUp(pageC, nameB, passwordB);
const userC = await userIdFor(nameB);
check('account C gets a different UUID', Boolean(userC) && userC !== userA, `${userC}`);
const frameC = await launch(pageC);
const other = await scoped(frameC);
check('another account cannot see the save', !(GAME_KEY in other) || progress(other[GAME_KEY]) !== progressAfter, `${GAME_KEY}=${other[GAME_KEY]?.slice(0, 40)}`);
await contextC.close();
await browser.close();

const evidence = {
  run: 'RUN5',
  generatedAt: new Date().toISOString(),
  game: { id: GAME, title: TITLE, key: GAME_KEY },
  environment: { kind: 'local', baseUrl: BASE, notes: 'Isolated Supabase; two accounts; three independent browser contexts.' },
  progressBefore: progress(before[GAME_KEY]),
  progressPlayed: progressAfter,
  resetVerified,
  recoveryVerified,
  checks,
  summary: { total: checks.length, passed: checks.filter((entry) => entry.ok).length },
};
mkdirSync(new URL('../../docs/evidence/run5/', import.meta.url), { recursive: true });
writeFileSync(new URL('../../docs/evidence/run5/game-save-verification.json', import.meta.url), `${JSON.stringify(evidence, null, 2)}\n`);
console.log(JSON.stringify(evidence.summary));
if (evidence.summary.passed !== evidence.summary.total) process.exitCode = 1;
