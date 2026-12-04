// Run 10B.1: forward-removal privacy and stale conversation selection.
//
// Four independent browser contexts against the isolated stack: three ordinary
// disposable accounts and one explicitly granted manager. Every claim is
// observed in the browser that is authorized to see it, without a reload, and
// the raw RPC response is checked as well so the rendered result cannot hide a
// server that still returns the removed original.
//
//   node scripts/qa/run10b1-privacy.mjs [appUrl]
//
// A forwarded message is a deliberate copy plus a reference to its origin. When
// the origin is removed, the reference must stop naming or exposing it; the copy
// itself is the sender's own message and remains, which is the approved
// forwarding semantics.

import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';

const env = {};
for (const line of readFileSync('.env.qa.local', 'utf8').split('\n')) {
  const match = line.match(/^([A-Z_]+)=(.*)$/);
  if (match) env[match[1]] = match[2].trim();
}
const API = env.VITE_SUPABASE_URL;
const ANON = env.VITE_SUPABASE_ANON_KEY;
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY;
const APP = process.argv[2] ?? 'http://127.0.0.1:4319';

if (!API || !ANON || !SERVICE) {
  console.error('The isolated stack credentials are missing from .env.qa.local.');
  process.exit(2);
}
if (/oizdbkxnzwatytxcrvoo/.test(API)) {
  console.error('Refusing to run against production.');
  process.exit(2);
}

const results = [];
let failures = 0;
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
  if (raw) {
    try {
      data = JSON.parse(raw);
    } catch {
      data = raw;
    }
  }
  return { status: response.status, ok: response.ok, data };
}

const rpc = (token, fn, args = {}) => api(`/rest/v1/rpc/${fn}`, { method: 'POST', token, body: args });

const stamp = Date.now().toString(36);
const password = `Run10b1-${stamp}-Auth1`;

async function account(label) {
  const username = `${label}${stamp}`.slice(0, 20);
  const email = `${username}@users.geegle.internal`;
  const created = await api('/auth/v1/admin/users', {
    method: 'POST',
    token: SERVICE,
    key: SERVICE,
    body: { email, password, email_confirm: true },
  });
  const id = created.data?.id ?? created.data?.user?.id;
  if (!id) throw new Error(`account create failed: ${created.status} ${JSON.stringify(created.data)}`);
  await api(`/rest/v1/geegle_profiles?id=eq.${id}`, {
    method: 'PATCH',
    token: SERVICE,
    key: SERVICE,
    body: { username },
  });
  const signed = await api('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: { email, password },
  });
  if (!signed.data?.access_token) throw new Error(`sign in failed: ${signed.status} ${JSON.stringify(signed.data)}`);
  return { id, username, email, password, token: signed.data.access_token };
}

async function incomingRequestId(viewer, sender) {
  const social = await rpc(viewer.token, 'geegle_list_social');
  const request = (social.data?.incoming ?? []).find((entry) => entry.userId === sender.id);
  if (!request?.requestId) throw new Error(`no request from ${sender.username}`);
  return request.requestId;
}

async function befriend(sender, recipient) {
  const request = await rpc(sender.token, 'geegle_send_friend_request', { p_recipient: recipient.id });
  if (!request.ok) throw new Error(`friend request failed: ${JSON.stringify(request.data)}`);
  const accepted = await rpc(recipient.token, 'geegle_respond_friend_request', {
    p_request: await incomingRequestId(recipient, sender),
    p_accept: true,
  });
  if (!accepted.ok) throw new Error(`friend accept failed: ${JSON.stringify(accepted.data)}`);
}

async function dmId(sender, other) {
  const open = await rpc(sender.token, 'geegle_chat_open_dm', { p_other: other.id });
  if (!open.data?.conversationId) throw new Error(`could not open DM: ${JSON.stringify(open.data)}`);
  return open.data.conversationId;
}

async function thread(token, conversationId) {
  return rpc(token, 'geegle_chat_messages', {
    p_conversation: conversationId,
    p_before: null,
    p_before_id: null,
    p_limit: 50,
  });
}

async function overview(token) {
  const result = await rpc(token, 'geegle_chat_overview');
  return Array.isArray(result.data) ? result.data : [];
}

// --- browser --------------------------------------------------------------

const browser = await chromium.launch();

async function newPage() {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await context.newPage();
  const errors = [];
  const badResponses = [];
  let loads = 0;
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('response', (response) => {
    if (response.status() >= 400) {
      badResponses.push({ at: Date.now(), text: `${response.status()} ${response.url()}` });
    }
  });
  page.on('load', () => {
    loads += 1;
  });
  return { context, page, errors, badResponses, loads: () => loads };
}

async function dismissOverlays(page) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if (!(await page.locator('div.fixed.inset-0.z-50').count())) return;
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

async function signIn(page, who) {
  await page.goto(`${APP}/?signed=1`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /^sign in$/i }).first().click();
  const dialog = page.locator('[role="dialog"]').filter({ has: page.locator('input[type="password"]') }).first();
  await dialog.waitFor({ state: 'visible', timeout: 8000 });
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    await dialog.locator('input:not([type="password"])').first().fill(who.username);
    await dialog.locator('input[type="password"]').first().fill(who.password);
    await dialog.locator('input[type="password"]').first().press('Enter');
    try {
      await dialog.waitFor({ state: 'hidden', timeout: 12000 });
      return;
    } catch {
      const text = (await dialog.innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200);
      if (attempt === 2) throw new Error(`sign in stayed open for ${who.username}: ${text}`);
      await page.waitForTimeout(4000);
    }
  }
}

async function enterLibrary(page) {
  await page.goto(`${APP}/?signed=1`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await dismissOverlays(page);
  const search = page.getByRole('combobox', { name: /search the web/i });
  if (await search.isVisible().catch(() => false)) {
    await search.fill('games');
    await page.getByRole('button', { name: /geegle search/i }).click();
  }
  await page.locator('[data-startup-animation]').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
  await page.locator('[data-card]').first().waitFor({ state: 'visible', timeout: 20000 });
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

async function openConversation(page, id) {
  const row = page.locator(`[data-conversation="${id}"]`).first();
  await row.waitFor({ state: 'visible', timeout: 12000 });
  const button = row.locator('button').first();
  await (await button.count() ? button : row).click({ force: true });
  await page.locator('[data-chat-thread]').waitFor({ state: 'visible', timeout: 12000 });
  await page.waitForTimeout(700);
}

async function composer(page) {
  return page.locator('textarea[aria-label="Message text"], input[aria-label="Message text"]').first();
}

async function send(page, text) {
  await dismissOverlays(page);
  const box = await composer(page);
  await box.waitFor({ state: 'visible', timeout: 10000 });
  await box.fill(text);
  await page.getByRole('button', { name: /^send message$/i }).click();
}

async function waitForText(page, text, timeout = 12000) {
  const node = page.getByText(text, { exact: false }).first();
  await node.waitFor({ state: 'visible', timeout }).catch(() => {});
  return node.isVisible().catch(() => false);
}

async function messageMenu(page, message) {
  await dismissOverlays(page);
  await message.scrollIntoViewIfNeeded();
  await message.locator('[data-message-menu]').click({ force: true });
  const menu = page.locator('[role="menu"]').last();
  await menu.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
  return menu;
}

async function forward(page, message, targetId) {
  const menu = await messageMenu(page, message);
  await menu.getByRole('menuitem', { name: /^forward$/i }).click({ timeout: 6000 });
  const dialog = page.locator('[role="dialog"][aria-label="Forward message"]');
  await dialog.waitFor({ state: 'visible', timeout: 6000 });
  await dialog.locator(`[data-forward-target="${targetId}"]`).click();
  await dialog.waitFor({ state: 'hidden', timeout: 8000 });
}

async function unsend(page, message) {
  const menu = await messageMenu(page, message);
  await menu.getByRole('menuitem', { name: /^unsend$/i }).click({ timeout: 6000 });
  await page.waitForTimeout(400);
}

const A = await account('fA');
const B = await account('fB');
const C = await account('fC');
const M = await account('fM');
await befriend(A, B);
await befriend(B, C);
const ab = await dmId(A, B);
const bc = await dmId(B, C);

const grant = await api('/rest/v1/geegle_managers', {
  method: 'POST',
  token: SERVICE,
  key: SERVICE,
  body: { user_id: M.id },
});
check('the isolated manager account is explicitly granted', grant.ok, `status=${grant.status}`);

const a = await newPage();
const b = await newPage();
const c = await newPage();
const m = await newPage();

try {
  for (const [who, page] of [[A, a], [B, b], [C, c], [M, m]]) {
    await signIn(page.page, who);
    await enterLibrary(page.page);
  }
  check('four independent accounts sign in through the real dialog', true);

  // -----------------------------------------------------------------------
  // 1. Author unsend removes the forwarded reference
  // -----------------------------------------------------------------------
  const origin = `forward-origin-${stamp}`;
  await openChat(a.page);
  await a.page.locator('[data-conversation-kind="public"]').first().click({ force: true });
  await a.page.locator('[data-chat-thread]').waitFor({ state: 'visible', timeout: 12000 });
  await send(a.page, origin);
  check('the author sends a public original', await waitForText(a.page, origin, 10000));

  await openChat(b.page);
  await b.page.locator('[data-conversation-kind="public"]').first().click({ force: true });
  await b.page.locator('[data-chat-thread]').waitFor({ state: 'visible', timeout: 12000 });
  const bOriginal = b.page.locator('[data-message]', { hasText: origin }).last();
  await bOriginal.waitFor({ state: 'visible', timeout: 12000 });
  await forward(b.page, bOriginal, bc);
  check('B forwards the public original into the B–C direct message', true);

  await openChat(c.page);
  await openConversation(c.page, bc);
  const cForwarded = c.page.locator(`[data-forwarded]:not([data-forwarded="unavailable"])`).last();
  await cForwarded.waitFor({ state: 'visible', timeout: 12000 }).catch(() => {});
  const cSawIdentity = await c.page
    .locator('[data-message]', { hasText: origin })
    .filter({ hasText: `Forwarded from ${A.username}` })
    .count();
  check('C sees the forwarded reference and its author before removal', cSawIdentity > 0, `matches=${cSawIdentity}`);

  const before = (await thread(C.token, bc)).data ?? [];
  const beforeRow = before.find((row) => row.forwarded?.messageId);
  check(
    'the server returns an available reference before removal',
    beforeRow?.forwarded?.available === true,
    `available=${beforeRow?.forwarded?.available}`,
  );

  await openChat(a.page);
  await a.page.locator('[data-conversation-kind="public"]').first().click({ force: true });
  await a.page.locator('[data-chat-thread]').waitFor({ state: 'visible', timeout: 12000 });
  const aOriginal = a.page.locator('[data-message][data-mine="true"]', { hasText: origin }).last();
  await aOriginal.waitFor({ state: 'visible', timeout: 12000 });
  await unsend(a.page, aOriginal);

  let cRefGone = false;
  for (let i = 0; i < 30; i += 1) {
    const unavailable = await c.page.locator('[data-forwarded="unavailable"]').count();
    const links = await c.page.locator('[data-forward-original]').count();
    const identity = await c.page.getByText(`Forwarded from ${A.username}`, { exact: false }).count();
    if (unavailable > 0 && links === 0 && identity === 0) {
      cRefGone = true;
      break;
    }
    await c.page.waitForTimeout(400);
  }
  check('an unsent original loses the forwarded identity and link without a reload', cRefGone);

  const after = (await thread(C.token, bc)).data ?? [];
  const afterRow = after.find((row) => row.forwarded && row.forwarded.available !== true)
    ?? after.find((row) => row.forwarded);
  check(
    'the server no longer returns the removed original’s identity or id',
    Boolean(afterRow) &&
      afterRow.forwarded.available !== true &&
      !afterRow.forwarded.authorName &&
      !afterRow.forwarded.messageId,
    JSON.stringify(afterRow?.forwarded ?? null),
  );
  const copyText = await c.page.getByText(origin, { exact: false }).count();
  check(
    'the independently sent copy keeps its own text (documented forwarding semantics)',
    copyText > 0,
    `copies=${copyText}`,
  );

  // -----------------------------------------------------------------------
  // 2. Manager moderation removes the forwarded reference
  // -----------------------------------------------------------------------
  const moderatedOrigin = `moderated-origin-${stamp}`;
  await openChat(a.page);
  await a.page.locator('[data-conversation-kind="public"]').first().click({ force: true });
  await a.page.locator('[data-chat-thread]').waitFor({ state: 'visible', timeout: 12000 });
  await send(a.page, moderatedOrigin);
  await waitForText(a.page, moderatedOrigin, 10000);

  await openChat(b.page);
  await b.page.locator('[data-conversation-kind="public"]').first().click({ force: true });
  await b.page.locator('[data-chat-thread]').waitFor({ state: 'visible', timeout: 12000 });
  const bModerated = b.page.locator('[data-message]', { hasText: moderatedOrigin }).last();
  await bModerated.waitFor({ state: 'visible', timeout: 12000 });
  await forward(b.page, bModerated, bc);

  await openChat(c.page);
  await openConversation(c.page, bc);
  await c.page.locator('[data-forwarded]:not([data-forwarded="unavailable"])').last()
    .waitFor({ state: 'visible', timeout: 12000 }).catch(() => {});
  check('C sees the second forwarded reference', (await c.page.getByText(moderatedOrigin, { exact: false }).count()) > 0);

  await openChat(m.page);
  await m.page.locator('[data-conversation-kind="public"]').first().click({ force: true });
  await m.page.locator('[data-chat-thread]').waitFor({ state: 'visible', timeout: 12000 });
  const target = m.page.locator('[data-message][data-mine="false"]', { hasText: moderatedOrigin }).last();
  await target.waitFor({ state: 'visible', timeout: 12000 });
  const modMenu = await messageMenu(m.page, target);
  await modMenu.locator('[data-message-moderate]').click({ timeout: 6000 });
  await m.page.locator('#moderation-reason').fill('forward privacy probe');
  await m.page.locator('[data-confirm-moderation]').click();
  await m.page.waitForTimeout(1500);

  let moderatedRefGone = false;
  for (let i = 0; i < 30; i += 1) {
    const unavailable = await c.page.locator('[data-forwarded="unavailable"]').count();
    const identity = await c.page.getByText(`Forwarded from ${A.username}`, { exact: false }).count();
    if (unavailable > 1 && identity === 0) {
      moderatedRefGone = true;
      break;
    }
    await c.page.waitForTimeout(400);
  }
  check('a manager removal also clears the forwarded reference without a reload', moderatedRefGone);

  // -----------------------------------------------------------------------
  // 3. Stale conversation selection: removed from a group, no reload
  // -----------------------------------------------------------------------
  const groupTitle = `privacy-group-${stamp}`;
  await openChat(a.page);
  await a.page.getByRole('button', { name: /new group/i }).click();
  await a.page.locator('#chat-group-title').fill(groupTitle);
  await a.page.getByRole('button', { name: /^create group$/i }).click();
  await a.page.waitForTimeout(1600);
  const group = (await overview(A.token)).find((row) => row.title === groupTitle);
  if (!group?.id) throw new Error('the group was not created');
  const groupId = group.id;

  await a.page.locator('[data-group-members]').click();
  await a.page.getByRole('button', { name: /invite a friend/i }).click();
  await a.page.locator(`[data-invite="${B.id}"]`).click({ timeout: 8000 }).catch(() => {});
  await a.page.waitForTimeout(1200);

  await openChat(b.page);
  await openConversation(b.page, ab);
  await b.page.locator('[data-invite-accept]').first().click({ timeout: 10000 }).catch(() => {});
  await b.page.waitForTimeout(2000);
  const bGroupRow = b.page.locator(`[data-conversation="${groupId}"]`);
  await bGroupRow.waitFor({ state: 'visible', timeout: 12000 }).catch(() => {});
  check('the invited member joins the group', (await bGroupRow.count()) > 0);

  await openConversation(b.page, groupId);
  const groupLine = `group-line-${stamp}`;
  await send(b.page, groupLine);
  check('the member loads and writes in the group before removal', await waitForText(b.page, groupLine, 10000));

  const loadsBefore = b.loads();
  // A pending thread read must not restore the group after its membership is gone.
  await b.page.route('**/rest/v1/rpc/geegle_chat_messages', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  const badBefore = b.badResponses.length;

  await openChat(a.page);
  await openConversation(a.page, groupId);
  await a.page.locator('[data-group-members]').click();
  await a.page.locator(`[data-member="${B.id}"] [data-member-remove]`).click();
  await a.page.locator(`[data-member-remove-confirm="${B.id}"]`).click();
  await a.page.waitForTimeout(1200);
  const bStillListed = await a.page.locator(`[data-member="${B.id}"]`).count();
  check('the owner removal is confirmed and B leaves the member list', bStillListed === 0, `rows=${bStillListed}`);

  let bCleared = false;
  for (let i = 0; i < 40; i += 1) {
    const row = await b.page.locator(`[data-conversation="${groupId}"]`).count();
    const title = await b.page.locator('[data-chat-title]').filter({ hasText: groupTitle }).count();
    const publicRow = await b.page.locator('[data-conversation-kind="public"]').count();
    if (row === 0 && title === 0 && publicRow > 0) {
      bCleared = true;
      break;
    }
    await b.page.waitForTimeout(400);
  }
  check('the removed member’s open group clears itself without a reload', bCleared);
  check('no navigation or remount was used to clear the selection', b.loads() === loadsBefore, `loads=${b.loads() - loadsBefore}`);
  const duringClear = b.badResponses
    .slice(badBefore)
    .filter((entry) => entry.text.includes('geegle_chat_messages'));
  const clearedAt = Date.now();
  await b.page.waitForTimeout(6000);
  const afterClear = b.badResponses
    .slice(badBefore)
    .filter((entry) => entry.text.includes('geegle_chat_messages') && entry.at > clearedAt);
  check(
    'the stale selection stops instead of looping unauthorized requests',
    afterClear.length === 0,
    `burst=${duringClear.length} continued=${afterClear.length}`,
  );

  const bGroupRead = await thread(B.token, groupId);
  check('the server refuses the removed member’s thread read', bGroupRead.status >= 400, `status=${bGroupRead.status}`);
  const bOverview = await overview(B.token);
  check('the group is gone from the removed member’s authorized list',
    !bOverview.some((row) => row.id === groupId));
  const aOverview = await overview(A.token);
  check('the owner still sees the group and can use it', aOverview.some((row) => row.id === groupId));

  // -----------------------------------------------------------------------
  // 4. Errors and assertions
  // -----------------------------------------------------------------------
  const unexpected = [...a.errors, ...b.errors, ...c.errors, ...m.errors]
    .filter((entry) => !/Failed to load resource|Unauthorized|geegle_chat_messages/.test(entry));
  check('no unexpected page error during the privacy run', unexpected.length === 0, unexpected.slice(0, 3).join(' | '));

  console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'}  ${results.length - failures}/${results.length} checks passed`);
  process.exit(failures === 0 ? 0 : 1);
} catch (error) {
  console.error(`\nUNCAUGHT  ${String(error?.stack ?? error)}`);
  console.log(`\nFAIL  ${results.filter((entry) => entry.ok).length}/${results.length + 1} checks passed before the error`);
  process.exit(1);
} finally {
  await browser.close();
}
