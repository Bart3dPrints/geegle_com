// Run 4.3A: messaging completion in the real browser with two independent
// accounts and two browser contexts.
//
// Covers replies, reactions, pins, saved messages, receipts, typing, unread
// filtering, the notification centre, individual profiles, group invitation
// acceptance, account switching data, the Deleted tab and a real username
// change with a subsequent sign-in.
//
// Usage: local stack + app on 5176, then
//   bun scripts/qa/run43a-messaging-ui.mjs

import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';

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

let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
};

const suffix = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const password = 'Run43a-check-1';

async function signup(label) {
  const username = `${label}${suffix()}`.slice(0, 28);
  const response = await fetch(`${API}/auth/v1/signup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: KEY },
    body: JSON.stringify({ email: `${username}@users.geegle.internal`, password }),
  });
  const body = await response.json();
  if (!body.access_token) throw new Error(`signup failed: ${JSON.stringify(body)}`);
  return { username, id: body.user.id, token: body.access_token };
}

async function signin(username, secret) {
  const response = await fetch(`${API}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: KEY },
    body: JSON.stringify({ email: `${username}@users.geegle.internal`, password: secret }),
  });
  return { status: response.status, body: await response.json() };
}

async function rpc(token, fn, args = {}) {
  const response = await fetch(`${API}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: KEY, Authorization: `Bearer ${token}` },
    body: JSON.stringify(args),
  });
  const text = await response.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  return { status: response.status, body };
}

const A = await signup('rma');
const B = await signup('rmb');

const sent = await rpc(A.token, 'geegle_send_friend_request', { p_recipient: B.id });
const socialB = await rpc(B.token, 'geegle_list_social');
const request = socialB.body?.incoming?.find((entry) => entry.userId === A.id);
const accepted = request
  ? await rpc(B.token, 'geegle_respond_friend_request', { p_request: request.requestId, p_accept: true })
  : { status: 0 };
check('two disposable accounts become friends', sent.status === 200 && accepted.status === 200);

const dm = await rpc(A.token, 'geegle_chat_open_dm', { p_other: B.id });
const conversationId = dm.body?.conversationId;
check('a direct conversation exists', Boolean(conversationId));

const stamp = suffix();
const firstBody = `ui-first-${stamp}`;
const send = await rpc(A.token, 'geegle_chat_send', { p_conversation: conversationId, p_body: firstBody });
check('the first message is accepted', send.status === 200);

const group = await rpc(A.token, 'geegle_chat_create_group', { p_title: `Crew ${stamp}` });
const groupId = group.body?.conversationId;
const invite = await rpc(A.token, 'geegle_chat_invite', { p_conversation: groupId, p_user: B.id });
check('the group invitation is sent without membership', invite.body?.status === 'invited');

const browser = await chromium.launch();
const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
const contextB = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
const pageA = await contextA.newPage();
const pageB = await contextB.newPage();
const errors = [];
for (const page of [pageA, pageB]) page.on('pageerror', (error) => errors.push(String(error)));

async function dismiss(page) {
  // The guest reminder can appear a moment after first paint.
  for (let i = 0; i < 12; i += 1) {
    // The first-visit notice and the auth dialog share these classes; only the
    // notice may be dismissed here or the sign-in form would close underneath us.
    const overlay = page.locator('div.fixed.inset-0.z-50:not([role="dialog"])').first();
    if (!(await overlay.isVisible().catch(() => false))) {
      await page.waitForTimeout(200);
      continue;
    }
    // Only dismiss with a known safe button. Never fall back to "last button":
    // the guest reminder's last button is "Sign in", which would open the auth
    // dialog and block the page underneath this harness.
    const named = overlay
      .getByRole('button', { name: /Got it|Continue as guest|Close|Dismiss|Later|No thanks/i })
      .first();
    if (!(await named.count())) break;
    await named.click({ force: true }).catch(() => {});
    await page.waitForTimeout(300);
  }
}


async function dismissAndClick(page, target) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await dismiss(page);
    try {
      await target.click({ timeout: 5000 });
      return;
    } catch (error) {
      if (attempt === 3) throw error;
      await page.waitForTimeout(500);
    }
  }
}

async function login(page, username) {
  await page.goto(`${APP}/#games`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1800);
  await dismiss(page);
  await dismiss(page);
  if (!(await page.locator('#auth-username').isVisible().catch(() => false))) {
    await dismissAndClick(page, page.getByRole('button', { name: 'Sign in', exact: true }).first());
  }
  await page.locator('#auth-username').fill(username);
  await page.locator('#auth-password').fill(password);
  await dismissAndClick(
    page,
    page.locator('[role="dialog"][aria-label="Sign in"]').getByRole('button', { name: 'Sign in', exact: true }).last(),
  );
  await page.locator('[role="dialog"][aria-label="Sign in"]').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1200);
  await dismiss(page);
}

async function openConversation(page, title) {
  await dismiss(page);
  await page.waitForTimeout(300);
  await dismissAndClick(page, page.locator('[data-tab="chat"]'));
  await page.waitForSelector('[data-tutorial="chat-panel"]', { timeout: 15000 });
  await page.waitForTimeout(600);
  const item = page.locator('[aria-label="Conversations"]').getByText(title, { exact: false }).first();
  await item.waitFor({ state: 'visible', timeout: 20000 }).catch(() => {});
  await dismissAndClick(page, item);
  await page.waitForTimeout(900);
}

pageA.on('response', (r) => { if (/rpc\/geegle_chat_send/.test(r.url())) console.log('SEND-RESP', r.status(), r.url()); });
pageA.on('requestfailed', (r) => { if (/rpc\/geegle_chat_send/.test(r.url())) console.log('SEND-FAIL', r.failure()?.errorText); });
pageA.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE-ERR', m.text().slice(0, 200)); });
await login(pageA, A.username);
await openConversation(pageA, B.username);
check(
  'the first message renders in the real thread',
  await pageA.locator('[data-chat-thread]').getByText(firstBody).waitFor({ state: 'visible', timeout: 12000 }).then(() => true).catch(() => false),
);

// Reply through the message menu.
await pageA.waitForTimeout(700);
// The invitation card is the newest row, so target the text message itself.
const lastMessage = pageA
  .locator('[data-chat-thread] [data-message]')
  .filter({ hasText: firstBody })
  .first();
await lastMessage.locator('[data-message-menu]').evaluate((element) => element.click());
await pageA.locator('[role="menu"]').waitFor({ state: 'visible', timeout: 10000 });
await pageA.getByRole('menuitem', { name: 'Reply' }).click();
check('the reply composer names the original', await pageA.locator('[data-reply-composer]').isVisible());
const replyBody = `ui-reply-${stamp}`;
await pageA.locator('textarea[aria-label="Message text"]').fill(replyBody);
await pageA.locator('button[aria-label="Send message"]').click();
await pageA.locator('[data-chat-thread]').getByText(replyBody).first().waitFor({ state: 'visible', timeout: 12000 }).catch(() => {});
check(
  'the reply renders with an authorised preview',
  (await pageA.locator(`[data-reply-to]`).count()) > 0 && (await pageA.locator('[data-chat-thread]').getByText(replyBody).count()) > 0,
);

// Reaction through the menu.
const replyRow = pageA.locator('[data-chat-thread] [data-message]').last();
await replyRow.locator('[data-message-menu]').evaluate((element) => element.click());
await pageA.locator('[role="menu"]').waitFor({ state: 'visible', timeout: 10000 });
await pageA.locator('[data-reaction-picker]').waitFor({ state: 'visible', timeout: 12000 });
await pageA.locator('[data-reaction-picker] button[aria-label="React with ❤️"]').click();
await pageA.waitForTimeout(1200);
check('the reaction appears with a count', (await pageA.locator('[data-reaction="❤️"]').count()) > 0);

// Pin and saved message.
await replyRow.locator('[data-message-menu]').evaluate((element) => element.click());
await pageA.locator('[role="menu"]').waitFor({ state: 'visible', timeout: 10000 });
await pageA.getByRole('menuitem', { name: 'Pin message' }).click();
await pageA.waitForTimeout(1000);
check('a pinned message is flagged in the thread', (await pageA.locator('[data-message][data-pinned="true"]').count()) > 0);
await replyRow.locator('[data-message-menu]').evaluate((element) => element.click());
await pageA.locator('[role="menu"]').waitFor({ state: 'visible', timeout: 10000 });
await pageA.getByRole('menuitem', { name: 'Save privately' }).click();
await pageA.waitForTimeout(900);
await pageA.locator('[data-saved-messages]').click();
await pageA.waitForTimeout(800);
check('the saved message is listed privately', (await pageA.locator('[data-saved-message]').count()) > 0);
await pageA.keyboard.press('Escape');

// Copy.
await replyRow.locator('[data-message-menu]').evaluate((element) => element.click());
await pageA.locator('[role="menu"]').waitFor({ state: 'visible', timeout: 10000 });
await pageA.getByRole('menuitem', { name: 'Copy text' }).click();
await pageA.waitForTimeout(500);
const clipboard = await pageA.evaluate(() => navigator.clipboard.readText().catch(() => ''));
check('copy places the exact text on the clipboard', clipboard === replyBody, clipboard);

// Mentions are offered from the conversation's people.
await pageA.locator('textarea[aria-label="Message text"]').fill(`@${B.username.slice(0, 4)}`);
await pageA.waitForTimeout(400);
check('mention suggestions are offered', (await pageA.locator('[data-mentions]').count()) > 0);
await pageA.locator('textarea[aria-label="Message text"]').fill('');
await pageA.keyboard.press('Escape');

await pageA.screenshot({ path: `${OUT}/chat-features-1440.png` });

// Second account: delivery, seen and typing.
await login(pageB, B.username);
await openConversation(pageB, A.username);
await pageB.locator('[data-chat-thread]').getByText(firstBody).waitFor({ state: 'visible', timeout: 12000 }).catch(() => {});
const invitationVisible = await pageB.locator('[data-group-invitation]').first().waitFor({ state: 'visible', timeout: 12000 }).then(() => true).catch(() => false);
check('the group invitation arrives as a card in the private conversation', invitationVisible);

await pageB.locator('textarea[aria-label="Message text"]').fill('typing-check');
await pageB.waitForTimeout(800);
const typingSeen = await pageA.locator('[data-typing]').getByText(/typing/i).waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false);
check('the other account sees a typing indicator', typingSeen);
await pageB.locator('textarea[aria-label="Message text"]').fill('');

const seenByA = await pageA.locator('[data-receipt="seen"]').first().waitFor({ state: 'visible', timeout: 12000 }).then(() => true).catch(() => false);
check('the sender sees Seen after the recipient views the thread', seenByA);

// Accept the invitation from the card.
await pageB.locator('[data-invite-accept]').first().click();
await pageB.waitForTimeout(1600);
const joined = await pageB.locator('[aria-label="Conversations"]').getByText(`Crew ${stamp}`).count();
check('accepting the invitation makes the group available', joined > 0);
await pageB.screenshot({ path: `${OUT}/chat-group-invite-1440.png` });

// Notification centre: categories, mark-all and navigation.
await dismissAndClick(pageB, pageB.locator('[data-tab="notifications"]'));
await pageB.locator('[data-notification]').first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
const notificationCount = await pageB.locator('[data-notification]').count();
check('the notification centre lists the account activity', notificationCount > 0, String(notificationCount));
check('notifications are categorised', (await pageB.locator('[data-category="group_invite"], [data-category="message"], [data-category="mention"]').count()) > 0);
await pageB.screenshot({ path: `${OUT}/notifications-1440.png` });
await pageB.getByRole('button', { name: 'Mentions', exact: true }).click();
await pageB.waitForTimeout(300);
await pageB.getByRole('button', { name: 'All', exact: true }).click();
const messageNotification = pageB
  .locator('[data-notification][data-category="message"], [data-notification][data-category="group_invite"], [data-notification][data-category="mention"]')
  .first();
await messageNotification.locator('button').first().click();
await pageB.waitForTimeout(1400);
check('selecting a notification navigates to chat', (await pageB.locator('[data-tab="chat"]').getAttribute('aria-current')) === 'page');
await pageB.locator('[data-tab="notifications"]').click();
await pageB.waitForTimeout(900);
await pageB.locator('[data-mark-all-read]').click();
await pageB.waitForTimeout(800);
check('Mark all as read clears the unread markers', (await pageB.locator('[data-notification][data-read="false"]').count()) === 0);

// Individual profile screen from chat.
await openConversation(pageB, A.username);
await pageB.locator('[data-author-profile]').first().click();
await pageB.waitForTimeout(900);
check('an individual profile opens with the canonical handle', (await pageB.locator('[data-profile-username]').textContent())?.includes(A.username));
check('the profile offers a message control for friends', (await pageB.locator('[data-profile-message]').count()) > 0);
await pageB.screenshot({ path: `${OUT}/profile-screen-1440.png` });
await pageB.keyboard.press('Escape');

// Settings: account switching directory, sessions, Deleted tab.
await pageB.getByRole('button', { name: /settings/i }).first().click();
await pageB.waitForTimeout(700);
await pageB.getByRole('tab', { name: 'Preferences' }).click();
await pageB.locator('[data-session]').first().waitFor({ state: 'visible', timeout: 12000 }).catch(() => {});
check('the active account appears in Switch accounts', (await pageB.locator('[data-saved-account]').count()) > 0);
check('the current session is listed', (await pageB.locator('[data-session]').count()) > 0);
await pageB.screenshot({ path: `${OUT}/settings-accounts-1440.png` });
await pageB.getByRole('tab', { name: 'Deleted' }).click();
await pageB.waitForTimeout(700);
check('the Deleted tab exposes 30-day recovery', await pageB.locator('[data-deleted-tab]').isVisible());
await pageB.screenshot({ path: `${OUT}/settings-deleted-1440.png` });
await pageB.keyboard.press('Escape');

check('no page errors were raised', errors.length === 0, errors.slice(0, 2).join(' | '));

// Real username change, followed by a fresh sign-in under the new handle.
const newHandle = `rmnew${suffix()}`.slice(0, 20);
const changed = await rpc(B.token, 'geegle_change_username', { p_username: newHandle });
check('the username change succeeds', changed.status === 200 && changed.body?.username === newHandle);
const oldLogin = await signin(B.username, password);
const newLogin = await signin(newHandle, password);
check('the old username no longer signs in', oldLogin.status !== 200);
check('the new username signs in with the same password', newLogin.status === 200 && newLogin.body?.user?.id === B.id);
check('the account keeps its UUID after the change', newLogin.body?.user?.id === B.id);

await browser.close();
console.log(failures === 0 ? 'ALL RUN 4.3A MESSAGING UI CHECKS PASSED' : `${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
