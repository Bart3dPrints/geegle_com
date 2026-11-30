// Reset capability is a contract with Run 4.3B's information menu: it must
// never advertise Reset for a game whose progress Geegle cannot clear.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { build } from 'esbuild';

const { outputFiles: [{ text }] } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: "export { resetCapabilityFor, MISSING_GAME_FILES } from './src/lib/resetCapability.ts';",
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
const { resetCapabilityFor, MISSING_GAME_FILES } = await import(
  `data:text/javascript;base64,${Buffer.from(text).toString('base64')}`
);

const game = (id, path = `/games/${id}.html`, kind = 'game') => ({ id, path, kind });

test('an available shimmed game can be reset', () => {
  const capability = resetCapabilityFor(game('clthedude'));
  assert.equal(capability.canReset, true);
  assert.equal(capability.reason, undefined);
});

test('external services cannot claim reset support', () => {
  const proxy = resetCapabilityFor(game('clremote', 'https://example.com/game', 'proxy'));
  assert.equal(proxy.canReset, false);
  assert.match(proxy.reason, /another service/i);
  const stream = resetCapabilityFor(game('clstream', '/games/s.html', 'stream'));
  assert.equal(stream.canReset, false);
});

test('a missing game file is not offered a reset', () => {
  const [id] = MISSING_GAME_FILES;
  const capability = resetCapabilityFor(game(id));
  assert.equal(capability.canReset, false);
  assert.match(capability.reason, /missing/i);
});

test('the missing-file set matches the committed manifest exactly', () => {
  const manifest = JSON.parse(readFileSync(new URL('../docs/game-compatibility.json', import.meta.url), 'utf8'));
  const missing = manifest.games.filter((entry) => entry.launch === 'missing-file').map((entry) => entry.id).sort();
  assert.deepEqual([...MISSING_GAME_FILES].sort(), missing);
});
