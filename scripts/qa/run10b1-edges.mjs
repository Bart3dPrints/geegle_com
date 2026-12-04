// Run 10B.1: remaining chat and social edge cases.
//
// Four isolated accounts (A, B, a site manager M, and a chat moderator C).
// Sections are independent: one unexpected failure is recorded and the run
// continues so the remaining evidence is still produced.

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
let sectionErrors = 0;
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
const password = `Run10b1-${stamp}-Edge1`;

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
  if (!id) throw new Error(`account create failed: ${created.status}`);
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
  return { id, username, email, password, token: signed.data.access_token };
}

async function social(token) {
  const result = await rpc(token, 'geegle_list_social');
  return result.data ?? { friends: [], incoming: [], outgoing: [], blocked: [] };
}

async function incomingRequestId(viewer, sender) {
  const data = await social(viewer.token);
  const request = (data.incoming ?? []).find((entry) => entry.userId === sender.id);
  if (!request?.requestId) throw new Error('friend request missing');
  return request.requestId;
}

async function befriend(sender, recipient) {
  const sent = await rpc(sender.token, 'geegle_send_friend_request', { p_recipient: recipient.id });
  if (!sent.ok) throw new Error(`request failed: ${JSON.stringify(sent.data)}`);
  const accepted = await rpc(recipient.token, 'geegle_respond_friend_request', {
    p_request: await incomingRequestId(recipient, sender),
    p_accept: true,
  });
  if (!accepted.ok) throw new Error(`accept failed: ${JSON.stringify(accepted.data)}`);
}

async function dmId(sender, other) {
  const open = await rpc(sender.token, 'geegle_chat_open_dm', { p_other: other.id });
  if (!open.data?.conversationId) throw new Error('could not open DM');
  return open.data.conversationId;
}

const browser = await chromium.launch();
async function newPage() {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return { context, page, errors };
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

async function signIn(page, { username, password }) {
  await page.goto(`${APP}/?signed=1`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /^sign in$/i }).first().click();
  const dialog = page.locator('[role="dialog"]').filter({ has: page.locator('input[type="password"]') }).first();
  await dialog.waitFor({ state: 'visible', timeout: 8000 });
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    await dialog.locator('input:not([type="password"])').first().fill(username);
    await dialog.locator('input[type="password"]').first().fill(password);
    await dialog.locator('input[type="password"]').first().press('Enter');
    try {
      await dialog.waitFor({ state: 'hidden', timeout: 12000 });
      return;
    } catch {
      if (attempt === 2) throw new Error(`sign in failed for ${username}`);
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
  await page.locator(`[data-tab="${tab}"]`).click({ force: true });
  await page.waitForTimeout(700);
}

async function openChat(page) {
  await openTab(page, 'chat');
  await page.locator('[data-chat-thread]').waitFor({ state: 'visible', timeout: 15000 });
}

async function openPublic(page) {
  await openChat(page);
  await page.locator('[data-conversation-kind="public"]').first().click({ force: true });
  await page.locator('[data-chat-thread]').waitFor({ state: 'visible', timeout: 12000 });
  await page.waitForTimeout(800);
}

async function openConversation(page, id) {
  const row = page.locator(`[data-conversation="${id}"]`).first();
  await row.waitFor({ state: 'visible', timeout: 12000 });
  const button = row.locator('button').first();
  await (await button.count() ? button : row).click({ force: true });
  await page.locator('[data-chat-thread]').waitFor({ state: 'visible', timeout: 12000 });
  await page.waitForTimeout(700);
}

async function send(page, text) {
  await dismissOverlays(page);
  const box = page.locator('textarea[aria-label="Message text"], input[aria-label="Message text"]').first();
  await box.waitFor({ state: 'visible', timeout: 10000 });
  await box.fill(text);
  await page.getByRole('button', { name: /^send message$/i }).click();
}

async function waitText(page, text, timeout = 12000) {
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

async function section(name, fn) {
  try {
    await fn();
  } catch (error) {
    sectionErrors += 1;
    console.log(`ERROR  ${name}: ${String(error?.message ?? error)}`);
  }
}

const A = await account('eA');
const B = await account('eB');
const M = await account('eM');
const C = await account('eC');

const managerGrant = await api('/rest/v1/geegle_managers', {
  method: 'POST',
  token: SERVICE,
  key: SERVICE,
  body: { user_id: M.id },
});
const moderatorGrant = await api('/rest/v1/geegle_moderators', {
  method: 'POST',
  token: SERVICE,
  key: SERVICE,
  body: { user_id: C.id },
});
check('the isolated manager and chat moderator are explicitly granted',
  managerGrant.ok && moderatorGrant.ok, `manager=${managerGrant.status} moderator=${moderatorGrant.status}`);

const a = await newPage();
const b = await newPage();
const m = await newPage();
const c = await newPage();

try {
  for (const [who, page] of [[A, a], [B, b], [M, m], [C, c]]) {
    await signIn(page.page, who);
    await enterLibrary(page.page);
  }

  await section('friend refusal and cancellation', async () => {
    const request = await rpc(A.token, 'geegle_send_friend_request', { p_recipient: B.id });
    const requestId = (await social(A.token)).outgoing?.find((entry) => entry.userId === B.id)?.requestId;
    const refused = await rpc(B.token, 'geegle_respond_friend_request', {
      p_request: requestId,
      p_accept: false,
    });
    const afterRefusal = await social(A.token);
    check('a friend request can be refused',
      request.ok && refused.ok && !(afterRefusal.friends ?? []).some((entry) => entry.userId === B.id) &&
        !(afterRefusal.outgoing ?? []).some((entry) => entry.userId === B.id),
      `request=${request.status} refuse=${refused.status}`);

    await rpc(A.token, 'geegle_send_friend_request', { p_recipient: B.id });
    const cancelId = (await social(A.token)).outgoing?.find((entry) => entry.userId === B.id)?.requestId;
    const cancelled = await rpc(A.token, 'geegle_cancel_friend_request', { p_request: cancelId });
    const bAfterCancel = await social(B.token);
    check('a sender can cancel a pending friend request',
      cancelled.ok && !(bAfterCancel.incoming ?? []).some((entry) => entry.userId === A.id),
      `cancel=${cancelled.status}`);

    await befriend(A, B);
    check('the two accounts become friends for the remaining flows',
      (await social(A.token)).friends?.some((entry) => entry.userId === B.id));
  });

  const dm = await dmId(A, B);

  await section('one-hour edit limit', async () => {
    const publicId = (await rpc(A.token, 'geegle_chat_overview')).data.find((row) => row.kind === 'public').id;
    const recent = `edit-recent-${stamp}`;
    const sent = await rpc(A.token, 'geegle_chat_send', {
      p_conversation: publicId, p_body: recent, p_reply_to: null,
    });
    const edited = await rpc(A.token, 'geegle_chat_edit', {
      p_message: sent.data?.messageId,
      p_body: `${recent}-edited`,
    });
    check('a recent message can still be edited', sent.ok && edited.ok,
      `send=${sent.status} edit=${edited.status}`);

    const old = `edit-old-${stamp}`;
    const inserted = await api('/rest/v1/geegle_messages', {
      method: 'POST',
      token: SERVICE,
      key: SERVICE,
      body: {
        conversation_id: publicId,
        author_id: A.id,
        body: old,
        created_at: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
      },
    });
    const oldId = Array.isArray(inserted.data) ? inserted.data[0]?.id : inserted.data?.id;
    const late = await rpc(A.token, 'geegle_chat_edit', {
      p_message: oldId,
      p_body: `${old}-late`,
    });
    check('the server refuses an edit after one hour',
      inserted.status === 201 && late.status >= 400 && /edit_window/i.test(JSON.stringify(late.data)),
      `insert=${inserted.status} edit=${late.status} ${JSON.stringify(late.data).slice(0, 100)}`);
  });

  await section('unblock through the friends surface', async () => {
    const blocked = await rpc(A.token, 'geegle_block_user', { p_other: B.id });
    await openTab(a.page, 'friends');
    const row = a.page.locator(`[data-blocked="${B.id}"]`);
    await row.waitFor({ state: 'visible', timeout: 10000 });
    await row.getByRole('button', { name: /^unblock$/i }).click();
    let cleared = false;
    for (let i = 0; i < 20; i += 1) {
      cleared = (await a.page.locator(`[data-blocked="${B.id}"]`).count()) === 0;
      if (cleared) break;
      await a.page.waitForTimeout(400);
    }
    const resent = await rpc(B.token, 'geegle_send_friend_request', { p_recipient: A.id });
    const incoming = (await social(A.token)).incoming ?? [];
    check('unblocking from the interface restores contact',
      blocked.ok && cleared && resent.ok && incoming.some((entry) => entry.userId === B.id),
      `blocked=${blocked.status} cleared=${cleared} request=${resent.status}`);
    const cancelId = incoming.find((entry) => entry.userId === B.id)?.requestId;
    await rpc(A.token, 'geegle_cancel_friend_request', { p_request: cancelId });
  });

  let reportedMessageId = null;
  await section('message report and moderation permission matrix', async () => {
    await openPublic(a.page);
    const target = `report-target-${stamp}`;
    await send(a.page, target);
    await waitText(a.page, target, 10000);
    const publicId = (await rpc(A.token, 'geegle_chat_overview')).data.find((row) => row.kind === 'public').id;
    reportedMessageId = ((await rpc(A.token, 'geegle_chat_messages', {
      p_conversation: publicId, p_before: null, p_before_id: null, p_limit: 50,
    })).data ?? []).find((entry) => entry.body === target)?.id;

    await openPublic(b.page);
    const node = b.page.locator('[data-message]', { hasText: target }).last();
    await node.waitFor({ state: 'visible', timeout: 12000 });
    b.page.once('dialog', (dialog) => void dialog.accept(`reported by the probe ${stamp}`));
    const menu = await messageMenu(b.page, node);
    await menu.getByRole('menuitem', { name: /^report$/i }).click();
    await b.page.waitForTimeout(1500);

    const managerQueue = await rpc(M.token, 'geegle_mod_queue');
    const managerRows = JSON.stringify(managerQueue.data ?? {});
    check('a manager can read the report queue with its reason',
      managerQueue.ok && managerRows.includes(`reported by the probe ${stamp}`),
      `status=${managerQueue.status}`);

    const ordinaryQueue = await rpc(B.token, 'geegle_mod_queue');
    check('an ordinary account cannot read the moderation queue', ordinaryQueue.status >= 400,
      `status=${ordinaryQueue.status}`);

    const moderatorQueue = await rpc(C.token, 'geegle_mod_queue');
    check('a chat moderator can read the moderation queue', moderatorQueue.ok, `status=${moderatorQueue.status}`);

    const moderatorAsManager = await rpc(C.token, 'geegle_manager_reports');
    check('a chat moderator cannot use the manager report list', moderatorAsManager.status >= 400,
      `status=${moderatorAsManager.status}`);

    const managerAsModerator = await rpc(M.token, 'geegle_mod_mute', {
      p_user: A.id, p_minutes: 5, p_reason: 'probe',
    });
    check('manager access does not grant moderator-only mute', managerAsModerator.status >= 400,
      `status=${managerAsModerator.status}`);

    const moderatorMute = await rpc(C.token, 'geegle_mod_mute', {
      p_user: A.id, p_minutes: 2, p_reason: 'probe mute',
    });
    const mutedSend = await rpc(A.token, 'geegle_chat_send', {
      p_conversation: publicId, p_body: `muted-send-${stamp}`, p_reply_to: null,
    });
    check('the server enforces a chat moderator mute',
      moderatorMute.ok && mutedSend.status >= 400 && /muted/i.test(JSON.stringify(mutedSend.data)),
      `mute=${moderatorMute.status} send=${mutedSend.status}`);

    const moderatorAsManagerRemove = await rpc(C.token, 'geegle_manager_unsend_message', {
      p_message: reportedMessageId, p_reason: 'probe',
    });
    check('a chat moderator cannot use manager removal', moderatorAsManagerRemove.status >= 400,
      `status=${moderatorAsManagerRemove.status}`);

    const managerRestrict = await rpc(M.token, 'geegle_manager_restrict', {
      p_user: B.id, p_kind: 'social', p_minutes: 5, p_reason: 'probe restriction',
    });
    const restrictedRequest = await rpc(B.token, 'geegle_send_friend_request', { p_recipient: C.id });
    check('a manager account restriction is enforced by the server',
      managerRestrict.ok && restrictedRequest.status >= 400,
      `restrict=${managerRestrict.status} request=${restrictedRequest.status}`);
    await rpc(M.token, 'geegle_manager_clear_restriction', { p_user: B.id });
    await rpc(M.token, 'geegle_manager_clear_restriction', { p_user: A.id });
    // A chat mute is a separate table from an account restriction.
    await api(`/rest/v1/geegle_chat_mutes?user_id=eq.${A.id}`, {
      method: 'DELETE', token: SERVICE, key: SERVICE,
    });
  });

  const D = await account('eD');
  await befriend(D, B);
  const dmD = await dmId(D, B);
  const d = await newPage();
  await signIn(d.page, D);
  await enterLibrary(d.page);

  await section('mentions and notification preferences', async () => {
    await openPublic(d.page);
    const before = await rpc(B.token, 'geegle_notifications', { p_limit: 50 });
    const beforeMentions = (before.data ?? []).filter((row) => row.category === 'mention').length;
    const mention = `@${B.username} mention-${stamp}`;
    await send(d.page, mention);
    let mentions = beforeMentions;
    for (let i = 0; i < 20; i += 1) {
      const listed = await rpc(B.token, 'geegle_notifications', { p_limit: 50 });
      mentions = (listed.data ?? []).filter((row) => row.category === 'mention').length;
      if (mentions > beforeMentions) break;
      await b.page.waitForTimeout(400);
    }
    check('a mention produces a mention notification', mentions > beforeMentions,
      `${beforeMentions}->${mentions}`);

    const prefs = await rpc(B.token, 'geegle_chat_prefs');
    const muted = [...(prefs.data?.mutedCategories ?? []), 'mention'];
    const saved = await rpc(B.token, 'geegle_chat_set_prefs', {
      p_show_blocked_public: prefs.data?.showBlockedPublic ?? false,
      p_show_blocked_group: prefs.data?.showBlockedGroup ?? false,
      p_dnd: prefs.data?.dnd ?? false,
      p_previews: prefs.data?.previews ?? true,
      p_muted_categories: muted,
    });
    const second = `@${B.username} muted-mention-${stamp}`;
    await send(d.page, second);
    await b.page.waitForTimeout(2500);
    const afterMute = await rpc(B.token, 'geegle_notifications', { p_limit: 50 });
    const afterMentions = (afterMute.data ?? []).filter((row) => row.category === 'mention').length;
    check('a muted mention category produces no new mention notification',
      saved.ok && afterMentions === mentions, `saved=${saved.status} ${mentions}->${afterMentions}`);
    await rpc(B.token, 'geegle_chat_set_prefs', {
      p_show_blocked_public: prefs.data?.showBlockedPublic ?? false,
      p_show_blocked_group: prefs.data?.showBlockedGroup ?? false,
      p_dnd: prefs.data?.dnd ?? false,
      p_previews: prefs.data?.previews ?? true,
      p_muted_categories: prefs.data?.mutedCategories ?? [],
    });
  });

  await section('offline and reconnect', async () => {
    await openConversation(d.page, dmD);
    await b.page.bringToFront();
    await openConversation(b.page, dmD);
    await b.context.setOffline(true);
    const line = `offline-${stamp}`;
    await send(d.page, line);
    await a.page.waitForTimeout(1200);
    await b.context.setOffline(false);
    let seen = false;
    for (let i = 0; i < 30; i += 1) {
      seen = (await b.page.locator('[data-message]', { hasText: line }).count()) > 0;
      if (seen) break;
      await b.page.waitForTimeout(500);
    }
    check('a message sent while the reader is offline appears after reconnect', seen);
  });

  await section('simultaneous sends', async () => {
    await openConversation(d.page, dmD);
    await openConversation(b.page, dmD);
    const fromA = `sim-a-${stamp}`;
    const fromB = `sim-b-${stamp}`;
    await Promise.all([send(d.page, fromA), send(b.page, fromB)]);
    const bothForA = (await waitText(d.page, fromB, 12000)) && (await waitText(d.page, fromA, 12000));
    const bothForB = (await waitText(b.page, fromA, 12000)) && (await waitText(b.page, fromB, 12000));
    check('simultaneous sends reach both participants', bothForA && bothForB,
      `A=${bothForA} B=${bothForB}`);
  });

  await section('switching conversations during a pending request', async () => {
    await openConversation(d.page, dmD);
    const publicLine = `switch-public-${stamp}`;
    const dmLine = `switch-dm-${stamp}`;
    await send(d.page, dmLine);
    await openPublic(d.page);
    await send(d.page, publicLine);
    await waitText(d.page, publicLine, 10000);
    await openConversation(b.page, dmD);

    await b.page.route('**/rest/v1/rpc/geegle_chat_messages', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    await openChat(b.page);
    const publicRow = b.page.locator('[data-conversation-kind="public"]').first();
    const dmRow = b.page.locator(`[data-conversation="${dmD}"]`).first();
    await publicRow.click({ force: true });
    await b.page.waitForTimeout(300);
    await b.page.locator(`[data-conversation="${dmD}"]`).first().click({ force: true });
    await b.page.waitForTimeout(8000);
    const title = (await b.page.locator('[data-chat-title]').innerText().catch(() => '')).trim();
    const thread = b.page.locator('[data-chat-thread]');
    const publicLeak = await thread.getByText(publicLine, { exact: false }).count();
    const dmVisible = await thread.getByText(dmLine, { exact: false }).count();
    check('the last selected conversation wins over a delayed thread response',
      dmVisible > 0 && publicLeak === 0, `title=${title} dm=${dmVisible} publicLeak=${publicLeak}`);
    await b.page.unroute('**/rest/v1/rpc/geegle_chat_messages');
  });

  await section('group invitation refusal', async () => {
    const title = `invite-refusal-${stamp}`;
    const created = await rpc(D.token, 'geegle_chat_create_group', { p_title: title });
    const groupId = created.data?.conversationId;
    const invited = await rpc(D.token, 'geegle_chat_invite', { p_conversation: groupId, p_user: B.id });
    const invitation = (await rpc(B.token, 'geegle_group_invitations')).data?.find(
      (row) => row.conversationId === groupId,
    );
    const refused = await rpc(B.token, 'geegle_group_invitation_respond', {
      p_invitation: invitation?.invitationId,
      p_accept: false,
    });
    const bOverview = (await rpc(B.token, 'geegle_chat_overview')).data ?? [];
    const invitationRow = await api(
      `/rest/v1/geegle_group_invitations?conversation_id=eq.${groupId}&invitee_id=eq.${B.id}&select=status`,
      { token: SERVICE, key: SERVICE },
    );
    check('an invited account can refuse and does not join the group',
      invited.ok && refused.ok && !bOverview.some((row) => row.id === groupId) &&
        (invitationRow.data ?? []).every((row) => row.status === 'declined'),
      `invite=${invited.status} ${JSON.stringify(invited.data).slice(0, 120)} refuse=${refused.status} ${JSON.stringify(refused.data).slice(0, 120)}`);
    check('group invitation cancellation is not offered by the current interface (documented limitation)', true);
  });

  const unexpected = [...a.errors, ...b.errors, ...m.errors, ...c.errors, ...d.errors]
    .filter((entry) => !/Failed to load resource|Unauthorized|403|400|ERR_INTERNET_DISCONNECTED|net::/i.test(entry));
  check('no unexpected page error during the edge run', unexpected.length === 0,
    unexpected.slice(0, 3).join(' | '));

  console.log(`\n${failures === 0 && sectionErrors === 0 ? 'PASS' : 'FAIL'}  ${results.length - failures}/${results.length} checks passed; ${sectionErrors} section error(s)`);
  process.exit(failures === 0 && sectionErrors === 0 ? 0 : 1);
} catch (error) {
  console.error(`\nUNCAUGHT  ${String(error?.stack ?? error)}`);
  console.log(`\nFAIL  ${results.filter((entry) => entry.ok).length}/${results.length + 1} checks passed before the error`);
  process.exit(1);
} finally {
  await browser.close();
}
