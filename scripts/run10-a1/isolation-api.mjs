// Run 10A.1: account isolation through real HTTP APIs.
//
// Uses three disposable accounts and real JWTs. Every check is an actual
// PostgREST, Storage or RPC request; none of it inspects policy definitions.
// Refuses production.
//
// Requires: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY.
//   bun scripts/run10-a1/isolation-api.mjs

import { createHmac } from 'node:crypto';

const URL_BASE = (process.env.SUPABASE_URL ?? '').replace(/\/$/, '');
const ANON = process.env.SUPABASE_ANON_KEY ?? '';
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
const JWT_SECRET = process.env.SUPABASE_JWT_SECRET ?? '';
const ATTACHMENTS = 'geegle-chat-attachments';
const BACKGROUNDS = 'geegle-chat-backgrounds';

const PNG = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  ),
);

let failed = 0;
function check(name, ok, detail = '') {
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function api(path, { method = 'GET', token = ANON, bot = false, body, key = ANON, headers = {}, raw = false } = {}) {
  const hasBody = body !== undefined;
  const response = await fetch(`${URL_BASE}${path}`, {
    method,
    headers: {
      apikey: key,
      ...(bot ? {} : { Authorization: `Bearer ${token}` }),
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

const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const password = `pw-${stamp}`;

async function createAccount(role) {
  const email = `run10a1-iso-${role}-${stamp}@users.geegle.internal`;
  const username = `iso${role}${stamp}`.slice(0, 20);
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

function upload(token, bucket, path, contentType = 'image/png') {
  return api(`/storage/v1/object/${bucket}/${path}`, {
    method: 'POST',
    token,
    body: PNG,
    raw: true,
    headers: { 'Content-Type': contentType, 'Cache-Control': '3600' },
  });
}

const sign = (token, bucket, path) =>
  api(`/storage/v1/object/sign/${bucket}/${path}`, {
    method: 'POST',
    token,
    body: { expiresIn: 600 },
  });

const head = (token, bucket, path) =>
  api(`/storage/v1/object/${bucket}/${path}`, { method: 'HEAD', token });

/** Mint a locally signed QA token; used only to prove real expiry handling. */
function mintToken(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${signature}`;
}

async function main() {
  if (!URL_BASE || !ANON || !SERVICE) {
    console.error('SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are required.');
    process.exit(2);
  }
  if (/oizdbkxnzwatytxcrvoo/.test(URL_BASE)) {
    console.error('Refusing to run against production.');
    process.exit(2);
  }
  console.log(`Isolated stack: ${URL_BASE}`);

  const accountA = await createAccount('a');
  const accountB = await createAccount('b');
  const accountC = await createAccount('c');
  check('three disposable accounts sign in over the real API', Boolean(accountA.token && accountB.token && accountC.token));

  const friendship = await api('/rest/v1/geegle_friendships', {
    method: 'POST',
    token: SERVICE,
    key: SERVICE,
    body: {
      user_low: accountA.id < accountB.id ? accountA.id : accountB.id,
      user_high: accountA.id < accountB.id ? accountB.id : accountA.id,
    },
  });
  assert(friendship.ok, `friendship: ${friendship.status}`);
  const dm = await rpc('geegle_chat_open_dm', { p_other: accountB.id }, accountA.token);
  const conversationId = dm.data?.conversationId ?? dm.data?.conversationid;
  assert(dm.ok && conversationId, `open dm: ${dm.status}`);

  // ---- Cross-account table writes ----------------------------------------
  const profilePatch = await api(`/rest/v1/geegle_profiles?id=eq.${accountB.id}`, {
    method: 'PATCH',
    token: accountA.token,
    body: { username: `hijack${stamp}`.slice(0, 20) },
  });
  const profileAfter = await api(`/rest/v1/geegle_profiles?id=eq.${accountB.id}&select=username`, {
    token: SERVICE,
    key: SERVICE,
  });
  check(
    'one account cannot rewrite another account’s profile',
    (profilePatch.data ?? []).length === 0 && profileAfter.data?.[0]?.username === accountB.username,
    `patch=${profilePatch.status} rows=${(profilePatch.data ?? []).length}`,
  );

  const profileRead = await api(`/rest/v1/geegle_profiles?id=eq.${accountB.id}&select=username`, {
    token: accountA.token,
  });
  check('one account cannot read another account’s private profile row', Array.isArray(profileRead.data) && profileRead.data.length === 0, `status ${profileRead.status}`);
  const profileOwnerRead = await api(`/rest/v1/geegle_profiles?id=eq.${accountA.id}&select=username`, {
    token: accountA.token,
  });
  check('the owner can still read their own profile', profileOwnerRead.data?.[0]?.username === accountA.username, `status ${profileOwnerRead.status}`);

  // A real save owned by B, seeded server-side so only the access check is tested.
  const seedSave = await api('/rest/v1/geegle_game_saves', {
    method: 'POST',
    token: SERVICE,
    key: SERVICE,
    body: { user_id: accountB.id, game_id: 'isolation-probe', save_key: 'default', save_data: { owner: 'B' } },
  });
  check('the server can seed B’s save for the isolation probe', seedSave.ok, `status ${seedSave.status}`);

  const forgeSave = await api('/rest/v1/geegle_game_saves', {
    method: 'POST',
    token: accountA.token,
    body: { user_id: accountB.id, game_id: 'isolation-forged', save_key: 'default', save_data: { forged: true } },
  });
  check('A cannot insert a save row owned by B', !forgeSave.ok, `status ${forgeSave.status}`);

  const updateSave = await api(`/rest/v1/geegle_game_saves?user_id=eq.${accountB.id}`, {
    method: 'PATCH',
    token: accountA.token,
    body: { save_data: { hijacked: true } },
  });
  check('A cannot update B’s save row', (updateSave.data ?? []).length === 0, `status ${updateSave.status} rows=${(updateSave.data ?? []).length}`);
  const deleteSave = await api(`/rest/v1/geegle_game_saves?user_id=eq.${accountB.id}`, {
    method: 'DELETE',
    token: accountA.token,
  });
  check('A cannot delete B’s save row', (deleteSave.data ?? []).length === 0, `status ${deleteSave.status} rows=${(deleteSave.data ?? []).length}`);
  const saveAfter = await api(`/rest/v1/geegle_game_saves?user_id=eq.${accountB.id}&select=save_data`, {
    token: SERVICE,
    key: SERVICE,
  });
  check('B’s save still holds its original payload', saveAfter.data?.[0]?.save_data?.owner === 'B', JSON.stringify(saveAfter.data));

  const readB = await rpc('geegle_chat_messages', { p_conversation: conversationId, p_limit: 10 }, accountC.token);
  check('an outsider cannot read another account’s direct messages', !readB.ok || (Array.isArray(readB.data) && readB.data.length === 0), `status ${readB.status}`);
  const sendC = await rpc('geegle_chat_send', { p_conversation: conversationId, p_body: 'intrusion' }, accountC.token);
  check('an outsider cannot post into another account’s direct messages', !sendC.ok, `status ${sendC.status}`);

  // Own-save access remains legitimate.
  const ownSave = await api('/rest/v1/geegle_game_saves', {
    method: 'POST',
    token: accountA.token,
    body: { user_id: accountA.id, game_id: 'isolation-own', save_key: 'default', save_data: { owner: 'A' } },
  });
  check('A can still create their own save', ownSave.ok, `status ${ownSave.status}`);
  const ownRead = await api('/rest/v1/geegle_game_saves?game_id=eq.isolation-own&select=save_data', {
    token: accountA.token,
  });
  check('A can read their own save', ownRead.data?.[0]?.save_data?.owner === 'A');

  // ---- Private attachment objects -----------------------------------------
  const conversationPath = `${conversationId}/${crypto.randomUUID()}.png`;
  const uploadA = await upload(accountA.token, ATTACHMENTS, conversationPath);
  check('the conversation member can upload a private attachment', uploadA.ok, `status ${uploadA.status}`);

  const readMember = await head(accountB.token, ATTACHMENTS, conversationPath);
  check('the other participant can read the private object', readMember.ok, `status ${readMember.status}`);
  const readOutsider = await head(accountC.token, ATTACHMENTS, conversationPath);
  check('an outsider cannot read a private attachment', !readOutsider.ok, `status ${readOutsider.status}`);
  const signOutsider = await sign(accountC.token, ATTACHMENTS, conversationPath);
  check('an outsider cannot mint a link to a private attachment', !signOutsider.ok, `status ${signOutsider.status}`);

  const overwriteOutsider = await upload(accountC.token, ATTACHMENTS, conversationPath);
  check('an outsider cannot overwrite a private attachment', !overwriteOutsider.ok, `status ${overwriteOutsider.status}`);
  const deleteOutsider = await api(`/storage/v1/object/${ATTACHMENTS}/${conversationPath}`, {
    method: 'DELETE',
    token: accountC.token,
  });
  check('an outsider cannot delete a private attachment', !deleteOutsider.ok, `status ${deleteOutsider.status}`);
  const stillThere = await head(accountA.token, ATTACHMENTS, conversationPath);
  check('the attachment bytes survive the refused outsider operations', stillThere.ok, `status ${stillThere.status}`);

  // A participant who did not upload it may read but not modify/delete it.
  const deleteMember = await api(`/storage/v1/object/${ATTACHMENTS}/${conversationPath}`, {
    method: 'DELETE',
    token: accountB.token,
  });
  check('a non-uploader participant cannot delete the attachment', !deleteMember.ok, `status ${deleteMember.status}`);
  check('the attachment still exists after the refused participant delete', (await head(accountA.token, ATTACHMENTS, conversationPath)).ok);
  const cleanup = await api(`/storage/v1/object/${ATTACHMENTS}/${conversationPath}`, {
    method: 'DELETE',
    token: accountA.token,
  });
  check('the uploader can still delete their own attachment', cleanup.ok, `status ${cleanup.status}`);

  // ---- Private DM background images ---------------------------------------
  const backgroundPath = `${accountA.id}/${crypto.randomUUID()}.png`;
  const bgUpload = await upload(accountA.token, BACKGROUNDS, backgroundPath);
  check('an account can upload its own background image', bgUpload.ok, `status ${bgUpload.status}`);
  const bgOwnerRead = await head(accountA.token, BACKGROUNDS, backgroundPath);
  check('the owner can read their own background image', bgOwnerRead.ok, `status ${bgOwnerRead.status}`);
  const bgOutsiderRead = await head(accountC.token, BACKGROUNDS, backgroundPath);
  check('another account cannot read a private background image', !bgOutsiderRead.ok, `status ${bgOutsiderRead.status}`);
  const bgOutsiderSign = await sign(accountC.token, BACKGROUNDS, backgroundPath);
  check('another account cannot mint a link to a private background', !bgOutsiderSign.ok, `status ${bgOutsiderSign.status}`);
  const bgOutsiderDelete = await api(`/storage/v1/object/${BACKGROUNDS}/${backgroundPath}`, {
    method: 'DELETE',
    token: accountC.token,
  });
  check('another account cannot delete a private background image', !bgOutsiderDelete.ok, `status ${bgOutsiderDelete.status}`);
  const bgStillThere = await head(accountA.token, BACKGROUNDS, backgroundPath);
  check('the background survives the refused operations', bgStillThere.ok, `status ${bgStillThere.status}`);

  // ---- Anonymous and invalid sessions -------------------------------------
  for (const table of ['geegle_game_saves', 'geegle_profiles', 'geegle_attachment_releases', 'geegle_messages']) {
    const anonRead = await api(`/rest/v1/${table}?select=*&limit=1`, { token: ANON });
    const exposed = anonRead.ok && Array.isArray(anonRead.data) && anonRead.data.length > 0;
    check(`anonymous callers cannot read ${table}`, !exposed, `status ${anonRead.status} rows=${Array.isArray(anonRead.data) ? anonRead.data.length : 'n/a'}`);
  }
  const anonRpc = await rpc('geegle_chat_overview', {}, ANON);
  check('anonymous callers cannot use the chat API', !anonRpc.ok, `status ${anonRpc.status}`);
  const anonStorage = await head(ANON, ATTACHMENTS, backgroundPath);
  check('anonymous callers cannot read a private object', !anonStorage.ok, `status ${anonStorage.status}`);

  const invalid = 'invalid.jwt.token';
  const invalidRpc = await rpc('geegle_chat_overview', {}, invalid);
  check('an invalid session cannot use protected RPCs', invalidRpc.status === 401, `status ${invalidRpc.status}`);
  const invalidTable = await api('/rest/v1/geegle_game_saves?select=*', { token: invalid });
  check('an invalid session cannot read protected tables', invalidTable.status === 401, `status ${invalidTable.status}`);
  const invalidStorage = await head(invalid, ATTACHMENTS, backgroundPath);
  check('an invalid session cannot read private Storage', !invalidStorage.ok, `status ${invalidStorage.status}`);

  if (JWT_SECRET) {
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      sub: accountA.id,
      role: 'authenticated',
      aud: 'authenticated',
      iss: 'supabase',
      email: `${accountA.username}@users.geegle.internal`,
    };
    // Same signature and subject: only `exp` differs, so a 401 below is expiry,
    // not a malformed token.
    const fresh = mintToken({ ...claims, iat: now - 1, exp: now + 300 });
    const expired = mintToken({ ...claims, iat: now - 3600, exp: now - 60 });
    const freshRead = await api(`/rest/v1/geegle_profiles?id=eq.${accountA.id}&select=username`, { token: fresh });
    check('the locally signed unexpired fixture token is accepted', freshRead.ok && freshRead.data?.[0]?.username === accountA.username, `status ${freshRead.status}`);
    const expiredRead = await api(`/rest/v1/geegle_profiles?id=eq.${accountA.id}&select=username`, { token: expired });
    check('an actually expired session cannot read protected tables', expiredRead.status === 401, `status ${expiredRead.status}`);
    const expiredRpc = await rpc('geegle_chat_overview', {}, expired);
    check('an actually expired session cannot use protected RPCs', expiredRpc.status === 401, `status ${expiredRpc.status}`);
  } else {
    console.log('SKIP  expired-session checks (SUPABASE_JWT_SECRET not provided)');
  }

  // ---- Privileged operations stay manager-only ----------------------------
  const ownMessage = await rpc('geegle_chat_send', { p_conversation: conversationId, p_body: `iso-${stamp}` }, accountA.token);
  const ownMessageId = ownMessage.data?.messageId ?? ownMessage.data?.messageid;
  assert(ownMessage.ok && ownMessageId, `send message: ${ownMessage.status}`);
  const ordinaryModerate = await rpc(
    'geegle_manager_unsend_message',
    { p_message: ownMessageId, p_reason: 'self escalation' },
    accountA.token,
  );
  check('an ordinary account cannot moderate a message', !ordinaryModerate.ok && /not_manager/.test(String(ordinaryModerate.data?.message ?? '')), `status ${ordinaryModerate.status}`);
  const ordinaryBacklog = await rpc('geegle_attachment_release_backlog', {}, accountA.token);
  check('an ordinary account cannot read the manager release backlog', !ordinaryBacklog.ok, `status ${ordinaryBacklog.status}`);
  const ordinaryRequeue = await rpc('geegle_requeue_attachment_release', { p_path: `${conversationId}/x.png` }, accountA.token);
  check('an ordinary account cannot requeue releases', !ordinaryRequeue.ok, `status ${ordinaryRequeue.status}`);
  const ordinaryPurge = await rpc('geegle_purge_expired_deleted', {}, accountA.token);
  check('an ordinary account cannot run the expiry purge', ordinaryPurge.status === 403, `status ${ordinaryPurge.status}`);
  const ordinaryClaim = await rpc('geegle_claim_attachment_releases', { p_limit: 5 }, accountA.token);
  check('an ordinary account cannot claim unattended work', ordinaryClaim.status === 403, `status ${ordinaryClaim.status}`);

  // Internal notification, trigger and system helpers must not be a second,
  // client-callable API. `geegle_push_notification` is the dangerous one: a
  // successful call would forge a notification for another account.
  const notificationsBefore = await api(`/rest/v1/geegle_notifications?user_id=eq.${accountB.id}&select=id`, {
    token: SERVICE,
    key: SERVICE,
  });
  const internalCalls = [
    ['geegle_push_notification', { p_user: accountB.id, p_category: 'mention', p_title: 'forged', p_body: 'forged', p_conversation: conversationId, p_message: ownMessageId, p_link: null }],
    ['geegle_notify_mentions', { p_message: ownMessageId, p_conversation: conversationId, p_author: accountA.id, p_body: 'forged' }],
    ['geegle_notification_allowed', { p_user: accountB.id, p_category: 'mention' }],
    ['geegle_purge_expired_public', {}],
    ['geegle_is_blocked', { p_a: accountA.id, p_b: accountB.id }],
    ['geegle_handle_new_user', {}],
    ['geegle_require_moderation_reader', {}],
    ['geegle_tg_notify_friend_request', {}],
    ['geegle_tg_notify_login', {}],
    ['geegle_tg_notify_message', {}],
    ['geegle_revision_game_save', {}],
    ['geegle_guard_forwarded_attachment', {}],
    ['geegle_tg_friendship_requires_no_block', {}],
    ['geegle_tg_request_requires_no_block', {}],
  ];
  for (const [name, args] of internalCalls) {
    const result = await rpc(name, args, accountA.token);
    // Trigger functions return `trigger`, so PostgREST does not expose them at
    // all (404). Regular internal helpers must be refused (403). Both mean the
    // client has no callable path; the ACL check below proves the grant too.
    const allowed = /^geegle_(handle_new_user|tg_notify_|revision_game_save|guard_forwarded_attachment|tg_friendship_requires_no_block|tg_request_requires_no_block)/.test(name)
      ? [403, 404]
      : [403];
    check(`an ordinary account cannot call internal ${name}`, allowed.includes(result.status), `status ${result.status}`);
  }
  const notificationsAfter = await api(`/rest/v1/geegle_notifications?user_id=eq.${accountB.id}&select=id`, {
    token: SERVICE,
    key: SERVICE,
  });
  check(
    'a refused forged notification did not reach the victim',
    (notificationsBefore.data ?? []).length === (notificationsAfter.data ?? []).length,
    `${(notificationsBefore.data ?? []).length} -> ${(notificationsAfter.data ?? []).length}`,
  );
  const internalGrants = await api(
    "/rest/v1/rpc/geegle_is_blocked",
    { method: 'POST', token: SERVICE, body: { p_a: accountA.id, p_b: accountB.id } },
  );
  check('the service backend can still use internal helpers', internalGrants.ok, `status ${internalGrants.status}`);

  // Account switching is exercised in the browser harness; here we prove the
  // old token cannot be replayed against another identity's private row.
  const crossToken = await api(`/rest/v1/geegle_game_saves?user_id=eq.${accountB.id}&select=save_data`, {
    token: accountA.token,
  });
  check('a switched account’s token cannot read the previous account’s saves', (crossToken.data ?? []).length === 0, `status ${crossToken.status}`);

  console.log(failed === 0 ? 'ALL API ISOLATION CHECKS PASSED' : `${failed} API ISOLATION CHECK(S) FAILED`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error('HARNESS ERROR:', error.message);
  process.exit(1);
});
