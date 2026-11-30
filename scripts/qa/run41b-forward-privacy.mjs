// Run 4.1b forwarded-preview privacy.
//
// A forwarded message must degrade to a bare placeholder once the reader is no
// longer entitled to the source: no body, and none of the identifying metadata
// (source message id, source conversation id, original author, original time).
// The same pointer must also be unreadable through a direct table select.
//
// Usage: `bun scripts/qa/run41b-forward-privacy.mjs` (local stack on 55432).

import { SQL } from 'bun';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const env = Object.fromEntries(
  readFileSync('.env.qa.local', 'utf8')
    .split('\n')
    .filter((line) => line.includes('='))
    .map((line) => [line.slice(0, line.indexOf('=')).trim(), line.slice(line.indexOf('=') + 1).trim()]),
);
const URL_ = env.VITE_SUPABASE_URL;
const KEY = env.VITE_SUPABASE_ANON_KEY;
const sql = new SQL(process.env.GEEGLE_DB_URL ?? 'postgres://postgres:postgres@127.0.0.1:55432/postgres');

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures += 1;
}

const tag = () => `p${Date.now().toString(36).slice(-5)}${Math.floor(Math.random() * 1e3)}`;
const password = 'Forward-privacy-1';

async function account(label) {
  const username = `${label}${tag()}`.slice(0, 24);
  const client = createClient(URL_, KEY, { auth: { persistSession: false } });
  const { data, error } = await client.auth.signUp({
    email: `${username}@users.geegle.internal`,
    password,
  });
  if (error) throw error;
  await sql`
    insert into public.geegle_profiles (id, username) values (${data.user.id}, ${username})
    on conflict (id) do update set username = excluded.username`;
  return { id: data.user.id, username, client };
}

const rpc = async (client, name, args) => {
  const { data, error } = await client.rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message}`);
  return data;
};

async function befriend(a, b) {
  await rpc(a.client, 'geegle_send_friend_request', { p_recipient: b.id });
  const pending = await sql`
    select id from public.geegle_friend_requests
    where sender_id = ${a.id} and recipient_id = ${b.id} and status = 'pending'
    order by created_at desc limit 1`;
  await rpc(b.client, 'geegle_respond_friend_request', { p_request: pending[0].id, p_accept: true });
}

const messages = (client, conversation) =>
  rpc(client, 'geegle_chat_messages', { p_conversation: conversation, p_limit: 50 });

const forwards = (list) =>
  (list ?? []).filter((entry) => entry.forwarded).map((entry) => entry.forwarded);

try {
  const [a, b] = await Promise.all([account('fpa'), account('fpb')]);
  await befriend(a, b);

  const overview = await rpc(a.client, 'geegle_chat_overview', {});
  const publicId = overview.find((c) => c.kind === 'public').id;
  const dm = await rpc(a.client, 'geegle_chat_open_dm', { p_other: b.id });

  const sent = await rpc(a.client, 'geegle_chat_send', {
    p_conversation: publicId,
    p_body: `source ${tag()}`,
  });
  await rpc(a.client, 'geegle_chat_forward', { p_message: sent.messageId, p_conversation: dm.conversationId });

  // --- authorised reader sees the source ----------------------------------
  {
    const list = await messages(b.client, dm.conversationId);
    const [forwarded] = forwards(list);
    check('an authorised reader gets an available preview', forwarded?.available === true, JSON.stringify(forwarded));
    check(
      'an authorised reader gets the source metadata',
      Boolean(forwarded?.messageId && forwarded?.conversationId && forwarded?.authorName && forwarded?.createdAt),
    );
    const body = (list ?? []).find((entry) => entry.forwarded)?.body;
    check('an authorised reader gets the source text', typeof body === 'string' && body.startsWith('source '));
  }

  // --- unsent source loses body and metadata ------------------------------
  await rpc(a.client, 'geegle_chat_unsend', { p_message: sent.messageId });
  {
    const list = await messages(b.client, dm.conversationId);
    const entry = (list ?? []).find((item) => item.forwarded);
    const forwarded = entry?.forwarded ?? {};
    check('an unsent source withholds the text', entry?.body === null, String(entry?.body));
    check('an unsent source reports itself unavailable', forwarded.available === false);
    check(
      'an unsent source leaks no id, conversation, author or time',
      !('messageId' in forwarded) && !('conversationId' in forwarded) && !('authorName' in forwarded) && !('createdAt' in forwarded),
      JSON.stringify(forwarded),
    );
  }

  // --- delete-for-me on the source hides it from that reader --------------
  const [c, d] = await Promise.all([account('fpc'), account('fpd')]);
  await befriend(c, d);
  const dm2 = await rpc(c.client, 'geegle_chat_open_dm', { p_other: d.id });
  const sent2 = await rpc(c.client, 'geegle_chat_send', { p_conversation: publicId, p_body: `hidden ${tag()}` });
  await rpc(c.client, 'geegle_chat_forward', { p_message: sent2.messageId, p_conversation: dm2.conversationId });
  await rpc(d.client, 'geegle_chat_hide', { p_message: sent2.messageId });
  {
    const list = await messages(d.client, dm2.conversationId);
    const forwarded = ((list ?? []).find((item) => item.forwarded)?.forwarded) ?? {};
    check('delete-for-me on the source withholds it through the forward', forwarded.available === false, JSON.stringify(forwarded));
    check('delete-for-me leaks no source metadata', !('messageId' in forwarded) && !('authorName' in forwarded) && !('createdAt' in forwarded));
  }

  // --- leaving a group revokes the source and its metadata ----------------
  const [e, f] = await Promise.all([account('fpe'), account('fpf')]);
  await befriend(e, f);
  const group = await rpc(e.client, 'geegle_chat_create_group', { p_title: `grp ${tag()}` });
  await rpc(e.client, 'geegle_chat_invite', { p_conversation: group.conversationId, p_user: f.id });
  // Since Run 4.3A an invitation creates membership only after acceptance.
  const invitations = await rpc(f.client, 'geegle_group_invitations');
  const pending = (invitations ?? []).find((entry) => entry.conversationId === group.conversationId);
  if (!pending) throw new Error('group invitation missing');
  await rpc(f.client, 'geegle_group_invitation_respond', {
    p_invitation: pending.invitationId,
    p_accept: true,
  });
  const groupDm = await rpc(f.client, 'geegle_chat_open_dm', { p_other: e.id });
  const groupMsg = await rpc(e.client, 'geegle_chat_send', { p_conversation: group.conversationId, p_body: `group ${tag()}` });
  // f is a member of the group, so forwarding group -> DM is allowed for e (recipient f is a member).
  await rpc(e.client, 'geegle_chat_forward', { p_message: groupMsg.messageId, p_conversation: groupDm.conversationId });

  {
    const list = await messages(f.client, groupDm.conversationId);
    const forwarded = ((list ?? []).find((item) => item.forwarded)?.forwarded) ?? {};
    check('a group forward starts available to a member', forwarded.available === true, JSON.stringify(forwarded));
  }
  await rpc(f.client, 'geegle_chat_leave_group', { p_conversation: group.conversationId });
  {
    const list = await messages(f.client, groupDm.conversationId);
    const entry = (list ?? []).find((item) => item.forwarded);
    const forwarded = entry?.forwarded ?? {};
    check('losing group membership withholds the text', entry?.body === null, String(entry?.body));
    check('losing group membership reports the source unavailable', forwarded.available === false);
    check(
      'losing group membership leaks no source metadata',
      !('messageId' in forwarded) && !('conversationId' in forwarded) && !('authorName' in forwarded) && !('createdAt' in forwarded),
      JSON.stringify(forwarded),
    );
  }

  // --- blocking refuses new forwards into that direct conversation -------
  {
    const [g, h] = await Promise.all([account('fpg'), account('fph')]);
    await befriend(g, h);
    const group = await rpc(g.client, 'geegle_chat_create_group', { p_title: `blk ${tag()}` });
    await rpc(g.client, 'geegle_chat_invite', { p_conversation: group.conversationId, p_user: h.id });
    const invitations = await rpc(h.client, 'geegle_group_invitations');
    const pending = (invitations ?? []).find((entry) => entry.conversationId === group.conversationId);
    await rpc(h.client, 'geegle_group_invitation_respond', { p_invitation: pending.invitationId, p_accept: true });
    const source = await rpc(g.client, 'geegle_chat_send', { p_conversation: group.conversationId, p_body: `blocked ${tag()}` });
    const dm = await rpc(g.client, 'geegle_chat_open_dm', { p_other: h.id });

    await rpc(h.client, 'geegle_block_user', { p_other: g.id });
    let refused = null;
    try {
      await rpc(g.client, 'geegle_chat_forward', { p_message: source.messageId, p_conversation: dm.conversationId });
    } catch (error) {
      refused = String(error.message ?? error);
    }
    // A blocked DM is no longer readable, so the refusal deliberately reports
    // conversation_not_found rather than disclosing that the thread exists.
    check(
      'forwarding into a blocked direct conversation is refused',
      Boolean(refused && /not_friends|forward_not_allowed|conversation_not_found/.test(refused)),
      refused ?? 'forward accepted',
    );
    const rows = await sql`
      select count(*)::int as total from public.geegle_messages
      where conversation_id = ${dm.conversationId} and forwarded_from = ${source.messageId}`;
    check('a refused forward stores no pointer', rows[0].total === 0, `${rows[0].total} rows`);
  }

  // --- direct table access cannot read the pointer ------------------------
  {
    const { data, error } = await f.client.from('geegle_messages').select('id, forwarded_from').limit(5);
    check(
      'a direct select cannot read the forwarded pointer',
      Boolean(error) || !(data ?? []).some((row) => 'forwarded_from' in row),
      error?.message ?? 'no error but column withheld',
    );
  }

  console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL FORWARD PRIVACY CHECKS PASSED');
} finally {
  await sql.end();
}

process.exit(failures ? 1 : 0);
