// A note or nickname written over a row whose 30-day recovery window has
// expired hits the recovery trigger's P0001 exception. PostgREST reports that
// as HTTP 500, so saving appeared broken for older accounts. The client now
// clears the expired row and inserts a fresh one; ordinary failures still
// surface their own message.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const state = {
  rows: new Map(),
  expired: new Set(),
  calls: [],
  fatal: null,
};

function reset() {
  state.rows = new Map();
  state.expired = new Set();
  state.calls = [];
  state.fatal = null;
}

const keyOf = (table, row) => `${table}:${row.user_id}:${row.game_id}`;

function builder(table) {
  let op = 'read';
  let payload = null;
  const query = {
    select() { return query; },
    eq() { return query; },
    is() { return query; },
    delete() { op = 'delete'; return query; },
    insert(row) { op = 'insert'; payload = row; return query; },
    upsert(row) { op = 'upsert'; payload = row; return query; },
    async execute() {
      state.calls.push(op);
      if (state.fatal) return { data: null, error: state.fatal };
      const key = keyOf(table, payload ?? { user_id: 'user', game_id: 'game' });
      if (op === 'delete') {
        state.rows.delete(key);
        return { data: null, error: null };
      }
      if (op === 'insert') {
        state.rows.set(key, { ...payload });
        return { data: null, error: null };
      }
      if (op === 'upsert') {
        if (state.expired.has(key)) {
          return { data: null, error: { message: 'recovery_window_expired', code: 'P0001' } };
        }
        state.rows.set(key, { ...(state.rows.get(key) ?? {}), ...payload });
        return { data: null, error: null };
      }
      return { data: [], error: null };
    },
    then(resolve, reject) { return query.execute().then(resolve, reject); },
  };
  return query;
}

const supabase = { from: builder };

const { outputFiles: [{ text }] } = await build({
  stdin: { resolveDir: process.cwd(), contents: "export { saveNote, saveNickname } from './src/lib/libraryData.ts';" },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  plugins: [{
    name: 'fake-supabase',
    setup(builder) {
      builder.onResolve({ filter: /^\.\/supabase$/ }, () => ({ path: 'supabase', namespace: 'stub' }));
      builder.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
        contents: `export const T = { notes: 'geegle_game_notes', nicknames: 'geegle_game_nicknames' };
          export const isSupabaseConfigured = true;
          export const supabase = globalThis.__fakeSupabase;`,
        loader: 'js',
      }));
    },
  }],
});

globalThis.__fakeSupabase = supabase;
const { saveNote, saveNickname } = await import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);

test('a note over an expired deleted row is recreated instead of returning HTTP 500', async () => {
  reset();
  const key = 'geegle_game_notes:user:game';
  state.rows.set(key, { user_id: 'user', game_id: 'game', note: 'old', deleted_at: '2020-01-01' });
  state.expired.add(key);
  const result = await saveNote('game', 'fresh note', 'user');
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(state.calls, ['upsert', 'delete', 'insert']);
  assert.equal(state.rows.get(key).note, 'fresh note');
  assert.equal(state.rows.get(key).deleted_at, undefined);
});

test('a nickname over an expired deleted row is recreated and becomes visible', async () => {
  reset();
  const key = 'geegle_game_nicknames:user:game';
  state.rows.set(key, { user_id: 'user', game_id: 'game', nickname: 'old', deleted_at: '2020-01-01' });
  state.expired.add(key);
  const result = await saveNickname('game', 'New name', 'user');
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(state.calls, ['upsert', 'delete', 'insert']);
  assert.equal(state.rows.get(key).nickname, 'New name');
  assert.equal(state.rows.get(key).deleted_at, undefined);
});

test('an ordinary note failure keeps its own message and does not delete anything', async () => {
  reset();
  state.fatal = { message: 'permission denied for table geegle_game_notes', code: '42501' };
  const result = await saveNote('game', 'text', 'user');
  assert.equal(result.ok, false);
  assert.match(result.error, /permission denied/);
  assert.deepEqual(state.calls, ['upsert']);
});

test('a nickname write clears a within-window deletion so the name appears again', async () => {
  reset();
  const key = 'geegle_game_nicknames:user:game';
  state.rows.set(key, { user_id: 'user', game_id: 'game', nickname: 'old', deleted_at: '2026-01-01', purge_at: '2026-01-31' });
  const result = await saveNickname('game', 'Restored', 'user');
  assert.equal(result.ok, true, result.error);
  assert.equal(state.rows.get(key).nickname, 'Restored');
  assert.equal(state.rows.get(key).deleted_at, null);
});