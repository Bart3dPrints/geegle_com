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
  const mirrors = wrappers.filter(({ html }) => !/cdn\.emulatorjs\.org\/4\.2\.3\//.test(html));
  for (const { file, html } of wrappers) {
    // A wrapper either pins the catalog's runtime (4.2.3) or loads the
    // existing EmulatorJS mirror. Both are kept as they are: rewriting a
    // working pin is not this change.
    const pinned = /cdn\.emulatorjs\.org\/4\.2\.3\//.test(html);
    const mirrored = /cdn\.jsdelivr\.net\/gh\/[^"']+\/loader\.js/.test(html);
    assert.ok(pinned || mirrored, `${file} has no known EmulatorJS runtime`);
    // EmulatorJS 4.2.3 defaults save-state-location to "download": pressing
    // Save State downloads a file and writes nothing to the database Geegle
    // captures. This setting is what makes save-state cloud capture honest.
    assert.match(html, /'save-state-location':\s*'browser'/, `${file} does not keep save states in the browser`);
  }
  // The mirrored wrappers are recorded, not silently treated as pinned.
  assert.ok(mirrors.length < wrappers.length, 'at least the catalog runtime is pinned');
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
  assert.match(adapter.launchPath('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), /geegle_profile=/);
  // Restore refuses a save that belongs to another game (no cross-game writes).
  assert.throws(
    () => adapter.validate({ format: 'geegle-storage-v3', gameId: 'clother', localStorage: {}, indexedDB: [] }, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
    /different game/,
  );
});
