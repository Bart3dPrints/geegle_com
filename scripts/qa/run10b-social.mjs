// Run 10B: authenticated two-account acceptance against the isolated stack.
//
// Two primary independent Chromium contexts and disposable accounts, signed in
// through the real dialog; a third context is only the isolated manager. Every
// "delivered" claim is observed in the *other* browser's DOM without a reload;
// database writes alone never count. The script prints PASS/FAIL per check and
// exits non-zero on the first summary with failures.
//
//   node scripts/qa/run10b-social.mjs [appUrl]
//
// The app under test must be built with VITE_SUPABASE_URL/ANON_KEY pointing at
// the isolated stack whose credentials are in .env.qa.local.

import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';

const env = {};
for (const line of readFileSync('.env.qa.local', 'utf8').split('\n')) {
  const match = line.match(/^([A-Z_]+)=(.*)$/);
  if (match) env[match[1]] = match[2].trim();
}
const API = env.VITE_SUPABASE_URL;
const ANON = env.VITE_SUPABASE_ANON_KEY;
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY;
const APP = process.argv[2] ?? process.env.GEEGLE_BASE ?? 'http://127.0.0.1:4319';
const OUT = 'docs/evidence/run10b';
mkdirSync(OUT, { recursive: true });

if (!API || !ANON || !SERVICE) {
  console.error('The isolated stack credentials are missing from .env.qa.local.');
  process.exit(2);
}
if (/oizdbkxnzwatytxcrvoo/.test(API)) {
  console.error('Refusing to run against production.');
  process.exit(2);
}

let failures = 0;
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

async function api(path, { method = 'GET', token = ANON, key = ANON, body } = {}) {
  const response = await fetch(`${API}${path}`, {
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
  if (raw) { try { data = JSON.parse(raw); } catch { data = raw; } }
  return { status: response.status, ok: response.ok, data };
}

const rpc = (token, fn, args = {}, key = ANON) => api(`/rest/v1/rpc/${fn}`, { method: 'POST', token, key, body: args });

const stamp = Date.now().toString(36);
const password = `Run10b-${stamp}-Auth1`;

async function account(label) {
  const username = `${label}${stamp}`.slice(0, 20);
  const email = `${username}@users.geegle.internal`;
  const created = await api('/auth/v1/admin/users', {
    method: 'POST', token: SERVICE, key: SERVICE,
    body: { email, password, email_confirm: true },
  });
  const id = created.data?.id ?? created.data?.user?.id;
  if (!id) throw new Error(`account create failed: ${created.status} ${JSON.stringify(created.data)}`);
  await api(`/rest/v1/geegle_profiles?id=eq.${id}`, {
    method: 'PATCH', token: SERVICE, key: SERVICE, body: { username },
  });
  const signed = await api('/auth/v1/token?grant_type=password', {
    method: 'POST', body: { email, password },
  });
  return { id, username, email, password, token: signed.data?.access_token };
}

const A = await account('r10a');
const B = await account('r10b');
check('two disposable accounts exist and authenticate over the API', Boolean(A.token && B.token));

const browser = await chromium.launch();

async function newPage(viewport = { width: 1366, height: 768 }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const errors = [];
  const badResponses = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const where = message.location().url;
    errors.push(where ? `${message.text()} @${where}` : message.text());
  });
  page.on('response', (response) => {
    if (response.status() >= 400) badResponses.push(`${response.status()} ${response.request().method()} ${response.url()}`);
  });
  return { context, page, errors, badResponses };
}

async function enterLibrary(page, suffix = '') {
  await page.goto(`${APP}/${suffix}`, { waitUntil: 'networkidle' });
  // The account reminder can appear a moment after the shell renders.
  await page.waitForTimeout(800);
  await dismissOverlays(page);
  const search = page.getByRole('combobox', { name: /search the web/i });
  // A recovered session goes straight to the library; a fresh visitor sees the
  // landing page and has to unlock it. Both are legitimate entry states.
  if (await search.isVisible().catch(() => false)) {
    await search.fill('games');
    await page.getByRole('button', { name: /geegle search/i }).click();
  }
  await page.locator('[data-startup-animation]').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
  await page.locator('[data-card]').first().waitFor({ state: 'visible', timeout: 20000 });
}

async function signIn(page, who) {
  await page.goto(`${APP}/?signed=1`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /^sign in$/i }).first().click();
  const dialog = page.locator('[role="dialog"]').filter({ has: page.locator('input[type="password"]') }).first();
  await dialog.waitFor({ state: 'visible', timeout: 8000 });
  await dialog.locator('input:not([type="password"])').first().fill(who.username);
  await dialog.locator('input[type="password"]').first().fill(who.password);
  await dialog.locator('input[type="password"]').first().press('Enter');
  await dialog.waitFor({ state: 'hidden', timeout: 12000 });
}

async function dismissOverlays(page) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if (!(await page.locator('div.fixed.inset-0.z-50').count())) return;
    // "Don't remind me again" also stops the reminder coming back mid-run.
    const stopper = page.getByRole('button', { name: /don't remind me again/i }).first();
    if (await stopper.count()) {
      await stopper.click().catch(() => {});
      await page.waitForTimeout(300);
      continue;
    }
    const closer = page.getByRole('button', { name: /^(close|got it|skip|dismiss|not now|ok)$/i }).first();
    if (await closer.count()) {
      await closer.click().catch(() => {});
      await page.waitForTimeout(300);
      continue;
    }
    return;
  }
}

async function openTab(page, tab) {
  await dismissOverlays(page);
  const button = page.locator(`[data-tab="${tab}"]`);
  await button.waitFor({ state: 'visible', timeout: 15000 });
  await button.click({ force: true });
  await page.waitForTimeout(600);
}

async function openChat(page) {
  await openTab(page, 'chat');
  await page.locator('[data-chat-thread]').waitFor({ state: 'visible', timeout: 15000 });
}

async function send(page, text) {
  // The library notice can open after settings resolve; it covers the composer.
  await dismissOverlays(page);
  const composer = page.locator('textarea[aria-label="Message text"], input[aria-label="Message text"]').first();
  await composer.waitFor({ state: 'visible', timeout: 10000 });
  await composer.fill(text);
  await page.getByRole('button', { name: /^send message$/i }).click();
}

async function waitText(page, text, timeout = 12000) {
  const found = page.getByText(text, { exact: false }).first();
  await found.waitFor({ state: 'visible', timeout }).catch(() => {});
  return await found.isVisible().catch(() => false);
}

async function openMessageMenu(page, message) {
  await dismissOverlays(page);
  await message.scrollIntoViewIfNeeded();
  await message.locator('[data-message-menu]').click({ force: true });
  const menu = page.locator('[role="menu"]').last();
  await menu.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
  return menu;
}

async function serverUnread(token) {
  const result = await rpc(token, 'geegle_notifications_unread');
  return typeof result.data === 'number' ? result.data : null;
}

async function badge(page, selector) {
  const node = page.locator(selector).first();
  if (!(await node.count())) return 0;
  const raw = (await node.innerText().catch(() => '')).trim();
  if (!/^\d+\+?$/.test(raw)) return null;
  return Number(raw.replace('+', ''));
}

const a = await newPage();
const b = await newPage();

try {
  // --- 1. auth ------------------------------------------------------------
  await signIn(a.page, A);
  await enterLibrary(a.page, '?signed=1');
  const aSignedIn = (await a.page.getByRole('button', { name: /^sign in$/i }).count()) === 0;
  check('account A signs in through the real dialog', aSignedIn);

  await signIn(b.page, B);
  await enterLibrary(b.page, '?signed=1');
  check('account B signs in in an independent browser context',
    (await b.page.getByRole('button', { name: /^sign in$/i }).count()) === 0);

  // A clean baseline: sign-in notices are real notifications but they are not
  // the message accounting under test. Clear both inboxes before messaging.
  let baseline = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await rpc(A.token, 'geegle_notifications_mark_all');
    await rpc(B.token, 'geegle_notifications_mark_all');
    for (let i = 0; i < 10; i += 1) {
      baseline = await badge(b.page, '[data-notification-badge]');
      if ((baseline ?? 0) === 0) break;
      await b.page.waitForTimeout(300);
    }
    if ((baseline ?? 0) === 0) break;
  }
  check('the notification baseline is empty before the message test', (baseline ?? 0) === 0, `badge=${baseline}`);

  // --- 2. presence --------------------------------------------------------
  await a.page.locator('[data-presence-dot="live"]').first().waitFor({ timeout: 20000 }).catch(() => {});
  const aDot = await a.page.locator('[data-presence-dot]').first().getAttribute('data-presence-dot').catch(() => null);
  let aVisitors = 1;
  for (let i = 0; i < 30; i += 1) {
    aVisitors = Number(await a.page.locator('[data-visitors]').first().getAttribute('data-visitors').catch(() => '0'));
    if (aVisitors >= 2) break;
    await a.page.waitForTimeout(500);
  }
  check('presence is live for a signed-in account, not a grey dot or dash', aDot === 'live', `dot=${aDot}`);
  // A count of two could include strangers. Read the server's presence rows to
  // prove both test accounts are actually contributing to it.
  let presentIds = new Set();
  for (let i = 0; i < 40; i += 1) {
    const presenceRows = await api(`/rest/v1/geegle_presence?user_id=in.(${A.id},${B.id})&select=user_id`, {
      token: SERVICE, key: SERVICE,
    });
    presentIds = new Set(
      Array.isArray(presenceRows.data) ? presenceRows.data.map((row) => row?.user_id) : [],
    );
    if (presentIds.has(A.id) && presentIds.has(B.id)) break;
    await a.page.waitForTimeout(500);
  }
  check('the visitor count includes both signed-in accounts',
    aVisitors >= 2 && presentIds.has(A.id) && presentIds.has(B.id),
    `visitors=${aVisitors} present=${presentIds.size}`);

  // --- 3. friends through the UI -----------------------------------------
  await openTab(a.page, 'friends');
  await a.page.getByLabel('Search accounts by username').fill(B.username);
  await a.page.locator('[data-search-result]').first().waitFor({ state: 'visible', timeout: 10000 });
  await a.page.locator('[data-search-result]').first().getByRole('button', { name: /^add$/i }).click();
  await a.page.waitForTimeout(1200);

  await openTab(b.page, 'friends');
  await b.page.locator('[data-incoming]').first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
  const incoming = await b.page.locator('[data-incoming]').count();
  check('a username search and request reach the other account', incoming === 1, `incoming=${incoming}`);
  if (incoming === 1) {
    await b.page.locator('[data-incoming]').first().getByRole('button', { name: /^accept$/i }).click();
    await b.page.waitForTimeout(1500);
  }
  await a.page.waitForTimeout(1500);
  const aFriend = await a.page.locator(`[data-friend="${B.id}"]`).count();
  const bFriend = await b.page.locator(`[data-friend="${A.id}"]`).count();
  check('accepting a request creates the friendship on both sides', aFriend === 1 && bFriend === 1,
    `A=${aFriend} B=${bFriend}`);

  const bFriendDot = await b.page
    .locator(`[data-friend="${A.id}"] [aria-label="Online"]`)
    .count();
  check('an online friend shows the online indicator, not the grey dot', bFriendDot === 1, `dots=${bFriendDot}`);

  // --- 4. public chat, live delivery -------------------------------------
  await openChat(a.page);
  const publicLine = `public-hello-${stamp}`;
  await send(a.page, publicLine);
  await waitText(a.page, publicLine, 8000);
  check('public chat sends from the real composer', await waitText(a.page, publicLine, 3000));

  await openChat(b.page);
  const bSeesPublic = await waitText(b.page, publicLine, 12000);
  check('public message is delivered to the second browser without a refresh', bSeesPublic);

  // Public uploads are disabled in both layers: the attach control is not
  // rendered for the public room, and the RPC refuses even a direct call.
  const publicConversation = await api('/rest/v1/geegle_conversations?kind=eq.public&select=id&limit=1', {
    token: SERVICE, key: SERVICE,
  });
  const publicId = Array.isArray(publicConversation.data) ? publicConversation.data[0]?.id : null;
  const publicImage = await rpc(A.token, 'geegle_chat_send_image', {
    p_conversation: publicId,
    p_path: `${publicId}/probe.png`,
    p_mime: 'image/png',
    p_bytes: 10,
    p_width: 1,
    p_height: 1,
  });
  check('public chat refuses picture uploads at the server',
    Boolean(publicId) && publicImage.status >= 400
      && JSON.stringify(publicImage.data).includes('images_not_allowed'),
    `status=${publicImage.status}`);

  // Own messages right, other users' left, measured geometrically.
  const own = a.page.locator('[data-message][data-mine="true"] [data-bubble="out"]', { hasText: publicLine }).last();
  const other = b.page.locator('[data-message][data-mine="false"] [data-bubble="in"]', { hasText: publicLine }).last();
  const ownBox = await own.boundingBox();
  const otherBox = await other.boundingBox();
  const threadBox = await a.page.locator('[data-chat-thread]').boundingBox();
  check('own message is drawn on the right half of the thread',
    Boolean(ownBox && threadBox && ownBox.x + ownBox.width / 2 > threadBox.x + threadBox.width / 2));
  const threadBoxB = await b.page.locator('[data-chat-thread]').boundingBox();
  check("another user's message is drawn on the left half",
    Boolean(otherBox && threadBoxB && otherBox.x + otherBox.width / 2 < threadBoxB.x + threadBoxB.width / 2));

  const replyLine = `public-reply-${stamp}`;
  await send(b.page, replyLine);
  check('a reply travels back to the first browser live', await waitText(a.page, replyLine, 12000));

  // --- 5. direct messages and notification accounting -------------------
  // B leaves chat so the three DMs are genuinely unseen and must notify.
  await openTab(b.page, 'library').catch(async () => {
    await b.page.goto(`${APP}/?signed=1`, { waitUntil: 'networkidle' });
  });
  await b.page.waitForTimeout(500);

  const open = await rpc(A.token, 'geegle_chat_open_dm', { p_other: B.id });
  const dmId = open.data?.conversationId;
  check('a direct conversation opens for two friends', Boolean(dmId), String(open.status));

  // Bring A's own UI to the DM, then send through the real composer. This
  // reload also proves session recovery: the app must come back signed in.
  await enterLibrary(a.page);
  check('a reload recovers the session instead of asking to sign in',
    (await a.page.getByRole('button', { name: /^sign in$/i }).count()) === 0);
  await openChat(a.page);
  await a.page.locator(`[data-conversation="${dmId}"]`).click({ force: true });
  await a.page.locator(`[data-conversation="${dmId}"]`).waitFor({ state: 'visible', timeout: 10000 });
  // Baseline includes any unrelated category (a sign-in notice, the friend
  // request). Capture it before the messages; the three messages must move the
  // number by exactly three and every surface must agree at each step.
  const messageBaseline = (await badge(b.page, '[data-notification-badge]')) ?? 0;

  const dmLines = [`dm-one-${stamp}`, `dm-two-${stamp}`, `dm-three-${stamp}`];
  for (const line of dmLines) {
    await send(a.page, line);
    await waitText(a.page, line, 8000);
  }
  await a.page.waitForTimeout(800);
  const dmOwnBubbles = await a.page.locator('[data-message][data-mine="true"] [data-bubble="out"]').count();
  check('three direct messages send from the DM composer', dmOwnBubbles >= 3, `bubbles=${dmOwnBubbles}`);

  // B is on the library: the tab badge must grow without a reload.
  let seenBadge = 0;
  for (let i = 0; i < 24; i += 1) {
    seenBadge = await badge(b.page, '[data-notification-badge]') ?? 0;
    if (seenBadge >= messageBaseline + 3) break;
    await b.page.waitForTimeout(500);
  }
  const truth = await serverUnread(B.token);
  check('the badge equals the server unread count after three live messages',
    seenBadge === truth && truth === messageBaseline + 3,
    `badge=${seenBadge} server=${truth} baseline=${messageBaseline}`);

  // Both members acknowledge overlapping receipt sets when a thread opens.
  // This used to deadlock inside the RPC (a 500 the client could not retry).
  const ackStorm = await Promise.all(
    Array.from({ length: 16 }, (_, index) =>
      rpc(index % 2 === 0 ? A.token : B.token, 'geegle_chat_acknowledge', {
        p_conversation: dmId,
        p_seen: false,
      }),
    ),
  );
  const ackStatuses = [...new Set(ackStorm.map((result) => result.status))];
  check('concurrent acknowledgements from both members do not deadlock',
    ackStorm.every((result) => result.ok), `statuses=${ackStatuses.join(',')}`);

  await openTab(b.page, 'notifications');
  await b.page.locator('[data-notification]').first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
  const headerCount = await badge(b.page, '[data-notifications-unread]');
  const rows = await b.page.locator('[data-notification][data-category="message"]').count();
  const unreadRows = await b.page.locator('[data-notification][data-category="message"][data-read="false"]').count();
  const truthAtPanel = await serverUnread(B.token);
  check('the notification header count agrees with the tab badge and the server',
    headerCount === seenBadge && headerCount === truthAtPanel,
    `header=${headerCount} badge=${seenBadge} server=${truthAtPanel}`);
  check('the list shows exactly three unread message notifications', rows === 3 && unreadRows === 3,
    `rows=${rows} unread=${unreadRows}`);

  // Mark one read: both numbers must drop to 2 together.
  await b.page.locator('[data-notification][data-category="message"][data-read="false"]').first()
    .getByRole('button', { name: /mark as read/i }).click();
  await b.page.waitForTimeout(800);
  const afterOne = await badge(b.page, '[data-notifications-unread]');
  const afterOneBadge = await badge(b.page, '[data-notification-badge]');
  check('marking one read decrements the header and the tab badge together',
    afterOne === messageBaseline + 2 && afterOneBadge === messageBaseline + 2,
    `header=${afterOne} badge=${afterOneBadge} baseline=${messageBaseline}`);

  // Opening a notification marks the conversation read and lands on the DM.
  await b.page.locator('[data-notification][data-category="message"]').filter({ hasText: dmLines[2] }).first()
    .getByRole('button').first().click().catch(async () => {
      await b.page.locator('[data-notification][data-category="message"]').first().getByRole('button').first().click();
    });
  await b.page.locator('[data-chat-thread]').waitFor({ state: 'visible', timeout: 12000 });
  const dmVisible = await waitText(b.page, dmLines[0], 10000);
  check('a notification lands on the conversation it names', dmVisible);
  await b.page.waitForTimeout(1500);
  const convUnread = await b.page.locator(`[data-conversation="${dmId}"] [aria-label*="unread"]`).count();
  check('the conversation itself is marked read', convUnread === 0, `markers=${convUnread}`);

  // --- 6. Seen receipts ---------------------------------------------------
  const seenNode = a.page.locator('[data-receipt="seen"]');
  await seenNode.first().waitFor({ state: 'visible', timeout: 20000 }).catch(() => {});
  check('the sender sees Seen after the recipient opens the thread',
    (await seenNode.count()) > 0);

  // Back to the notification centre: the conversation's message alerts must be
  // read while the unrelated categories are still counted, and the badge must
  // equal that remaining total.
  await openTab(b.page, 'notifications');
  const messageUnreadLeft = await b.page.locator('[data-notification][data-category="message"][data-read="false"]').count();
  const afterOpen = await badge(b.page, '[data-notification-badge]');
  check('reading the conversation clears its notifications and keeps unrelated ones',
    afterOpen === messageBaseline && messageUnreadLeft === 0,
    `badge=${afterOpen} baseline=${messageBaseline} messageUnread=${messageUnreadLeft}`);

  await openTab(b.page, 'chat');
  await b.page.locator(`[data-conversation="${dmId}"]`).click({ force: true });
  await b.page.locator('[data-chat-thread]').waitFor({ state: 'visible', timeout: 10000 });

  // --- 7. reply, reaction, edit, unsend through the UI -------------------
  const firstDm = a.page.locator('[data-message][data-mine="true"]', { hasText: dmLines[0] }).last();
  const editMenu = await openMessageMenu(a.page, firstDm);
  const editItems = await editMenu.getByRole('menuitem').allInnerTexts().catch(() => []);
  const editItem = editMenu.getByRole('menuitem', { name: /^edit$/i });
  await editItem.click({ timeout: 5000 }).catch(() => {
    console.log('  menu items:', editItems.join(' | '));
  });
  const editor = a.page.locator('textarea[aria-label="Edit message"]');
  await editor.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
  await editor.fill(`${dmLines[0]}-edited`);
  await a.page.getByRole('button', { name: /^save$/i }).click({ timeout: 5000 }).catch(() => {});
  const editedLive = await waitText(b.page, `${dmLines[0]}-edited`, 12000);
  check('an edit reaches the recipient live and replaces the text', editedLive);
  check('the edited marker is present', (await b.page.locator('[data-edited="true"]').count()) > 0);

  const secondDm = a.page.locator('[data-message][data-mine="true"]', { hasText: dmLines[2] }).last();
  const unsendMenu = await openMessageMenu(a.page, secondDm);
  await unsendMenu.getByRole('menuitem', { name: /^unsend$/i }).click();
  let gone = false;
  for (let i = 0; i < 20; i += 1) {
    const still = await b.page.getByText(dmLines[2], { exact: false }).count();
    if (still === 0) { gone = true; break; }
    await b.page.waitForTimeout(500);
  }
  check('unsending removes the text from the recipient thread', gone);

  // --- 8. typing, reactions, delete-for-me, pins, saved, replies ---------
  const bLine = `dm-b-${stamp}`;
  await send(b.page, bLine);
  check('the other account can send in the direct conversation', await waitText(a.page, bLine, 10000));

  const composerB = b.page.locator('textarea[aria-label="Message text"]').first();
  await composerB.click();
  await composerB.type('typing-now', { delay: 60 });
  let typingSeen = false;
  for (let i = 0; i < 25; i += 1) {
    if ((await a.page.locator('[data-typing]').count()) > 0) { typingSeen = true; break; }
    await a.page.waitForTimeout(300);
  }
  check('the typing indicator reaches the other browser', typingSeen);
  await composerB.fill('');

  // Reaction from B on one of A's messages; A must see it without a refresh.
  const reactionTarget = b.page.locator('[data-message][data-mine="false"]', { hasText: dmLines[1] }).last();
  const reactionMenu = await openMessageMenu(b.page, reactionTarget);
  await reactionMenu.getByRole('button', { name: /react with ./i }).first().click();
  let reactionSeen = false;
  for (let i = 0; i < 25; i += 1) {
    if ((await a.page.locator('[data-reaction]').count()) > 0) { reactionSeen = true; break; }
    await a.page.waitForTimeout(300);
  }
  check('a reaction is delivered to the author live', reactionSeen);

  // Delete for me removes the row for this reader only.
  const deleteTarget = b.page.locator('[data-message]', { hasText: dmLines[1] }).last();
  const deleteMenu = await openMessageMenu(b.page, deleteTarget);
  await deleteMenu.getByRole('menuitem', { name: /delete for me/i }).click();
  await b.page.waitForTimeout(1500);
  const bStillHas = await b.page.getByText(dmLines[1], { exact: false }).count();
  const aStillHas = await a.page.getByText(dmLines[1], { exact: false }).count();
  check('delete for me hides the message only for that account',
    bStillHas === 0 && aStillHas > 0, `B=${bStillHas} A=${aStillHas}`);

  // Pin and save from the author's own menu, then read both lists back.
  const pinTarget = a.page.locator('[data-message][data-mine="true"]', { hasText: dmLines[0] }).last();
  const pinId = await pinTarget.getAttribute('data-message');
  const pinMenu = await openMessageMenu(a.page, pinTarget);
  await pinMenu.getByRole('menuitem', { name: /pin message/i }).click();
  await a.page.waitForTimeout(800);
  const saveMenu = await openMessageMenu(a.page, pinTarget);
  await saveMenu.getByRole('menuitem', { name: /save privately/i }).click();
  await a.page.waitForTimeout(800);

  await dismissOverlays(a.page);
  await a.page.locator('[data-saved-messages]').click();
  await a.page.locator('[data-saved-message]').first().waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
  const savedCount = await a.page.locator('[data-saved-message]').count();
  check('a saved message appears in the saved list', savedCount > 0, `rows=${savedCount}`);
  await a.page.getByRole('button', { name: /^close$/i }).first().click({ timeout: 4000 }).catch(() => {});

  await a.page.locator('[data-pinned-messages]').click();
  await a.page.locator('[data-pinned-message]').first().waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
  const pinnedCount = await a.page.locator('[data-pinned-message]').count();
  check('a pinned message appears in the pinned list', pinnedCount > 0, `rows=${pinnedCount}`);
  const pinnedShown = Boolean(pinId)
    && (await a.page.locator(`[data-pinned-message="${pinId}"]`).count()) > 0;
  const pinnedUnsend = pinId
    ? await rpc(A.token, 'geegle_chat_unsend', { p_message: pinId })
    : { ok: false, status: 0 };
  let pinnedGoneLive = false;
  for (let i = 0; i < 30; i += 1) {
    if ((await a.page.locator(`[data-pinned-message="${pinId}"]`).count()) === 0) {
      pinnedGoneLive = true;
      break;
    }
    await a.page.waitForTimeout(500);
  }
  check('an open pinned list drops a removed message without a reload',
    pinnedShown && pinnedUnsend.ok && pinnedGoneLive);
  await a.page.getByRole('button', { name: /^close$/i }).first().click({ timeout: 4000 }).catch(() => {});

  // Reply through the menu; the recipient must still see the original text.
  const replyTarget = a.page.locator('[data-message][data-mine="false"]', { hasText: bLine }).last();
  const replyMenu = await openMessageMenu(a.page, replyTarget);
  await replyMenu.getByRole('menuitem', { name: /^reply$/i }).click();
  await a.page.locator('[data-reply-composer]').waitFor({ state: 'visible', timeout: 6000 });
  const replyText = `reply-to-b-${stamp}`;
  await send(a.page, replyText);
  const replyEmbed = b.page.locator('[data-message]', { hasText: replyText }).locator('[data-reply-to]').first();
  await replyEmbed.waitFor({ state: 'visible', timeout: 12000 }).catch(() => {});
  const replyEmbedText = await replyEmbed.innerText().catch(() => '');
  check('a reply carries the original text to the recipient',
    (await replyEmbed.count()) > 0 && replyEmbedText.includes(bLine));

  // --- 8b. a removed original must not leak through reply, saved or pin --
  const leakOriginal = a.page.locator('[data-message][data-mine="false"]', { hasText: bLine }).last();
  const leakOriginalId = await leakOriginal.getAttribute('data-message');
  const leakSaved = await rpc(A.token, 'geegle_save_message', { p_message: leakOriginalId, p_saved: true });
  const leakPinned = await rpc(A.token, 'geegle_chat_pin_message', { p_message: leakOriginalId, p_pinned: true });
  const savedBefore = await rpc(A.token, 'geegle_saved_messages');
  const pinnedBefore = await rpc(A.token, 'geegle_chat_pinned_messages', { p_conversation: dmId });
  check('the leak probe saves and pins the original before removal',
    Boolean(leakOriginalId) && leakSaved.ok && leakPinned.ok
      && JSON.stringify(savedBefore.data).includes(leakOriginalId)
      && JSON.stringify(pinnedBefore.data).includes(leakOriginalId),
    `saved=${leakSaved.status} pinned=${leakPinned.status}`);

  // Fill the thread if needed, then leave the reader at the top: a removal must
  // reconcile the visible surfaces even when the reader is not following.
  const thread = a.page.locator('[data-chat-thread]');
  for (let i = 0; i < 8; i += 1) {
    if (await thread.evaluate((el) => el.scrollHeight > el.clientHeight + 60)) break;
    await send(a.page, `leak-filler-${i}-${stamp}`);
    await a.page.waitForTimeout(150);
  }
  await thread.evaluate((el) => { el.scrollTop = 0; });
  await a.page.waitForTimeout(300);

  const leakUnsend = await rpc(B.token, 'geegle_chat_unsend', { p_message: leakOriginalId });
  check('the original\'s author can unsend it', leakUnsend.ok, `status=${leakUnsend.status}`);

  // No reload and no navigation: the open thread must lose the text, and the
  // reply embed must lose the quoted text and identity.
  let leakGoneLive = false;
  let replySafeLive = false;
  for (let i = 0; i < 30; i += 1) {
    const originalCount = await a.page.locator(`[data-message="${leakOriginalId}"]`).count();
    const bubble = a.page.locator('[data-message]', { hasText: replyText }).last();
    const embed = bubble.locator('[data-reply-to]');
    const embedAttr = await embed.getAttribute('data-reply-to').catch(() => null);
    const embedText = await embed.innerText().catch(() => '');
    if (originalCount === 0 && embedAttr === 'unavailable' && !embedText.includes(bLine)) {
      leakGoneLive = true;
      replySafeLive = true;
      break;
    }
    await a.page.waitForTimeout(500);
  }
  check('an unsent message disappears live even when the reader is scrolled up', leakGoneLive);
  check('its reply embed loses the text and identity live, without a reload', replySafeLive);

  const savedAfter = await rpc(A.token, 'geegle_saved_messages');
  const pinnedAfter = await rpc(A.token, 'geegle_chat_pinned_messages', { p_conversation: dmId });
  check('the saved and pinned lists no longer return the removed message',
    !JSON.stringify(savedAfter.data).includes(leakOriginalId)
      && !JSON.stringify(pinnedAfter.data).includes(leakOriginalId));

  // The same rule for an already-open saved picker: the row must go away while
  // the panel stays on screen.
  const savedLine = `saved-leak-${stamp}`;
  // Return to the bottom first; the previous probe deliberately left the
  // reader at the top, where a new message is not auto-followed.
  await thread.evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await a.page.waitForTimeout(700);
  await send(b.page, savedLine);
  await waitText(a.page, savedLine, 10000);
  const savedTarget = a.page.locator('[data-message][data-mine="false"]', { hasText: savedLine }).last();
  const savedId = await savedTarget.getAttribute('data-message');
  const savedSetup = await rpc(A.token, 'geegle_save_message', { p_message: savedId, p_saved: true });
  check('a second message is saved for the open-picker probe', Boolean(savedId) && savedSetup.ok);
  await dismissOverlays(a.page);
  await a.page.locator('[data-saved-messages]').click();
  await a.page.locator(`[data-saved-message="${savedId}"]`).waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
  const savedShown = (await a.page.locator(`[data-saved-message="${savedId}"]`).count()) > 0;
  const savedUnsend = await rpc(B.token, 'geegle_chat_unsend', { p_message: savedId });
  let savedGoneLive = false;
  for (let i = 0; i < 30; i += 1) {
    if ((await a.page.locator(`[data-saved-message="${savedId}"]`).count()) === 0) {
      savedGoneLive = true;
      break;
    }
    await a.page.waitForTimeout(500);
  }
  check('an open saved list drops a removed message without a reload',
    savedShown && savedUnsend.ok && savedGoneLive);
  await a.page.getByRole('button', { name: /^close$/i }).first().click({ timeout: 4000 }).catch(() => {});

  // And for the notification centre: B sends a fresh DM while A is looking at
  // notifications, then unsends it. The loaded preview must disappear.
  await openTab(a.page, 'notifications');
  const notifLine = `notif-leak-${stamp}`;
  await send(b.page, notifLine);
  let notifShown = false;
  for (let i = 0; i < 40; i += 1) {
    if ((await a.page.locator('[data-notification]').filter({ hasText: notifLine }).count()) > 0) {
      notifShown = true;
      break;
    }
    await a.page.waitForTimeout(500);
  }
  check('a message notification shows its preview in the open centre', notifShown);
  const notifTarget = b.page.locator('[data-message][data-mine="true"]', { hasText: notifLine }).last();
  const notifMenu = await openMessageMenu(b.page, notifTarget);
  await notifMenu.getByRole('menuitem', { name: /^unsend$/i }).click();
  let notifGoneLive = false;
  for (let i = 0; i < 50; i += 1) {
    if ((await a.page.locator('[data-notification]').filter({ hasText: notifLine }).count()) === 0) {
      notifGoneLive = true;
      break;
    }
    await a.page.waitForTimeout(500);
  }
  check('a removed message disappears from an open notification centre without a reload', notifGoneLive);
  const unreadAfterNotif = await serverUnread(A.token);
  const badgeAfterNotif = await badge(a.page, '[data-notification-badge]');
  check('the badge still matches the server after the notification row is removed',
    unreadAfterNotif !== null && badgeAfterNotif === unreadAfterNotif,
    `badge=${badgeAfterNotif} server=${unreadAfterNotif}`);
  await openTab(a.page, 'chat');

  // --- 9. group creation and invitation ----------------------------------
  await dismissOverlays(a.page);
  await a.page.getByRole('button', { name: /new group/i }).click();
  const groupTitle = `grp-${stamp}`;
  await a.page.locator('#chat-group-title').fill(groupTitle);
  await a.page.getByRole('button', { name: /^create group$/i }).click();
  await a.page.waitForTimeout(1800);
  check('a group can be created from the chat surface',
    (await a.page.locator('[data-chat-title]').filter({ hasText: groupTitle }).count()) > 0);

  await a.page.locator('[data-group-members]').click();
  await a.page.getByRole('button', { name: /invite a friend/i }).click();
  await a.page.locator(`[data-invite="${B.id}"]`).click({ timeout: 8000 }).catch(() => {});
  await a.page.waitForTimeout(1500);

  await openTab(b.page, 'chat');
  await b.page.locator(`[data-conversation="${dmId}"]`).click({ force: true });
  await b.page.locator('[data-invite-accept]').first().click({ timeout: 10000 }).catch(() => {});
  await b.page.waitForTimeout(2000);
  const bMembership = await b.page.locator('[data-conversation-kind="group"]').filter({ hasText: groupTitle }).count();
  check('an invited account joins the group after accepting', bMembership > 0, `groups=${bMembership}`);

  // --- 10. ordinary accounts cannot moderate -----------------------------
  const denied = await rpc(A.token, 'geegle_manager_unsend_message', {
    p_message: '00000000-0000-0000-0000-000000000000', p_reason: 'test',
  });
  check('an ordinary account is refused the manager removal RPC',
    denied.status >= 400, `status=${denied.status}`);

  // --- 11. blocking ------------------------------------------------------
  b.page.on('dialog', (dialog) => void dialog.accept());
  await openTab(b.page, 'friends');
  await b.page.locator(`[data-friend="${A.id}"]`).getByRole('button', { name: /^block$/i }).click();
  await b.page.waitForTimeout(2000);
  const blockedListed = await b.page.locator(`[data-blocked="${A.id}"]`).count();
  const friendGone = await b.page.locator(`[data-friend="${A.id}"]`).count();
  const requestAfterBlock = await rpc(A.token, 'geegle_send_friend_request', { p_recipient: B.id });
  check('blocking removes the friendship, lists the block and refuses contact',
    blockedListed === 1 && friendGone === 0 && requestAfterBlock.status >= 400,
    `blocked=${blockedListed} friend=${friendGone} request=${requestAfterBlock.status}`);

  // --- 12. manager moderation (explicitly authorized isolated account) ---
  const M = await account('r10m');
  const grant = await api('/rest/v1/geegle_managers', {
    method: 'POST', token: SERVICE, key: SERVICE, body: { user_id: M.id },
  });
  check('the isolated manager account is authorized by an explicit grant', grant.ok, `status=${grant.status}`);

  const m = await newPage();
  await signIn(m.page, M);
  await enterLibrary(m.page);
  await openChat(m.page);

  // Put the author back on public chat so the removal can be observed live.
  await openTab(a.page, 'chat');
  await a.page.locator('[data-conversation-kind="public"]').first().click({ force: true });
  await a.page.locator('[data-chat-thread]').waitFor({ state: 'visible', timeout: 10000 });

  const modTarget = m.page.locator('[data-message][data-mine="false"]', { hasText: publicLine }).last();
  await modTarget.waitFor({ state: 'visible', timeout: 12000 });
  const modMenu = await openMessageMenu(m.page, modTarget);
  await modMenu.locator('[data-message-moderate]').click({ timeout: 6000 });
  await m.page.locator('#moderation-reason').fill('abusive content - run10b');
  await m.page.locator('[data-confirm-moderation]').click();
  await m.page.waitForTimeout(2500);

  let removedForAuthor = false;
  for (let i = 0; i < 30; i += 1) {
    if ((await a.page.locator('[data-moderated="true"]').count()) > 0) { removedForAuthor = true; break; }
    await a.page.waitForTimeout(400);
  }
  const originalGone = await a.page.getByText(publicLine, { exact: false }).count();
  check('a manager removal destroys the message for the author live',
    removedForAuthor && originalGone === 0, `placeholder=${removedForAuthor} text=${originalGone}`);

  await m.page.locator('[data-moderation-open]').click();
  await m.page.locator('[data-moderation-action]').first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
  const history = await m.page.locator('[data-moderation-action]').allInnerTexts();
  check('the moderation history keeps the required reason',
    history.some((line) => line.includes('abusive content - run10b')), history.slice(0, 2).join(' | '));

  // --- 13. account switching ---------------------------------------------
  const C = await account('r10c');
  // The chat surface fills the viewport and covers the shell header. Load the
  // signed-in landing instead: its header owns the same real account menu, so
  // the sign-out below is the production path, not a state reset.
  await a.page.goto(APP, { waitUntil: 'networkidle' });
  await a.page.waitForTimeout(800);
  await dismissOverlays(a.page);
  await a.page.locator('[aria-label="Account"]').first().click();
  await a.page.locator('[aria-label="Account menu"]').waitFor({ state: 'visible', timeout: 8000 });
  await a.page.getByRole('menuitem', { name: /sign out/i }).click();
  await a.page.waitForTimeout(2500);
  await signIn(a.page, C);
  await enterLibrary(a.page);
  await dismissOverlays(a.page);
  await openTab(a.page, 'notifications');
  const foreignNotifications = await a.page.locator('[data-notification][data-category="message"]').count();
  const leakedText = await a.page.getByText(dmLines[0], { exact: false }).count();
  check('switching accounts leaves none of the previous account\'s messages or notifications',
    foreignNotifications === 0 && leakedText === 0,
    `messages=${foreignNotifications} leaked=${leakedText}`);

  await openTab(a.page, 'chat');
  const conversationsForNewAccount = await a.page.locator('[data-conversation]').count();
  check('the switched-to account sees only its own conversations',
    conversationsForNewAccount === 1, `conversations=${conversationsForNewAccount}`);

  // --- 14. layout ---------------------------------------------------------
  // The library notice is opened once settings resolve, which can land after
  // the first paint; a real visitor dismisses it before writing a message.
  await a.page.waitForTimeout(1500);
  await dismissOverlays(a.page);
  // Fill the thread so "internal scrolling" is observable rather than assumed.
  for (let i = 0; i < 14; i += 1) {
    await send(a.page, `filler-${i}-${stamp}`);
    await a.page.waitForTimeout(120);
  }
  await a.page.waitForTimeout(800);

  async function chatLayout(page, width, height, label) {
    await page.setViewportSize({ width, height });
    await openChat(page);
    await page.waitForTimeout(600);
    const thread = await page.locator('[data-chat-thread]').boundingBox();
    const composerBox = await page.locator('textarea[aria-label="Message text"], input[aria-label="Message text"]').first().boundingBox();
    const titleBox = await page.locator('[data-chat-title]').first().boundingBox();
    const bodyScroll = await page.evaluate(() => {
      const el = document.scrollingElement;
      return el ? el.scrollHeight - el.clientHeight : 0;
    });
    const threadScrolls = await page.locator('[data-chat-thread]').evaluate((el) => el.scrollHeight > el.clientHeight);
    const composerVisible = Boolean(composerBox && composerBox.y + composerBox.height <= height + 1 && composerBox.y >= 0);
    const titleVisible = Boolean(titleBox && titleBox.y >= 0 && titleBox.y + titleBox.height <= height);
    check(`${label}: header and composer stay visible, panel scrolls internally`,
      composerVisible && titleVisible && bodyScroll <= 1 && threadScrolls,
      `composer=${composerVisible} title=${titleVisible} pageOverflow=${bodyScroll} innerScroll=${threadScrolls}`);
    return { thread, composerBox };
  }
  await chatLayout(a.page, 1366, 768, 'desktop 1366x768');
  await a.page.screenshot({ path: `${OUT}/chat-desktop.png` });
  await chatLayout(a.page, 1024, 600, 'chromebook 1024x600');
  await chatLayout(a.page, 390, 844, 'mobile 390x844');
  await a.page.screenshot({ path: `${OUT}/chat-mobile.png` });

  // --- 10. action menu stays inside the viewport -------------------------
  await a.page.setViewportSize({ width: 1024, height: 600 });
  await openChat(a.page);
  await a.page.locator('[data-chat-thread]').evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await a.page.waitForTimeout(400);
  const lastOwn = a.page.locator('[data-message][data-mine="true"]').last();
  await lastOwn.scrollIntoViewIfNeeded();
  const lastMenu = await openMessageMenu(a.page, lastOwn);
  const menuBox = await lastMenu.boundingBox();
  const placement = await lastMenu.getAttribute('data-menu-placement');
  check('the last message opens its menu upward and stays inside the viewport',
    placement === 'up' && Boolean(menuBox && menuBox.y >= 0 && menuBox.y + menuBox.height <= 600),
    `placement=${placement} y=${menuBox?.y?.toFixed(0)} h=${menuBox?.height?.toFixed(0)}`);

  // --- 15. the reconciliation backstop must not eat loaded history --------
  const historyTitle = `history-${stamp}`;
  const historyGroup = await rpc(B.token, 'geegle_chat_create_group', { p_title: historyTitle });
  const historyId = historyGroup.data?.conversationId;
  for (let i = 0; i < 32; i += 1) {
    await rpc(B.token, 'geegle_chat_send', {
      p_conversation: historyId,
      p_body: `history-${i}-${stamp}`,
    });
  }
  // Return to chat with a fresh mount: B blocked A earlier, and a stale DM
  // selection in a still-mounted chat would poll an unreadable conversation.
  await enterLibrary(b.page);
  await openChat(b.page);
  const historyRow = b.page.locator('[data-conversation]').filter({ hasText: historyTitle }).last();
  await historyRow.waitFor({ state: 'visible', timeout: 10000 });
  // The row is a div with the main button and a trailing menu button; click the
  // main button so the thread actually switches.
  await historyRow.locator('button').first().click({ force: true });
  await b.page.locator('[data-chat-title]').filter({ hasText: historyTitle }).waitFor({ state: 'visible', timeout: 10000 });
  await b.page.locator('[data-chat-thread]').waitFor({ state: 'visible', timeout: 10000 });
  await b.page.waitForTimeout(800);
  const initiallyLoaded = await b.page.locator('[data-message]').count();
  await dismissOverlays(b.page);
  await b.page.getByRole('button', { name: /load earlier messages/i }).click({ force: true });
  await b.page.waitForTimeout(800);
  const afterLoadEarlier = await b.page.locator('[data-message]').count();
  const scrollBefore = await b.page.locator('[data-chat-thread]').evaluate((el) => el.scrollTop);
  await b.page.waitForTimeout(21_000);
  const afterBackstop = await b.page.locator('[data-message]').count();
  const scrollAfter = await b.page.locator('[data-chat-thread]').evaluate((el) => el.scrollTop);
  check('the reconciliation backstop keeps earlier loaded pages',
    initiallyLoaded >= 30 && afterLoadEarlier > initiallyLoaded && afterBackstop === afterLoadEarlier,
    `initial=${initiallyLoaded} earlier=${afterLoadEarlier} later=${afterBackstop}`);
  check('the reconciliation backstop keeps the reader position',
    Math.abs(scrollAfter - scrollBefore) <= 2, `before=${scrollBefore} after=${scrollAfter}`);

  const oldestRows = await api(
    `/rest/v1/geegle_messages?conversation_id=eq.${historyId}&body=eq.history-0-${stamp}&select=id`,
    { token: SERVICE, key: SERVICE },
  );
  const oldestId = Array.isArray(oldestRows.data) ? oldestRows.data[0]?.id : null;
  const oldestUnsend = await rpc(B.token, 'geegle_chat_unsend', { p_message: oldestId });
  let oldestGone = false;
  for (let i = 0; i < 30; i += 1) {
    if ((await b.page.getByText(`history-0-${stamp}`, { exact: false }).count()) === 0) {
      oldestGone = true;
      break;
    }
    await b.page.waitForTimeout(500);
  }
  check('a removed message older than the newest page disappears from loaded history',
    Boolean(oldestId) && oldestUnsend.ok && oldestGone);

  // The same removal while the reader is following at the bottom: the backstop
  // must reconcile loaded history there too, not only when scrolled up.
  await b.page.locator('[data-chat-thread]').evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await b.page.waitForTimeout(800);
  const secondRows = await api(
    `/rest/v1/geegle_messages?conversation_id=eq.${historyId}&body=eq.history-1-${stamp}&select=id`,
    { token: SERVICE, key: SERVICE },
  );
  const secondId = Array.isArray(secondRows.data) ? secondRows.data[0]?.id : null;
  const secondUnsend = secondId
    ? await rpc(B.token, 'geegle_chat_unsend', { p_message: secondId })
    : { ok: false, status: 0 };
  let secondGone = false;
  for (let i = 0; i < 40; i += 1) {
    if ((await b.page.getByText(`history-1-${stamp}`, { exact: false }).count()) === 0) {
      secondGone = true;
      break;
    }
    await b.page.waitForTimeout(500);
  }
  check('a removed older message disappears while the reader is at the bottom',
    Boolean(secondId) && secondUnsend.ok && secondGone);

  // --- console health ----------------------------------------------------
  const noisy = [...a.errors, ...b.errors, ...m.errors].filter((line) => !/ResizeObserver|favicon/.test(line));
  // The library's rating-summary RPC can 401 while a token is being restored;
  // it is outside the social surface and handled by the app. Keep it visible
  // in the report but do not fail the social gate for it.
  const allBadResponses = [...new Set([...a.badResponses, ...b.badResponses, ...m.badResponses])];
  // Pre-existing library noise: this RPC 401s while a stale token is being
  // restored. It is recorded in the report, and every other URL-bearing 4xx/5xx
  // still fails the gate.
  const knownLibraryNoise = allBadResponses.filter((line) => line.includes('geegle_game_rating_summary'));
  const bad = allBadResponses.filter((line) => !line.includes('geegle_game_rating_summary'));
  const unaccounted401 = noisy.filter(
    (line) => /\b401\b/.test(line) && !line.includes('/rpc/geegle_game_rating_summary'),
  );
  const otherErrors = noisy.filter((line) => !/\b401\b/.test(line));
  console.log('known library 401s (same URL, deduped):', knownLibraryNoise.length);
  check('no uncaught page errors and no failed API calls during the run',
    otherErrors.length === 0 && bad.length === 0 && unaccounted401.length === 0,
    [...otherErrors.slice(0, 2), ...bad.slice(0, 4), ...unaccounted401.slice(0, 2)].join(' | '));
} catch (error) {
  check('the harness completed without an uncaught error', false, String(error).slice(0, 300));
} finally {
  console.log(`\n${results.length - failures}/${results.length} checks passed`);
  await browser.close();
}

process.exit(failures === 0 ? 0 : 1);
