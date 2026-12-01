// The compatibility manifest must describe every catalog entry honestly.
// A game is not "playable" merely because its wrapper file exists, and no game
// may be marked verified without recorded evidence.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { build } from 'esbuild';
import { readCatalogRows } from '../scripts/catalog-data.mjs';

const { outputFiles: [{ text }] } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: "export * from './src/lib/gameCompatibility.ts';",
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
const { compatibilityFor, buildCompatibilityManifest, summarize } = await import(
  `data:text/javascript;base64,${Buffer.from(text).toString('base64')}`
);

const entry = (id, path = `/games/${id}.html`, kind = 'game') => ({ id, title: id, path, kind, categories: [] });
const rows = readCatalogRows();

test('every catalog entry has one record with a stable canonical id', () => {
  const manifest = buildCompatibilityManifest(rows.map((row) => entry(row.id, row.path)));
  assert.equal(manifest.games.length, rows.length);
  assert.equal(new Set(manifest.games.map((game) => game.id)).size, rows.length);
  for (const game of manifest.games) {
    assert.equal(typeof game.id, 'string');
    assert.ok(game.id.length > 0);
    assert.ok(['html5', 'unity-webgl', 'ruffle-flash', 'emscripten', 'external-frame', 'external-service', 'missing-file', 'unknown'].includes(game.runtime));
    assert.ok(['available', 'external', 'missing-file'].includes(game.launch));
    assert.ok(['unverified', 'playable', 'broken', 'blocked', 'external-service'].includes(game.gameplay));
    assert.ok(['verified', 'engine-compatible', 'injectable', 'manual', 'unsupported', 'external-service'].includes(game.cloudSave));
    assert.ok(['supported', 'unsupported'].includes(game.reset));
    assert.ok(['verified', 'experimental', 'unsupported', 'external-service', 'broken', 'blocked'].includes(game.compatibility));
    assert.ok(['observed', 'unobserved'].includes(game.verification.wrapperLoaded));
    assert.ok(['observed', 'not-observed', 'not-tested'].includes(game.verification.nativePersistence));
    for (const flag of ['gameplayVerified', 'localSaveVerified', 'cloudSaveVerified', 'resetVerified', 'recoveryVerified']) {
      assert.equal(typeof game.verification[flag], 'boolean');
    }
    assert.equal(typeof game.testEnvironment, 'string');
    assert.ok(Array.isArray(game.knownErrors));
    assert.ok(Array.isArray(game.evidence));
  }
});

test('a missing wrapper file is reported as missing, not playable', () => {
  const record = compatibilityFor(entry('clnotarealgame'), { exists: false });
  assert.equal(record.launch, 'missing-file');
  assert.equal(record.gameplay, 'unverified');
  assert.equal(record.cloudSave, 'unsupported');
  assert.equal(record.reset, 'unsupported');
});

test('playable and broken gameplay claims require recorded evidence', () => {
  for (const id of ['cl2048', 'clspacebarclicker']) {
    const record = compatibilityFor(entry(id), { exists: true });
    if (record.gameplay === 'playable' || record.gameplay === 'broken') {
      assert.ok(record.evidence.length > 0, `${id} needs evidence for ${record.gameplay}`);
    }
  }
});

test('runtime is classified from the detected storage mechanism', () => {
  assert.equal(compatibilityFor(entry('x'), { engine: 'unity' }).runtime, 'unity-webgl');
  assert.equal(compatibilityFor(entry('y'), { engine: 'ruffle' }).runtime, 'ruffle-flash');
  assert.equal(compatibilityFor(entry('z'), { engine: 'emscripten' }).runtime, 'emscripten');
  assert.equal(compatibilityFor(entry('h', '/games/h.html'), { engine: 'localstorage' }).runtime, 'html5');
});

test('external services never claim cloud saves or reset support', () => {
  assert.equal(compatibilityFor(entry('p', 'https://example.com/game', 'proxy')).reset, 'unsupported');
  assert.equal(compatibilityFor(entry('s', '/games/s.html', 'stream')).cloudSave, 'external-service');
  assert.equal(compatibilityFor(entry('f', 'https://example.com/frame')).runtime, 'external-frame');
});

test('the committed manifest covers the whole catalog and matches generation', async () => {
  const committed = JSON.parse(await readFile(new URL('../docs/game-compatibility.json', import.meta.url), 'utf8'));
  assert.equal(committed.schemaVersion, 2);
  assert.equal(committed.games.length, rows.length);
  const generated = buildCompatibilityManifest(rows.map((row) => entry(row.id, row.path)));
  assert.deepEqual(committed.games.map((game) => game.id), generated.games.map((game) => game.id));
  // The committed summary must describe the committed records themselves.
  assert.deepEqual(committed.summary, summarize(committed.games));
});

test('Spacebar Clicker initializes its archived item list and guards its parent API', async () => {
  const html = await readFile(new URL('../public/games/clspacebarclicker.html', import.meta.url), 'utf8');
  // The archived wrapper has no #it template; init must fall back to the first
  // rendered item instead of throwing before the save loop starts.
  assert.match(html, /gId\("it"\)\|\|this\.item_container\.querySelector\("li\.item"\)/);
  assert.match(html, /typeof window\.parent\.maeExportApis_ === 'function'/);
});

test('emulator wrappers do not load the blocked genizy core mirror', async () => {
  const dir = new URL('../public/games/', import.meta.url);
  const blocked = [];
  for (const file of await readdir(dir)) {
    if (!file.endsWith('.html')) continue;
    const html = await readFile(new URL(file, dir), 'utf8');
    if (html.includes('EJS_pathtodata') && /cdn\.jsdelivr\.net\/gh\/genizy\/emu/.test(html)) blocked.push(file);
  }
  assert.deepEqual(blocked, [], 'these wrappers still load the blocked genizy EmulatorJS mirror');
});

test('a loaded wrapper does not imply verified gameplay or persistence', () => {
  const record = compatibilityFor(entry('clblockblast'), { exists: true });
  assert.equal(record.verification.wrapperLoaded, 'observed');
  assert.equal(record.verification.gameplayVerified, false);
  assert.equal(record.verification.nativePersistence, 'not-observed');
  assert.equal(record.verification.localSaveVerified, false);
  assert.equal(record.verification.cloudSaveVerified, false);
  assert.notEqual(record.compatibility, 'verified');
});

test('no game claims verified cloud saves without a recorded observation', () => {
  const manifest = buildCompatibilityManifest(rows.map((row) => entry(row.id, row.path)));
  for (const game of manifest.games) {
    if (game.verification.cloudSaveVerified) {
      assert.ok(game.evidence.length > 0, `${game.id} claims cloud saves without evidence`);
    }
  }
});
