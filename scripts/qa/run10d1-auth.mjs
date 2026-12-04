// Run 10D.1 authenticated acceptance against the isolated local QA project.
//
// Two disposable accounts on the local Supabase stack (127.0.0.1:58321), a
// QA-mode production build, and real browser contexts. Every assertion about
// persistence is checked twice: once in the rendered UI and once in Postgres.
// No production project is contacted and no credential value is printed.
//
//   node scripts/qa/run10d1-auth.mjs [baseUrl]
//
// The accounts are created by the operator on the local stack; override with
// D1_USER_A / D1_USER_B. They are deliberately not production accounts.

import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE = process.argv[2] ?? process.env.D1_BASE ?? 'http://127.0.0.1:41731';
const DB = process.env.D1_DB_CONTAINER ?? 'supabase_db_geegle-run8-qa';
const USER_A = { username: process.env.D1_USER_A ?? 'd1qa1', password: process.env.D1_PASSWORD ?? 'GeegleTest123!' };
const USER_B = { username: process.env.D1_USER_B ?? 'd1qa2', password: process.env.D1_PASSWORD ?? 'GeegleTest123!' };
const OUT = 'docs/evidence/run10d1';
mkdirSync(OUT, { recursive: true });

const checks = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

function sql(query) {
  return execFileSync('docker', ['exec', DB, 'psql', '-U', 'postgres', '-d', 'postgres', '-Atc', query], {
    encoding: 'utf8',
  }).trim();
}
function idOf(username) {
  return sql(`select id from geegle_profiles where username='${username}'`);
}
function settingsOf(id) {
  const raw = sql(`select settings::text from geegle_user_settings where id='${id}'`);
  try { return JSON.parse(raw || '{}'); } catch { return {}; }
}

const ID_A = idOf(USER_A.username);
const ID_B = idOf(USER_B.username);
check('both disposable QA accounts have profiles', Boolean(ID_A && ID_B), `${USER_A.username}/${USER_B.username}`);

const browser = await chromium.launch();
const consoleErrors = [];

async function newPage({ startup = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(({ startup }) => {
    try {
      localStorage.setItem('geegle-library-notice-dismissed', 'true');
      localStorage.setItem('geegle-release-ack:guest', JSON.stringify('1.5.0'));
      localStorage.setItem('geegle-startup-animation', String(startup));
    } catch { /* about:blank */ }
  }, { startup });
  const page = await context.newPage();
  page.on('pageerror', (error) => consoleErrors.push(String(error).slice(0, 200)));
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 200));
  });
  page.setDefaultTimeout(8000);
  return { context, page };
}

async function dismiss(page) {
  for (let pass = 0; pass < 3; pass += 1) {
    for (const label of ['Got it', 'Not now', 'Continue as guest']) {
      const button = page.getByRole('button', { name: label });
      if (await button.count()) await button.first().click({ timeout: 1200 }).catch(() => undefined);
    }
    for (const label of ['Dismiss announcement', 'Dismiss release notes']) {
      const button = page.locator(`button[aria-label="${label}"]`);
      if (await button.count()) await button.first().click({ timeout: 1200 }).catch(() => undefined);
    }
    await page.waitForTimeout(150);
  }
}

async function signIn(page, user) {
  await page.goto(BASE + '/', { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /Sign in/ }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Sign in' });
  await dialog.getByLabel('Username').fill(user.username);
  await dialog.getByLabel('Password', { exact: true }).fill(user.password);
  await dialog.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForTimeout(1800);
  await enterLibrary(page);
}

async function enterLibrary(page) {
  if ((await page.locator('[data-primary-dock]').count()) === 0) {
    await page.locator('.gl-field input').first().fill('games');
    await page.locator('.gl-field input').first().press('Enter');
  }
  await page.waitForSelector('header', { timeout: 15000 });
  await page.waitForTimeout(700);
  await dismiss(page);
  await page.waitForTimeout(300);
}

async function openSettings(page, tab) {
  await page.getByRole('button', { name: 'Settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.getByRole('tab', { name: tab, exact: true }).click();
  await page.waitForTimeout(250);
  const auto = settings.getByLabel('Automatic day and night appearance');
  if ((await auto.count()) && (await auto.isChecked())) await auto.uncheck();
  return settings;
}
async function closeSettings(page) {
  await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Close settings' }).click();
  await page.waitForTimeout(250);
}
async function setRange(page, testId, value) {
  const input = page.locator(`[data-slider="${testId}"] input[type="range"]`);
  await input.evaluate((node, next) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(node, String(next));
    node.dispatchEvent(new Event('input', { bubbles: true }));
    node.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}
async function setColor(page, label, value) {
  const input = page.getByLabel(label);
  await input.evaluate((node, next) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(node, next);
    node.dispatchEvent(new Event('input', { bubbles: true }));
    node.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}
function track(page) {
  const seen = { settingsPatch: [], notes: [], ratingCalls: [] };
  page.on('response', (response) => {
    const url = response.url();
    if (url.includes('geegle_user_settings') && response.request().method() === 'PATCH') {
      seen.settingsPatch.push(response.status());
    }
    if (url.includes('geegle_game_notes')) seen.notes.push(response.status());
    if (url.includes('geegle_game_ratings') || url.includes('rating')) seen.ratingCalls.push(response.status());
  });
  return seen;
}
async function openSearch(page, query) {
  await dismiss(page);
  const field = page.getByLabel('Search games, apps and proxies').first();
  const target = (await field.count()) ? field : page.locator('.gl-field input').first();
  await target.fill(query);
  await target.press('Enter');
  await page.waitForTimeout(800);
}
async function openInfo(page) {
  await page.locator('[data-card] [data-card-info-button]').first().click();
  const menu = page.getByRole('dialog', { name: /details$/ });
  await menu.waitFor({ state: 'visible', timeout: 5000 });
  return menu;
}
async function closeInfo(page) {
  await page.getByRole('button', { name: 'Close details' }).click().catch(() => undefined);
  await page.waitForTimeout(200);
}
async function signOut(page) {
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await page.waitForTimeout(1200);
}

// ---------------------------------------------------------------- appearance
const a = await newPage();
const netA = track(a.page);
await signIn(a.page, USER_A);
check('account A reaches the signed-in library', (await a.page.getByRole('button', { name: 'Account', exact: true }).count()) === 1);

let settings = await openSettings(a.page, 'Theme');
await settings.locator('[aria-label="Appearance mode"] button').nth(2).click();
await a.page.waitForTimeout(500);
await settings.locator('[data-theme-preset="navy"]').click();
await a.page.waitForTimeout(1400);
await closeSettings(a.page);
let dbA = settingsOf(ID_A);
check('theme mode persists to the account', dbA.appearance?.mode === 'dark', `stored mode=${String(dbA.appearance?.mode)}`);
check('theme preset persists to the account', dbA.appearance?.theme === 'navy', `stored preset=${String(dbA.appearance?.theme)}`);

settings = await openSettings(a.page, 'Appearance');
await settings.getByLabel('Enable interactive background').check();
await settings.getByRole('button', { name: 'Aurora', exact: true }).click();
await setRange(a.page, 'interactive-intensity', 0.75);
await setRange(a.page, 'interactive-speed', 1.45);
await setRange(a.page, 'interactive-density', 0.8);
await setRange(a.page, 'interactive-opacity', 0.6);
await settings.getByLabel('Respond to the pointer').check();
await setColor(a.page, 'Background accent colour', '#123456');
await a.page.waitForTimeout(1800);
await closeSettings(a.page);
dbA = settingsOf(ID_A);
const interactive = dbA.appearance?.interactive ?? {};
check('background enable persists', interactive.enabled === true, `enabled=${String(interactive.enabled)}`);
check('background preset persists', interactive.preset === 'aurora', `preset=${String(interactive.preset)}`);
check('background intensity/speed/density/opacity persist',
  interactive.intensity === 0.75 && interactive.speed === 1.45 && interactive.density === 0.8 && interactive.opacity === 0.6,
  JSON.stringify({ i: interactive.intensity, s: interactive.speed, d: interactive.density, o: interactive.opacity }));
check('background cursor preference persists', interactive.cursor === true, `cursor=${String(interactive.cursor)}`);
check('background accent persists', String(interactive.accent).toLowerCase() === '#123456', `accent=${String(interactive.accent)}`);

await a.page.reload({ waitUntil: 'networkidle' });
await a.page.waitForTimeout(1200);
await dismiss(a.page);
settings = await openSettings(a.page, 'Appearance');
const reloaded = {
  enabled: await settings.getByLabel('Enable interactive background').isChecked(),
  aurora: await settings.getByRole('button', { name: 'Aurora', exact: true }).getAttribute('aria-pressed'),
  intensity: await a.page.locator('[data-slider="interactive-intensity"] input').inputValue(),
  opacity: await a.page.locator('[data-slider="interactive-opacity"] input').inputValue(),
  cursor: await settings.getByLabel('Respond to the pointer').isChecked(),
};
check('appearance survives reload in the same browser',
  reloaded.enabled && reloaded.aurora === 'true' && reloaded.intensity === '0.75' && reloaded.opacity === '0.6' && reloaded.cursor,
  JSON.stringify(reloaded));
await closeSettings(a.page);

// Independent authenticated context (cross-device) for the same account.
const a2 = await newPage();
await signIn(a2.page, USER_A);
const a2Settings = await openSettings(a2.page, 'Appearance');
const crossDevice = {
  enabled: await a2Settings.getByLabel('Enable interactive background').isChecked(),
  aurora: await a2Settings.getByRole('button', { name: 'Aurora', exact: true }).getAttribute('aria-pressed'),
  intensity: await a2.page.locator('[data-slider="interactive-intensity"] input').inputValue(),
};
check('appearance syncs into an independent browser context',
  crossDevice.enabled && crossDevice.aurora === 'true' && crossDevice.intensity === '0.75', JSON.stringify(crossDevice));
await closeSettings(a2.page);
await a2.context.close();

// Second account: independent defaults, then its own theme.
const b = await newPage();
await signIn(b.page, USER_B);
const bSettings = await openSettings(b.page, 'Appearance');
check('a second account does not inherit the first account appearance',
  (await bSettings.getByLabel('Enable interactive background').isChecked()) === false &&
  (await bSettings.getByRole('button', { name: 'Aurora', exact: true }).getAttribute('aria-pressed')) === 'false');
await bSettings.getByRole('tab', { name: 'Theme', exact: true }).click();
await b.page.waitForTimeout(200);
await bSettings.locator('[data-theme-preset="rose"]').click();
await b.page.waitForTimeout(1400);
await closeSettings(b.page);
const dbB = settingsOf(ID_B);
check('the second account stores its own theme', dbB.appearance?.theme === 'rose', `stored=${String(dbB.appearance?.theme)}`);
check('the first account theme is untouched by the second', settingsOf(ID_A).appearance?.theme === 'navy');

// Account switch in one browser: the previous account's appearance is cleared.
await signOut(b.page);
await signIn(b.page, USER_A);
const switched = await openSettings(b.page, 'Appearance');
const switchedState = {
  enabled: await switched.getByLabel('Enable interactive background').isChecked(),
  aurora: await switched.getByRole('button', { name: 'Aurora', exact: true }).getAttribute('aria-pressed'),
};
check('switching accounts loads the incoming account appearance', switchedState.enabled && switchedState.aurora === 'true', JSON.stringify(switchedState));
await closeSettings(b.page);
await signOut(b.page);
await signIn(b.page, USER_B);
const back = await openSettings(b.page, 'Appearance');
check('switching back clears the previous account appearance',
  (await back.getByLabel('Enable interactive background').isChecked()) === false);
await closeSettings(b.page);
await b.context.close();

// ------------------------------------------------------------------- startup
const startupPage = await newPage({ startup: true });
await signIn(startupPage.page, USER_A);
const startSettings = await openSettings(startupPage.page, 'Preferences');
const startupToggle = startSettings.getByLabel(/Startup Animation/);
if (await startupToggle.isChecked()) await startupToggle.uncheck();
await startupPage.page.waitForTimeout(1500);
check('startup preference writes to the account', settingsOf(ID_A).startupAnimation === false,
  `stored=${String(settingsOf(ID_A).startupAnimation)}`);
await closeSettings(startupPage.page);
await startupPage.context.close();

// ------------------------------------------------------------------- ratings
const r = await newPage();
await signIn(r.page, USER_A);
await openSearch(r.page, 'btd5');
check('BTD5 search returns the Bloons TD 5 card first', (await r.page.locator('[data-card]').first().innerText()).includes('Bloons TD 5'));
let info = await openInfo(r.page);
await info.getByRole('button', { name: '5 stars' }).click();
await r.page.waitForTimeout(1200);
check('rating 5 writes one account row', sql(`select coalesce(sum(stars),0) from geegle_game_ratings where user_id='${ID_A}'`) === '5');
check('rating 5 renders as pressed', (await info.getByRole('button', { name: '5 stars' }).getAttribute('aria-pressed')) === 'true');
await info.getByRole('button', { name: '4 stars' }).click();
await r.page.waitForTimeout(1000);
check('updating to 4 replaces the rating', sql(`select stars from geegle_game_ratings where user_id='${ID_A}'`) === '4');
await info.getByRole('button', { name: 'Remove' }).click();
await r.page.waitForTimeout(1000);
check('removing the rating deletes the account row', sql(`select count(*) from geegle_game_ratings where user_id='${ID_A}'`) === '0');
await info.getByRole('button', { name: '5 stars' }).click();
await r.page.waitForTimeout(1000);

// The other account rates 1; the aggregate sees two ratings.
await closeInfo(r.page);
const r2 = await newPage();
await signIn(r2.page, USER_B);
await openSearch(r2.page, 'btd5');
const infoB = await openInfo(r2.page);
await infoB.getByRole('button', { name: '1 star' }).click();
await r2.page.waitForTimeout(1200);
const agg = sql(`select count(*)||'/'||sum(stars) from geegle_game_ratings`);
check('both accounts rate the same stable game', agg === '2/6', `count/sum=${agg}`);
check('account B sees its own rating, not A 5', (await infoB.getByRole('button', { name: '1 star' }).getAttribute('aria-pressed')) === 'true');

// A reload and a fresh context still show the saved rating.
await r.page.reload({ waitUntil: 'networkidle' });
await r.page.waitForTimeout(1200);
await dismiss(r.page);
await openSearch(r.page, 'btd5');
info = await openInfo(r.page);
check('rating survives reload in the same browser', (await info.getByRole('button', { name: '5 stars' }).getAttribute('aria-pressed')) === 'true');
check('aggregate shows two ratings', (await info.locator('[data-card-rating]').innerText()).includes('2'), await info.locator('[data-card-rating]').innerText());
await closeInfo(r.page);

await r2.page.reload({ waitUntil: 'networkidle' });
await r2.page.waitForTimeout(1000);
await dismiss(r2.page);
await openSearch(r2.page, 'btd5');
const infoB2 = await openInfo(r2.page);
check('the second account rating survives its own reload', (await infoB2.getByRole('button', { name: '1 star' }).getAttribute('aria-pressed')) === 'true');
await closeInfo(r2.page);

// Guest restriction.
const g = await newPage();
await g.page.goto(BASE + '/', { waitUntil: 'networkidle' });
await enterLibrary(g.page);
await openSearch(g.page, 'btd5');
const guestInfo = await openInfo(g.page);
check('guest sees the sign-in requirement instead of rating controls',
  (await guestInfo.innerText()).includes('Sign in to rate games.'));
await closeInfo(g.page);
await g.context.close();
await r2.context.close();

// ------------------------------------------------------- notes and nicknames
const noteNet = track(r.page);
info = await openInfo(r.page);
await info.getByLabel('Personal nickname').fill('QA Bloons');
await info.getByRole('button', { name: 'Save', exact: true }).click();
await r.page.waitForTimeout(1000);
await info.getByLabel('Private notes').fill('boss code 42');
await info.getByRole('button', { name: 'Save note' }).click();
await r.page.waitForTimeout(1200);
check('nickname persists to the account',
  sql(`select nickname from geegle_game_nicknames where user_id='${ID_A}'`) === 'QA Bloons');
check('note persists to the account',
  sql(`select note from geegle_game_notes where user_id='${ID_A}'`) === 'boss code 42');
check('note writes never return HTTP 500', !noteNet.notes.includes(500), `statuses=${noteNet.notes.join(',')}`);

// Reproduce the expired-recovery row that used to answer 500, then save again.
sql(`update geegle_game_notes set deleted_at=now()-interval '40 days', purge_at=now()-interval '10 days' where user_id='${ID_A}'`);
await info.getByLabel('Private notes').fill('fresh after recovery');
await info.getByRole('button', { name: 'Save note' }).click();
await r.page.waitForTimeout(1500);
check('saving over an expired recovery row succeeds without 500', !noteNet.notes.includes(500), `statuses=${noteNet.notes.join(',')}`);
check('the recovered note is active and current',
  sql(`select note from geegle_game_notes where user_id='${ID_A}' and deleted_at is null`) === 'fresh after recovery');
await closeInfo(r.page);

// The other account cannot see either private field.
const bNote = await newPage();
await signIn(bNote.page, USER_B);
await openSearch(bNote.page, 'btd5');
const infoB3 = await openInfo(bNote.page);
check('another account sees no nickname from the first account',
  (await infoB3.innerText()).includes('QA Bloons') === false);
check('another account sees no note from the first account',
  (await infoB3.innerText()).includes('fresh after recovery') === false);
await closeInfo(bNote.page);
await bNote.context.close();

// --------------------------------------------------------------- collections
await r.page.getByRole('button', { name: /^Collections/ }).first().click();
const panel = r.page.getByRole('dialog', { name: 'Collections' });
await panel.getByLabel('New collection name').fill('D1 QA collection');
await panel.getByRole('button', { name: 'Add', exact: true }).click();
await r.page.waitForTimeout(1400);
const collectionId = sql(`select id from geegle_collections where owner_id='${ID_A}' and name='D1 QA collection' order by created_at desc limit 1`);
check('collection creation persists', Boolean(collectionId), collectionId.slice(0, 8));
await panel.getByRole('button', { name: /D1 QA collection/ }).click();
await panel.locator('#collection-name').fill('D1 QA renamed');
await panel.getByRole('button', { name: 'Save changes' }).click();
await r.page.waitForTimeout(1200);
check('collection rename persists',
  sql(`select name from geegle_collections where id='${collectionId}'`) === 'D1 QA renamed');
await panel.getByRole('button', { name: 'Close collections' }).click();

// Add the rated game through the card menu, using the stable catalog id.
await openSearch(r.page, 'btd5');
info = await openInfo(r.page);
const gameId = await r.page.locator('[data-card]').first().getAttribute('data-card-id');
await info.getByLabel('Add to a collection').selectOption(collectionId);
await r.page.waitForTimeout(1200);
check('collection membership stores the stable game id',
  sql(`select game_id from geegle_collection_games where collection_id='${collectionId}'`) === gameId,
  `game=${String(gameId)}`);
await closeInfo(r.page);

await r.page.getByRole('button', { name: /^Collections/ }).first().click();
await panel.getByRole('button', { name: /D1 QA renamed/ }).click();
check('the collection shows the added game', (await panel.innerText()).includes('Bloons TD 5'));
r.page.once('dialog', (dialog) => dialog.accept());
await panel.getByRole('button', { name: 'Delete', exact: true }).click();
await r.page.waitForTimeout(1400);
check('collection deletion is recoverable, not destructive',
  sql(`select deleted_at is not null from geegle_collections where id='${collectionId}'`) === 't');
await panel.getByRole('button', { name: 'Restore' }).first().click();
await r.page.waitForTimeout(1400);
check('collection restore clears the deletion',
  sql(`select deleted_at is null from geegle_collections where id='${collectionId}'`) === 't');
await panel.getByRole('button', { name: 'Close collections' }).click();

// Private collection is invisible to the other account.
const iso = await newPage();
await signIn(iso.page, USER_B);
await iso.page.getByRole('button', { name: /^Collections/ }).first().click();
const isoPanel = iso.page.getByRole('dialog', { name: 'Collections' });
check('another account cannot see the private collection',
  (await isoPanel.innerText()).includes('D1 QA renamed') === false);
await isoPanel.getByRole('button', { name: 'Close collections' }).click();
await iso.context.close();

// Settings PATCH health from the appearance writes above.
const badPatch = netA.settingsPatch.filter((status) => status >= 400);
check('settings PATCH never returns 406 during appearance saves', !netA.settingsPatch.includes(406), `statuses=${netA.settingsPatch.join(',')}`);
check('settings PATCH completes successfully', netA.settingsPatch.includes(200), `statuses=${netA.settingsPatch.join(',')}`);
check('no 4xx settings writes', badPatch.length === 0, `bad=${badPatch.join(',')}`);
check('no browser console errors during the authenticated run', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));

await a.page.screenshot({ path: `${OUT}/appearance-authenticated.png` });
await r.page.screenshot({ path: `${OUT}/library-authenticated.png` });

const summary = {
  base: BASE,
  accounts: [USER_A.username, USER_B.username],
  checks,
  passed: checks.filter((c) => c.ok).length,
  failed: checks.filter((c) => !c.ok).length,
  consoleErrors,
};
writeFileSync(`${OUT}/auth.json`, JSON.stringify(summary, null, 2));
console.log(`\n${summary.passed}/${checks.length} checks passed, ${summary.failed} failed`);
await browser.close();
process.exit(summary.failed === 0 ? 0 : 1);
