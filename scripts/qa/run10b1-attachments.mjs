// Run 10B.1: private attachment upload workflow and authorization.
//
// The isolated stack, four independent browser contexts. Pictures are real
// PNGs generated in the browser, uploaded through the actual attach control,
// and rendered in the recipient's open conversation. An uninvolved account
// must not be able to mint a signed URL for the object, and public chat must
// stay text-only. Object deletion itself belongs to worker A's release worker;
// this probe checks that the message stops referencing the object.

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

async function api(path, { method = 'GET', token = ANON, key = ANON, body, headers = {} } = {}) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...headers,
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
const password = `Run10b1-${stamp}-Attach1`;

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
  if (!signed.data?.access_token) throw new Error(`sign in failed: ${signed.status}`);
  return { id, username, email, password, token: signed.data.access_token };
}

async function incomingRequestId(viewer, sender) {
  const social = await rpc(viewer.token, 'geegle_list_social');
  const request = (social.data?.incoming ?? []).find((entry) => entry.userId === sender.id);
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

async function thread(token, conversationId) {
  return rpc(token, 'geegle_chat_messages', {
    p_conversation: conversationId,
    p_before: null,
    p_before_id: null,
    p_limit: 50,
  });
}

async function groupFor(token, title) {
  const overview = await rpc(token, 'geegle_chat_overview');
  return (Array.isArray(overview.data) ? overview.data : []).find((row) => row.title === title);
}

async function groupInvitations(token) {
  const listed = await rpc(token, 'geegle_group_invitations');
  return Array.isArray(listed.data) ? listed.data : [];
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
      if (attempt === 2) throw new Error(`sign in failed for ${who.username}`);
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

async function messageMenu(page, message) {
  await dismissOverlays(page);
  await message.scrollIntoViewIfNeeded();
  await message.locator('[data-message-menu]').click({ force: true });
  const menu = page.locator('[role="menu"]').last();
  await menu.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
  return menu;
}

async function png(page, color) {
  const dataUrl = await page.evaluate((fill) => {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 240;
    const context = canvas.getContext('2d');
    const gradient = context.createLinearGradient(0, 0, 320, 240);
    gradient.addColorStop(0, fill);
    gradient.addColorStop(1, '#101828');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 320, 240);
    context.fillStyle = '#ffffff';
    context.font = '28px sans-serif';
    context.fillText('run10b1', 24, 120);
    return canvas.toDataURL('image/png');
  }, color);
  return Buffer.from(dataUrl.split(',')[1], 'base64');
}

async function attachAndSend(page, buffer, caption) {
  await page.locator('[data-attachment-input]').setInputFiles({
    name: `probe-${Date.now()}.png`,
    mimeType: 'image/png',
    buffer,
  });
  await page.locator('[data-attachment-preview]').waitFor({ state: 'visible', timeout: 10000 });
  const box = await composer(page);
  await box.fill(caption);
  await page.getByRole('button', { name: /^send message$/i }).click();
}

const A = await account('aA');
const B = await account('aB');
const C = await account('aC');
const M = await account('aM');
await befriend(A, B);
const dm = await dmId(A, B);
const managerGrant = await api('/rest/v1/geegle_managers', {
  method: 'POST',
  token: SERVICE,
  key: SERVICE,
  body: { user_id: M.id },
});
check('the isolated manager account is explicitly granted', managerGrant.ok, `status=${managerGrant.status}`);

const a = await newPage();
const b = await newPage();
const c = await newPage();
const m = await newPage();

try {
  for (const [who, page] of [[A, a], [B, b], [C, c], [M, m]]) {
    await signIn(page.page, who);
    await enterLibrary(page.page);
  }
  await openChat(a.page);
  await openChat(b.page);
  await openChat(c.page);

  // Public chat remains text-only.
  await openChat(a.page);
  await a.page.locator('[data-conversation-kind="public"]').first().click({ force: true });
  await a.page.locator('[data-chat-thread]').waitFor({ state: 'visible', timeout: 12000 });
  check('public chat offers no picture attachment control',
    (await a.page.locator('[data-attach-button]').count()) === 0);

  // -----------------------------------------------------------------------
  // 1. Direct-message upload, rendering and unauthorized retrieval
  // -----------------------------------------------------------------------
  await openConversation(a.page, dm);
  await openConversation(b.page, dm);
  const caption = `private-picture-${stamp}`;
  const file = await png(a.page, '#2563eb');
  await attachAndSend(a.page, file, caption);

  let bImage = null;
  for (let i = 0; i < 30; i += 1) {
    const node = b.page.locator('[data-image-message]').filter({ hasText: caption }).last();
    if (await node.count()) {
      bImage = node;
      break;
    }
    await b.page.waitForTimeout(400);
  }
  check('the recipient receives the private picture message without a reload', Boolean(bImage));

  let rendered = false;
  if (bImage) {
    const img = bImage.locator('img[data-image]').first();
    await img.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
    for (let i = 0; i < 20; i += 1) {
      rendered = await img.evaluate((element) => element.complete && element.naturalWidth > 0).catch(() => false);
      if (rendered) break;
      await b.page.waitForTimeout(300);
    }
  }
  check('the authorized recipient renders the private picture pixels', rendered);

  const rows = (await thread(B.token, dm)).data ?? [];
  const imageRow = rows.find((row) => row.kind === 'image');
  const path = imageRow?.attachment?.path;
  check('the server returns the attachment reference only to a participant', Boolean(path), `path=${path ?? 'none'}`);

  const signed = await api(`/storage/v1/object/sign/geegle-chat-attachments/${encodeURIComponent(path)}`, {
    method: 'POST',
    token: B.token,
    body: { expiresIn: 60 },
  });
  const signedUrl = signed.data?.signedURL
    ? `${API}/storage/v1${signed.data.signedURL.startsWith('/') ? '' : '/'}${signed.data.signedURL}`
    : null;
  check('a participant can mint a short-lived signed URL', signed.ok && Boolean(signedUrl), `status=${signed.status}`);

  const foreignSign = await api(`/storage/v1/object/sign/geegle-chat-attachments/${encodeURIComponent(path)}`, {
    method: 'POST',
    token: C.token,
    body: { expiresIn: 60 },
  });
  check('an uninvolved account cannot mint a signed URL for the object',
    !foreignSign.ok, `status=${foreignSign.status}`);

  const foreignRead = await thread(C.token, dm);
  check('an uninvolved account cannot read the conversation row', foreignRead.status >= 400,
    `status=${foreignRead.status}`);

  // -----------------------------------------------------------------------
  // 2. Cancel and validation
  // -----------------------------------------------------------------------
  await openConversation(a.page, dm);
  const beforeCancel = (await thread(A.token, dm)).data?.length ?? 0;
  await a.page.locator('[data-attachment-input]').setInputFiles({
    name: 'cancel.png',
    mimeType: 'image/png',
    buffer: file,
  });
  await a.page.locator('[data-attachment-preview]').waitFor({ state: 'visible', timeout: 10000 });
  await a.page.locator('[data-attachment-cancel]').click();
  await a.page.waitForTimeout(500);
  const afterCancel = (await thread(A.token, dm)).data?.length ?? 0;
  check('cancelling a selected picture sends nothing',
    (await a.page.locator('[data-attachment-preview]').count()) === 0 && afterCancel === beforeCancel,
    `rows=${beforeCancel}->${afterCancel}`);

  await a.page.locator('[data-attachment-input]').setInputFiles({
    name: 'too-large.png',
    mimeType: 'image/png',
    buffer: Buffer.alloc(21 * 1024 * 1024, 7),
  });
  let oversizeMessage = false;
  for (let i = 0; i < 20; i += 1) {
    if (/too large|20 MB/i.test(await a.page.locator('[data-chat-error]').innerText().catch(() => ''))) {
      oversizeMessage = true;
      break;
    }
    await a.page.waitForTimeout(300);
  }
  const afterOversize = (await thread(A.token, dm)).data?.length ?? 0;
  check('an oversized source is refused before upload and sends nothing',
    oversizeMessage && (await a.page.locator('[data-attachment-preview]').count()) === 0 && afterOversize === beforeCancel,
    `message=${oversizeMessage}`);

  // -----------------------------------------------------------------------
  // 3. Author unsend
  // -----------------------------------------------------------------------
  await openConversation(a.page, dm);
  const aImage = a.page
    .locator('[data-message]', { hasText: caption })
    .filter({ has: a.page.locator('[data-image-message]') })
    .last();
  await aImage.waitFor({ state: 'visible', timeout: 10000 });
  const imageMenu = await messageMenu(a.page, aImage);
  await imageMenu.getByRole('menuitem', { name: /^unsend$/i }).click();
  await a.page.waitForTimeout(800);

  let bGone = false;
  for (let i = 0; i < 30; i += 1) {
    const still = await b.page.locator('[data-image-message]').filter({ hasText: caption }).count();
    if (still === 0) {
      bGone = true;
      break;
    }
    await b.page.waitForTimeout(400);
  }
  check('the author’s unsend removes the picture from the recipient without a reload', bGone);

  const afterUnsend = (await thread(B.token, dm)).data ?? [];
  const cleared = afterUnsend.find((row) => row.id === imageRow?.id);
  check('the server stops returning the attachment reference after unsend',
    !cleared || !cleared.attachment || !cleared.attachment.path,
    JSON.stringify(cleared?.attachment ?? null));

  // A site manager may remove a private picture without gaining read access:
  // destruction is a moderation capability, not a disclosure. The response
  // returns the object path so the release worker can delete the bytes.
  const managedCaption = `managed-picture-${stamp}`;
  await openConversation(a.page, dm);
  await attachAndSend(a.page, await png(a.page, '#dc2626'), managedCaption);
  let bManaged = 0;
  for (let i = 0; i < 30; i += 1) {
    bManaged = await b.page.locator('[data-image-message]').filter({ hasText: managedCaption }).count();
    if (bManaged > 0) break;
    await b.page.waitForTimeout(400);
  }
  check('the second private picture reaches the recipient before manager removal', bManaged > 0);

  const managedRows = (await thread(B.token, dm)).data ?? [];
  const managedRow = managedRows.find((row) => row.kind === 'image' && row.id !== imageRow?.id);
  const managerAttempt = await rpc(M.token, 'geegle_manager_unsend_message', {
    p_message: managedRow?.id,
    p_reason: 'private picture probe',
  });
  check('a manager can remove a private picture and the object is queued for release',
    managerAttempt.status === 200 && Boolean(managerAttempt.data?.attachmentPath),
    `status=${managerAttempt.status} path=${managerAttempt.data?.attachmentPath ? 'queued' : 'none'}`);
  const managerRead = await thread(M.token, dm);
  check('the manager does not gain read access to the private conversation',
    managerRead.status >= 400, `status=${managerRead.status}`);

  let managedGoneForB = false;
  let managedGoneForA = false;
  for (let i = 0; i < 30; i += 1) {
    managedGoneForB = (await b.page.locator('[data-image-message]').filter({ hasText: managedCaption }).count()) === 0;
    managedGoneForA = (await a.page.locator('[data-image-message]').filter({ hasText: managedCaption }).count()) === 0;
    if (managedGoneForB && managedGoneForA) break;
    await b.page.waitForTimeout(400);
  }
  check('manager removal destroys the private picture for both participants without a reload',
    managedGoneForB && managedGoneForA, `B=${managedGoneForB} A=${managedGoneForA}`);

  // -----------------------------------------------------------------------
  // 4. Group upload
  // -----------------------------------------------------------------------
  const groupTitle = `attach-group-${stamp}`;
  const created = await rpc(A.token, 'geegle_chat_create_group', { p_title: groupTitle });
  const groupId = created.data?.conversationId;
  if (!groupId) throw new Error(`group create failed: ${JSON.stringify(created.data)}`);
  const invited = await rpc(A.token, 'geegle_chat_invite', { p_conversation: groupId, p_user: B.id });
  check('the group invitation is created', invited.ok, `status=${invited.status}`);
  const invitation = (await groupInvitations(B.token)).find((row) => row.conversationId === groupId);
  const accepted = await rpc(B.token, 'geegle_group_invitation_respond', {
    p_invitation: invitation?.invitationId,
    p_accept: true,
  });
  check('the invited friend joins the group', accepted.ok, `status=${accepted.status}`);

  await openChat(b.page);
  await openConversation(b.page, groupId);
  await openChat(a.page);
  await openConversation(a.page, groupId);
  const groupCaption = `group-picture-${stamp}`;
  await attachAndSend(a.page, await png(a.page, '#059669'), groupCaption);

  let bGroupImage = 0;
  for (let i = 0; i < 30; i += 1) {
    bGroupImage = await b.page.locator('[data-image-message]').filter({ hasText: groupCaption }).count();
    if (bGroupImage > 0) break;
    await b.page.waitForTimeout(400);
  }
  check('a group member receives the uploaded picture', bGroupImage > 0, `matches=${bGroupImage}`);

  const groupA = a.page
    .locator('[data-message]', { hasText: groupCaption })
    .filter({ has: a.page.locator('[data-image-message]') })
    .last();
  await groupA.waitFor({ state: 'visible', timeout: 10000 });
  const groupMenu = await messageMenu(a.page, groupA);
  await groupMenu.getByRole('menuitem', { name: /^unsend$/i }).click();
  await a.page.waitForTimeout(800);
  let groupGone = false;
  for (let i = 0; i < 30; i += 1) {
    if ((await b.page.locator('[data-image-message]').filter({ hasText: groupCaption }).count()) === 0) {
      groupGone = true;
      break;
    }
    await b.page.waitForTimeout(400);
  }
  check('unsending a group picture removes it for the other member without a reload', groupGone);

  const unexpected = [...a.errors, ...b.errors, ...c.errors, ...m.errors]
    .filter((entry) => !/Failed to load resource|Unauthorized|403|400/.test(entry));
  check('no unexpected page error during the attachment run', unexpected.length === 0,
    unexpected.slice(0, 3).join(' | '));

  console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'}  ${results.length - failures}/${results.length} checks passed`);
  process.exit(failures === 0 ? 0 : 1);
} catch (error) {
  console.error(`\nUNCAUGHT  ${String(error?.stack ?? error)}`);
  console.log(`\nFAIL  ${results.filter((entry) => entry.ok).length}/${results.length + 1} checks passed before the error`);
  process.exit(1);
} finally {
  await browser.close();
}
