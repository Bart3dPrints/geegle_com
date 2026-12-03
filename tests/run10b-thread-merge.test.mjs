// Run 10B: reconciling the open thread must not discard earlier pages, while a
// removed message inside the fetched window must disappear.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

async function load(entry) {
  const { outputFiles: [{ text }] } = await build({
    stdin: { resolveDir: process.cwd(), contents: entry },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
  });
  return import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);
}

const chat = await load("export * from './src/lib/chat.ts';");

const message = (id, createdAt) => ({ id, createdAt });

test('a removed row inside the fetched window is dropped and older pages survive', () => {
  const current = [
    message('older', '2026-01-01T00:00:00Z'),
    message('a', '2026-01-02T00:00:00Z'),
    message('removed', '2026-01-03T00:00:00Z'),
    message('c', '2026-01-04T00:00:00Z'),
  ];
  const fresh = [
    message('a', '2026-01-02T00:00:00Z'),
    message('c', '2026-01-04T00:00:00Z'),
  ];
  assert.deepEqual(
    chat.mergeMessageWindow(current, fresh).map((row) => row.id),
    ['older', 'a', 'c'],
  );
});

test('earlier loaded pages are kept and new rows are inserted in order', () => {
  const current = [
    message('older-1', '2026-01-01T00:00:00Z'),
    message('older-2', '2026-01-02T00:00:00Z'),
    message('a', '2026-01-03T00:00:00Z'),
  ];
  const fresh = [
    message('a', '2026-01-03T00:00:00Z'),
    message('b', '2026-01-04T00:00:00Z'),
  ];
  assert.deepEqual(
    chat.mergeMessageWindow(current, fresh).map((row) => row.id),
    ['older-1', 'older-2', 'a', 'b'],
  );
});

test('an empty server page clears the thread', () => {
  assert.deepEqual(chat.mergeMessageWindow([message('a', '2026-01-01T00:00:00Z')], []), []);
});

test('a complete server history drops the removed last loaded row', () => {
  const current = [
    message('removed', '2026-01-01T00:00:00Z'),
    message('a', '2026-01-02T00:00:00Z'),
    message('b', '2026-01-03T00:00:00Z'),
  ];
  const fresh = [
    message('a', '2026-01-02T00:00:00Z'),
    message('b', '2026-01-03T00:00:00Z'),
  ];
  assert.deepEqual(
    chat.mergeMessageWindow(current, fresh, true).map((row) => row.id),
    ['a', 'b'],
  );
});

test('the merge boundary compares created_at and then id', () => {
  const current = [
    message('older', '2026-01-01T00:00:00Z'),
    message('a', '2026-01-02T00:00:00Z'),
    message('z', '2026-01-02T00:00:00Z'),
  ];
  const fresh = [
    message('b', '2026-01-02T00:00:00Z'),
    message('c', '2026-01-03T00:00:00Z'),
  ];
  assert.deepEqual(
    chat.mergeMessageWindow(current, fresh).map((row) => row.id),
    ['older', 'a', 'b', 'c'],
  );
});
