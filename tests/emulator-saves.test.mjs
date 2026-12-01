// Emulator saves.
//
// 911 wrappers share one EmulatorJS 4.2.3 runtime, so persistence is one code
// path rather than 911: the runtime stores every kind of progress in the
// `EmulatorJS-states` IndexedDB database, while core/ROM/BIOS are re-downloadable
// caches. These tests cover the shared mechanism per architecture instead of
// replaying 911 games, and they fail if a wrapper silently loses its core, loads
// the blocked mirror, or if a cache is ever treated as progress.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { build } from 'esbuild';

const { outputFiles: [{ text }] } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents:
      "export { adapterFor, storagePrefix } from './src/lib/saveAdapters.ts';" +
      "export { EMULATOR_CORE_BY_GAME, EMULATOR_CORE_COVERAGE } from './src/data/saveCoverage.ts';" +
      "export * from './src/lib/emulatorArchitectures.ts';",
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});

const {
  adapterFor,
  storagePrefix,
  EMULATOR_CORE_BY_GAME,
  EMULATOR_CORE_COVERAGE,
  CORE_ARCHITECTURES,
  EMULATOR_PROGRESS_DATABASES,
  EMULATOR_CACHE_DATABASES,
  architectureForCore,
} = await import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);

const user = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const other = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const NES_GAME = 'cl1942nes';
const NES_GAME_2 = 'clSuperMarioBros';
// The maintained runtime every repaired wrapper loads.
const PINNED = 'https://cdn.emulatorjs.org/4.2.3/data/';
// Third-party EmulatorJS forks that still answer 200 and may ship binaries the
// official release does not. They are inventoried, not rewritten; the repair
// script fails if a new unpinned source appears.
const KNOWN_MIRRORS = new Set([
  'https://cdn.jsdelivr.net/gh/bubbls/brogoofyahhmangogotonablacklistskullwiltingrose@main/',
  'https://cdn.jsdelivr.net/gh/a456pur/seraph@81f551ca0aa8e3d6018d32d8ac5904ac9bc78f76/storage/emulatorjs/data',
]);

function storage() {
  const data = new Map();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
    key: (index) => [...data.keys()][index] ?? null,
    get length() { return data.size; },
  };
}

/** Minimal IndexedDB recording every open and delete, as the snapshot layer does. */
function fakeIndexedDb(names = []) {
  const opened = [];
  return {
    opened,
    databases: async () => names.map((name) => ({ name, version: 1 })),
    open(name, version) {
      opened.push(name);
      const request = { result: { name, version: version ?? 1, objectStoreNames: [], close() {} } };
      setImmediate(() => request.onsuccess?.());
      return request;
    },
    deleteDatabase(name) {
      opened.push(`delete:${name}`);
      const request = {};
      setImmediate(() => request.onsuccess?.());
      return request;
    },
  };
}

beforeEach(() => {
  globalThis.localStorage = storage();
  globalThis.indexedDB = fakeIndexedDb();
});

test('the whole emulator catalog is inventoried by architecture, not by hand', () => {
  const ids = Object.keys(EMULATOR_CORE_BY_GAME);
  assert.ok(ids.length > 900, `expected the emulator wrappers, saw ${ids.length}`);
  assert.equal(
    Object.values(EMULATOR_CORE_COVERAGE).reduce((sum, count) => sum + count, 0),
    ids.length,
    'per-core counts must add up to the inventoried wrappers',
  );
});

test('every declared core maps to a known architecture', () => {
  const undescribed = Object.entries(EMULATOR_CORE_BY_GAME)
    // clemujs is a multi-system launcher: it chooses its core at runtime, so it
    // is reported honestly as unknown instead of being guessed.
    .filter(([id, core]) => id !== 'clemujs' && !architectureForCore(core))
    .map(([id, core]) => `${id}:${core}`);
  assert.deepEqual(undescribed, [], 'these wrappers declare a core Geegle cannot describe');
  assert.equal(EMULATOR_CORE_BY_GAME.clemujs, 'unknown', 'the multi-system launcher stays unknown');
  for (const architecture of Object.values(CORE_ARCHITECTURES)) {
    assert.ok(architecture.label.length > 0);
    assert.ok(['battery-save', 'memory-card', 'nvram', 'save-states-only'].includes(architecture.progress));
  }
});

test('a representative wrapper per architecture loads a live, inventoried runtime', () => {
  const dir = new URL('../public/games/', import.meta.url);
  const representative = new Map();
  const sources = new Map();
  const dynamicSources = [];
  for (const file of readdirSync(dir)) {
    if (!file.toLowerCase().endsWith('.html')) continue;
    const html = readFileSync(new URL(file, dir), 'utf8');
    if (!/EJS_pathtodata/.test(html)) continue;
    if (/cdn\.jsdelivr\.net\/gh\/genizy\/emu/.test(html)) {
      assert.fail(`${file} still loads the blocked genizy EmulatorJS mirror`);
    }
    const source = html.match(/EJS_pathtodata\s*=\s*["']([^"']+)["']/)?.[1];
    if (!source) {
      // One wrapper assigns the path from a variable at runtime; it is checked
      // against the pinned CDN below instead of being counted as a source.
      dynamicSources.push(file);
      continue;
    }
    sources.set(source, (sources.get(source) ?? 0) + 1);
    const core = (html.match(/EJS_core\s*=\s*["']([\w-]+)["']/) ?? html.match(/\bcore\s*:\s*["']([\w-]+)["']/) ?? [])[1];
    if (core && !representative.has(core.toLowerCase())) representative.set(core.toLowerCase(), html);
  }

  // Every runtime source is either the pinned release or an inventoried mirror.
  const unexpected = [...sources.keys()].filter((source) => source !== PINNED && !KNOWN_MIRRORS.has(source));
  assert.deepEqual(unexpected, [], 'an un-inventoried EmulatorJS runtime source appeared');

  // The EmulatorJS multi-system launcher assigns the path at runtime; it must
  // still point at the pinned release and not at an arbitrary origin.
  assert.deepEqual(dynamicSources, ['clemujs.html'], 'only the multi-system launcher may compute its data path');
  const launcher = readFileSync(new URL('clemujs.html', dir), 'utf8');
  assert.ok(launcher.includes(PINNED), 'the launcher must fall back to the pinned release');
  assert.ok((sources.get(PINNED) ?? 0) > 800, 'most wrappers must load the pinned release');

  const cores = Object.keys(EMULATOR_CORE_COVERAGE).filter((core) => core !== 'unknown');
  assert.ok(cores.length >= 20, `expected the core inventory, saw ${cores.length}`);
  for (const core of cores) {
    const html = representative.get(core);
    assert.ok(html, `no wrapper found for core ${core}`);
    const source = html.match(/EJS_pathtodata\s*=\s*["']([^"']+)["']/)[1];
    assert.ok(source === PINNED || KNOWN_MIRRORS.has(source), `${core} loads an inventoried runtime`);
    assert.match(html, /loader\.js/, `${core} must load the runtime loader`);
  }
  assert.ok(representative.size >= 20);
});

test('capture uploads emulator progress and never the runtime caches', async () => {
  const prefix = storagePrefix(NES_GAME, user);
  const idb = fakeIndexedDb([
    ...EMULATOR_PROGRESS_DATABASES.map((name) => `${prefix}${name}`),
    ...EMULATOR_CACHE_DATABASES.map((name) => `${prefix}${name}`),
    'supabase-auth',
  ]);
  globalThis.indexedDB = idb;
  await adapterFor(NES_GAME, `/games/${NES_GAME}.html`).capture(user);
  for (const database of EMULATOR_PROGRESS_DATABASES) {
    assert.ok(idb.opened.includes(`${prefix}${database}`), `${database} holds progress and is read`);
  }
  for (const cache of EMULATOR_CACHE_DATABASES) {
    assert.ok(!idb.opened.includes(`${prefix}${cache}`), `${cache} is a cache and must not be uploaded`);
  }
  assert.ok(!idb.opened.some((name) => name.includes('supabase')));
});

test('resetting an emulator removes progress but keeps its re-downloadable caches', async () => {
  const prefix = storagePrefix(NES_GAME, user);
  const idb = fakeIndexedDb([
    ...EMULATOR_PROGRESS_DATABASES.map((name) => `${prefix}${name}`),
    ...EMULATOR_CACHE_DATABASES.map((name) => `${prefix}${name}`),
  ]);
  globalThis.indexedDB = idb;
  await adapterFor(NES_GAME, `/games/${NES_GAME}.html`).clear(user);
  assert.deepEqual(
    [...idb.opened].sort(),
    EMULATOR_PROGRESS_DATABASES.map((name) => `delete:${prefix}${name}`).sort(),
  );
  for (const cache of EMULATOR_CACHE_DATABASES) {
    assert.ok(!idb.opened.includes(`delete:${prefix}${cache}`), `${cache} must survive a reset`);
  }
});

test('two games of the same architecture never share or overwrite a save', async () => {
  const a = storagePrefix(NES_GAME, user);
  const b = storagePrefix(NES_GAME_2, user);
  assert.notEqual(a, b);
  const database = {
    name: `${a}${EMULATOR_PROGRESS_DATABASES[0]}`,
    version: 1,
    stores: [{ name: 'states', keyPath: 'id', autoIncrement: false, indexes: [], records: [] }],
  };
  const snapshot = { format: 'geegle-storage-v3', gameId: NES_GAME, localStorage: {}, indexedDB: [database] };
  // A save captured for one NES title cannot be restored into another one.
  assert.throws(
    () => adapterFor(NES_GAME_2, `/games/${NES_GAME_2}.html`).validate(snapshot, user),
    /different game|does not belong/,
  );
});

test('one account’s emulator progress is invisible to another account', async () => {
  const prefix = storagePrefix(NES_GAME, user);
  const otherPrefix = storagePrefix(NES_GAME, other);
  const progress = EMULATOR_PROGRESS_DATABASES[0];
  const idb = fakeIndexedDb([`${prefix}${progress}`, `${otherPrefix}${progress}`]);
  globalThis.indexedDB = idb;
  await adapterFor(NES_GAME, `/games/${NES_GAME}.html`).capture(user);
  assert.ok(!idb.opened.some((name) => name.includes(otherPrefix)), 'another account’s database is never opened');
});
