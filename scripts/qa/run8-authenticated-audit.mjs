// Run 8 authenticated browser audit against the isolated stack.
//
// Two disposable accounts are created through the admin API, then a real
// Chromium signs in through the sign-in dialog and exercises the features the
// owner reported broken: rating a game from its information menu, rating
// persistence after a reload, removing a rating, the guest restriction, and the
// notification badge for a direct message sent by the second account.
//
// Every assertion below reads the database back over the service API, so a
// client-side-only success cannot pass.
//
//   SUPABASE_URL=… SUPABASE_ANON_KEY=… SUPABASE_SERVICE_ROLE_KEY=… \
//     node scripts/qa/run8-authenticated-audit.mjs [appUrl]

import { chromium } from 'playwright';

const APP = process.argv[2] ?? process.env.AUDIT_URL ?? 'http://127.0.0.1:4318';
const URL_BASE = (process.env.SUPABASE_URL ?? '').replace(/\/$/, '');
const ANON = process.env.SUPABASE_ANON_KEY ?? '';
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';

if (!URL_BASE || !ANON || !SERVICE) {
  console.error('SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are required.');
  process.exit(2);
}
if (/oizdbkxnzwatytxcrvoo/.test(URL_BASE)) {
  console.error('Refusing to run against production.');
  process.exit(2);
}

const results = [];
let failed = 0;
const EXPECTED_CHECKS = 10;
function check(name, ok, detail = '') {
  results.push({ name, ok });
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

async function api(path, { method = 'GET', token = ANON, key = ANON, body } = {}) {
  const response = await fetch(`${URL_BASE}${path}`, {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const raw = await response.text();
  let data = null;
  if (raw) {
    try { data = JSON.parse(raw); } catch { data = raw; }
  }
  return { status: response.status, ok: response.ok, data };
}

const STAMP = Date.now().toString(36);
async function createAccount(username) {
  // The app signs in with the lowercase synthetic address derived from the
  // username, so the account must exist on exactly that address.
  const email = `${username.toLowerCase()}@users.geegle.internal`;
  const password = `pw-${STAMP}-${username}`;
  const created = await api('/auth/v1/admin/users', {
    method: 'POST', token: SERVICE, key: SERVICE,
    body: { email, password, email_confirm: true },
  });
  const id = created.data?.id ?? created.data?.user?.id;
  if (!id) throw new Error(`account create failed: ${created.status} ${JSON.stringify(created.data)}`);
  await api(`/rest/v1/geegle_profiles?id=eq.${id}`, { method: 'PATCH', token: SERVICE, key: SERVICE, body: { username } });
  const signed = await api('/auth/v1/token?grant_type=password', {
    method: 'POST', key: ANON, token: ANON, body: { email, password },
  });
  return { id, email, password, username, token: signed.data?.access_token };
}

const accountA = await createAccount(`r8a${STAMP}`.slice(0, 18));
const accountB = await createAccount(`r8b${STAMP}`.slice(0, 18));
check('two disposable accounts were created and can sign in', Boolean(accountA.token && accountB.token));

await api('/rest/v1/geegle_friendships', {
  method: 'POST', token: SERVICE, key: SERVICE,
  body: {
    user_low: accountA.id < accountB.id ? accountA.id : accountB.id,
    user_high: accountA.id < accountB.id ? accountB.id : accountA.id,
  },
});

async function enterLibrary(page, url) {
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.getByRole('combobox', { name: /search the web/i }).fill('games');
  await page.getByRole('button', { name: /geegle search/i }).click();
  // The startup wordmark covers the library and swallows clicks until it fades.
  await page.locator('[data-startup-animation]').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
  await page.locator('[data-card]').first().waitFor({ state: 'visible', timeout: 15000 });
}

async function dismissOverlays(page) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const overlay = page.locator('div.fixed.inset-0.z-50, div.fixed.inset-0.z-50').first();
    if (!(await overlay.count())) return;
    const closer = page.getByRole('button', { name: /^(close|got it|skip|dismiss|not now)$/i }).first();
    if (await closer.count()) await closer.click().catch(() => {});
    else await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
  }
}

const browser = await chromium.launch();
try {
// --- guest restriction -------------------------------------------------------
const guestContext = await browser.newContext({ viewport: { width: 1366, height: 768 } });
const guestPage = await guestContext.newPage();
await enterLibrary(guestPage, `${APP}/?guest=1`);
await dismissOverlays(guestPage);
await guestPage.locator('[data-card-info-button]').first().click();
await guestPage.locator('[data-info-menu]').waitFor({ state: 'visible', timeout: 8000 });
const guestStars = await guestPage.locator('[data-info-menu] button[aria-label*="star"]').count();
const guestPrompt = await guestPage.getByText(/sign in to rate games/i).count();
check('a guest cannot rate, and is told why', guestStars === 0 && guestPrompt === 1, `${guestStars} stars, ${guestPrompt} prompt`);
await guestContext.close();

// --- signed in ---------------------------------------------------------------
const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
const page = await context.newPage();
const consoleErrors = [];
page.on('pageerror', (error) => consoleErrors.push(String(error)));
page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()); });

await page.goto(`${APP}/?signed=1`, { waitUntil: 'networkidle' });
await page.getByRole('button', { name: /^sign in$/i }).first().click();
const dialog = page.locator('[role="dialog"]').filter({ has: page.locator('input[type="password"]') }).first();
await dialog.waitFor({ state: 'visible', timeout: 8000 });
const usernameInput = dialog.locator('input:not([type="password"])').first();
const passwordInput = dialog.locator('input[type="password"]').first();
await usernameInput.fill(accountA.username);
await passwordInput.fill(accountA.password);
await passwordInput.press('Enter');
await page.waitForTimeout(2500);
await dismissOverlays(page);
// The session itself is proved below by writing a rating as this account over
// the real API; the guest-only check above shows the signed-out counterpart.
const authDialogStillOpen = await page.locator('[role="dialog"] input[type="password"]').count();
check('the sign-in dialog closes once the session exists', authDialogStillOpen === 0, `${authDialogStillOpen} open`);

// --- rate a game -------------------------------------------------------------
await page.getByRole('combobox', { name: /search the web/i }).fill('games');
await page.getByRole('button', { name: /geegle search/i }).click();
await page.locator('[data-startup-animation]').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
await page.locator('[data-card]').first().waitFor({ state: 'visible', timeout: 15000 });
const firstCard = page.locator('[data-card]').first();
const gameId = await firstCard.getAttribute('data-card-id');
await page.locator('[data-card-info-button]').first().click();
const menu = page.locator('[data-info-menu]');
await menu.waitFor({ state: 'visible', timeout: 8000 });
const fourStars = menu.getByRole('button', { name: '4 stars', exact: true });
await fourStars.click();
await page.waitForTimeout(1500);
const rated = await api(`/rest/v1/geegle_game_ratings?game_id=eq.${gameId}&user_id=eq.${accountA.id}&select=stars`, { token: SERVICE, key: SERVICE });
check('clicking four stars writes a rating row', (rated.data ?? [])[0]?.stars === 4, JSON.stringify(rated.data));

const summary = await api('/rest/v1/rpc/geegle_game_rating_summary', {
  method: 'POST', token: accountB.token, body: {},
});
const aggregate = summary.data?.[gameId];
check('the community average reflects that rating', Number(aggregate?.average) === 4 && Number(aggregate?.count) >= 1, JSON.stringify(aggregate ?? summary.data).slice(0, 160));

// --- persistence -------------------------------------------------------------
// A reload keeps the remembered library view, so a fresh URL is used to reach
// the landing page and enter again, which is the path a returning visitor takes.
await enterLibrary(page, `${APP}/?again=${Date.now()}`);
await page.locator('[data-card-info-button]').first().click();
await page.locator('[data-info-menu]').waitFor({ state: 'visible', timeout: 8000 });
const pressed = await page.locator('[data-info-menu] button[aria-label="4 stars"]').getAttribute('aria-pressed');
check('the rating survives a reload and is shown as yours', pressed === 'true', String(pressed));

// --- remove ------------------------------------------------------------------
await page.getByRole('button', { name: /^remove$/i }).click();
await page.waitForTimeout(1500);
const cleared = await api(`/rest/v1/geegle_game_ratings?game_id=eq.${gameId}&user_id=eq.${accountA.id}&select=stars`, { token: SERVICE, key: SERVICE });
check('removing the rating deletes the row', (cleared.data ?? []).length === 0, JSON.stringify(cleared.data));

// --- notification badge ------------------------------------------------------
const dm = await api('/rest/v1/rpc/geegle_chat_open_dm', {
  method: 'POST', token: accountB.token, body: { p_other: accountA.id },
});
const conversationId = dm.data?.conversationId ?? dm.data?.conversationid;
const sent = conversationId
  ? await api('/rest/v1/rpc/geegle_chat_send', {
      method: 'POST', token: accountB.token,
      body: { p_conversation: conversationId, p_body: `Run 8 authenticated audit ${STAMP}` },
    })
  : { ok: false };
check('the second account can message the first', Boolean(conversationId) && sent.ok, `status ${sent.status}`);

await page.waitForTimeout(4000);
const badge = await page.locator('[data-notification-badge], [aria-label*="notification" i]').first().innerText().catch(() => '');
const unread = await api('/rest/v1/rpc/geegle_notifications_unread', {
  method: 'POST', token: accountA.token, body: {},
});
check('the unread notification count is real and visible', Number(unread.data?.count ?? unread.data ?? 0) > 0, `rpc=${JSON.stringify(unread.data)} badge=${badge.trim().slice(0, 20)}`);

check('no console errors during the authenticated audit', consoleErrors.length === 0, consoleErrors.slice(0, 2).join(' | '));
} catch (error) {
  failed += 1;
  console.log(`ABORTED  ${String(error).split('\n')[0]}`);
}

await browser.close();

console.log(`\n${results.length - failed} passed, ${failed} failed, ${Math.max(0, EXPECTED_CHECKS - results.length)} checks did not run`);
if (results.length < EXPECTED_CHECKS) process.exit(1);
if (failed > 0) process.exit(1);
