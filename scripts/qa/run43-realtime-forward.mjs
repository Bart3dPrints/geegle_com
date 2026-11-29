// Run 4.3: forwarding privacy over Realtime, not just on the next read.
//
// Uses two disposable accounts on the local stack (`.env.qa.local`), a real
// friendship, a real public message, a real forward into a DM, and a live
// Supabase Realtime subscription as the recipient. It asserts:
//   1. the forward INSERT payload contains no `forwarded_from` (source id);
//   2. the forward stores no copied body;
//   3. the recipient sees the preview while entitled;
//   4. after the author unsends the source, Realtime announces a destination
//      conversation change, and the refreshed preview is only `{available:false}`
//      with no message id, conversation id, author or timestamp;
//   5. after an edit the refreshed preview shows the new text;
//   6. after the recipient deletes the source for themselves, the same
//      placeholder appears and no identifying metadata remains.
//
// Usage: start the dev API (proxy) and run with Bun.

import { readFileSync } from 'node:fs';
import { SQL } from 'bun';
import { createClient } from '@supabase/supabase-js';

const env = Object.fromEntries(
  readFileSync('.env.qa.local', 'utf8')
    .split('\n')
    .filter((line) => line.includes('='))
    .map((line) => [line.slice(0, line.indexOf('=')).trim(), line.slice(line.indexOf('=') + 1).trim()]),
);
const DB_URL = process.env.GEEGLE_DB_URL ?? 'postgres://postgres:postgres@127.0.0.1:55432/postgres';
const sql = new SQL(DB_URL);

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures += 1;
};

const tag = () => `f${Date.now().toString(36).slice(-6)}${Math.floor(Math.random() * 100)}`;

async function account(label) {
  const username = `${label}${tag()}`.slice(0, 24);
  const client = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, {
    auth: { persistSession: false },
  });
  const { data, error } = await client.auth.signUp({
    email: `${username}@users.geegle.internal`,
    password: 'Forward-check-1',
  });
  if (error) throw error;
  await sql`
    insert into public.geegle_profiles (id, username) values (${data.user.id}, ${username})
    on conflict (id) do update set username = excluded.username`;
  return { id: data.user.id, username, client };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(predicate, timeout = 12_000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (predicate()) return true;
    await wait(150);
  }
  return false;
}

const messages = (data) => (Array.isArray(data) ? data : []);

try {
  const a = await account('fa');
  const aSession = (await a.client.auth.getSession()).data.session;
  const b = await account('fb');
  const bSession = (await b.client.auth.getSession()).data.session;
  if (bSession) b.client.realtime.setAuth(bSession.access_token);

  await sql`
    insert into public.geegle_friendships (user_low, user_high)
    values (least(${a.id}::uuid, ${b.id}::uuid), greatest(${a.id}::uuid, ${b.id}::uuid))
    on conflict (user_low, user_high) do update set removed_at = null`;

  const [{ id: publicRoom }] = await sql`select id from public.geegle_conversations where kind = 'public' limit 1`;
  const opened = await a.client.rpc('geegle_chat_open_dm', { p_other: b.id });
  check('a DM opens between the friends', !opened.error, opened.error?.message ?? '');
  const dm = opened.data?.conversationId ?? opened.data?.conversation_id;
  check('the DM id is present', typeof dm === 'string' && dm.length === 36, String(dm));

  const sent = await a.client.rpc('geegle_chat_send', {
    p_conversation: publicRoom,
    p_body: 'forward source text',
  });
  check('the public source message is created', !sent.error, sent.error?.message ?? '');
  const [{ id: sourceId }] = await sql`
    select id from public.geegle_messages
    where conversation_id = ${publicRoom} and author_id = ${a.id}
    order by created_at desc limit 1`;

  // Recipient subscribes before the forward is created.
  const inserts = [];
  const conversationUpdates = [];
  let messageSubscribed = false;
  // This local Realtime build returns empty row bodies when one client carries
  // more than one logical subscription, so each phase uses a single channel.
  const messageChannel = b.client
    .channel(`forward-messages-${tag()}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'geegle_messages' }, (payload) => {
      inserts.push(payload.new);
    })
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') messageSubscribed = true;
    });
  await waitFor(() => messageSubscribed, 10_000);
  // Give Realtime a moment to register the row filter subscription after the
  // socket reports SUBSCRIBED; the first event can otherwise race the setup.
  await wait(3000);

  const forwarded = await a.client.rpc('geegle_chat_forward', {
    p_message: sourceId,
    p_conversation: dm,
  });
  check('the source is forwarded into the DM', !forwarded.error, forwarded.error?.message ?? '');
  await waitFor(() => inserts.some((row) => row.conversation_id === dm));
  const payload = inserts.find((row) => row.conversation_id === dm);
  const [{ id: forwardedId }] = await sql`
    select id from public.geegle_messages
    where conversation_id = ${dm} and forwarded_from = ${sourceId}
    order by created_at desc limit 1`;
  check('Realtime delivered the forwarded message', Boolean(payload));
  check(
    'the Realtime payload contains no source message id',
    payload ? !('forwarded_from' in payload) : false,
    payload ? Object.keys(payload).sort().join(',') : 'no payload',
  );
  check('the forward carries no copied body', payload ? payload.body === '' : false, JSON.stringify(payload?.body));

  const readForward = async () =>
    messages((await b.client.rpc('geegle_chat_messages', { p_conversation: dm })).data).find(
      (message) => message.id === forwardedId,
    );

  const available = await readForward();
  check('the entitled recipient sees the source text', available?.body === 'forward source text', String(available?.body));
  check('the entitled recipient sees the source metadata', available?.forwarded?.available === true);
  check('the entitled preview names the source message', typeof available?.forwarded?.messageId === 'string');

  await b.client.removeChannel(messageChannel);

  // Now listen for the destination conversation refresh on its own channel.
  let conversationSubscribed = false;
  const bConversations = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, {
    auth: { persistSession: false },
  });
  if (bSession) {
    await bConversations.auth.setSession({
      access_token: bSession.access_token,
      refresh_token: bSession.refresh_token,
    });
    bConversations.realtime.setAuth(bSession.access_token);
  }
  const conversationChannel = bConversations
    .channel(`forward-conversations-${tag()}`)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'geegle_conversations' }, (payload) => {
      conversationUpdates.push(payload.new);
    })
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') conversationSubscribed = true;
    });
  await waitFor(() => conversationSubscribed, 10_000);
  await wait(3000);

  const unsent = await a.client.rpc('geegle_chat_unsend', { p_message: sourceId });
  check('the author can unsend the source', !unsent.error, unsent.error?.message ?? '');
  const refreshed = await waitFor(() => conversationUpdates.some((row) => row.id === dm));
  check('Realtime announces a change in the destination conversation', refreshed, `${conversationUpdates.length} updates`);
  const conversationPayload = conversationUpdates.find((row) => row.id === dm);
  check(
    'the conversation refresh carries no source pointer',
    conversationPayload ? !('forwarded_from' in conversationPayload) : true,
    conversationPayload ? Object.keys(conversationPayload).sort().join(',') : 'none',
  );

  const hidden = await readForward();
  check('the unsent source is no longer readable through the forward', hidden?.body === null, String(hidden?.body));
  check('only the unavailable placeholder remains', hidden?.forwarded?.available === false);
  check(
    'the placeholder has no identifying metadata',
    hidden?.forwarded ? Object.keys(hidden.forwarded).sort().join(',') === 'available' : false,
    hidden?.forwarded ? Object.keys(hidden.forwarded).sort().join(',') : 'none',
  );

  // --- edit propagates while the source exists ---------------------------
  const second = await a.client.rpc('geegle_chat_send', {
    p_conversation: publicRoom,
    p_body: 'first wording',
  });
  check('a second source message is created', !second.error);
  const [{ id: secondId }] = await sql`
    select id from public.geegle_messages
    where conversation_id = ${publicRoom} and author_id = ${a.id} and body = 'first wording'
    order by created_at desc limit 1`;
  const forward2 = await a.client.rpc('geegle_chat_forward', { p_message: secondId, p_conversation: dm });
  check('the second source is forwarded', !forward2.error, forward2.error?.message ?? '');
  const edited = await a.client.rpc('geegle_chat_edit', { p_message: secondId, p_body: 'edited wording' });
  check('the author can edit the source', !edited.error, edited.error?.message ?? '');
  const afterEdit = messages((await b.client.rpc('geegle_chat_messages', { p_conversation: dm })).data)
    .find((message) => message.forwarded?.messageId === secondId);
  check('an edit is reflected in the forward', afterEdit?.body === 'edited wording', String(afterEdit?.body));

  // --- delete for me removes the preview for that reader only ------------
  const hide = await b.client.rpc('geegle_chat_hide', { p_message: secondId });
  check('the recipient hides the source for themselves', !hide.error, hide.error?.message ?? '');
  const afterHide = messages((await b.client.rpc('geegle_chat_messages', { p_conversation: dm })).data)
    .find((message) => message.forwarded?.available === false && message.id === afterEdit?.id);
  check('the hidden source resolves to the placeholder for that reader', Boolean(afterHide));
  check(
    'the placeholder still names nothing',
    afterHide?.forwarded ? Object.keys(afterHide.forwarded).sort().join(',') === 'available' : false,
  );

  // --- the publisher cannot be talked into carrying the pointer ----------
  const publication = await sql`
    select count(*)::int as still_published
    from pg_publication_rel pr
    join pg_class c on c.oid = pr.prrelid
    join pg_namespace n on n.oid = c.relnamespace
    join unnest(pr.prattrs) as u(attnum) on true
    join pg_attribute att on att.attrelid = c.oid and att.attnum = u.attnum
    where pr.prpubid = (select oid from pg_publication where pubname = 'supabase_realtime')
      and n.nspname = 'public' and c.relname = 'geegle_messages'
      and att.attname = 'forwarded_from'`;
  check('the publication does not include forwarded_from', Number(publication[0].still_published) === 0);

  await bConversations.removeChannel(conversationChannel);
  console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL REALTIME FORWARDING CHECKS PASSED');
} finally {
  await sql.close().catch(() => {});
}

process.exit(failures ? 1 : 0);
