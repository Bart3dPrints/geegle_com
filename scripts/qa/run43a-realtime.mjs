// Run 4.3A: genuine Realtime transport in the local recovery stack.
//
// Requires the `realtime-dev` container on the recovery network (see
// docs/run4_3a/REALTIME_SETUP.md). Two independent accounts and contexts prove:
// presence status and the visitor counter, friend online state, a message
// arriving without a reload, typing, Seen receipts and notifications over the
// socket, recovery after a network interruption, one presence row per account
// across two tabs, and a clean subscription handover on account switch.
//
// A reload or a server refresh would hide a broken socket, so every delivery
// check below runs without navigation.
//
// Usage: bun scripts/qa/run43a-realtime.mjs

import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { SQL } from 'bun';

const env = {};
for (const line of readFileSync('.env.qa.local', 'utf8').split('\n')) {
  const match = line.match(/^([A-Z_]+)=(.*)$/);
  if (match) env[match[1]] = match[2].trim();
}
const API = env.VITE_SUPABASE_URL;
const KEY = env.VITE_SUPABASE_ANON_KEY;
const APP = process.env.GEEGLE_BASE ?? 'http://127.0.0.1:5176';
const OUT = 'docs/evidence/run43a';
mkdirSync(OUT, { recursive: true });
// The database must be the one this QA stack actually writes to. Falling back
// to a stale tunnel silently reads another database and reports false zeros.
const dbUrl = process.env.GEEGLE_DB_URL ?? env.GEEGLE_DB_URL;
if (!dbUrl) throw new Error('GEEGLE_DB_URL is required (set it in .env.qa.local)');
const sql = new SQL(dbUrl);

let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
};

const suffix = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const password = 'Run43a-check-1';

async function signup(label) {
  const username = `${label}${suffix()}`.slice(0, 26);
  const response = await fetch(`${API}/auth/v1/signup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: KEY },
    body: JSON.stringify({ email: `${username}@users.geegle.internal`, password }),
  });
  const body = await response.json();
  if (!body.access_token) throw new Error(`signup failed: ${JSON.stringify(body)}`);
  return { username, id: body.user.id, token: body.access_token };
}

async function rpc(token, fn, args = {}) {
  const response = await fetch(`${API}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: KEY, Authorization: `Bearer ${token}` },
    body: JSON.stringify(args),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const A = await signup('rta');
const B = await signup('rtb');
const C = await signup('rtc');

const sent = await rpc(A.token, 'geegle_send_friend_request', { p_recipient: B.id });
const socialB = await rpc(B.token, 'geegle_list_social');
const request = socialB.body?.incoming?.find((entry) => entry.userId === A.id);
const accepted = request
  ? await rpc(B.token, 'geegle_respond_friend_request', { p_request: request.requestId, p_accept: true })
  : { status: 0 };
check('two disposable accounts become friends', sent.status === 200 && accepted.status === 200);

const dm = await rpc(A.token, 'geegle_chat_open_dm', { p_other: B.id });
const dmId = dm.body?.conversationId;
check('a direct conversation exists', Boolean(dmId));

const browser = await chromium.launch();
const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const contextB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const pageA = await contextA.newPage();
const pageB = await contextB.newPage();
const errors = [];
for (const page of [pageA, pageB]) page.on('pageerror', (error) => errors.push(String(error)));

async function dismiss(page) {
  for (let i = 0; i < 12; i += 1) {
    const overlay = page.locator('div.fixed.inset-0.z-50').first();
    if (!(await overlay.isVisible().catch(() => false))) {
      await page.waitForTimeout(200);
      continue;
    }
    const named = overlay.getByRole('button', { name: /Got it|Close|Dismiss|Later|No thanks/i }).first();
    if (await named.count()) await named.click({ force: true }).catch(() => {});
    else await overlay.locator('button').last().click({ force: true }).catch(() => {});
    await page.waitForTimeout(300);
  }
}

async function login(page, username) {
  await page.goto(`${APP}/#games`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1800);
  await dismiss(page);
  await dismiss(page);
  if (!(await page.locator('#auth-username').isVisible().catch(() => false))) {
    await page.getByRole('button', { name: 'Sign in', exact: true }).first().click({ timeout: 8000 });
  }
  await page.locator('#auth-username').fill(username);
  await page.locator('#auth-password').fill(password);
  // Two buttons carry this name while the dialog is open (the trigger behind
  // it and the submit inside it); scope the submit to the dialog.
  await page
    .getByRole('dialog', { name: 'Sign in' })
    .getByRole('button', { name: 'Sign in', exact: true })
    .click();
  await page.waitForTimeout(2400);
  await dismiss(page);
}

async function openDm(page, username) {
  await page.locator('[data-tab="chat"]').click();
  await page.waitForSelector('[data-tutorial="chat-panel"]', { timeout: 15000 });
  await page.waitForTimeout(700);
  await page.locator('[aria-label="Conversations"]').getByText(username, { exact: false }).first().click({ timeout: 10000 });
  await page.waitForTimeout(800);
}

const textInThread = (page, text, timeout = 14000) =>
  page.locator('[data-chat-thread]').getByText(text).first().waitFor({ state: 'visible', timeout }).then(() => true).catch(() => false);

await login(pageA, A.username);
await login(pageB, B.username);

// ---- Presence and the visitor counter ------------------------------------
const live = await pageA.locator('[data-presence-dot="live"]').first().waitFor({ state: 'visible', timeout: 20000 }).then(() => true).catch(() => false);
check('presence reports a live socket', live);
if (process.env.DEBUG_PRESENCE) {
  const own = await sql`select user_id, last_seen, now() - last_seen as age from public.geegle_presence where user_id = ${A.id}`;
  const named = await sql`select p.id, p.username, pr.last_seen from public.geegle_profiles p left join public.geegle_presence pr on pr.user_id = p.id where p.username = ${A.username}`;
  console.log('DEBUG after live', JSON.stringify({ authId: A.id, own, named }));
}
const visitors = await pageA.locator('[data-visitors]').first().getAttribute('data-visitors').catch(() => null);
check('the visitor counter is a real number, not unavailable', Boolean(visitors && /^\d+$/.test(visitors) && Number(visitors) >= 2), visitors ?? 'missing');
await pageA.screenshot({ path: `${OUT}/realtime-presence-1440.png` });

// ---- Friend presence ------------------------------------------------------
await pageA.locator('[data-tab="friends"]').click();
await pageA.waitForTimeout(1800);
const friendOnline = await pageA.locator('[aria-label="Online"]').first().isVisible().catch(() => false);
check('an accepted friend is shown online', friendOnline);

// ---- Live message, typing and Seen --------------------------------------
await openDm(pageA, B.username);
await openDm(pageB, A.username);
const body = `rt-live-${suffix()}`;
await pageA.locator('textarea[aria-label="Message text"]').fill(body);
await pageA.locator('button[aria-label="Send message"]').click();
check('a message arrives without a reload', await textInThread(pageB, body));

await pageA.locator('textarea[aria-label="Message text"]').fill('typing-now');
const typing = await pageB.locator('[data-typing]').first().waitFor({ state: 'visible', timeout: 10000 }).then(() => true).catch(() => false);
check('typing is delivered over the socket', typing);
await pageA.locator('textarea[aria-label="Message text"]').fill('');

const seen = await pageA.locator('[data-receipt="seen"]').first().waitFor({ state: 'visible', timeout: 14000 }).then(() => true).catch(() => false);
check('Seen is delivered without a server refresh', seen);

// ---- Live notification ---------------------------------------------------
await pageB.locator('[data-tab="notifications"]').click();
await pageB.waitForTimeout(1200);
const before = await pageB.locator('[data-notification]').count();
const notifyBody = `rt-notify-${suffix()}`;
await pageA.locator('textarea[aria-label="Message text"]').fill(notifyBody);
await pageA.locator('button[aria-label="Send message"]').click();
let grew = false;
for (let i = 0; i < 15; i += 1) {
  if ((await pageB.locator('[data-notification]').count()) > before) { grew = true; break; }
  await pageB.waitForTimeout(800);
}
check('a notification arrives without a reload', grew);

// ---- Network interruption and reconnection ------------------------------
await contextB.setOffline(true);
await pageB.waitForTimeout(5000);
const missed = `rt-gap-${suffix()}`;
await pageA.locator('textarea[aria-label="Message text"]').fill(missed);
await pageA.locator('button[aria-label="Send message"]').click();
await pageA.waitForTimeout(1500);
await contextB.setOffline(false);
const backLive = await pageB.locator('[data-presence-dot="live"]').first().waitFor({ state: 'visible', timeout: 35000 }).then(() => true).catch(() => false);
check('presence recovers after the network returns', backLive);
await pageB.locator('[data-tab="chat"]').click();
await pageB.waitForSelector('[data-tutorial="chat-panel"]', { timeout: 15000 });
await pageB.waitForTimeout(1200);
await pageB.locator('[aria-label="Conversations"]').getByText(A.username, { exact: false }).first().click();
await pageB.waitForTimeout(800);
const after = `rt-after-${suffix()}`;
await pageA.locator('textarea[aria-label="Message text"]').fill(after);
await pageA.locator('button[aria-label="Send message"]').click();
check('messages resume over the reconnected socket', await textInThread(pageB, after, 20000));

// ---- One presence row per account across two tabs -----------------------
// Wait for the first tab's own heartbeat, bounded by the 40-second client
// interval. A concurrent suite that truncates geegle_presence (the unit suite
// clears it) can remove the row; the tab's next heartbeat recreates it. Failing
// fast here reports a false product defect.
let beforeSecondTab = [{ n: 0 }];
for (let i = 0; i < 45; i += 1) {
  beforeSecondTab = await sql`select count(*)::int as n from public.geegle_presence where user_id = ${A.id}`;
  if (beforeSecondTab[0]?.n === 1) break;
  await pageA.waitForTimeout(1000);
}
check('the first tab has a presence row before opening a second', beforeSecondTab[0]?.n === 1, String(beforeSecondTab[0]?.n));
const pageA2 = await contextA.newPage();
pageA2.on('pageerror', (error) => errors.push(String(error)));
await pageA2.goto(`${APP}/#games`, { waitUntil: 'domcontentloaded' });
// The heartbeat is interval-driven and the second tab may spend several seconds
// hydrating, so poll instead of assuming one fixed delay is enough.
let rows = [{ n: 0 }];
for (let i = 0; i < 15; i += 1) {
  await pageA2.waitForTimeout(1000);
  rows = await sql`select count(*)::int as n from public.geegle_presence where user_id = ${A.id}`;
  if (rows[0]?.n === 1) break;
}
if (rows[0]?.n !== 1) {
  console.log('DEBUG second tab', JSON.stringify({
    url: pageA2.url(),
    authVisible: await pageA2.locator('#auth-username').isVisible().catch(() => false),
    body: (await pageA2.locator('body').innerText().catch(() => '')).slice(0, 300),
  }));
}
check('two tabs of one account collapse into one presence row', rows[0]?.n === 1, String(rows[0]?.n));
await pageA2.close();

// ---- Account switch cleans up the old subscription ----------------------
await pageA.getByRole('button', { name: /settings/i }).first().click();
await pageA.waitForTimeout(800);
await pageA.getByRole('tab', { name: 'Preferences' }).click();
await pageA.waitForTimeout(700);
await pageA.getByRole('button', { name: /^Sign out$/i }).click();
await pageA.waitForTimeout(2200);
await dismiss(pageA);
if (!(await pageA.locator('#auth-username').isVisible().catch(() => false))) {
  await pageA.getByRole('button', { name: 'Sign in', exact: true }).first().click({ timeout: 8000 });
}
await pageA.locator('#auth-username').fill(C.username);
await pageA.locator('#auth-password').fill(password);
await pageA
  .getByRole('dialog', { name: 'Sign in' })
  .getByRole('button', { name: 'Sign in', exact: true })
  .click();
await pageA.waitForTimeout(2600);
await dismiss(pageA);
const liveAfterSwitch = await pageA.locator('[data-presence-dot="live"]').first().waitFor({ state: 'visible', timeout: 20000 }).then(() => true).catch(() => false);
check('the new account establishes its own live subscription', liveAfterSwitch);
await pageA.locator('[data-tab="chat"]').click();
await pageA.waitForSelector('[data-tutorial="chat-panel"]', { timeout: 15000 });
await pageA.waitForTimeout(1200);
const leaked = await pageA.locator('[aria-label="Conversations"]').getByText(B.username, { exact: false }).count();
check('the previous account conversation is gone after the switch', leaked === 0, String(leaked));

check('no page errors were raised', errors.length === 0, errors.slice(0, 2).join(' | '));

await browser.close();
console.log(failures === 0 ? 'ALL RUN 4.3A REALTIME CHECKS PASSED' : `${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
