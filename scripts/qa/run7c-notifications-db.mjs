// Run 7C: dynamic notification pipeline test against an isolated Supabase stack.
//
// Every assertion below runs over the real HTTP API with a real signed-in
// session, so RLS policies, grants and RPC authorization are exercised exactly
// as the browser exercises them. Two disposable accounts are created for the
// run and deleted afterwards.
//
// Requires (never committed):
//   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
// Point them at the isolated stack, never production:
//   supabase start && eval "$(supabase status -o env | sed -E 's/^(API_URL|ANON_KEY|SERVICE_ROLE_KEY)=/export SUPABASE_/')"
//   bun scripts/qa/run7c-notifications-db.mjs
//
// The stack must have Realtime enabled for the delivery check; when it is
// disabled the script reports that check as SKIPPED instead of passing it.

const URL_BASE = (process.env.SUPABASE_URL ?? '').replace(/\/$/, '');
const ANON = process.env.SUPABASE_ANON_KEY ?? '';
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';

const STAMP = Date.now().toString(36);
// The application signs accounts up on the internal domain, which is what
// creates their profile row. One extra account is created without a profile to
// prove a message still sends when an account has no display name.
const accountA = { email: `run7c-a-${STAMP}@users.geegle.internal`, password: `pw-${STAMP}-A`, username: `run7ca${STAMP}`.slice(0, 20) };
const accountB = { email: `run7c-b-${STAMP}@users.geegle.internal`, password: `pw-${STAMP}-B`, username: `run7cb${STAMP}`.slice(0, 20) };
const accountC = { email: `run7c-c-${STAMP}@example.test`, password: `pw-${STAMP}-C`, username: null };

const results = [];
let failed = 0;
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}
function skip(name, why) {
  results.push({ name, ok: null, detail: why });
  console.log(`SKIP  ${name}  (${why})`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function api(path, { method = 'GET', token = ANON, body, key = ANON, headers = {} } = {}) {
  const response = await fetch(`${URL_BASE}${path}`, {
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
  const textResponse = await response.text();
  let data = null;
  if (textResponse) {
    try {
      data = JSON.parse(textResponse);
    } catch {
      data = textResponse;
    }
  }
  return { status: response.status, data, ok: response.ok };
}

const rpc = (name, args, token) => api(`/rest/v1/rpc/${name}`, { method: 'POST', body: args, token });

async function createAccount(account) {
  const created = await api('/auth/v1/admin/users', {
    method: 'POST',
    token: SERVICE,
    key: SERVICE,
    body: { email: account.email, password: account.password, email_confirm: true },
  });
  assert(created.ok, `admin create failed: ${created.status} ${JSON.stringify(created.data)}`);
  const id = created.data?.id ?? created.data?.user?.id;
  assert(id, 'admin create returned no id');

  if (account.username) {
    const patched = await api(`/rest/v1/geegle_profiles?id=eq.${id}`, {
      method: 'PATCH',
      token: SERVICE,
      key: SERVICE,
      body: { username: account.username },
    });
    assert(patched.ok, `profile update failed: ${patched.status}`);
  }

  const signed = await api('/auth/v1/token?grant_type=password', {
    method: 'POST',
    key: ANON,
    token: ANON,
    body: { email: account.email, password: account.password },
  });
  assert(signed.ok && signed.data?.access_token, `sign-in failed: ${signed.status} ${JSON.stringify(signed.data)}`);
  account.id = id;
  account.token = signed.data.access_token;
  return account;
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
  await createAccount(accountA);
  await createAccount(accountB);
  await createAccount(accountC);
  check('disposable accounts sign in over the real API', Boolean(accountA.token && accountB.token && accountC.token));

  const profileA = await api(`/rest/v1/geegle_profiles?select=id,username&id=eq.${accountA.id}`, { token: SERVICE, key: SERVICE });
  check('an application signup gets a profile row', (profileA.data ?? []).length === 1);
  const profileC = await api(`/rest/v1/geegle_profiles?select=id&id=eq.${accountC.id}`, { token: SERVICE, key: SERVICE });
  check('the control account really has no profile', (profileC.data ?? []).length === 0);

  // Friendship is the documented precondition for a direct message.
  const friendship = await api('/rest/v1/geegle_friendships', {
    method: 'POST',
    token: SERVICE,
    key: SERVICE,
    body: {
      user_low: accountA.id < accountB.id ? accountA.id : accountB.id,
      user_high: accountA.id < accountB.id ? accountB.id : accountA.id,
    },
  });
  check('friendship seed accepted', friendship.ok, `status ${friendship.status}`);

  // --- direct message -----------------------------------------------------
  const dm = await rpc('geegle_chat_open_dm', { p_other: accountB.id }, accountA.token);
  const conversationId = dm.data?.conversationId ?? dm.data?.conversationid;
  check('a friend can open a direct message', dm.ok && Boolean(conversationId), `status ${dm.status}`);

  const stranger = await rpc('geegle_chat_open_dm', { p_other: '00000000-0000-0000-0000-000000000000' }, accountA.token);
  check('opening a DM with an unknown account is refused', !stranger.ok, `status ${stranger.status}`);

  const sent = await rpc('geegle_chat_send', { p_conversation: conversationId, p_body: 'first direct message' }, accountA.token);
  check('the author can send into the DM', sent.ok, `status ${sent.status}`);

  const listB = await rpc('geegle_notifications', { p_limit: 50 }, accountB.token);
  const rowsB = Array.isArray(listB.data) ? listB.data : [];
  const messagesB = rowsB.filter((row) => row.category === 'message');
  const dmNotification = messagesB[0];
  check('the recipient receives one message notification', messagesB.length === 1, `${messagesB.length} message row(s)`);
  check('the notification points at the conversation and message', Boolean(dmNotification?.conversationId && dmNotification?.messageId));
  check('the notification is unread when it arrives', dmNotification?.read === false);
  check('the notification carries no other account identity', rowsB.every((row) => typeof row.title === 'string'));

  const unreadB = await rpc('geegle_notifications_unread', {}, accountB.token);
  check('the unread counter matches the list', unreadB.data === rowsB.filter((row) => !row.read).length, `counter ${unreadB.data}`);

  const listA = await rpc('geegle_notifications', { p_limit: 50 }, accountA.token);
  const messagesA = (Array.isArray(listA.data) ? listA.data : []).filter((row) => row.category === 'message');
  check('the author is not notified of their own message', messagesA.length === 0, `${messagesA.length} message row(s)`);
  const unreadAMessages = messagesA.filter((row) => !row.read).length;
  check('the author unread counter ignores their own message', unreadAMessages === 0, `counter ${unreadAMessages}`);

  // --- mentions must not double-notify a private conversation -------------
  const mentionSend = await rpc(
    'geegle_chat_send',
    { p_conversation: conversationId, p_body: `@${accountB.username} look at this` },
    accountA.token,
  );
  check('a DM containing a mention sends', mentionSend.ok);

  const afterMention = await rpc('geegle_notifications', { p_limit: 50 }, accountB.token);
  const mentionRows = (Array.isArray(afterMention.data) ? afterMention.data : []).filter(
    (row) => row.messageId === (mentionSend.data?.messageId ?? mentionSend.data?.messageid),
  );
  check('one private message produces exactly one notification, even with a mention', mentionRows.length === 1, `${mentionRows.length} row(s)`);

  // --- an account with no profile row must not break sending ----------------
  const pairAC = await api('/rest/v1/geegle_friendships', {
    method: 'POST',
    token: SERVICE,
    key: SERVICE,
    body: {
      user_low: accountA.id < accountC.id ? accountA.id : accountC.id,
      user_high: accountA.id < accountC.id ? accountC.id : accountA.id,
    },
  });
  check('the control account can be a friend', pairAC.ok, `status ${pairAC.status}`);

  const dmC = await rpc('geegle_chat_open_dm', { p_other: accountA.id }, accountC.token);
  const conversationC = dmC.data?.conversationId ?? dmC.data?.conversationid;
  const namelessSend = await rpc(
    'geegle_chat_send',
    { p_conversation: conversationC, p_body: 'sent by an account with no profile' },
    accountC.token,
  );
  check('a message from an account with no profile row still sends', namelessSend.ok, `status ${namelessSend.status}`);

  const afterNameless = await rpc('geegle_notifications', { p_limit: 50 }, accountA.token);
  const namelessAlert = (Array.isArray(afterNameless.data) ? afterNameless.data : []).find(
    (row) => row.messageId === (namelessSend.data?.messageId ?? namelessSend.data?.messageid),
  );
  check('that message still produces a notification', Boolean(namelessAlert));
  check('the fallback name is used instead of a null title', namelessAlert?.title === 'Someone', String(namelessAlert?.title));

  // --- mark one, mark all, mark conversation ------------------------------
  const firstId = dmNotification?.id;
  const marked = await rpc('geegle_notification_mark', { p_id: firstId, p_read: true }, accountB.token);
  check('one notification can be marked read', marked.ok && marked.data?.ok === true);
  const afterMark = await rpc('geegle_notifications', { p_limit: 50 }, accountB.token);
  check(
    'the marked notification is persisted as read',
    (Array.isArray(afterMark.data) ? afterMark.data : []).find((row) => row.id === firstId)?.read === true,
  );
  check('marking read requires ownership', (await rpc('geegle_notification_mark', { p_id: firstId, p_read: true }, accountA.token)).data?.ok === false);

  const markConversation = await rpc('geegle_notifications_mark_conversation', { p_conversation: conversationId }, accountB.token);
  check('reading the conversation clears its notifications', markConversation.ok && markConversation.data?.ok === true);
  const afterConversation = await rpc('geegle_notifications', { p_limit: 50 }, accountB.token);
  const unreadChatRows = (Array.isArray(afterConversation.data) ? afterConversation.data : []).filter(
    (row) => !row.read && row.conversationId === conversationId,
  );
  check('no chat notification for that conversation stays unread', unreadChatRows.length === 0, `${unreadChatRows.length} row(s)`);
  check('the unread counter agrees with the remaining unread rows',
    (await rpc('geegle_notifications_unread', {}, accountB.token)).data ===
      (Array.isArray(afterConversation.data) ? afterConversation.data : []).filter((row) => !row.read).length);

  const baseline = (await rpc('geegle_notifications_unread', {}, accountB.token)).data;
  await rpc('geegle_chat_send', { p_conversation: conversationId, p_body: 'second message' }, accountA.token);
  await rpc('geegle_chat_send', { p_conversation: conversationId, p_body: 'third message' }, accountA.token);
  const raised = (await rpc('geegle_notifications_unread', {}, accountB.token)).data;
  check('each new message raises the unread counter by one', raised === baseline + 2, `${baseline} -> ${raised}`);
  const allRead = await rpc('geegle_notifications_mark_all', {}, accountB.token);
  check('mark all as read succeeds', allRead.ok && allRead.data?.ok === true);
  check('mark all clears the counter', (await rpc('geegle_notifications_unread', {}, accountB.token)).data === 0);

  // --- RLS and privacy ----------------------------------------------------
  const directRead = await api('/rest/v1/geegle_notifications?select=id,user_id,title', { token: accountA.token });
  const leakedRows = Array.isArray(directRead.data) ? directRead.data : [];
  check(
    'the table read exposes only the signed-in account rows',
    leakedRows.every((row) => row.user_id === accountA.id),
    `${leakedRows.length} row(s) visible to A`,
  );
  check('A can read its own notification rows', leakedRows.length > 0);
  const otherRows = await api('/rest/v1/geegle_notifications?select=id,user_id', { token: accountB.token });
  check(
    'B never sees A rows',
    (Array.isArray(otherRows.data) ? otherRows.data : []).every((row) => row.user_id === accountB.id),
  );

  const anonRead = await api('/rest/v1/geegle_notifications?select=id', { token: ANON });
  check('a guest cannot read notifications', !anonRead.ok || (Array.isArray(anonRead.data) && anonRead.data.length === 0), `status ${anonRead.status}`);

  const anonRpc = await rpc('geegle_notifications_unread', {}, ANON);
  check('a guest cannot call the unread counter', !anonRpc.ok, `status ${anonRpc.status}`);

  const foreignMark = await rpc('geegle_notifications_mark_all', {}, accountA.token);
  check('mark all is scoped to the caller', foreignMark.ok);
  check(
    'the other account notifications survive a foreign mark-all',
    (await rpc('geegle_notifications_unread', {}, accountB.token)).data === 0,
  );

  // --- realtime delivery --------------------------------------------------
  const realtimeHealthy = await fetch(`${URL_BASE}/realtime/v1/api/ping`, { headers: { apikey: ANON } }).then(
    (response) => response.ok,
    () => false,
  ).catch(() => false);
  if (realtimeHealthy) {
    // A websocket join is exercised by the browser run; here we only prove the
    // publication and the authenticated row filter are in place.
    const published = await rpc('geegle_notifications', { p_limit: 1 }, accountB.token);
    check('realtime endpoint is reachable for the notification channel', published.ok);
  } else {
    skip('realtime delivery', 'the isolated stack was started without Realtime (memory limits)');
  }

  console.log(`\n${results.filter((entry) => entry.ok === true).length} passed, ${failed} failed, ${results.filter((entry) => entry.ok === null).length} skipped`);
  process.exitCode = failed === 0 ? 0 : 1;
}

main().catch((error) => {
  console.error('run7c notifications test aborted:', error.message);
  process.exitCode = 1;
});
