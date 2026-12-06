import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { build } from 'esbuild';
import { EMULATOR_PROGRESS_DATABASES } from '../src/lib/emulatorArchitectures.ts';

const dir = new URL('../public/games/', import.meta.url);

test('every EmulatorJS wrapper is pinned and keeps save states in the browser', async () => {
  const files = (await readdir(dir)).filter((file) => file.endsWith('.html'));
  const wrappers = [];
  for (const file of files) {
    const html = await readFile(new URL(file, dir), 'utf8');
    if (!/\bEJS_core\s*=/.test(html)) continue;
    wrappers.push({ file, html });
  }
  assert.ok(wrappers.length > 800, `only ${wrappers.length} emulator wrappers found`);
  for (const { file, html } of wrappers) {
    // A wrapper either pins the catalog's runtime (4.2.3) or loads the
    // existing EmulatorJS mirror. Both are kept as they are: rewriting a
    // working pin is not this change.
    const pinned = /cdn\.emulatorjs\.org\/4\.2\.3\//.test(html);
    const mirrored = /cdn\.jsdelivr\.net\/gh\/[^"']+\/loader\.js/.test(html);
    assert.ok(pinned || mirrored, `${file} has no known EmulatorJS runtime`);
    // EmulatorJS 4.2.3 defaults save-state-location to "download": pressing
    // Save State downloads a file and writes nothing to the database Geegle
    // captures. Every assignment must carry the setting: a later duplicate
    // that lacks it silently overrides an earlier one.
    const assignments = [...html.matchAll(/EJS_defaultOptions\s*=\s*\{/g)];
    assert.ok(assignments.length > 0, `${file} declares no default options`);
    for (const match of assignments) {
      const at = match.index + match[0].length;
      assert.match(html.slice(at, html.indexOf('}', at)), /'save-state-location':\s*'browser'/,
        `${file} keeps save states outside the browser`);
    }
  }
});

test('the service worker injects the storage shim into every game document', async () => {
  // The shim is injected at response time (each navigation), not written into
  // the wrappers: see public/geegle-sw.js. This is the owner of the injection.
  const worker = await readFile(new URL('../public/geegle-sw.js', import.meta.url), 'utf8');
  assert.match(worker, /geegle-storage-shim\.js/, 'the worker loads the shim');
  assert.match(worker, /data-geegle-storage/, 'the injected tag is marked');
  assert.match(worker, /\/\^\\\/games\\\/\[\^\/\]\+\\\.html\$\/i/, 'the worker intercepts game documents');
  assert.match(worker, /request\.mode !== 'navigate'/, 'only navigations are rewritten');
  assert.match(worker, /self\.location\.origin/, 'the tag uses an absolute origin');
  const main = await readFile(new URL('../src/main.tsx', import.meta.url), 'utf8');
  const registration = await readFile(new URL('../src/lib/storageWorker.ts', import.meta.url), 'utf8');
  assert.match(main, /registerStorageWorker\(\)/, 'the app starts the shared registration');
  assert.match(registration, /serviceWorker\.register\('\/geegle-sw\.js'\)/, 'the app registers the worker');
  assert.match(registration, /location\.protocol === 'file:'/, 'file:// builds are left alone');
});

test('the captured emulator databases are the runtime persistence databases', async () => {
  assert.deepEqual([...EMULATOR_PROGRESS_DATABASES], ['/data/saves', 'EmulatorJS-states']);
});

test('the save adapters capture and restore the emulator store', async () => {
  const { outputFiles: [{ text }] } = await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: "export { adapterFor } from './src/lib/saveAdapters.ts';",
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
          contents: 'export const T = {}; export const supabase = null; export const isSupabaseConfigured = false;',
        }));
      },
    }],
  });
  const { adapterFor } = await import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);
  const adapter = adapterFor('cl1942nes', '/games/cl1942nes.html');
  assert.ok(adapter, 'the emulator game has an adapter');
  const user = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  // The launch URL the player uses is the one the service worker wraps.
  assert.equal(adapter.launchPath(user), `/games/cl1942nes.html?geegle_profile=${user}&geegle_game=cl1942nes`);
  // Restore refuses a save that belongs to another game (no cross-game writes).
  assert.throws(
    () => adapter.validate({ format: 'geegle-storage-v3', gameId: 'clother', localStorage: {}, indexedDB: [] }, user),
    /different game/,
  );
  // And refuses a database outside this account's namespace.
  assert.throws(
    () => adapter.validate({
      format: 'geegle-storage-v3',
      gameId: 'cl1942nes',
      localStorage: {},
      indexedDB: [{ name: 'EmulatorJS-states', version: 1, stores: [] }],
    }, user),
    /does not belong to this game/,
  );
});
