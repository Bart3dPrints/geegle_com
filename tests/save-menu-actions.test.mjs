// Cloud-save controls that live in the game information menu.
//
// The player has no save toolbar, so "Save now" and "Restore from cloud" are
// the only manual paths a signed-in player has. They must respect the same
// guarantees as the automatic sync: never overwrite a newer cloud revision,
// never resurrect progress that was reset, and never clear this device's
// progress when a restore is refused.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { build } from 'esbuild';

// The stub module is evaluated during the import below, before any test builds
// its own backend, so it must export a facade that resolves the active fake at
// call time instead of a value captured at module evaluation.
let activeBackend = null;
globalThis.__geegleFakeSupabase = { from: (...args) => activeBackend.from(...args) };

const { outputFiles: [{ text }] } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents:
      "export { saveCloudNow, restoreCloudSave, importCloudSave } from './src/lib/cloudSaves.ts';" +
      " export { adapterFor } from './src/lib/saveAdapters.ts';",
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  plugins: [{
    name: 'fake-backend',
    setup(builder) {
      builder.onResolve({ filter: /^\.\/supabase$/ }, () => ({ path: 'supabase', namespace: 'stub' }));
      builder.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
        // isSupabaseConfigured must be true or every call refuses before it
        // reaches the code under test. The client below is the fake.
        contents:
          "export const T = { saves: 'geegle_game_saves' };" +
          ' export const isSupabaseConfigured = true;' +
          ' export const supabase = globalThis.__geegleFakeSupabase;',
      }));
    },
  }],
});
const { adapterFor, importCloudSave, restoreCloudSave, saveCloudNow } = await import(
  `data:text/javascript;base64,${Buffer.from(text).toString('base64')}`
);

const user = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const other = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const game = 'clsomegame';
const path = `/games/${game}.html`;
const key = (id = user) => `geegle-game:${game}:${id}:slot`;

function storage() {
  const data = new Map();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
    key: (index) => [...data.keys()][index] ?? null,
    get length() { return data.size; },
  };
}

const snapshot = (progress, gameId = game) => ({
  format: 'geegle-storage-v3',
  gameId,
  localStorage: { slot: progress },
  indexedDB: [],
});

/**
 * The PostgREST surface saveRemote actually uses: a chainable builder that is
 * awaited directly for writes and through maybeSingle() for reads. Rows are
 * keyed by identity so account isolation is exercised rather than assumed.
 */
function backend({ row = null, revision = 'r1', conflict = false } = {}) {
  const store = new Map();
  const identityOf = (filter) => `${filter.user_id}|${filter.game_id}|${filter.save_key ?? 'default'}`;
  if (row) {
    store.set(`${user}|${game}|default`, { revision, epoch: 'e1', save_data: row });
  }
  let version = 1;

  const builder = (op) => {
    const query = {
      filter: {},
      match(value) {
        query.filter = { ...query.filter, ...value };
        return query;
      },
      select() {
        return query;
      },
      abortSignal() {
        return query;
      },
      maybeSingle() {
        return query.execute().then((result) => ({
          data: Array.isArray(result.data) ? result.data[0] ?? null : result.data,
          error: result.error,
        }));
      },
      then(resolve, reject) {
        return query.execute().then(resolve, reject);
      },
      execute() {
        if (op.kind === 'select') {
          const found = store.get(identityOf(query.filter));
          return Promise.resolve({ data: found ? [{ ...found }] : [], error: null });
        }
        if (op.kind === 'insert') {
          const id = identityOf(op.value);
          if (store.has(id)) return Promise.resolve({ data: null, error: { code: '23505', message: 'duplicate key' } });
          const created = { revision: 'r1', epoch: 'e1', save_data: op.value.save_data };
          store.set(id, created);
          return Promise.resolve({ data: [{ ...created }], error: null });
        }
        // A conditional update that matches no row is a conflict, never a 406.
        const id = identityOf(query.filter);
        const found = store.get(id);
        if (conflict || !found || found.revision !== query.filter.revision) {
          return Promise.resolve({ data: [], error: null });
        }
        found.save_data = op.value.save_data;
        found.revision = `r${++version}`;
        return Promise.resolve({ data: [{ revision: found.revision }], error: null });
      },
    };
    return query;
  };

  activeBackend = {
    from: () => ({
      select: () => builder({ kind: 'select' }),
      insert: (value) => builder({ kind: 'insert', value }),
      update: (value) => builder({ kind: 'update', value }),
    }),
  };
  return {
    row: () => store.get(`${user}|${game}|default`) ?? null,
    otherRow: () => store.get(`${other}|${game}|default`) ?? null,
  };
}

beforeEach(() => {
  globalThis.localStorage = storage();
  globalThis.indexedDB = { databases: async () => [], open() { throw new Error('unexpected open'); } };
  // The save session refuses to upload while offline, so the network state is
  // part of the fixture rather than an accident of the test runner.
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } });
});

test('Save now uploads this device’s progress for this account only', async () => {
  const cloud = backend();
  globalThis.localStorage.setItem(key(), 'level 5');
  globalThis.localStorage.setItem(key(other), 'their level 2');

  const result = await saveCloudNow(game, path, user);
  assert.deepEqual(result, { ok: true, uploaded: true });
  assert.equal(cloud.row().save_data.localStorage.slot, 'level 5');
  assert.equal(cloud.otherRow(), null, 'another account’s progress is never uploaded');
  assert.equal(globalThis.localStorage.getItem(key(other)), 'their level 2');
});

// A tombstone is authoritative, but adopting it clears this device. That is
// correct on launch and unacceptable from a button labelled "Save now".
test('Save now refuses a reset tombstone and leaves this device untouched', async () => {
  const marker = { geegleReset: true, at: '2026-12-01T00:00:00.000Z' };
  const cloud = backend({ row: marker });
  globalThis.localStorage.setItem(key(), 'stale level 9');

  const result = await saveCloudNow(game, path, user);
  assert.equal(result.ok, false);
  assert.match(result.error, /reset/i);
  assert.deepEqual(cloud.row().save_data, marker, 'the tombstone is never overwritten');
  assert.equal(globalThis.localStorage.getItem(key()), 'stale level 9', 'this device keeps its progress');
});

test('Save now while offline says so instead of describing a failed restore', async () => {
  backend();
  globalThis.localStorage.setItem(key(), 'device level 4');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false } });

  const result = await saveCloudNow(game, path, user);
  assert.equal(result.ok, false);
  assert.match(result.error, /^Offline\./);
  assert.equal(globalThis.localStorage.getItem(key()), 'device level 4');
});

test('an import cannot resurrect progress that was reset', async () => {
  const marker = { geegleReset: true, at: '2026-12-01T00:00:00.000Z' };
  const cloud = backend({ row: marker });

  const result = await importCloudSave(game, path, user, JSON.stringify(snapshot('imported level 20')), { confirmed: true });
  assert.equal(result.ok, false);
  assert.match(result.error, /reset/i);
  assert.deepEqual(cloud.row().save_data, marker);
});

// Import is the only menu action that replaces progress the player cannot see.
test('an import will not replace real cloud progress without confirmation', async () => {
  const cloud = backend({ row: snapshot('NEWER from device A'), revision: 'r2' });

  const result = await importCloudSave(game, path, user, JSON.stringify(snapshot('older file from a USB stick')));
  assert.equal(result.ok, false);
  assert.match(result.error, /confirm/i);
  assert.deepEqual(cloud.row().save_data, snapshot('NEWER from device A'), 'nothing was written');
});

test('a confirmed import replaces the cloud copy', async () => {
  const cloud = backend({ row: snapshot('NEWER from device A'), revision: 'r2' });

  const result = await importCloudSave(
    game, path, user, JSON.stringify(snapshot('imported level 20')), { confirmed: true },
  );
  assert.deepEqual(result, { ok: true, uploaded: true });
  assert.deepEqual(cloud.row().save_data, snapshot('imported level 20'));
});

// The blocking case: device B still holds the progress it last synced, device A
// has since uploaded newer progress, and B presses Save now from the info menu.
// A revision-conditional write cannot see this — B would read the current
// revision and write over A. Only the device checkpoint can.
test('Save now refuses to overwrite newer cloud progress from a stale device', async () => {
  const cloud = backend({ row: snapshot('newer from device A'), revision: 'r2' });
  globalThis.localStorage.setItem(key(), 'older from device B');
  globalThis.localStorage.setItem(
    `geegle-save-checkpoint:${game}:${user}`,
    JSON.stringify({ revision: 'r1', epoch: 'e1', digest: 'a-digest-that-is-not-this-devices-current-state' }),
  );

  const result = await saveCloudNow(game, path, user);
  assert.equal(result.ok, false);
  assert.match(result.error, /changed on another device/i);
  assert.equal(cloud.row().save_data.localStorage.slot, 'newer from device A');
  assert.equal(globalThis.localStorage.getItem(key()), 'older from device B', 'the device keeps its own progress');
});

test('Save now will not guess which copy is newer without a checkpoint', async () => {
  const cloud = backend({ row: snapshot('someone else’s progress'), revision: 'r2' });
  globalThis.localStorage.setItem(key(), 'device progress with no sync history');

  const result = await saveCloudNow(game, path, user);
  assert.equal(result.ok, false);
  assert.match(result.error, /changed on another device/i);
  assert.equal(cloud.row().save_data.localStorage.slot, 'someone else’s progress');
  assert.equal(globalThis.localStorage.getItem(key()), 'device progress with no sync history');
});

test('Save now reports that there is nothing to upload yet', async () => {
  backend();
  const result = await saveCloudNow(game, path, user);
  assert.deepEqual(result, { ok: true, uploaded: false, reason: 'empty' });
});

test('Restore writes the cloud copy into this account’s local storage only', async () => {
  backend({ row: snapshot('cloud level 12') });
  globalThis.localStorage.setItem(key(), 'device level 3');
  globalThis.localStorage.setItem(key(other), 'their level 2');

  const result = await restoreCloudSave(game, path, user);
  assert.deepEqual(result, { ok: true, restored: true });
  assert.equal(globalThis.localStorage.getItem(key()), 'cloud level 12');
  assert.equal(globalThis.localStorage.getItem(key(other)), 'their level 2');
});

test('Restore refuses a reset tombstone and keeps the device’s progress', async () => {
  backend({ row: { geegleReset: true, at: '2026-12-01T00:00:00.000Z' } });
  globalThis.localStorage.setItem(key(), 'device level 3');

  const result = await restoreCloudSave(game, path, user);
  assert.deepEqual(result, { ok: false, restored: false, error: 'Cloud progress was reset; there is nothing to restore.' });
  assert.equal(globalThis.localStorage.getItem(key()), 'device level 3');
});

test('Restore refuses when no cloud row exists and clears nothing', async () => {
  backend();
  globalThis.localStorage.setItem(key(), 'device level 3');

  const result = await restoreCloudSave(game, path, user);
  assert.equal(result.ok, false);
  assert.equal(result.restored, false);
  assert.match(result.error, /No cloud save/i);
  assert.equal(globalThis.localStorage.getItem(key()), 'device level 3');
});

test('Restore refuses another game’s snapshot without touching progress', async () => {
  backend({ row: snapshot('belongs to something else', 'clothergame') });
  globalThis.localStorage.setItem(key(), 'device level 3');

  const result = await restoreCloudSave(game, path, user);
  assert.equal(result.ok, false);
  assert.equal(result.restored, false);
  assert.match(result.error, /different game/i);
  assert.equal(globalThis.localStorage.getItem(key()), 'device level 3');
});

test('a signed-out call is refused before it reaches the backend', async () => {
  backend();
  globalThis.localStorage.setItem(key(), 'device level 3');

  const saved = await saveCloudNow(game, path, null);
  const restored = await restoreCloudSave(game, path, null);
  assert.equal(saved.ok, false);
  assert.equal(restored.ok, false);
  assert.equal(restored.restored, false);
  assert.match(saved.error, /Sign in/i);
  assert.match(restored.error, /Sign in/i);
});

test('a game without a save adapter is told so instead of pretending', async () => {
  backend();
  const saved = await saveCloudNow('external-app', 'https://example.com/app', user);
  const restored = await restoreCloudSave('external-app', 'https://example.com/app', user);
  assert.equal(saved.ok, false);
  assert.equal(restored.ok, false);
  assert.match(saved.error, /does not keep a Geegle save/i);
  assert.match(restored.error, /does not keep a Geegle save/i);
  assert.equal(adapterFor('external-app', 'https://example.com/app'), null);
});
