// Startup hand-off: a successful entry unlock plays the animation exactly once.

import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const { outputFiles: [{ text }] } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `export {
      markStartupPending,
      consumeStartupPending,
      onEntryUnlock,
    } from './src/lib/startup.ts';`,
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const startup = await import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}

function browserGlobals() {
  globalThis.sessionStorage = memoryStorage();
  globalThis.window = new EventTarget();
}

test('one mark is consumed by exactly one animation', () => {
  browserGlobals();
  assert.equal(startup.consumeStartupPending(), false, 'an ordinary reload plays nothing');
  startup.markStartupPending();
  assert.equal(startup.consumeStartupPending(), true, 'the unlock plays once');
  assert.equal(startup.consumeStartupPending(), false, 'a second read cannot replay it');
});

test('an unlock notifies the current page immediately', () => {
  browserGlobals();
  let seen = 0;
  const stop = startup.onEntryUnlock(() => { seen += 1; });
  startup.markStartupPending();
  assert.equal(seen, 1);
  stop();
  startup.markStartupPending();
  assert.equal(seen, 1, 'the listener is removed cleanly');
});

test('disabled session storage degrades quietly', () => {
  globalThis.sessionStorage = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
    removeItem() { throw new Error('blocked'); },
  };
  globalThis.window = new EventTarget();
  assert.doesNotThrow(() => startup.markStartupPending());
  assert.equal(startup.consumeStartupPending(), false);
});
