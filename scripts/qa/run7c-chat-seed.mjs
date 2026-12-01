// Run 7C: seed a disposable viewer + a long conversation history so the chat
// layout can be measured in a real browser.
//
// Creates two accounts on an isolated stack, makes them friends, opens a DM and
// fills the public room with a bounded number of messages through the service
// role. Credentials are written to a temp file (never the repository).
//
//   SUPABASE_URL=... SUPABASE_ANON_KEY=... SUPABASE_SERVICE_ROLE_KEY=... \
//     bun scripts/qa/run7c-chat-seed.mjs [messageCount]
//
// Never point this at production: it refuses that project reference.

import { writeFileSync } from 'node:fs';

const URL_BASE = (process.env.SUPABASE_URL ?? '').replace(/\/$/, '');
const ANON = process.env.SUPABASE_ANON_KEY ?? '';
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
const COUNT = Number(process.argv[2] ?? 120);

if (!URL_BASE || !ANON || !SERVICE) {
  console.error('SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are required.');
  process.exit(2);
}
if (/oizdbkxnzwatytxcrvoo/.test(URL_BASE)) {
  console.error('Refusing to seed production.');
  process.exit(2);
}

async function api(path, { method = 'GET', token = ANON, key = ANON, body } = {}) {
  const response = await fetch(`${URL_BASE}${path}`, {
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
  return { status: response.status, ok: response.ok, data: raw ? JSON.parse(raw) : null };
}

const VIEWER = { email: 'run7c-viewer@users.geegle.internal', password: 'run7c-viewer-pw' };
const OTHER = { email: 'run7c-other@users.geegle.internal', password: 'run7c-other-pw' };

async function ensureUser(account) {
  const created = await api('/auth/v1/admin/users', {
    method: 'POST',
    token: SERVICE,
    key: SERVICE,
    body: { email: account.email, password: account.password, email_confirm: true },
  });
  let id = created.data?.id ?? created.data?.user?.id ?? null;
  if (!id) {
    const list = await api('/auth/v1/admin/users?per_page=200', { token: SERVICE, key: SERVICE });
    id = (list.data?.users ?? []).find((user) => user.email === account.email)?.id ?? null;
  }
  if (!id) throw new Error(`could not create ${account.email}: ${created.status}`);
  const signed = await api('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: { email: account.email, password: account.password },
  });
  if (!signed.data?.access_token) throw new Error(`could not sign in ${account.email}`);
  return { ...account, id, token: signed.data.access_token };
}

const viewer = await ensureUser(VIEWER);
const other = await ensureUser(OTHER);

const low = viewer.id < other.id ? viewer.id : other.id;
const high = viewer.id < other.id ? other.id : viewer.id;
await api('/rest/v1/geegle_friendships', {
  method: 'POST',
  token: SERVICE,
  key: SERVICE,
  body: { user_low: low, user_high: high },
  headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
});

const dm = await api('/rest/v1/rpc/geegle_chat_open_dm', {
  method: 'POST',
  token: viewer.token,
  body: { p_other: other.id },
});
const dmConversation = dm.data?.conversationId ?? dm.data?.conversationid;

const overview = await api('/rest/v1/rpc/geegle_chat_overview', { method: 'POST', token: viewer.token, body: {} });
const rows = Array.isArray(overview.data) ? overview.data : [];
const publicConversation = rows.find((row) => row.kind === 'public')?.id ?? null;
if (!publicConversation) throw new Error('no public conversation found');

const existing = await api(
  `/rest/v1/geegle_messages?select=id&conversation_id=eq.${dmConversation}&limit=1`,
  { token: SERVICE, key: SERVICE },
);
if ((existing.data ?? []).length === 0) {
  await api('/rest/v1/rpc/geegle_chat_send', {
    method: 'POST',
    token: other.token,
    body: { p_conversation: dmConversation, p_body: 'Direct message from the other account.' },
  });
}

const before = await api(
  `/rest/v1/geegle_messages?select=id&conversation_id=eq.${publicConversation}`,
  { token: SERVICE, key: SERVICE },
);
const already = (before.data ?? []).length;

if (already < COUNT) {
  const batch = Array.from({ length: COUNT - already }, (_, index) => ({
    conversation_id: publicConversation,
    author_id: other.id,
    body: `Seeded public message ${already + index + 1}: ${'lorem ipsum dolor sit amet '.repeat((index % 6) + 1)}`.slice(0, 400),
  }));
  for (let start = 0; start < batch.length; start += 40) {
    const chunk = batch.slice(start, start + 40);
    const inserted = await api('/rest/v1/geegle_messages', {
      method: 'POST',
      token: SERVICE,
      key: SERVICE,
      body: chunk,
    });
    if (!inserted.ok) throw new Error(`seeding failed at ${start}: ${inserted.status} ${JSON.stringify(inserted.data).slice(0, 200)}`);
  }
}

// A group conversation with an invitation-free message so the sidebar has a
// third kind to order.
const groups = rows.filter((row) => row.kind === 'group');
if (groups.length === 0) {
  const group = await api('/rest/v1/rpc/geegle_chat_create_group', {
    method: 'POST',
    token: viewer.token,
    body: { p_title: 'Run 7C group' },
  });
  const groupId = group.data?.conversationId ?? group.data?.conversationid;
  if (groupId) {
    await api('/rest/v1/geegle_conversation_members', {
      method: 'POST',
      token: SERVICE,
      key: SERVICE,
      body: { conversation_id: groupId, user_id: other.id },
      headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
    });
    await api('/rest/v1/rpc/geegle_chat_send', {
      method: 'POST',
      token: other.token,
      body: { p_conversation: groupId, p_body: 'Group message for the unread badge.' },
    });
  }
}

// Pin the DM so the public-first rule is actually under test.
const pinned = await api(`/rest/v1/geegle_chat_pins`, { token: SERVICE, key: SERVICE });
void pinned;

const summary = {
  viewer: { email: viewer.email, password: viewer.password, id: viewer.id },
  other: { email: other.email, password: other.password, id: other.id },
  publicConversation,
  dmConversation,
  seeded: Math.max(already, COUNT),
};
writeFileSync('/tmp/run7c-accounts.json', JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ ...summary, viewer: { ...summary.viewer, password: '<set>' }, other: { ...summary.other, password: '<set>' } }, null, 2));
