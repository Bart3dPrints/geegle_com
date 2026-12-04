// Run 10C.1 — real gameplay cloud saves for two disposable accounts.
//
// For each named game this run:
//   1. signs in through the real UI as account A and clears A's row so the
//      run starts from a known state;
//   2. opens the game through its own library card;
//   3. creates progress with real input on the game's own control;
//   4. reads the game's own on-screen progress before and after play;
//   5. waits for the automatic sync and reads the backend row as A;
//   6. opens a brand-new browser context, signs in as A, launches the game
//      and reads the on-screen progress BEFORE playing (restored);
//   7. opens another brand-new context, signs in as B, launches the game and
//      confirms B does not see A's progress.
//
// Nothing here writes storage on the game's behalf: every stored value comes
// from the game's own save routine after input on its own control.
//
// Run: GEEGLE_AUTH_BASE=http://127.0.0.1:4174 \
//        node --env-file=.env.local scripts/qa/run10c1-authenticated-cloud-saves.mjs [gameId]

import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';

const BASE = process.env.GEEGLE_AUTH_BASE ?? 'http://127.0.0.1:4174';
const SUPA_URL = process.env.VITE_SUPABASE_URL;
const SUPA_KEY = process.env.VITE_SUPABASE_ANON_KEY;
const OUT = process.env.GEEGLE_OUT ?? 'docs/run10c1';
const SHOTS = `${OUT}/shots`;
const A = { username: 'qauser1', password: 'GeegleTest123!' };
const B = { username: 'qauser2', password: 'GeegleTest123!' };
const SYNC_WAIT_MS = 45_000;

if (!SUPA_URL || !SUPA_KEY) {
  console.error('VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are required (use --env-file).');
  process.exit(2);
}

const api = createClient(SUPA_URL, SUPA_KEY, { auth: { persistSession: false } });

/** The game's own controls and its own readout of progress. */
const GAMES = {
  clspacebarclicker: {
    label: 'Spacebar Clicker',
    file: 'clspacebarclicker.html',
    storageKey: 'spacebar_clicker_game',
    /** Press the game's own SPACEBAR button, with real mouse input. */
    async play(page, frame) {
      const button = frame.locator('#sb');
      await button.scrollIntoViewIfNeeded();
      for (let i = 0; i < 12; i += 1) await button.click({ force: true });
    },
    /** What the game itself shows for this account's progress. */
    progress: (frame) => frame.evaluate(() => {
      const raw = document.getElementById('counter')?.textContent ?? '';
      return Number(raw.replace(/[^0-9.]/g, '')) || 0;
    }),
    /** The game's own persisted value, parsed from its own save format. */
    persisted: (raw) => {
      try {
        const parsed = JSON.parse(raw);
        return typeof parsed?.v === 'number' ? parsed.v : null;
      } catch {
        return null;
      }
    },
  },
  clquantumclicker: {
    label: 'Quantum Clicker',
    file: 'clQuantumClicker.html',
    storageKey: 'qcSave',
    /** Press the game's own CLICK button, with real mouse input. */
    async play(page, frame) {
      const button = frame.locator('#clickBtn');
      await button.scrollIntoViewIfNeeded();
      for (let i = 0; i < 12; i += 1) await button.click({ force: true });
    },
    progress: (frame) => frame.evaluate(() => {
      const raw = document.getElementById('money')?.textContent ?? '';
      return Number(raw.replace(/[^0-9.]/g, '')) || 0;
    }),
    persisted: (raw) => {
      try {
        const parsed = JSON.parse(raw);
        return typeof parsed?.c === 'number' ? parsed.c : null;
      } catch {
        return null;
      }
    },
  },
};

const only = process.argv[2];
const results = [];
const observations = [];
/** Not a check: something seen and reported without a pass/fail claim. */
const observe = (game, name, detail = '') => {
  observations.push({ game, name, detail });
  console.log(`NOTE  [${game}] ${name}${detail ? ` — ${detail}` : ''}`);
};
const record = (game, name, ok, detail = '') => {
  results.push({ game, name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${game}] ${name}${detail ? ` — ${detail}` : ''}`);
};

async function signInClient(user) {
  const client = createClient(SUPA_URL, SUPA_KEY, { auth: { persistSession: false } });
  const signed = await client.auth.signInWithPassword({
    email: `${user.username}@users.geegle.internal`,
    password: user.password,
  });
  if (signed.error) throw new Error(`sign in ${user.username}: ${signed.error.message}`);
  return { client, userId: signed.data.user.id };
}

async function newSignedIn(browser, user) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(`${BASE}/#games`, { waitUntil: 'networkidle' });
  const notice = page.locator('[aria-labelledby="library-notice-text"]');
  if (await notice.count()) await notice.getByRole('button', { name: 'Got it' }).click();
  await page.getByRole('button', { name: /Sign in/ }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Sign in' });
  await dialog.getByLabel('Username').fill(user.username);
  await dialog.getByLabel('Password', { exact: true }).fill(user.password);
  await dialog.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForTimeout(2500);
  return { context, page };
}

/** Open the game through its own card and return the game frame. */
async function launch(browser, page, id, spec) {
  // Enter can render the same game twice (the library row and the search
  // result), so this takes the first matching card.
  const card = page.locator(`[data-card-id="${id}"]`).first();
  // The library notice only appears once per browser profile, and account B
  // may still have it open, so both account sessions dismiss it here.
  const notice = page.locator('[aria-labelledby="library-notice-text"]');
  if (await notice.count()) await notice.getByRole('button', { name: 'Got it' }).click();
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const search = page.getByRole('combobox', { name: /Search games/ });
    await search.fill(spec.label);
    await page.waitForTimeout(400);
    // A fresh profile navigates to the search surface; Enter renders its
    // results there, so the same gesture works for both accounts.
    await search.press('Enter');
    await page.waitForTimeout(500);
    try {
      await card.waitFor({ timeout: 15_000 });
      break;
    } catch (error) {
      if (attempt === 2) throw error;
      // A fresh profile can land on the search page rather than the library.
      await page.goto(`${BASE}/#games`, { waitUntil: 'networkidle' });
      if (await notice.count()) await notice.getByRole('button', { name: 'Got it' }).click();
    }
  }
  await card.locator('[data-card-focus]').first().click();
  await page.waitForSelector('iframe', { timeout: 30_000 });
  const frame = await waitForFrame(page, spec.file);
  await frame.waitForSelector('body', { timeout: 20_000 });
  await page.waitForTimeout(2500);
  return frame;
}

async function waitForFrame(page, file) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const frame = page.frames().find((candidate) => candidate.url().includes(file));
    if (frame) return frame;
    await page.waitForTimeout(250);
  }
  throw new Error(`game frame for ${file} never appeared`);
}

/** The game writes its own key inside this account's namespace. */
const scopedKey = (id, userId, key) => `geegle-game:${id}:${userId}:${key}`;

async function readRow(client, userId, id) {
  const { data, error } = await client
    .from('geegle_game_saves')
    .select('revision,save_data')
    .eq('user_id', userId)
    .eq('game_id', id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

async function waitForRow(client, userId, id, accept) {
  const deadline = Date.now() + SYNC_WAIT_MS;
  let last = null;
  while (Date.now() < deadline) {
    last = await readRow(client, userId, id);
    if (last && accept(last)) return last;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return last;
}

async function runGame(browser, id, spec) {
  const accountA = await signInClient(A);
  const accountB = await signInClient(B);
  // Start from a known state: no row for A on this game.
  await accountA.client.from('geegle_game_saves')
    .delete().eq('user_id', accountA.userId).eq('game_id', id);

  // 1-5: play as A and let the automatic sync run.
  const sessionA = await newSignedIn(browser, A);
  const errors = [];
  sessionA.page.on('pageerror', (error) => errors.push(error.message));
  const frameA = await launch(browser, sessionA.page, id, spec);
  const before = await spec.progress(frameA);
  await spec.play(sessionA.page, frameA);
  await sessionA.page.waitForTimeout(1500);
  const after = await spec.progress(frameA);
  record(id, `real input advanced the game's own progress (${before} → ${after})`, after > before, JSON.stringify({ before, after }));

  const storedA = await sessionA.page.evaluate((key) => localStorage.getItem(key), scopedKey(id, accountA.userId, spec.storageKey));
  record(id, "the game wrote its own save into this account's namespace", storedA !== null, storedA === null ? 'missing' : `${storedA.length} bytes`);

  // The automatic sync is 15 s; poll the backend as the same account.
  const storedValue = (candidate) => candidate?.save_data?.localStorage?.[spec.storageKey];
  const row = await waitForRow(accountA.client, accountA.userId, id,
    (candidate) => typeof storedValue(candidate) === 'string' && spec.persisted(storedValue(candidate)) !== null);
  // The row stores the game's own save string verbatim, so it is parsed once.
  const seeded = row ? spec.persisted(storedValue(row)) : null;
  record(id, 'the played progress reached the cloud row as this account', seeded !== null,
    row ? `revision ${row.revision}, value ${seeded}` : 'no row');
  record(id, "the stored value is the progress the game created", seeded !== null && seeded >= after,
    JSON.stringify({ stored: seeded, onScreen: after }));

  mkdirSync(SHOTS, { recursive: true });
  await sessionA.page.screenshot({ path: `${SHOTS}/${id}-played.png` });
  await sessionA.context.close();

  // 6: a brand-new browser context restores the progress before play.
  const sessionA2 = await newSignedIn(browser, A);
  const frameA2 = await launch(browser, sessionA2.page, id, spec);
  const restored = await spec.progress(frameA2);
  record(id, 'a new browser shows the restored progress before any play', restored === after,
    JSON.stringify({ restored, expected: after }));
  await sessionA2.page.screenshot({ path: `${SHOTS}/${id}-restored.png` });
  await sessionA2.context.close();

  // 7: a different account does not see A's progress.
  const sessionB = await newSignedIn(browser, B);
  const frameB = await launch(browser, sessionB.page, id, spec);
  const seenByB = await spec.progress(frameB);
  record(id, "a different account does not receive account A's progress", seenByB === 0,
    JSON.stringify({ seenByB, aProgress: after }));
  const rowB = await readRow(accountB.client, accountB.userId, id);
  record(id, 'the second account has no row written by account A', !rowB || rowB.revision !== row?.revision,
    rowB ? `B revision ${rowB.revision}` : 'no row');
  await sessionB.page.screenshot({ path: `${SHOTS}/${id}-account-b.png` });
  await sessionB.context.close();

  // A browser media warning (an interrupted play() promise from the game's own
  // soundtrack) is reported, but it is not a script fault. Every other page
  // error is a real defect and fails this check.
  const isMediaWarning = (message) => /play\(\) request was interrupted/i.test(message);
  const scriptErrors = errors.filter((message) => !isMediaWarning(message));
  const mediaWarnings = errors.filter(isMediaWarning);
  record(id, 'playing the game raised no uncaught script error', scriptErrors.length === 0,
    scriptErrors.slice(0, 3).join(' | '));
  if (mediaWarnings.length) {
    observe(id, 'the game soundtrack interrupted its own play() promise',
      `${mediaWarnings.length} time(s); sound only, saving unaffected`);
  }
  void accountA;
  void accountB;
}

const browser = await chromium.launch();
try {
  for (const [id, spec] of Object.entries(GAMES)) {
    if (only && only !== id) continue;
    console.log(`\n=== ${spec.label} (${id}) ===`);
    try {
      await runGame(browser, id, spec);
    } catch (error) {
      record(id, 'journey completed', false, error instanceof Error ? error.message.split('\n')[0] : String(error));
    }
  }
} finally {
  await browser.close();
}

const failed = results.filter((result) => !result.ok);
mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/authenticated-cloud-saves.json`, `${JSON.stringify({
  base: BASE,
  project: SUPA_URL.replace(/^https:\/\/([a-z]+)\..*$/, '$1'),
  accounts: [A.username, B.username],
  runAt: new Date().toISOString(),
  results,
  observations,
}, null, 2)}\n`);
console.log(`\n${results.length - failed.length}/${results.length} authenticated gameplay cloud-save checks passed`);
if (failed.length) process.exitCode = 1;
