// The settings layer merges one JSON document from several writers (theme,
// appearance, library preferences, chat width). A conditional PATCH that
// matches no row must retry, not surface PostgREST's HTTP 406: this fake
// backend returns [] for a lost comparison exactly like the real list form.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const state = {
  settings: { theme: 'blue' },
  updated_at: '1',
  conflictOnce: false,
  stuck: false,
  reads: 0,
};

function reset(overrides = {}) {
  state.settings = { theme: 'blue' };
  state.updated_at = '1';
  state.conflictOnce = false;
  state.stuck = false;
  state.reads = 0;
  Object.assign(state, overrides);
}

const supabase = {
  from() {
    const query = {
      kind: 'read',
      expected: null,
      payload: null,
      select() { return this.kind === 'update' ? this.finish() : this; },
      eq(column, value) {
        if (column === 'updated_at') this.expected = value;
        return this;
      },
      maybeSingle() {
        state.reads += 1;
        const snapshot = { settings: structuredClone(state.settings), updated_at: state.updated_at };
        if (state.conflictOnce) {
          state.conflictOnce = false;
          state.settings.theme = 'dark';
          state.updated_at = '2';
        } else if (state.stuck) {
          state.updated_at = String(Number(state.updated_at) + 1);
        }
        return Promise.resolve({ data: snapshot, error: null });
      },
      update(payload) { this.kind = 'update'; this.payload = payload; return this; },
      finish() {
        if (state.stuck || this.expected !== state.updated_at) {
          return Promise.resolve({ data: [], error: null });
        }
        state.settings = structuredClone(this.payload.settings);
        state.updated_at = String(Number(state.updated_at) + 1);
        return Promise.resolve({ data: [{ id: 'user' }], error: null });
      },
      then(resolve, reject) { return this.finish().then(resolve, reject); },
    };
    return query;
  },
};

const { outputFiles: [{ text }] } = await build({
  stdin: { resolveDir: process.cwd(), contents: "export { updateSettings } from './src/lib/userData.ts';" },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  plugins: [{
    name: 'fake-supabase',
    setup(builder) {
      builder.onResolve({ filter: /^\.\/supabase$/ }, () => ({ path: 'supabase', namespace: 'stub' }));
      builder.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
        contents: `export const T = { settings: 'geegle_user_settings' };
          export const isSupabaseConfigured = true;
          export const supabase = globalThis.__fakeSupabase;`,
        loader: 'js',
      }));
    },
  }],
});

globalThis.__fakeSupabase = supabase;
const { updateSettings } = await import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);

test('a lost conditional write retries and merges the newer document', async () => {
  reset({ conflictOnce: true });
  const result = await updateSettings('user', (settings) => ({ ...settings, chatSidebarWidth: 320 }));
  assert.equal(result.ok, true);
  assert.equal(state.reads, 2, 'the conflict triggered one retry');
  assert.equal(state.settings.theme, 'dark', 'the other device theme is preserved');
  assert.equal(state.settings.chatSidebarWidth, 320, 'the new field is applied');
});

test('four consecutive conflicts report a retryable save error', async () => {
  reset({ stuck: true });
  const result = await updateSettings('user', (settings) => ({ ...settings, marker: true }));
  assert.equal(result.ok, false);
  assert.match(result.error, /another device/i);
  assert.equal(state.reads, 4, 'retries are bounded');
});