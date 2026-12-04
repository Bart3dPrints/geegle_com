// Run 10B.1: transport-level Realtime privacy probe.
//
// Three independent, disposable authenticated accounts against the isolated
// stack. A and B become friends and open a direct message. C is not a member of
// anything. The probe subscribes directly over the raw WebSocket protocol with
// each account's own access token, performs real mutations through the
// application's RPCs, and records the exact frames that arrive.
//
// After migration 0028 no Geegle table is in the Realtime publication, so an
// application subscription, an unfiltered direct subscription and a malicious
// filtered one must all receive zero table payloads. The only live channel is
// the private, content-free notification hint at
// `geegle:notifications:<account id>`; A may read its own, C may not, and even
// A may not read C's.
//
//   node scripts/qa/run10b1-realtime-probe.mjs
//
// Exits non-zero when an unauthorized payload is observed.

import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { WebSocket } from 'ws';

const env = {};
for (const line of readFileSync('.env.qa.local', 'utf8').split('\n')) {
  const match = line.match(/^([A-Z_]+)=(.*)$/);
  if (match) env[match[1]] = match[2].trim();
}
const API = env.VITE_SUPABASE_URL;
const ANON = env.VITE_SUPABASE_ANON_KEY;
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY;

if (!API || !ANON || !SERVICE) {
  console.error('The isolated stack credentials are missing from .env.qa.local.');
  process.exit(2);
}
if (/oizdbkxnzwatytxcrvoo/.test(API)) {
  console.error('Refusing to run against production.');
  process.exit(2);
}

const results = [];
const observedTableFrames = [];
let leaks = 0;
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  if (!ok) leaks += 1;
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

const DB_CONTAINER = process.env.QA_DB_CONTAINER || 'supabase_db_geegle-run8-qa';
function sql(query) {
  return execFileSync(
    'docker',
    ['exec', '-i', DB_CONTAINER, 'psql', '-U', 'postgres', '-d', 'postgres', '-qAt', '-c', query],
    { encoding: 'utf8' },
  ).trim();
}
function publishedGeegleTables() {
  return Number(
    sql("select count(*) from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename like 'geegle\\_%'"),
  );
}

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
  if (!signed.data?.access_token) {
    throw new Error(`sign in failed: ${signed.status} ${JSON.stringify(signed.data)}`);
  }
  return { id, username, email, password, token: signed.data.access_token };
}

// --- raw Realtime ---------------------------------------------------------

// A `postgres_changes` delivery, as opposed to a `system` error frame that says
// the table is not in the publication (which is the expected negative result).
function isTablePayload(frame) {
  const payload = frame.payload ?? {};
  return (
    frame.event === 'postgres_changes' ||
    Boolean(payload.table) ||
    Boolean(payload.record) ||
    ['INSERT', 'UPDATE', 'DELETE'].includes(payload.type)
  );
}

function connect(token) {
  const url = `${API.replace(/^http/, 'ws')}/realtime/v1/websocket?apikey=${encodeURIComponent(ANON)}&vsn=1.0.0`;
  const socket = new WebSocket(url);
  const frames = [];
  const waiters = [];
  let ref = 0;

  const ready = new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
    setTimeout(() => reject(new Error('realtime socket did not open')), 8000);
  });

  socket.on('message', (raw) => {
    let frame;
    try {
      frame = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (frame.event === 'phx_reply') {
      for (const waiter of waiters.splice(0)) {
        if (waiter.ref === frame.ref) waiter.resolve(frame.payload);
        else waiters.push(waiter);
      }
      return;
    }
    // Record every non-reply frame. A `postgres_changes` payload is not a
    // broadcast, so the old handler silently discarded exactly the frame this
    // probe exists to catch.
    frames.push({ event: frame.event, payload: frame.payload, at: Date.now() });
    if (isTablePayload(frame) && JSON.stringify(frame.payload ?? {}).includes('geegle_')) {
      observedTableFrames.push({ event: frame.event, payload: frame.payload, at: Date.now() });
    }
  });

  const send = (frame) => socket.send(JSON.stringify(frame));

  async function join(topic, changes, { privateChannel = false } = {}) {
    await ready;
    ref += 1;
    const joinRef = String(ref);
    send({
      topic: `realtime:${topic}`,
      event: 'phx_join',
      payload: {
        config: {
          broadcast: { ack: false, self: false },
          presence: { key: '' },
          postgres_changes: changes,
          private: privateChannel,
        },
        access_token: token,
      },
      ref: joinRef,
      join_ref: joinRef,
    });
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve({ status: 'timeout' }), 6000);
      waiters.push({
        ref: joinRef,
        resolve: (reply) => {
          clearTimeout(timer);
          resolve({ status: reply?.status ?? 'unknown', response: reply?.response ?? null });
        },
      });
    });
  }

  const heartbeat = setInterval(() => {
    if (socket.readyState !== 1) return;
    ref += 1;
    send({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: String(ref) });
  }, 25000);

  return {
    socket,
    frames,
    join,
    close() {
      clearInterval(heartbeat);
      try {
        socket.close();
      } catch {
        /* already closed */
      }
    },
  };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function noTablePayload({ name, token, table, filter, perform }) {
  const client = connect(token);
  try {
    const change = filter
      ? { event: '*', schema: 'public', table, filter }
      : { event: '*', schema: 'public', table };
    const reply = await client.join(`probe:${stamp}:${Math.random().toString(36).slice(2, 8)}`, [change]);
    if (reply.status !== 'ok') {
      check(name, false, `subscription refused: ${reply.status} ${JSON.stringify(reply.response)}`);
      return;
    }
    if (perform) await perform();
    await sleep(2500);
    const frames = client.frames.slice();
    const leaks = frames.filter(isTablePayload);
    const absence = frames.filter((frame) =>
      JSON.stringify(frame.payload ?? {}).includes('Unable to subscribe'),
    );
    check(
      name,
      leaks.length === 0,
      leaks.length
        ? `${leaks.length} table payload(s): ${JSON.stringify(leaks).slice(0, 600)}`
        : `${absence.length} explicit not-published frame(s), 0 table payload(s)`,
    );
  } finally {
    client.close();
  }
}

async function incomingRequestId(viewer, sender) {
  const social = await rpc(viewer.token, 'geegle_list_social');
  const incoming = Array.isArray(social.data?.incoming) ? social.data.incoming : [];
  const request = incoming.find((entry) => entry.userId === sender.id);
  if (!request?.requestId) {
    throw new Error(`could not locate friend request: ${JSON.stringify(social.data).slice(0, 800)}`);
  }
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

console.log(`# Realtime transport probe against ${API} (Realtime 2.177.1, migration 0028)\n`);

const A = await account('pA');
const B = await account('pB');
const C = await account('pC');
const D = await account('pD');
check('four disposable accounts authenticate', Boolean(A.token && B.token && C.token && D.token));

await befriend(A, B);
const opened = await rpc(A.token, 'geegle_chat_open_dm', { p_other: B.id });
const dm = opened.data?.conversationId;
if (!dm) throw new Error(`could not open direct message: ${JSON.stringify(opened.data)}`);

const marker = `secret-${stamp}-${Math.random().toString(36).slice(2, 8)}`;
const sent = await rpc(A.token, 'geegle_chat_send', { p_conversation: dm, p_body: marker, p_reply_to: null });
if (!sent.ok) throw new Error(`send failed: ${JSON.stringify(sent.data)}`);
const messageId = sent.data?.messageId;

const send = (token, body) => rpc(token, 'geegle_chat_send', { p_conversation: dm, p_body: body, p_reply_to: null });

// The negative checks below only mean something if this listener can observe a
// published table at all. Publish one disposable, non-Geegle table with no
// private data, insert into it, require a frame naming it, then drop it.
console.log('# 0. Positive control: the listener can observe a published table');
const controlTable = 'probe_realtime_control';
const controlClient = connect(C.token);
try {
  sql(`drop table if exists public.${controlTable}`);
  sql(`create table public.${controlTable} (id integer primary key, note text)`);
  sql(`grant select on public.${controlTable} to authenticated`);
  sql(`alter publication supabase_realtime add table public.${controlTable}`);
  // Realtime caches publication membership; give it a beat to notice the new
  // table before joining, otherwise the control would fail for the wrong reason.
  await sleep(12000);
  const joined = await controlClient.join(
    `probe:${stamp}:control`,
    [{ event: '*', schema: 'public', table: controlTable }],
  );
  check('a published control table accepts a postgres_changes subscription', joined.status === 'ok', joined.status);
  await api(`/rest/v1/${controlTable}`, {
    method: 'POST',
    token: SERVICE,
    key: SERVICE,
    body: { id: 1, note: `control-${stamp}` },
  });
  let seen = null;
  for (let attempt = 0; attempt < 40 && !seen; attempt += 1) {
    await sleep(250);
    seen = controlClient.frames.find((frame) => isTablePayload(frame)) ?? null;
  }
  check('the control insert arrives as an observable table frame', Boolean(seen),
    seen ? JSON.stringify(seen.payload).slice(0, 180) : 'no frame');
} finally {
  controlClient.close();
  sql(`drop table if exists public.${controlTable}`);
}
check('no Geegle table is in the Realtime publication', publishedGeegleTables() === 0, `${publishedGeegleTables()} published`);

console.log('# 1. No Geegle table reaches account C (an uninvolved account)');
await noTablePayload({
  name: 'geegle_messages (unfiltered)',
  token: C.token,
  table: 'geegle_messages',
  perform: () => send(A.token, `${marker}-messages`),
});
await noTablePayload({
  name: 'geegle_messages (filtered to the private conversation)',
  token: C.token,
  table: 'geegle_messages',
  filter: `conversation_id=eq.${dm}`,
  perform: () => send(A.token, `${marker}-filtered`),
});
await noTablePayload({
  name: 'geegle_conversations',
  token: C.token,
  table: 'geegle_conversations',
  perform: () => send(A.token, `${marker}-conversations`),
});
await noTablePayload({
  name: 'geegle_conversation_members',
  token: C.token,
  table: 'geegle_conversation_members',
  perform: () => send(A.token, `${marker}-members`),
});
await noTablePayload({
  name: 'geegle_message_reactions',
  token: C.token,
  table: 'geegle_message_reactions',
  perform: () => rpc(B.token, 'geegle_chat_react', { p_message: messageId, p_emoji: 'thumbs_up' }),
});
await noTablePayload({
  name: 'geegle_message_receipts',
  token: C.token,
  table: 'geegle_message_receipts',
  perform: () => rpc(B.token, 'geegle_chat_acknowledge', { p_conversation: dm, p_seen: true }),
});
await noTablePayload({
  name: 'geegle_typing',
  token: C.token,
  table: 'geegle_typing',
  perform: () => rpc(A.token, 'geegle_chat_set_typing', { p_conversation: dm, p_typing: true }),
});
await noTablePayload({
  name: 'geegle_friend_requests',
  token: C.token,
  table: 'geegle_friend_requests',
  perform: async () => {
    await rpc(B.token, 'geegle_remove_friend', { p_other: A.id });
    await rpc(A.token, 'geegle_send_friend_request', { p_recipient: B.id });
  },
});
await noTablePayload({
  name: 'geegle_friendships',
  token: C.token,
  table: 'geegle_friendships',
  perform: async () => {
    const pending = await incomingRequestId(B, A);
    await rpc(B.token, 'geegle_respond_friend_request', { p_request: pending, p_accept: true });
  },
});
await noTablePayload({
  name: 'geegle_notifications',
  token: C.token,
  table: 'geegle_notifications',
  perform: async () => {
    await rpc(B.token, 'geegle_remove_friend', { p_other: A.id });
    await rpc(A.token, 'geegle_send_friend_request', { p_recipient: B.id });
  },
});

console.log('\n# 2. The publication is silent even for an authorized member');
await noTablePayload({
  name: 'A (a conversation member) receives no table payload',
  token: A.token,
  table: 'geegle_messages',
  perform: () => send(B.token, `${marker}-from-b`),
});
await noTablePayload({
  name: 'an UPDATE (edit) produces no table payload',
  token: A.token,
  table: 'geegle_messages',
  perform: () => rpc(A.token, 'geegle_chat_edit', { p_message: messageId, p_body: `${marker}-edited` }),
});
const extra = await send(A.token, `${marker}-to-unsend`);
await noTablePayload({
  name: 'a DELETE (unsend) produces no table payload',
  token: A.token,
  table: 'geegle_messages',
  perform: () => rpc(A.token, 'geegle_chat_unsend', { p_message: extra.data?.messageId }),
});

console.log('\n# 3. Authenticated private notification hints');
const ownTopic = `geegle:notifications:${A.id}`;
const hintClient = connect(A.token);
const hintReply = await hintClient.join(ownTopic, [], { privateChannel: true });
check('A joins its own private notification topic', hintReply.status === 'ok', `status ${hintReply.status} ${JSON.stringify(hintReply.response)}`);

const foreign = connect(C.token);
const foreignReply = await foreign.join(ownTopic, [], { privateChannel: true });
check(
  'C is refused at join time on A’s notification topic',
  foreignReply.status !== 'ok' && /unauthori[sz]ed/i.test(JSON.stringify(foreignReply.response)),
  `${foreignReply.status} ${JSON.stringify(foreignReply.response)}`,
);
foreign.close();

const otherTopic = connect(A.token);
const otherReply = await otherTopic.join(`geegle:notifications:${C.id}`, [], { privateChannel: true });
check(
  'A is refused on C’s notification topic (the topic name is not authorization)',
  otherReply.status !== 'ok' && /unauthori[sz]ed/i.test(JSON.stringify(otherReply.response)),
  `${otherReply.status} ${JSON.stringify(otherReply.response)}`,
);
otherTopic.close();

// Produce a real notification for A. C is uninvolved, so there is no reverse
// request to collapse it into a duplicate. The notification row is created by
// the real RPC/trigger path, not inserted by the probe.
const requestedAt = Date.now();
const request = await rpc(C.token, 'geegle_send_friend_request', { p_recipient: A.id });
check('a real friend request is accepted by the server', request.ok, `status ${request.status}`);
await sleep(2500);
const hints = hintClient.frames.filter((frame) => frame.payload?.event === 'geegle_notification');
const payload = hints[0]?.payload?.payload;
check('A receives one private notification hint', hints.length === 1, `${hints.length} hint(s)`);
check(
  'the hint carries timing only (no user, conversation, message or body)',
  Boolean(payload) &&
    Object.keys(payload).every((key) => key === 'at' || key === 'id') &&
    !JSON.stringify(payload).includes(marker) &&
    !JSON.stringify(payload).includes(A.id) &&
    !JSON.stringify(payload).includes(B.id) &&
    !JSON.stringify(payload).includes(dm),
  JSON.stringify(payload ?? null),
);
const latency = hints[0] ? hints[0].at - requestedAt : null;
check('hint delivery latency is under three seconds', latency !== null && latency < 3000, `${latency} ms`);

console.log('\n# 4. Authenticated private social hints');
const ownSocial = `geegle:social:${A.id}`;
const socialClient = connect(A.token);
const socialReply = await socialClient.join(ownSocial, [], { privateChannel: true });
check('A joins its own private social topic', socialReply.status === 'ok', `status ${socialReply.status}`);
const bannedSocial = connect(C.token);
const bannedSocialReply = await bannedSocial.join(ownSocial, [], { privateChannel: true });
check(
  'C is refused at join time on A’s social topic',
  bannedSocialReply.status !== 'ok' && /unauthori[sz]ed/i.test(JSON.stringify(bannedSocialReply.response)),
  `${bannedSocialReply.status} ${JSON.stringify(bannedSocialReply.response)}`,
);
bannedSocial.close();
const reverseSocial = connect(A.token);
const reverseSocialReply = await reverseSocial.join(`geegle:social:${C.id}`, [], { privateChannel: true });
check(
  'A is refused on C’s social topic (the topic name is not authorization)',
  reverseSocialReply.status !== 'ok' && /unauthori[sz]ed/i.test(JSON.stringify(reverseSocialReply.response)),
  `${reverseSocialReply.status} ${JSON.stringify(reverseSocialReply.response)}`,
);
reverseSocial.close();

const socialAt = Date.now();
const socialRequest = await rpc(D.token, 'geegle_send_friend_request', { p_recipient: A.id });
check('a real friend request from a fourth account is accepted', socialRequest.ok, `status ${socialRequest.status}`);
await sleep(2500);
const socialHints = socialClient.frames.filter((frame) => frame.payload?.event === 'geegle_social');
const socialPayload = socialHints[0]?.payload?.payload;
check('A receives one private social hint', socialHints.length === 1, `${socialHints.length} hint(s)`);
const socialRequestId = socialRequest.data?.requestId ?? socialRequest.data?.id ?? null;
check(
  'the social hint names no account, request or message',
  Boolean(socialPayload) &&
    Object.keys(socialPayload).every((key) => key === 'at' || key === 'id') &&
    !JSON.stringify(socialPayload).includes(A.id) &&
    !JSON.stringify(socialPayload).includes(D.id) &&
    !JSON.stringify(socialPayload).includes(dm) &&
    (!socialRequestId || !JSON.stringify(socialPayload).includes(socialRequestId)),
  JSON.stringify(socialPayload ?? null),
);
const socialLatency = socialHints[0] ? socialHints[0].at - socialAt : null;
check('social hint latency is under three seconds', socialLatency !== null && socialLatency < 3000, `${socialLatency} ms`);
socialClient.close();

console.log('\n# 5. Reconnect and invalid session');
hintClient.close();
await sleep(400);
const reconnected = connect(A.token);
const rejoin = await reconnected.join(ownTopic, [], { privateChannel: true });
check('A can rejoin its private topic after a disconnect', rejoin.status === 'ok', rejoin.status);
reconnected.close();

const invalid = connect('invalid.jwt.for.probe');
const invalidReply = await invalid.join(ownTopic, [], { privateChannel: true });
check(
  'an invalid session cannot join the private topic',
  invalidReply.status !== 'ok',
  `${invalidReply.status} ${JSON.stringify(invalidReply.response)}`,
);
invalid.close();

console.log('\n# 6. Direct table reads with C’s token');
for (const table of [
  'geegle_messages',
  'geegle_message_reactions',
  'geegle_message_receipts',
  'geegle_typing',
  'geegle_notifications',
  'geegle_friend_requests',
  'geegle_friendships',
]) {
  const read = await api(`/rest/v1/${table}?select=*&limit=100`, { token: C.token });
  const rows = Array.isArray(read.data) ? read.data : [];
  const foreign =
    table === 'geegle_messages'
      ? rows.filter((row) => String(row.body ?? '').includes(marker))
      : table === 'geegle_notifications'
        ? rows.filter((row) => row.user_id !== C.id)
        : table === 'geegle_message_reactions' || table === 'geegle_message_receipts'
          ? rows.filter((row) => row.message_id === messageId)
          : table === 'geegle_friend_requests'
            ? rows.filter((row) => row.sender_id !== C.id && row.recipient_id !== C.id)
            : table === 'geegle_friendships'
              ? rows.filter((row) => row.user_low !== C.id && row.user_high !== C.id)
              : rows;
  check(
    `C’s direct read of ${table} exposes no foreign private row`,
    read.status === 403 || foreign.length === 0,
    `status ${read.status}, ${rows.length} row(s), ${foreign.length} foreign`,
  );
}

check('no Geegle table frame was observed by any probe socket', observedTableFrames.length === 0,
  `${observedTableFrames.length} table frame(s)`);
check('the publication is still free of Geegle tables after the probe', publishedGeegleTables() === 0,
  `${publishedGeegleTables()} published`);

console.log(`\n${leaks === 0 ? 'SECURE' : 'LEAK'}  ${results.length - leaks}/${results.length} checks passed`);
process.exit(leaks === 0 ? 0 : 1);
