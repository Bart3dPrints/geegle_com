// Run 10A.1: manager removal dialog, in a real browser.
//
// Three disposable sessions: the author, an authorized manager and an ordinary
// member of the same group. The manager opens the actual message menu, clears the
// reason, proves removal is refused, then removes the picture with a reason. The
// author's open session must update without a reload; the audit row, the release
// queue and the stored bytes are checked independently.
//
// Requires the app at GEEGLE_BASE and the isolated QA stack.
//   GEEGLE_BASE=http://127.0.0.1:5176 bun scripts/run10-a1/manager-dialog.mjs

import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';

const env = {};
for (const line of readFileSync('.env.qa.local', 'utf8').split('\n')) {
  const match = line.match(/^([A-Z_]+)=(.*)$/);
  if (match) env[match[1]] = match[2].trim();
}
const URL_BASE = env.VITE_SUPABASE_URL;
const ANON = env.VITE_SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
const APP = process.env.GEEGLE_BASE ?? 'http://127.0.0.1:5176';
const BUCKET = 'geegle-chat-attachments';

const PNG = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  ),
);

let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
};
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

async function api(path, { method = 'GET', token = ANON, body, key = ANON, raw = false, headers = {} } = {}) {
  const hasBody = body !== undefined;
  const response = await fetch(`${URL_BASE}${path}`, {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${token}`,
      ...(raw || !hasBody ? {} : { 'Content-Type': 'application/json' }),
      Prefer: 'return=representation',
      ...headers,
    },
    body: hasBody ? (raw ? body : JSON.stringify(body)) : undefined,
  });
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  return { status: response.status, data, ok: response.ok };
}

const rpc = (name, args, token) => api(`/rest/v1/rpc/${name}`, { method: 'POST', body: args, token });
const objectExists = async (path) =>
  (await api(`/storage/v1/object/${BUCKET}/${path}`, { method: 'HEAD', token: SERVICE, key: SERVICE })).ok;

const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const password = `pw-${stamp}`;

async function createAccount(role) {
  const username = `mgr${role}${stamp}`.slice(0, 20);
  // The app derives the synthetic email from the username, so the fixture must
  // use exactly the same address for a browser sign-in.
  const email = `${username}@users.geegle.internal`;
  const created = await api('/auth/v1/admin/users', {
    method: 'POST',
    token: SERVICE,
    key: SERVICE,
    body: { email, password, email_confirm: true },
  });
  assert(created.ok, `create ${role}: ${created.status} ${JSON.stringify(created.data)}`);
  const id = created.data?.id ?? created.data?.user?.id;
  const patched = await api(`/rest/v1/geegle_profiles?id=eq.${id}`, {
    method: 'PATCH',
    token: SERVICE,
    key: SERVICE,
    body: { username },
  });
  assert(patched.ok, `profile ${role}: ${patched.status}`);
  const signed = await api('/auth/v1/token?grant_type=password', {
    method: 'POST',
    key: ANON,
    token: ANON,
    body: { email, password },
  });
  assert(signed.ok && signed.data?.access_token, `sign in ${role}: ${signed.status}`);
  return { id, username, token: signed.data.access_token };
}

async function main() {
  if (!SERVICE) {
    console.error('SUPABASE_SERVICE_ROLE_KEY is required.');
    process.exit(2);
  }
  if (/oizdbkxnzwatytxcrvoo/.test(URL_BASE)) {
    console.error('Refusing to run against production.');
    process.exit(2);
  }

  const author = await createAccount('author');
  const manager = await createAccount('mgr');
  const ordinary = await createAccount('out');

  const promoted = await api('/rest/v1/geegle_managers', {
    method: 'POST',
    token: SERVICE,
    key: SERVICE,
    body: { user_id: manager.id },
  });
  assert(promoted.ok, `manager grant: ${promoted.status}`);

  const title = `A1 moderation ${stamp}`;
  const created = await rpc('geegle_chat_create_group', { p_title: title }, author.token);
  const conversationId = created.data?.conversationId ?? created.data?.conversationid;
  assert(created.ok && conversationId, `create group: ${created.status}`);

  for (const account of [manager, ordinary]) {
    const added = await api('/rest/v1/geegle_conversation_members', {
      method: 'POST',
      token: SERVICE,
      key: SERVICE,
      body: { conversation_id: conversationId, user_id: account.id },
    });
    assert(added.ok, `add member: ${added.status} ${JSON.stringify(added.data)}`);
  }

  const path = `${conversationId}/${crypto.randomUUID()}.png`;
  const uploaded = await api(`/storage/v1/object/${BUCKET}/${path}`, {
    method: 'POST',
    token: author.token,
    body: PNG,
    raw: true,
    headers: { 'Content-Type': 'image/png', 'Cache-Control': '3600' },
  });
  assert(uploaded.ok, `upload: ${uploaded.status}`);
  const sent = await rpc(
    'geegle_chat_send_image',
    {
      p_conversation: conversationId,
      p_path: path,
      p_mime: 'image/png',
      p_bytes: PNG.byteLength,
      p_width: 1,
      p_height: 1,
      p_caption: `remove-me-${stamp}`,
    },
    author.token,
  );
  const messageId = sent.data?.messageId ?? sent.data?.messageid;
  assert(sent.ok && messageId, `send image: ${sent.status}`);

  const keepPath = `${conversationId}/${crypto.randomUUID()}.png`;
  assert((await api(`/storage/v1/object/${BUCKET}/${keepPath}`, {
    method: 'POST',
    token: author.token,
    body: PNG,
    raw: true,
    headers: { 'Content-Type': 'image/png', 'Cache-Control': '3600' },
  })).ok, 'keep-image upload failed');
  const keep = await rpc(
    'geegle_chat_send_image',
    {
      p_conversation: conversationId,
      p_path: keepPath,
      p_mime: 'image/png',
      p_bytes: PNG.byteLength,
      p_width: 1,
      p_height: 1,
      p_caption: `keep-me-${stamp}`,
    },
    author.token,
  );
  const keepId = keep.data?.messageId ?? keep.data?.messageid;
  assert(keep.ok && keepId, `send keep image: ${keep.status}`);
  const control = await rpc('geegle_chat_send', { p_conversation: conversationId, p_body: `control-${stamp}` }, author.token);
  assert(control.ok, `send control text: ${control.status}`);
  const controlId = control.data?.messageId ?? control.data?.messageid;
  assert(controlId, `control message id: ${JSON.stringify(control.data)}`);

  // The dialog requires a reason, but the RPC is directly callable. The server
  // must enforce it too, including null and whitespace-only values.
  const blankReason = await rpc(
    'geegle_manager_unsend_message',
    { p_message: controlId, p_reason: '   ' },
    manager.token,
  );
  check(
    'the manager RPC refuses a whitespace moderation reason',
    !blankReason.ok && /reason_required/.test(String(blankReason.data?.message ?? '')),
    `status ${blankReason.status}`,
  );
  const nullReason = await rpc(
    'geegle_manager_unsend_message',
    { p_message: controlId, p_reason: null },
    manager.token,
  );
  check(
    'the manager RPC refuses a null moderation reason',
    !nullReason.ok && /reason_required/.test(String(nullReason.data?.message ?? '')),
    `status ${nullReason.status}`,
  );
  const controlIntact = await api(
    `/rest/v1/geegle_messages?id=eq.${controlId}&select=moderated_at`,
    { token: SERVICE, key: SERVICE },
  );
  check(
    'a refused reason leaves the message unmoderated',
    controlIntact.data?.[0]?.moderated_at === null,
    JSON.stringify(controlIntact.data),
  );

  const browser = await chromium.launch();
  const contextAuthor = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const contextManager = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const contextOrdinary = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pageAuthor = await contextAuthor.newPage();
  const pageManager = await contextManager.newPage();
  const pageOrdinary = await contextOrdinary.newPage();
  const errors = [];
  for (const page of [pageAuthor, pageManager, pageOrdinary]) {
    page.on('pageerror', (error) => errors.push(String(error)));
  }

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
    await page.waitForTimeout(1600);
    await dismiss(page);
    await dismiss(page);
    if (!(await page.locator('#auth-username').isVisible().catch(() => false))) {
      await page.getByRole('button', { name: 'Sign in', exact: true }).first().click({ timeout: 8000 });
    }
    await page.locator('#auth-username').fill(username);
    await page.locator('#auth-password').fill(password);
    await page
      .getByRole('dialog', { name: 'Sign in' })
      .getByRole('button', { name: 'Sign in', exact: true })
      .click();
    await page.waitForTimeout(2200);
    const authDialog = page.getByRole('dialog', { name: 'Sign in' });
    if (await authDialog.isVisible().catch(() => false)) {
      const detail = await authDialog.innerText().catch(() => 'unreadable');
      throw new Error(`browser sign-in failed for ${username}: ${detail.slice(0, 300)}`);
    }
    await dismiss(page);
  }

  async function openGroup(page) {
    await page.locator('[data-tab="chat"]').click();
    await page.waitForSelector('[data-tutorial="chat-panel"]', { timeout: 15000 });
    await page.waitForTimeout(900);
    await page.locator('[aria-label="Conversations"]').getByText(title, { exact: false }).first().click({ timeout: 10000 });
    await page.waitForTimeout(900);
  }

  await login(pageAuthor, author.username);
  await login(pageManager, manager.username);
  await login(pageOrdinary, ordinary.username);
  for (const page of [pageAuthor, pageManager, pageOrdinary]) await openGroup(page);

  // The author is looking at the latest message, so the moderation update must
  // reach this already-open thread. Make that precondition explicit: a page
  // scrolled up is allowed to keep its place and show a badge instead.
  await pageAuthor.locator('[data-chat-thread]').evaluate((element) => {
    element.scrollTop = element.scrollHeight;
    element.dispatchEvent(new Event('scroll', { bubbles: true }));
  });
  await pageAuthor.waitForTimeout(200);
  const authorTarget = pageAuthor.locator(`[data-message="${messageId}"]`);
  assert((await authorTarget.count()) === 1, 'the author cannot see the target message before removal');
  assert((await authorTarget.locator('[data-image-message]').count()) === 1, 'the target is not the author’s picture');
  assert((await pageAuthor.locator('[data-jump-latest]').count()) === 0, 'the author is not at the latest message');

  // The ordinary member sees the picture and its menu, but no moderation action.
  await pageOrdinary.locator(`[data-message-menu="${messageId}"]`).click({ force: true });
  await pageOrdinary.waitForTimeout(300);
  const ordinaryModerate = await pageOrdinary.locator(`[data-message-moderate="${messageId}"]`).count();
  check('an ordinary group member gets no moderation action', ordinaryModerate === 0, String(ordinaryModerate));
  await pageOrdinary.keyboard.press('Escape').catch(() => {});

  // Manager opens the dialog and tries to remove without a reason.
  await pageManager.locator(`[data-message-menu="${messageId}"]`).click({ force: true });
  await pageManager.waitForTimeout(300);
  const managerAction = pageManager.locator(`[data-message-moderate="${messageId}"]`);
  check('the manager sees the removal action on another account’s picture', (await managerAction.count()) === 1);
  await managerAction.click();
  const modal = pageManager.getByRole('dialog', { name: 'Remove message for everyone' });
  check('the removal dialog opens', await modal.isVisible());
  const reason = modal.locator('#moderation-reason');
  check('the dialog requires an auditable reason field', await reason.isVisible());
  await reason.fill('');
  await modal.locator('[data-confirm-moderation]').click();
  await pageManager.waitForTimeout(400);
  check('an empty reason blocks the removal', await modal.isVisible());
  const reasonError = await pageManager.getByText(/Give a short reason/).isVisible().catch(() => false);
  check('the dialog explains why the removal was refused', reasonError);

  const beforeRow = await api(`/rest/v1/geegle_messages?id=eq.${messageId}&select=moderated_at,body`, {
    token: SERVICE,
    key: SERVICE,
  });
  check('the message was not removed without a reason', beforeRow.data?.[0]?.moderated_at === null);

  // A real reason removes only this message and records the audit trail.
  const reasonText = `Harassing caption ${stamp}`;
  await reason.fill(reasonText);
  await modal.locator('[data-confirm-moderation]').click();
  await modal.waitFor({ state: 'hidden', timeout: 15000 });
  const notice = await pageManager.getByText(/Message removed for everyone and its picture released/).isVisible().catch(() => false);
  check('the manager gets confirmation after removal', notice);

  const afterRow = await api(`/rest/v1/geegle_messages?id=eq.${messageId}&select=body,moderated_at,moderated_by,moderation_reason,attachment_path`, {
    token: SERVICE,
    key: SERVICE,
  });
  const row = afterRow.data?.[0];
  check('the correct message is moderated', Boolean(row?.moderated_at), JSON.stringify(row));
  check('its text is cleared', row?.body === '', JSON.stringify(row?.body));
  check('the moderator identity and reason are stored', row?.moderated_by === manager.id && row?.moderation_reason === reasonText, JSON.stringify(row));
  check('the moderated row no longer references the attachment', row?.attachment_path === null);

  const audit = await api(`/rest/v1/geegle_moderation_actions?target_message=eq.${messageId}&select=moderator_id,action,target_user,reason`, {
    token: SERVICE,
    key: SERVICE,
  });
  check(
    'an audit action is recorded for the removal',
    audit.data?.length === 1 &&
      audit.data[0].moderator_id === manager.id &&
      audit.data[0].action === 'remove_message' &&
      audit.data[0].target_user === author.id &&
      audit.data[0].reason === reasonText,
    JSON.stringify(audit.data),
  );

  const controlRow = await api(`/rest/v1/geegle_messages?id=eq.${keepId}&select=moderated_at,attachment_path`, {
    token: SERVICE,
    key: SERVICE,
  });
  check('the unrelated picture is untouched', controlRow.data?.[0]?.moderated_at === null && controlRow.data?.[0]?.attachment_path === keepPath);
  check('the unrelated picture’s bytes remain', await objectExists(keepPath));

  // The author's already-open session updates without navigating/reloading.
  // Match the marker to this message, not to any previously moderated message.
  const authorMarker = pageAuthor.locator(
    `[data-message="${messageId}"] [data-moderated="true"]`,
  );
  const authorSawRemoval = await authorMarker
    .waitFor({ state: 'visible', timeout: 20000 })
    .then(() => true)
    .catch(() => false);
  const staleImage = await authorTarget.locator('[data-image-message]').count();
  check(
    'the author’s open session receives the moderation update without a reload',
    authorSawRemoval && staleImage === 0,
    `marker=${authorSawRemoval} stale-image=${staleImage}`,
  );

  // Client-triggered release; poll real storage and queue state.
  let released = false;
  let queue = [];
  for (let i = 0; i < 30; i += 1) {
    const rows = await api(`/rest/v1/geegle_attachment_releases?path=eq.${encodeURIComponent(path)}&select=status,attempts,last_error,released_at`, {
      token: SERVICE,
      key: SERVICE,
    });
    queue = Array.isArray(rows.data) ? rows.data : [];
    if (queue[0]?.status === 'released' && !(await objectExists(path))) {
      released = true;
      break;
    }
    await pageManager.waitForTimeout(500);
  }
  check('the attachment is recorded as released', queue[0]?.status === 'released', JSON.stringify(queue[0]));
  check('the stored attachment bytes are actually gone', !(await objectExists(path)));
  check('the unrelated attachment was preserved through the release', await objectExists(keepPath));

  // Ordinary session cannot invoke the manager RPC either.
  const ordinaryRpc = await rpc('geegle_manager_unsend_message', { p_message: keepId, p_reason: 'not allowed' }, ordinary.token);
  check('the ordinary account is refused by the manager RPC', !ordinaryRpc.ok && /not_manager/.test(String(ordinaryRpc.data?.message ?? '')), `status ${ordinaryRpc.status}`);
  check('the ordinary refusal leaves the unrelated picture live', (await objectExists(keepPath)) && !(await api(`/rest/v1/geegle_messages?id=eq.${keepId}&select=moderated_at`, { token: SERVICE, key: SERVICE })).data?.[0]?.moderated_at);

  check('no page errors were raised', errors.length === 0, errors.slice(0, 2).join(' | '));

  await browser.close();
  console.log(failures === 0 ? 'ALL MANAGER DIALOG CHECKS PASSED' : `${failures} MANAGER DIALOG CHECK(S) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error('HARNESS ERROR:', error.message);
  process.exit(1);
});
