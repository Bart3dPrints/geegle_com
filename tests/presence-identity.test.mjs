// Authenticated presence must be counted from the database identity, not from
// a client-chosen Realtime key.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { SQL } from 'bun';
import { createClient } from '@supabase/supabase-js';

// This suite talks to a real local Supabase/Postgres fixture. Without the QA
// env file it reports a visible skip rather than pretending to have passed.
const QA_ENV_FILE = '.env.qa.local';
const hasQaEnv = existsSync(QA_ENV_FILE);
const suite = hasQaEnv
  ? test
  : (name) =>
      test(name, { skip: `${QA_ENV_FILE} is absent, so the live presence suite did not run` }, () => {});

const env = Object.fromEntries(
  (hasQaEnv ? readFileSync(QA_ENV_FILE, 'utf8') : '')
    .split('\n')
    .filter((line) => line.includes('='))
    .map((line) => [line.slice(0, line.indexOf('=')).trim(), line.slice(line.indexOf('=') + 1).trim()]),
);
const URL_ = env.VITE_SUPABASE_URL;
const KEY = env.VITE_SUPABASE_ANON_KEY;
const sql = new SQL(
  env.GEEGLE_DB_URL ?? process.env.GEEGLE_DB_URL ?? 'postgres://postgres:postgres@127.0.0.1:55432/postgres'
);

const tag = () => `p${Date.now().toString(36).slice(-5)}${Math.floor(Math.random() * 1e3)}`;

async function account(label) {
  const username = `${label}${tag()}`.slice(0, 24);
  const client = createClient(URL_, KEY, { auth: { persistSession: false } });
  const { data, error } = await client.auth.signUp({
    email: `${username}@users.geegle.internal`,
    password: 'Presence-check-1',
  });
  if (error) throw error;
  // GoTrue can answer the signup before its auth.users transaction is visible
  // to another connection. Wait for the row, bounded, instead of failing the
  // whole test on that commit race.
  for (let attempt = 0; ; attempt += 1) {
    const seen = await sql`select 1 from auth.users where id = ${data.user.id}`;
    if (seen.length > 0) break;
    if (attempt >= 60) throw new Error(`auth user ${data.user.id} never became visible`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  await sql`
    insert into public.geegle_profiles (id, username) values (${data.user.id}, ${username})
    on conflict (id) do update set username = excluded.username`;
  return { id: data.user.id, client };
}

suite('a heartbeat writes the verified account, and one account counts once', async () => {
  const a = await account('pa');
  await sql`delete from public.geegle_presence`;
  const first = await a.client.rpc('geegle_presence_ping');
  assert.equal(first.error, null);
  await a.client.rpc('geegle_presence_ping');
  const rows = await sql`select user_id from public.geegle_presence`;
  assert.equal(rows.length, 1, 'two heartbeats from one account leave one row');
  assert.equal(rows[0].user_id, a.id, 'the row is keyed by the authenticated id');
  assert.equal(Number(first.data.authenticated), 1);
});

suite('two accounts count as two authenticated visitors', async () => {
  const [a, b] = await Promise.all([account('pb'), account('pc')]);
  await sql`delete from public.geegle_presence`;
  await a.client.rpc('geegle_presence_ping');
  const second = await b.client.rpc('geegle_presence_ping');
  assert.equal(Number(second.data.authenticated), 2);
});

suite('the count is readable by guests and lists nobody', async () => {
  const guest = createClient(URL_, KEY, { auth: { persistSession: false } });
  const { data, error } = await guest.rpc('geegle_visitor_count');
  assert.equal(error, null);
  assert.equal(typeof data.authenticated, 'number');
  assert.equal(Object.keys(data).length, 1, 'the public count carries a total only');
});

suite('an ordinary client cannot write another account into presence', async () => {
  const a = await account('pd');
  const b = await account('pe');
  await sql`delete from public.geegle_presence`;
  const attempt = await a.client
    .from('geegle_presence')
    .insert({ user_id: b.id, last_seen: new Date().toISOString() });
  assert.ok(attempt.error, 'a direct insert must be refused');
  const rows = await sql`select user_id from public.geegle_presence`;
  assert.equal(rows.length, 0, 'no row was created for the other account');
});

suite('friend presence is disclosed only for accepted friends', async () => {
  const [a, b, c] = await Promise.all([account('pg'), account('ph'), account('pi')]);
  await sql`delete from public.geegle_presence`;
  await b.client.rpc('geegle_presence_ping');
  await c.client.rpc('geegle_presence_ping');

  // No friendship yet: nobody else's presence is disclosed.
  const before = await a.client.rpc('geegle_presence_online');
  assert.equal(before.error, null);
  assert.deepEqual(before.data.friends, [], 'strangers are never listed');

  await sql`
    insert into public.geegle_friendships (user_low, user_high)
    values (least(${a.id}::uuid, ${b.id}::uuid), greatest(${a.id}::uuid, ${b.id}::uuid))
    on conflict (user_low, user_high) do update set removed_at = null`;

  const after = await a.client.rpc('geegle_presence_ping');
  assert.equal(after.error, null);
  assert.deepEqual(after.data.friends, [b.id], 'only the connected accepted friend is online');
  assert.ok(!after.data.friends.includes(c.id), 'a connected stranger is not disclosed');

  await sql`
    update public.geegle_friendships set removed_at = now()
    where user_low = least(${a.id}::uuid, ${b.id}::uuid)
      and user_high = greatest(${a.id}::uuid, ${b.id}::uuid)`;
  const removed = await a.client.rpc('geegle_presence_online');
  assert.deepEqual(removed.data.friends, [], 'a removed friendship stops disclosing presence');
});

suite('expired heartbeats stop counting', async () => {
  const a = await account('pf');
  await sql`delete from public.geegle_presence`;
  const { data, error } = await a.client.rpc('geegle_presence_ping');
  assert.equal(error, null);
  assert.equal(Number(data.authenticated), 1);
  await sql`update public.geegle_presence set last_seen = now() - interval '10 minutes'`;
  const after = await a.client.rpc('geegle_visitor_count');
  assert.equal(Number(after.data.authenticated), 0, 'a stale row is not a live visitor');
});
