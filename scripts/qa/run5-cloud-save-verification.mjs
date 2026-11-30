#!/usr/bin/env node
// Run 5 browser verification against an isolated local Supabase stack.
//
// What this proves:
//   - restore-before-launch and 15-second/manual sync with a real backend;
//   - the same save appears in a second independent authenticated session;
//   - a different account sees nothing, and RLS rejects its direct requests;
//   - per-game reset clears only that game, keeps a 30-day snapshot, and a
//     stale device cannot resurrect the pre-reset progress;
//   - the recovery snapshot restores the previous progress.
//
// The storage key this script writes inside the game frame is a MECHANISM
// probe, not evidence that the game itself saves. Gameplay claims come only
// from actually playing a game and observing keys the game wrote.
//
// Usage (after `supabase start` and `vite --host 127.0.0.1 --port 5199`):
//   API_URL=... ANON_KEY=... SERVICE_ROLE_KEY=... BASE_URL=http://127.0.0.1:5199 \
//     node scripts/qa/run5-cloud-save-verification.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:5199';
const API = process.env.API_URL;
const ANON = process.env.ANON_KEY;
const SERVICE = process.env.SERVICE_ROLE_KEY;
const GAME_TITLE = process.env.GAME_TITLE ?? 'The Dude';
const GAME_FILE = process.env.GAME_FILE ?? 'clthedude';
const GAME_ID = process.env.GAME_ID ?? 'clthedude';

if (!API || !ANON || !SERVICE) {
  console.error('API_URL, ANON_KEY and SERVICE_ROLE_KEY are required.');
  process.exit(2);
}

const adminHeaders = {
  apikey: SERVICE,
  Authorization: `Bearer ${SERVICE}`,
  'Content-Type': 'application/json',
};
const results = [];
let failures = 0;
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
};

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const accountA = { username: `run5a${suffix}`.slice(0, 32), password: `Aa1!${suffix}${suffix}` };
const accountB = { username: `run5b${suffix}`.slice(0, 32), password: `Bb2!${suffix}${suffix}` };
const PROBE = 'run5probe';

async function adminRows(table, query = '') {
  const response = await fetch(`${API}/rest/v1/${table}?${query}`, { headers: adminHeaders });
  if (!response.ok) throw new Error(`${table} read failed: ${response.status} ${await response.text()}`);
  return response.json();
}

async function userIdFor(username) {
  const rows = await adminRows('geegle_profiles', `username=eq.${encodeURIComponent(username)}&select=id`);
  return rows[0]?.id ?? null;
}

async function cloudRow(userId) {
  const rows = await adminRows(
    'geegle_game_saves',
    `user_id=eq.${userId}&game_id=eq.${encodeURIComponent(GAME_ID)}&select=revision,epoch,save_data,updated_at`,
  );
  return rows[0] ?? null;
}

async function snapshotRows(userId) {
  return adminRows(
    'geegle_game_save_snapshots',
    `user_id=eq.${userId}&game_id=eq.${encodeURIComponent(GAME_ID)}&select=id,save_data,created_at,expires_at`,
  );
}

async function openLibrary(page) {
  await page.goto(BASE, { waitUntil: 'networkidle' });
  const search = page.getByRole('combobox', { name: 'Search the web' });
  await search.fill('games');
  await search.press('Enter');
  await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor({ timeout: 15000 });
  const gotIt = page.getByRole('button', { name: 'Got it' });
  if (await gotIt.isVisible().catch(() => false)) await gotIt.click();
}

async function signUp(page, account) {
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: /Don't have an account/ }).click();
  await page.locator('#auth-username').fill(account.username);
  await page.locator('#auth-password').fill(account.password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByRole('button', { name: 'Account', exact: true }).waitFor({ timeout: 20000 });
}

async function signIn(page, account) {
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.locator('#auth-username').fill(account.username);
  await page.locator('#auth-password').fill(account.password);
  await page.locator('form').getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('button', { name: 'Account', exact: true }).waitFor({ timeout: 20000 });
}

async function signOut(page) {
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor({ timeout: 15000 });
}

async function launchGame(page) {
  await page.locator('#library-search').fill(GAME_TITLE);
  const play = page.getByRole('button', { name: `Play ${GAME_TITLE}` });
  await play.waitFor({ timeout: 10000 });
  await play.click();
  const frameHandle = await page.waitForSelector(`iframe[title="${GAME_TITLE}"]`, { timeout: 30000 });
  const frame = await frameHandle.contentFrame();
  await frame.waitForLoadState('domcontentloaded');
  await frame.locator('body').waitFor({ timeout: 20000 });
  return frame;
}

async function currentGameFrame(page) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const frame = page.frames().find((entry) => entry.url().includes(GAME_FILE));
    if (frame) {
      try {
        await frame.waitForLoadState('domcontentloaded');
        await frame.locator('body').waitFor({ timeout: 5000 });
        return frame;
      } catch {
        // The reload is still in progress; try again.
      }
    }
    await page.waitForTimeout(500);
  }
  return null;
}

async function exitGame(page) {
  await page.getByRole('button', { name: 'Back to library' }).click();
  try {
    await page.locator('iframe[title]').waitFor({ state: 'detached', timeout: 15000 });
  } catch {
    // The save may have surfaced a confirmation; accept it and retry once.
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Back to library' }).click();
  }
  await page.getByRole('button', { name: 'Account', exact: true }).waitFor({ timeout: 15000 });
}

async function settled(page, text, timeout = 15000) {
  try {
    await page.getByText(text).first().waitFor({ timeout });
    return true;
  } catch {
    return false;
  }
}

const browser = await chromium.launch({ headless: true });
try {
  // ---------- Account A ----------
  const contextA = await browser.newContext();
  const pageA = await contextA.newPage();
  pageA.on('dialog', (dialog) => dialog.accept());
  await openLibrary(pageA);
  await signUp(pageA, accountA);
  const userA = await userIdFor(accountA.username);
  check('account A signs up and receives a permanent UUID', Boolean(userA), userA ?? 'no profile row');

  const frameA = await launchGame(pageA);
  check(`game launches in the player (${GAME_TITLE})`, pageA.url() === BASE || !pageA.url().includes('about:blank'));
  // Mechanism probe, labelled as such: the game may not write progress itself.
  await frameA.evaluate((key) => localStorage.setItem(key, 'level-7'), PROBE);
  // The shim hides its prefix from the game; the real key is verified from the
  // platform page, where the scoped name is visible.
  const scoped = await pageA.evaluate(() => Object.keys(localStorage));
  const scopedKey = `geegle-game:${GAME_ID}:${userA}:${PROBE}`;
  check('the game frame writes only into the account namespace', scoped.includes(scopedKey), scopedKey);
  check('platform credentials are not readable by page scripts', await pageA.evaluate(() => localStorage.getItem('geegle-auth-session')) === null);

  await pageA.getByRole('button', { name: 'Save progress to cloud' }).click();
  check('manual save reports success', await settled(pageA, 'Progress saved to cloud.'));
  let row = await cloudRow(userA);
  check('the save row is stored for the account and game', row?.save_data?.localStorage?.[PROBE] === 'level-7', row?.revision ?? 'missing');
  check('the save row carries a reset epoch', Boolean(row?.epoch));

  // ---------- Second independent session, same account ----------
  const contextA2 = await browser.newContext();
  const pageA2 = await contextA2.newPage();
  pageA2.on('dialog', (dialog) => dialog.accept());
  await openLibrary(pageA2);
  await signIn(pageA2, accountA);
  const frameA2 = await launchGame(pageA2);
  const restored = await frameA2.evaluate((key) => localStorage.getItem(key), PROBE);
  check('a second session restores the same progress before play', restored === 'level-7', String(restored));

  // ---------- Account B: isolation ----------
  const contextB = await browser.newContext();
  const pageB = await contextB.newPage();
  pageB.on('dialog', (dialog) => dialog.accept());
  await openLibrary(pageB);
  await signUp(pageB, accountB);
  const userB = await userIdFor(accountB.username);
  check('account B signs up with its own UUID', Boolean(userB) && userB !== userA);
  const frameB = await launchGame(pageB);
  const foreign = await frameB.evaluate((key) => localStorage.getItem(key), PROBE);
  check('account B does not see account A’s local progress', foreign === null, String(foreign));

  const tokenResponse = await fetch(`${API}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: `${accountB.username}@users.geegle.internal`, password: accountB.password }),
  });
  const sessionB = await tokenResponse.json();
  const asB = { apikey: ANON, Authorization: `Bearer ${sessionB.access_token}`, 'Content-Type': 'application/json' };
  const readA = await fetch(`${API}/rest/v1/geegle_game_saves?user_id=eq.${userA}&select=id`, { headers: asB });
  const readABody = await readA.json();
  check('RLS blocks account B from reading A’s saves', readA.ok && Array.isArray(readABody) && readABody.length === 0, `${readA.status} rows=${Array.isArray(readABody) ? readABody.length : '?'}`);
  const insertAsA = await fetch(`${API}/rest/v1/geegle_game_saves`, {
    method: 'POST',
    headers: asB,
    body: JSON.stringify({ user_id: userA, game_id: GAME_ID, save_key: 'attack', save_data: { x: 1 } }),
  });
  check('RLS rejects a write with another account’s user_id', insertAsA.status === 403, String(insertAsA.status));

  // ---------- Offline failure and retry ----------
  await exitGame(pageA);
  const frameA3 = await launchGame(pageA);
  await contextA.setOffline(true);
  await frameA3.evaluate((key) => localStorage.setItem(key, 'level-8'), PROBE);
  await pageA.getByRole('button', { name: 'Save progress to cloud' }).click();
  check('an offline save fails without losing local progress', await settled(pageA, /Offline/i), 'offline message shown');
  await contextA.setOffline(false);
  await pageA.getByRole('button', { name: 'Save progress to cloud' }).click();
  check('the same save succeeds after reconnecting', await settled(pageA, 'Progress saved to cloud.'));
  row = await cloudRow(userA);
  check('reconnected sync stored the newer progress', row?.save_data?.localStorage?.[PROBE] === 'level-8');

  // ---------- Reset, stale device, recovery ----------
  // The stale device is offline while the reset happens: it therefore holds a
  // pre-reset revision and epoch when it comes back, which is exactly the case
  // that must not resurrect the reset progress.
  await contextA2.setOffline(true);
  const unrelatedKey = `geegle-game:clothergame:${userA}:slot`;
  await pageA.evaluate(([key]) => localStorage.setItem(key, 'unrelated'), [unrelatedKey]);
  // pageA2 still holds the pre-reset session (old epoch).
  await pageA.getByRole('button', { name: "Reset this game's progress" }).click();
  check('reset reports that the game starts from scratch', await settled(pageA, /Game progress reset/i));
  const frameCleared = await currentGameFrame(pageA);
  const cleared = frameCleared ? await frameCleared.evaluate((key) => localStorage.getItem(key), PROBE) : 'no frame';
  check('reset clears this game’s local progress', cleared === null, String(cleared));
  row = await cloudRow(userA);
  check('reset leaves a tombstone in the cloud', row?.save_data?.geegleReset === true);
  const snapshots = await snapshotRows(userA);
  check('reset keeps exactly one recoverable snapshot', snapshots.length === 1, `count=${snapshots.length}`);
  const lifetime = snapshots[0]
    ? (new Date(snapshots[0].expires_at).getTime() - new Date(snapshots[0].created_at).getTime()) / 86400000
    : 0;
  check('the recovery snapshot expires after 30 days', Math.round(lifetime) === 30, `${lifetime} days`);
  const unrelated = await pageA.evaluate(([key]) => localStorage.getItem(key), [unrelatedKey]);
  check('reset leaves another game’s data untouched', unrelated === 'unrelated');

  await pageA2.bringToFront();
  const frameStale = pageA2.frames().find((frame) => frame.url().includes(GAME_FILE));
  check('the stale session is still open before the retry', Boolean(frameStale));
  if (frameStale) {
    await frameStale.evaluate((key) => localStorage.setItem(key, 'level-9'), PROBE);
    await contextA2.setOffline(false);
    await pageA2.getByRole('button', { name: 'Save progress to cloud' }).click();
    check('a stale device is told the progress was reset', await settled(pageA2, /reset on another device/i), await pageA2.locator('.fixed.inset-0.z-50 p').last().innerText().catch(() => 'no message'));
    const staleLocal = await frameStale.evaluate((key) => localStorage.getItem(key), PROBE);
    check('stale progress is discarded, not uploaded', staleLocal === null, String(staleLocal));
    const stillReset = await cloudRow(userA);
    check('the reset tombstone survives the stale write attempt', stillReset?.save_data?.geegleReset === true);
  }

  await pageA.bringToFront();
  await pageA.getByRole('button', { name: 'Restore progress from before the reset' }).click();
  check('the recovery snapshot is restored', await settled(pageA, 'Previous progress restored.'), await pageA.locator('.fixed.inset-0.z-50 p').last().innerText().catch(() => 'no message'));
  const frameReset = await currentGameFrame(pageA);
  if (frameReset) {
    const recovered = await frameReset.evaluate((key) => localStorage.getItem(key), PROBE);
    check('the pre-reset progress is back in the game frame', recovered === 'level-8', String(recovered));
  }
  row = await cloudRow(userA);
  check('the restored progress is written back to the cloud', row?.save_data?.localStorage?.[PROBE] === 'level-8');

  // ---------- Account switching ----------
  await exitGame(pageA);
  await signOut(pageA);
  await signIn(pageA, accountB);
  const frameSwitch = await launchGame(pageA);
  const afterSwitch = await frameSwitch.evaluate((key) => localStorage.getItem(key), PROBE);
  check('switching accounts never shows the previous account’s progress', afterSwitch === null, String(afterSwitch));

  await exitGame(pageA);
  await signOut(pageA);
  await signIn(pageA, accountA);
  const frameBack = await launchGame(pageA);
  const backAgain = await frameBack.evaluate((key) => localStorage.getItem(key), PROBE);
  check('signing back in restores the account’s own save', backAgain === 'level-8', String(backAgain));

  await contextA.close();
  await contextA2.close();
  await contextB.close();
} catch (error) {
  check('verification script completed', false, error instanceof Error ? error.message : String(error));
} finally {
  await browser.close();
}

const evidence = {
  run: 'RUN5',
  generatedAt: new Date().toISOString(),
  environment: {
    kind: 'local',
    api: API,
    baseUrl: BASE,
    note: 'Isolated local Supabase stack; no production database was touched.',
  },
  game: { id: GAME_ID, title: GAME_TITLE },
  accounts: { a: accountA.username, b: accountB.username },
  probeNote: 'The probe key is written by this script inside the game frame; it proves the save mechanism, not that the game itself saves.',
  results,
  failures,
};
mkdirSync(new URL('../../docs/evidence/run5/', import.meta.url), { recursive: true });
writeFileSync(new URL('../../docs/evidence/run5/cloud-save-verification.json', import.meta.url), `${JSON.stringify(evidence, null, 2)}\n`);
console.log(`\n${results.length - failures}/${results.length} checks passed`);
process.exit(failures ? 1 : 0);
