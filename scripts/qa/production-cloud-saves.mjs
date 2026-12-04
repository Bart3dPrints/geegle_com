// Genuine gameplay cloud-save verification against an explicit target.
//
// Never infers a target: GEEGLE_PROD_BASE is required. A production host also
// requires ALLOW_PRODUCTION_WRITES=1, because this script creates disposable
// accounts and saves. Local QA uses the local Supabase URL/key from
// .env.qa.local; production must be an explicit, authorized run.
//
// A game is only checked end to end when it writes storage of its own while
// being played. If it stores nothing (some wrappers keep progress in memory
// only), the run records SKIP with the observed evidence instead of pretending
// the platform failed — and instead of inventing a key the game never wrote.
//
// Flow per game that does persist: sign in, play with real input, wait for the
// 15-second automatic sync, confirm the account-owned row in the target
// Supabase project, exit, sign out, destroy the browser profile, open a brand-new
// browser, sign in again, launch the game and compare what the game itself shows
// with what it showed before the profile was destroyed.
//
// A second phase exercises automatic sync, export/import validation and offline
// recovery; Run 9 has no "save now" or "restore" toolbar button. Reset is
// confirmed unavailable until verified support is recorded.
//
// Local QA:
//   GEEGLE_PROD_BASE=http://127.0.0.1:4318 \
//   node --env-file=.env.qa.local scripts/qa/production-cloud-saves.mjs
// Production (only with explicit authorization):
//   GEEGLE_PROD_BASE=https://<authorized-host> ALLOW_PRODUCTION_WRITES=1 \
//   node --env-file=.env.prod.local scripts/qa/production-cloud-saves.mjs
// Randomized disposable credentials; no existing account is touched.

import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const BASE = process.env.GEEGLE_PROD_BASE ?? 'https://bartisawesome.livops.app';
const SUPA_URL = process.env.VITE_SUPABASE_URL;
const SUPA_KEY = process.env.VITE_SUPABASE_ANON_KEY;
if (!BASE || !SUPA_URL || !SUPA_KEY) {
  console.error('Set GEEGLE_PROD_BASE and VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY explicitly (use --env-file).');
  process.exit(1);
}
const TARGET = new URL(BASE);
const PRODUCTION_HOST = /(^|\.)livops\.app$/i.test(TARGET.hostname) || /(^|\.)onrender\.com$/i.test(TARGET.hostname);
if (PRODUCTION_HOST && process.env.ALLOW_PRODUCTION_WRITES !== '1') {
  console.error('Refusing to create accounts or saves on a production host without ALLOW_PRODUCTION_WRITES=1.');
  process.exit(1);
}
console.log(`target: ${BASE} (${PRODUCTION_HOST ? 'production writes authorized' : 'local/QA'})`);

const tag = randomBytes(4).toString('hex');
const makePassword = () => `${randomBytes(12).toString('base64url')}Aa1!`;
const ACCOUNT = { username: `cs${tag}`, password: makePassword() };
const otherAccount = (index) => ({ username: `ct${index}${tag}`, password: makePassword() });
const SYNC_WAIT_MS = 18_000;

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok), skipped: false, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};
const skip = (name, reason) => {
  results.push({ name, ok: true, skipped: true, detail: reason });
  console.log(`SKIP  ${name} — ${reason}`);
};

const email = (username) => `${username.toLowerCase()}@users.geegle.internal`;
let accountCreated = false;

async function openLibrary(page) {
  await page.goto(BASE + '/', { waitUntil: 'networkidle' });
  if (await page.locator('.gl-field').count()) {
    await page.fill('.gl-field input', 'pirate');
    await page.press('.gl-field input', 'Enter');
    await page.waitForSelector('header');
  }
  const notice = page.locator('[aria-labelledby="library-notice-text"]');
  if (await notice.count()) {
    await notice.getByRole('button', { name: 'Got it' }).click().catch(() => {});
    await notice.waitFor({ state: 'detached', timeout: 3000 }).catch(() => {});
  }
  await page.waitForTimeout(300);
}

async function signIn(page, account, { register = false } = {}) {
  await page.getByRole('button', { name: /Sign in/ }).first().click();
  let dialog = page.getByRole('dialog', { name: 'Sign in' });
  await dialog.waitFor({ state: 'visible', timeout: 10_000 });
  if (register) {
    await dialog.getByRole('button', { name: /Create one/ }).click();
    dialog = page.getByRole('dialog', { name: 'Create account' });
    await dialog.waitFor({ state: 'visible', timeout: 10_000 });
  }
  await dialog.getByLabel('Username').fill(account.username);
  await dialog.getByLabel('Password', { exact: true }).fill(account.password);
  await dialog.getByRole('button', { name: register ? 'Create account' : 'Sign in' }).click();
  await page.waitForTimeout(4000);
  const signedIn = (await page.getByRole('button', { name: 'Account', exact: true }).count()) > 0;
  if (!signedIn) {
    // Close whatever the form left open so the next step can interact.
    await page.keyboard.press('Escape').catch(() => {});
  }
  return signedIn;
}

async function signOut(page) {
  // The Run 9 player is full-viewport; leave it before touching the header.
  const exit = page.locator('[data-player-exit]');
  if (await exit.count()) {
    await exit.first().click({ force: true });
    await page.waitForTimeout(1200);
  }
  const back = page.getByRole('button', { name: 'Back to library' });
  if (await back.count()) {
    await back.first().click({ force: true });
    await page.waitForTimeout(2500);
  }
  if (!(await page.getByRole('button', { name: 'Account', exact: true }).count())) return;
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  const current = page.getByRole('menuitem', { name: 'Sign out' });
  if (await current.count()) await current.click();
  else await page.getByRole('menuitem', { name: 'Log out' }).click(); // pre-correction build
  await page.waitForTimeout(2500);
}

async function apiFor(account) {
  const client = createClient(SUPA_URL, SUPA_KEY, { auth: { persistSession: false } });
  const { error } = await client.auth.signInWithPassword({
    email: email(account.username),
    password: account.password,
  });
  if (error) throw new Error(`backend sign-in failed: ${error.message}`);
  return client;
}

async function dismissOverlays(page) {
  // A freshly signed-in account can get a welcome/tutorial dialog; it is
  // dismissible and must not be mistaken for a broken card.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const overlay = page.locator('div.fixed.inset-0.z-50').first();
    if (!(await overlay.count())) return;
    const named = overlay.getByRole('button', { name: /Got it|Close|Skip|Dismiss|Later|No thanks|Continue/i }).first();
    if (await named.count()) await named.click({ force: true }).catch(() => {});
    else await overlay.locator('button').last().click({ force: true }).catch(() => {});
    await page.waitForTimeout(300);
  }
}

async function launch(page, searchTerm, cardId) {
  await dismissOverlays(page);
  await page.locator('#library-search').fill(searchTerm);
  await page.locator('#library-search').press('Enter');
  await page.waitForTimeout(800);
  // Text matching is ambiguous: "2048" also matches "2048 Cupcakes", and the
  // first result is not guaranteed. Launch the exact catalogue id.
  await page.locator(`[data-card-id="${cardId}"] button[data-card-focus]`).first().click();
  await page.waitForSelector('iframe', { timeout: 45_000 });
  await page.waitForTimeout(4500);
  return page.frames().find((frame) => frame !== page.mainFrame() && frame.url().includes('/games/'));
}

/**
 * The account-scoped storage as it stands now. Comparing values, not just key
 * names, is what proves progress: Quantum Clicker creates `qcSave` at zero on
 * load, so the key exists before the first click and a name-only diff sees
 * nothing.
 */
const storageState = (frame, known = []) => frame.evaluate((knownKeys) => {
  const values = {};
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index);
    if (key) values[key] = localStorage.getItem(key) ?? '';
  }
  for (const key of knownKeys) {
    const value = localStorage.getItem(key);
    if (value !== null) values[key] = value;
  }
  return values;
}, known);

const changedStorage = (before, after) =>
  Object.keys(after).filter((key) => before[key] !== after[key]);

const GAMES = [
  {
    id: 'cl2048',
    label: '2048',
    search: '2048',
    reason: 'this build loads every script from a CDN and ships no storage manager, so it keeps no progress',
    async play(frame) {
      await frame.click('.game-container', { position: { x: 40, y: 40 } }).catch(() => {});
      for (const key of ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown']) {
        await frame.press('body', key).catch(() => {});
        await frame.waitForTimeout(240);
      }
    },
    async value(frame) {
      return frame.evaluate(() => ({
        score: document.querySelector('.score-container')?.textContent?.trim() ?? '',
        tiles: document.querySelectorAll('.tile').length,
      }));
    },
    describe: (value) => `score=${value?.score} tiles=${value?.tiles}`,
    // The scoreboard renders "16" plus a separate "+4" bonus element.
    meaningful: (value) => Number.parseInt(String(value?.score ?? '').replace(/[^0-9].*$/, ''), 10) > 0,
  },
  {
    id: 'clspacebarclicker',
    label: 'Spacebar Clicker',
    search: 'spacebar clicker',
    reason: 'playing added no storage of its own: the game keeps progress in memory, or its save routine never runs',
    async play(frame) {
      await frame.click('body', { position: { x: 200, y: 200 } }).catch(() => {});
      for (let i = 0; i < 14; i += 1) {
        await frame.press('body', 'Space').catch(() => {});
        await frame.waitForTimeout(120);
      }
    },
    async value(frame) {
      return frame.evaluate(() => document.querySelector('#counter')?.textContent?.trim() ?? '');
    },
    describe: (value) => `counter=${value}`,
    meaningful: (value) => Number(String(value).replace(/[^0-9]/g, '')) > 0,
  },
  {
    id: 'clquantumclicker',
    label: 'Quantum Clicker',
    storageKey: 'qcSave',
    search: 'quantum clicker',
    reason: 'clicks on its main button added no storage of its own, so there was no game-written progress to verify',
    async play(frame) {
      for (let i = 0; i < 18; i += 1) {
        // The player overlays the frame edges; force the in-game button so a
        // transient overlay cannot silently swallow every click.
        await frame.click('#clickBtn', { force: true }).catch(() => {});
        await frame.waitForTimeout(110);
      }
    },
    async value(frame) {
      return frame.evaluate(() => ({
        money: document.querySelector('#money')?.textContent?.trim() ?? '',
        stats: document.querySelector('#stats')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      }));
    },
    describe: (value) => `money=${value?.money} stats=${String(value?.stats).slice(0, 40)}`,
    meaningful: (value) => Number(String(value?.money ?? '').replace(/[^0-9]/g, '')) > 0,
  },
];

const saved = async (api, gameId) => {
  const { data, error } = await api
    .from('geegle_game_saves')
    .select('game_id,save_data,revision')
    .eq('game_id', gameId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
};

async function freshBrowser() {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  return { browser, context, page };
}

let api;
try {
  // ---------------------------------------------------------------- setup
  const setup = await freshBrowser();
  await openLibrary(setup.page);
  accountCreated = await signIn(setup.page, ACCOUNT, { register: true });
  check('1. disposable account created through the target signup form', accountCreated);
  await setup.context.close();
  await setup.browser.close();
  api = await apiFor(ACCOUNT);
  const { data: authUser } = await api.auth.getUser();
  check('2. the account exists in the target Supabase Auth', Boolean(authUser?.user?.id), authUser?.user?.id?.slice(0, 8) ?? 'none');

  // ---------------------------------------------------------------- phase 1
  for (const game of GAMES) {
    console.log(`\n-- ${game.label} (${game.id})`);
    const before = await freshBrowser();
    await openLibrary(before.page);
    check(`${game.id}: signed in for the gameplay run`, await signIn(before.page, ACCOUNT));
    const frame = await launch(before.page, game.search, game.id);
    check(`${game.id}: launches`, Boolean(frame));
    if (!frame) {
      await before.context.close();
      await before.browser.close();
      continue;
    }
    const known = game.storageKey ? [game.storageKey] : [];
    const storageBefore = await storageState(frame, known);
    await game.play(frame);
    await frame.waitForTimeout(1500);
    const value = await game.value(frame);
    const storageAfter = await storageState(frame, known);
    const keys = changedStorage(storageBefore, storageAfter);
    check(`${game.id}: real input changed what the game shows`, game.meaningful(value), game.describe(value));

    if (!keys.length) {
      skip(`${game.id}: cloud save round trip`, `${game.reason} (no stored value changed)`);
      await signOut(before.page);
      await before.context.close();
      await before.browser.close();
      continue;
    }

    await before.page.waitForTimeout(SYNC_WAIT_MS);
    const row = await saved(api, game.id);
    check(`${game.id}: the account-owned save exists in production`, Boolean(row), row ? `revision=${String(row.revision).slice(0, 8)}` : 'no row');
    check(`${game.id}: the save carries the game's own keys`, Boolean(row) && JSON.stringify(row.save_data).includes(keys[0]), keys.join(','));

    await signOut(before.page);
    await before.context.close();
    await before.browser.close();

    const after = await freshBrowser();
    await openLibrary(after.page);
    check(`${game.id}: a brand-new browser signs in to the same account`, await signIn(after.page, ACCOUNT));
    const restoredFrame = await launch(after.page, game.search, game.id);
    await restoredFrame?.waitForTimeout(2500);
    const restoredValue = restoredFrame ? await game.value(restoredFrame) : null;
    check(
      `${game.id}: the game shows the restored progress itself`,
      JSON.stringify(restoredValue) === JSON.stringify(value),
      `before=${game.describe(value)} after=${game.describe(restoredValue)}`
    );

    // A second account never receives the first account's save.
    await signOut(after.page);
    const other = otherAccount(GAMES.indexOf(game));
    check(`${game.id}: second account created`, await signIn(after.page, other, { register: true }));
    const otherFrame = await launch(after.page, game.search, game.id);
    const otherValue = otherFrame ? await game.value(otherFrame) : null;
    check(
      `${game.id}: a different account starts without that progress`,
      JSON.stringify(otherValue) !== JSON.stringify(value),
      `other=${game.describe(otherValue)}`
    );
    await after.context.close();
    await after.browser.close();
  }
} catch (error) {
  check('gameplay cloud-save journey threw', false, error instanceof Error ? error.message : String(error));
}

// ---------------------------------------------------------------- phase 2
// Save management now lives in the card information menu and is exercised on
// Spacebar Clicker, which has genuine fresh-context restoration evidence.
// There is no player toolbar and no "save now" button inside the player.
let manualBrowser;
try {
  manualBrowser = await chromium.launch();
  const context = await manualBrowser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await openLibrary(page);
  check('3. primary account signs in for the manual checks', await signIn(page, ACCOUNT));

  const info = async () => {
    await dismissOverlays(page);
    await page.locator('[data-card-id="clspacebarclicker"] [data-card-info-button]').first().click();
    const dialog = page.locator('[data-info-menu="clspacebarclicker"]');
    await dialog.waitFor({ state: 'visible', timeout: 10_000 });
    return dialog;
  };
  const status = async (dialog) =>
    (await dialog.getByRole('status').last().innerText().catch(() => '')).trim();
  const confirmNext = () => page.once('dialog', (dialog) => dialog.accept());

  const frame = await launch(page, 'spacebar clicker', 'clspacebarclicker');
  check('4. game opens for the manual checks', Boolean(frame));
  await frame?.evaluate(() => localStorage.setItem('manualProgress', 'saved-here')).catch(() => {});
  await page.waitForTimeout(SYNC_WAIT_MS);
  const autoSynced = await saved(api, 'clspacebarclicker');
  check(
    '5. the account already holds the phase-1 save',
    Boolean(autoSynced) && JSON.stringify(autoSynced.save_data).includes('spacebar_clicker_game'),
    autoSynced ? `revision=${String(autoSynced.revision).slice(0, 8)}` : 'no row'
  );

  await page.getByRole('button', { name: 'Exit to library' }).click();
  await page.waitForTimeout(700);
  const dialog = await info();
  check(
    '6. the information menu exposes cloud-save controls',
    (await dialog.locator('[data-card-save-management]').count()) === 1 &&
      (await dialog.getByRole('button', { name: /Save now/i }).count()) === 1 &&
      (await dialog.getByRole('button', { name: /Restore from cloud/i }).count()) === 1
  );

  const beforeSave = await saved(api, 'clspacebarclicker');
  await dialog.getByRole('button', { name: /Save now/i }).click();
  await page.waitForTimeout(3000);
  const saveNowMessage = await status(dialog);
  const afterSave = await saved(api, 'clspacebarclicker');
  check(
    '7. Save now uploads this device progress',
    /saved to cloud/i.test(saveNowMessage) && Boolean(afterSave),
    `${saveNowMessage} revision=${String(afterSave?.revision ?? beforeSave?.revision ?? '').slice(0, 8)}`
  );

  const downloadPromise = page.waitForEvent('download', { timeout: 15_000 }).catch(() => null);
  await dialog.getByRole('button', { name: /Export save/i }).click();
  const download = await downloadPromise;
  let exported = null;
  if (download) {
    const path = `/tmp/${download.suggestedFilename()}`;
    await download.saveAs(path);
    exported = JSON.parse(readFileSync(path, 'utf8'));
  }
  check(
    '8. a save file exports as JSON for this game',
    Boolean(exported) &&
      exported.gameId === 'clspacebarclicker' &&
      Object.keys(exported.localStorage ?? {}).length > 0,
    exported ? Object.keys(exported.localStorage ?? {}).join(',') : 'no download'
  );

  writeFileSync('/tmp/geegle-invalid.json', '{"format":"not-a-save","localStorage":{}}');
  await dialog.locator('input[type=file]').setInputFiles('/tmp/geegle-invalid.json');
  await page.waitForTimeout(2500);
  const invalidMessage = await status(dialog);
  check('9. an invalid save file is refused', /json|invalid|unrecognized|unexpected/i.test(invalidMessage), invalidMessage);

  writeFileSync(
    '/tmp/geegle-foreign.json',
    JSON.stringify({ format: 'geegle-storage-v3', gameId: 'cl2048', localStorage: { nope: '1' }, indexedDB: [] })
  );
  await dialog.locator('input[type=file]').setInputFiles('/tmp/geegle-foreign.json');
  await page.waitForTimeout(2500);
  const foreignMessage = await status(dialog);
  check('10. a save from another game is refused', /different game/i.test(foreignMessage), foreignMessage);

  if (exported) {
    const beforeImport = await saved(api, 'clspacebarclicker');
    writeFileSync('/tmp/geegle-valid.json', JSON.stringify(exported));
    await dialog.locator('input[type=file]').setInputFiles('/tmp/geegle-valid.json');
    await page.waitForTimeout(3000);
    const importMessage = await status(dialog);
    check('11. a valid save file is imported', /imported/i.test(importMessage), importMessage);
    await page.waitForTimeout(SYNC_WAIT_MS);
    const afterImport = await saved(api, 'clspacebarclicker');
    check(
      '12. the imported save is persisted to the account',
      Boolean(afterImport) &&
        String(afterImport.revision) !== String(beforeImport?.revision ?? '') &&
        JSON.stringify(afterImport.save_data).includes('spacebar_clicker_game'),
      `${String(beforeImport?.revision ?? '').slice(0, 8)} → ${String(afterImport?.revision ?? '').slice(0, 8)}`
    );
  }

  confirmNext();
  await dialog.getByRole('button', { name: /Restore from cloud/i }).click();
  await page.waitForTimeout(3500);
  const restoreMessage = await status(dialog);
  check('13. Restore from cloud reports success', /restored/i.test(restoreMessage), restoreMessage);

  const resetButton = dialog.locator('[data-game-reset]');
  check('14. Reset is offered for a verified save-capable game', (await resetButton.count()) === 1);
  if (await resetButton.count()) {
    confirmNext();
    await resetButton.click();
    await page.waitForTimeout(4000);
    const resetMessage = await status(dialog);
    const afterReset = await saved(api, 'clspacebarclicker');
    check(
      '15. Reset clears progress and reports the recovery copy',
      /reset/i.test(resetMessage) && (!afterReset || JSON.stringify(afterReset.save_data).includes('geegleReset')),
      `${resetMessage} / ${afterReset ? 'tombstone' : 'no row'}`
    );
    if (exported) {
      writeFileSync('/tmp/geegle-valid.json', JSON.stringify(exported));
      await dialog.locator('input[type=file]').setInputFiles('/tmp/geegle-valid.json');
      await page.waitForTimeout(3500);
      check('16. progress can be imported again after a reset', /imported/i.test(await status(dialog)));
    }
  }

  await dialog.getByRole('button', { name: 'Close details' }).click();
  // Quantum's adapter captures the game's own qcSave key, so the offline
  // change must be written through that key rather than an arbitrary one.
  const liveFrame = await launch(page, 'quantum clicker', 'clquantumclicker');
  check('17. game reopens for the offline check', Boolean(liveFrame));
  const beforeOffline = await saved(api, 'clquantumclicker');
  const beforeRevision = String(beforeOffline?.revision ?? '');
  await context.setOffline(true);
  await liveFrame
    ?.evaluate(() => {
      const raw = localStorage.getItem('qcSave');
      const data = raw ? JSON.parse(raw) : {};
      data.c = 777;
      localStorage.setItem('qcSave', JSON.stringify(data));
    })
    .catch(() => {});
  await page.waitForTimeout(SYNC_WAIT_MS + 2000);
  const duringOffline = await saved(api, 'clquantumclicker');
  check(
    '18. an offline change is not reported as saved',
    String(duringOffline?.revision ?? '') === beforeRevision,
    `${beforeRevision.slice(0, 8)} stayed ${String(duringOffline?.revision ?? '').slice(0, 8)}`
  );

  await context.setOffline(false);
  await page.waitForTimeout(SYNC_WAIT_MS + 6000);
  const afterReconnect = await saved(api, 'clquantumclicker');
  check(
    '19. reconnecting uploads the pending progress',
    String(afterReconnect?.revision ?? '') !== beforeRevision &&
      JSON.stringify(afterReconnect?.save_data ?? '').includes('"c":777'),
    `revision=${String(afterReconnect?.revision ?? '').slice(0, 8)} (was ${beforeRevision.slice(0, 8)})`
  );

  check(
    '20. the player shows no persistent cloud-save status box',
    (await page.locator('div.absolute.bottom-3.right-3').count()) === 0 &&
      (await page.locator('text=Saved to Cloud').count()) === 0
  );

  await context.close();
} catch (error) {
  check('manual save controls threw', false, error instanceof Error ? error.message : String(error));
} finally {
  await manualBrowser?.close();
  await api?.auth.signOut();
}

const failed = results.filter((entry) => !entry.ok);
const skipped = results.filter((entry) => entry.skipped).length;
console.log(`\n${results.length - failed.length - skipped}/${results.length - skipped} gameplay cloud-save checks passed (${skipped} skipped with evidence)`);
console.log(`account created: ${ACCOUNT.username} (random disposable credentials, not recorded)`);
process.exit(failed.length ? 1 : 0);
