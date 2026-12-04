// Path resolution for a copy opened straight from disk.
//
// The deployed site serves `/games/…` and `/artwork/…` from its origin. A
// file:// document has no origin, so those paths must become relative — and
// which relative path is correct depends on the layout of the build:
//
//   build:local   copies public/ next to index.html  -> ./games/…
//   build:offline leaves public/ as a sibling dir    -> ./public/games/…
//
// Getting this wrong is silent: the shell renders and every card artwork and
// launched game 404s. It has regressed twice, so both layouts are pinned here.

import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { build } from 'esbuild';

const { outputFiles: [{ text }] } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: "export { resolvePublicPath, isFileProtocol } from './src/lib/localFile.ts';",
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});

const { isFileProtocol, resolvePublicPath } = await import(
  `data:text/javascript;base64,${Buffer.from(text).toString('base64')}`
);

const setLocation = (protocol) => {
  Object.defineProperty(globalThis, 'location', { configurable: true, value: { protocol } });
};

afterEach(() => {
  delete globalThis.__GEEGLE_PUBLIC_PREFIX__;
});

test('a served page keeps its root-absolute paths', () => {
  setLocation('https:');
  assert.equal(isFileProtocol(), false);
  assert.equal(resolvePublicPath('/games/cl1.html'), '/games/cl1.html');
  assert.equal(resolvePublicPath('/artwork/cl1.webp'), '/artwork/cl1.webp');
});

test('file:// with public/ copied next to the document strips only the slash', () => {
  setLocation('file:');
  assert.equal(isFileProtocol(), true);
  assert.equal(resolvePublicPath('/games/cl1.html'), './games/cl1.html');
  assert.equal(resolvePublicPath('/artwork/cl1.webp'), './artwork/cl1.webp');
});

test('the single-file build declares its sibling public/ directory', () => {
  setLocation('file:');
  globalThis.__GEEGLE_PUBLIC_PREFIX__ = './public';
  assert.equal(resolvePublicPath('/games/cl1.html'), './public/games/cl1.html');
  assert.equal(resolvePublicPath('/artwork/cl1.webp'), './public/artwork/cl1.webp');
  // A trailing slash on the declared prefix cannot double up.
  globalThis.__GEEGLE_PUBLIC_PREFIX__ = './public/';
  assert.equal(resolvePublicPath('/games/cl1.html'), './public/games/cl1.html');
});

test('other sites and already-relative paths are never rewritten', () => {
  setLocation('file:');
  globalThis.__GEEGLE_PUBLIC_PREFIX__ = './public';
  for (const unchanged of [
    'https://example.com/game.html',
    'http://example.com/game.html',
    '//cdn.example.com/game.html',
    './public/games/cl1.html',
    'games/cl1.html',
  ]) {
    assert.equal(resolvePublicPath(unchanged), unchanged);
  }
  assert.equal(resolvePublicPath(null), '');
  assert.equal(resolvePublicPath(undefined), '');
});
