// Per-game reset, reset epochs and recoverable snapshots.
//
// A reset must never delete everything, must not be undone by a device that
// still holds the old revision, and must leave a recoverable copy for 30 days
// where the game's storage can actually be captured.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { build } from 'esbuild';

const { outputFiles: [{ text }] } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: "export { createSaveSession } from './src/lib/cloudSaves.ts'; export { adapterFor } from './src/lib/saveAdapters.ts';",
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  plugins: [{
    name: 'no-backend',
    setup(builder) {
      builder.onResolve({ filter: /^\.\/supabase$/ }, () => ({ path: 'supabase', namespace: 'stub' }));
      builder.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
        contents: "export const T = {}; export const supabase = null; export const isSupabaseConfigured = false;",
      }));
    },
  }],
});
const { adapterFor, createSaveSession } = await import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);

const user = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const other = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const game = 'clsomegame';
const path = `/games/${game}.html`;
const key = (id = user) => `geegle-game:${game}:${id}:slot`;
const snapshot = (progress) => ({
  format: 'geegle-storage-v3',
  gameId: game,
  localStorage: { slot: progress },
  indexedDB: [],
});

function storage() {
  const data = new Map();
  return {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
    key: (index) => [...data.keys()][index] ?? null,
    get length() { return data.size; },
    keys: () => [...data.keys()],
  };
}

const DAY = 24 * 60 * 60 * 1000;

/** Backend with revisions, reset epochs and recoverable snapshots. */
function backend(initial = null) {
  let row = initial && { revision: 'r1', epoch: 'e1', save_data: initial };
  let version = 1;
  let epoch = 1;
  const snapshots = [];
  const service = {
    read: async () => (row ? { ...row } : null),
    write: async (value, revision, matchesEpoch) => {
      if ((row?.revision ?? null) !== revision) return null;
      if (matchesEpoch && row && row.epoch !== matchesEpoch) return null;
      if (!row && revision === null) {
        row = { revision: 'r1', epoch: 'e1', save_data: value };
        return row.revision;
      }
      row = { ...row, revision: `r${++version}`, save_data: value };
      return row.revision;
    },
    writeReset: async (marker, revision, matchesEpoch, nextEpoch) => {
      if ((row?.revision ?? null) !== revision) return null;
      if (matchesEpoch && row && row.epoch !== matchesEpoch) return null;
      epoch += 1;
      row = { revision: `r${++version}`, epoch: nextEpoch ?? `e${epoch}`, save_data: marker };
      return { revision: row.revision, epoch: row.epoch };
    },
    createSnapshot: async (save_data, createdAt) => {
      const created = new Date(createdAt);
      const entry = {
        id: `snap-${snapshots.length + 1}`,
        save_data,
        created_at: created.toISOString(),
        expires_at: new Date(created.getTime() + 30 * DAY).toISOString(),
      };
      snapshots.push(entry);
      return entry.id;
    },
    listSnapshots: async () => snapshots.map((entry) => ({ ...entry })),
    restoreSnapshot: async (id, revision, matchesEpoch) => {
      const found = snapshots.find((entry) => entry.id === id);
      if (!found) return null;
      if ((row?.revision ?? null) !== revision) return null;
      if (matchesEpoch && row && row.epoch !== matchesEpoch) return null;
      row = { ...(row ?? {}), revision: `r${++version}`, save_data: found.save_data };
      return { revision: row.revision, epoch: row.epoch ?? 'e1' };
    },
    replace(value) {
      if (row) row = { ...row, revision: `r${++version}`, save_data: value };
      else row = { revision: `r${++version}`, epoch: 'e1', save_data: value };
    },
    snapshots,
  };
  return service;
}

function session(t, remote, storageRef = globalThis.localStorage) {
  globalThis.localStorage = storageRef;
  const handle = createSaveSession(game, user, adapterFor(game, path), remote);
  t.after(() => handle.dispose());
  return handle;
}

let local;
beforeEach(() => {
  local = storage();
  globalThis.localStorage = local;
  globalThis.indexedDB = { databases: async () => [], open() { throw new Error('unexpected open'); } };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } });
});

test('reset clears only the selected game for the active account', async (t) => {
  local.setItem(key(), 'level 5');
  local.setItem(key(other), 'their level 2');
  local.setItem(`geegle-game:clothergame:${user}:slot`, 'other game');
  const cloud = backend(snapshot('level 5'));
  const handle = session(t, cloud);
  await handle.restored;

  const result = await handle.reset();
  assert.equal(result.ok, true, result.error);
  assert.equal(local.getItem(key()), null);
  assert.equal(local.getItem(key(other)), 'their level 2');
  assert.equal(local.getItem(`geegle-game:clothergame:${user}:slot`), 'other game');
  const stored = await cloud.read();
  assert.equal(stored.save_data.geegleReset, true);
  assert.notEqual(stored.epoch, 'e1');
});

test('reset keeps a 30-day recovery snapshot and lists it', async (t) => {
  local.setItem(key(), 'level 5');
  const cloud = backend(snapshot('level 5'));
  const handle = session(t, cloud);
  await handle.restored;

  const result = await handle.reset();
  assert.equal(result.ok, true, result.error);
  assert.ok(result.snapshotId, 'expected a recoverable snapshot id');
  assert.equal(result.recoverable, true);
  const listed = await handle.listSnapshots();
  assert.equal(listed.ok, true);
  assert.equal(listed.data.length, 1);
  assert.equal(listed.data[0].save_data.localStorage.slot, 'level 5');
  const lifetime = new Date(listed.data[0].expires_at).getTime() - new Date(listed.data[0].created_at).getTime();
  assert.equal(lifetime, 30 * DAY);
});

test('a reset game starts from scratch and saves new progress under the new epoch', async (t) => {
  local.setItem(key(), 'level 5');
  const cloud = backend(snapshot('level 5'));
  const handle = session(t, cloud);
  await handle.restored;
  await handle.reset();

  local.setItem(key(), 'level 1');
  assert.deepEqual(await handle.saveNow(), { ok: true, uploaded: true });
  const stored = await cloud.read();
  assert.equal(stored.save_data.localStorage.slot, 'level 1');
  assert.equal(stored.save_data.geegleReset, undefined);
});

test('stale device cannot upload or keep old progress over a reset', async (t) => {
  const storageA = storage();
  storageA.setItem(key(), 'level 5');
  const cloud = backend(snapshot('level 5'));
  const deviceA = session(t, cloud, storageA);
  await deviceA.restored;

  // Another device resets the same game for the same account.
  const storageB = storage();
  const deviceB = session(t, cloud, storageB);
  await deviceB.restored;
  assert.equal((await deviceB.reset()).ok, true);

  // Device A comes back with newer local progress and stale revision/epoch.
  globalThis.localStorage = storageA;
  storageA.setItem(key(), 'level 9');
  const upload = await deviceA.saveNow();
  assert.equal(upload.ok, false);
  assert.match(upload.error, /reset/i);
  assert.equal(storageA.getItem(key()), null, 'stale progress must not survive the reset');
  assert.equal((await cloud.read()).save_data.geegleReset, true);

  // Keep This Device must not resurrect the pre-reset progress either.
  const keep = await deviceA.keepLocal();
  assert.equal(keep.ok, false);
  assert.equal((await cloud.read()).save_data.geegleReset, true);
});

test('a fresh browser does not conflict with a reset marker', async (t) => {
  const cloud = backend(snapshot('old progress'));
  cloud.replace({ geegleReset: true, at: new Date().toISOString() });
  const handle = session(t, cloud);
  await handle.restored;
  assert.notEqual(handle.getStatus(), 'conflict');
  assert.equal(handle.canLaunch(), true);
  assert.equal(await adapterFor(game, path).capture(user), null);
  assert.deepEqual(await handle.saveNow(), { ok: true, uploaded: false, reason: 'empty' });
});

test('a device catches up to a reset even with older cached progress', async (t) => {
  const cloud = backend(snapshot('level 5'));
  const first = session(t, cloud, storage());
  await first.restored;
  const checkpoint = globalThis.localStorage.getItem(handleCheckpointKey());
  assert.ok(checkpoint);

  // Same device returns after a reset happened elsewhere.
  const later = storage();
  later.setItem(key(), 'level 5');
  globalThis.localStorage = later;
  globalThis.localStorage.setItem(handleCheckpointKey(), checkpoint);
  cloud.replace({ geegleReset: true, at: new Date().toISOString() });
  const second = session(t, cloud, later);
  await second.restored;
  assert.equal(second.getStatus(), 'idle');
  assert.equal(later.getItem(key()), null);
});

function handleCheckpointKey() {
  return `geegle-save-checkpoint:${game}:${user}`;
}

test('restoring a recovery snapshot brings back the pre-reset progress', async (t) => {
  local.setItem(key(), 'level 5');
  const cloud = backend(snapshot('level 5'));
  const handle = session(t, cloud);
  await handle.restored;
  const reset = await handle.reset();

  local.setItem(key(), 'level 1');
  await handle.saveNow();
  const restored = await handle.restoreSnapshot(reset.snapshotId);
  assert.equal(restored.ok, true, restored.error);
  assert.equal(local.getItem(key()), 'level 5');
  assert.equal((await cloud.read()).save_data.localStorage.slot, 'level 5');
});

test('expired recovery snapshots are hidden and unknown ids are rejected', async (t) => {
  const cloud = backend(snapshot('level 5'));
  const handle = session(t, cloud);
  await handle.restored;
  await cloud.createSnapshot(snapshot('too old'), new Date(Date.now() - 31 * DAY).toISOString());

  const listed = await handle.listSnapshots();
  assert.deepEqual(listed.data, []);
  const restored = await handle.restoreSnapshot('snap-1');
  assert.equal(restored.ok, false);
  assert.equal(local.getItem(key()), 'level 5');
});

test('reset is reported as unsupported when the backend cannot snapshot or clear', async (t) => {
  local.setItem(key(), 'level 5');
  const remote = { read: async () => null, write: async () => 'r1' };
  const handle = createSaveSession(game, user, adapterFor(game, path), remote);
  t.after(() => handle.dispose());
  await handle.restored;
  const result = await handle.reset();
  assert.equal(result.ok, false);
  assert.match(result.error, /unavailable/i);
  assert.equal(local.getItem(key()), 'level 5');
});

test('a reset is refused when the cloud row changed after it was read', async (t) => {
  local.setItem(key(), 'level 5');
  const cloud = backend(snapshot('level 5'));
  const handle = session(t, cloud);
  await handle.restored;
  cloud.replace(snapshot('another device'));
  const result = await handle.reset();
  assert.equal(result.ok, false);
  assert.match(result.error, /changed/i);
  assert.equal(local.getItem(key()), 'level 5');
  assert.equal((await cloud.read()).save_data.localStorage.slot, 'another device');
});

test('reset uses the atomic server transaction when the backend provides it', async (t) => {
  local.setItem(key(), 'level 5');
  const cloud = backend(snapshot('level 5'));
  let expected;
  cloud.resetAtomic = async (revision) => {
    expected = revision;
    return { revision: 'r9', epoch: 'e9', snapshotId: 'snap-rpc' };
  };
  const handle = session(t, cloud);
  await handle.restored;
  const result = await handle.reset();
  assert.equal(result.ok, true, result.error);
  assert.equal(result.recoverable, true);
  assert.equal(result.snapshotId, 'snap-rpc');
  assert.equal(expected, 'r1');
  assert.equal(local.getItem(key()), null);
});

test('an atomic reset conflict leaves local progress untouched', async (t) => {
  local.setItem(key(), 'level 5');
  const cloud = backend(snapshot('level 5'));
  cloud.resetAtomic = async () => null;
  const handle = session(t, cloud);
  await handle.restored;
  const result = await handle.reset();
  assert.equal(result.ok, false);
  assert.match(result.error, /changed/i);
  assert.equal(local.getItem(key()), 'level 5');
});
