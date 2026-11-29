// One dock: validated entries, duplicates ignored, ordering preserved.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const { outputFiles: [{ text }] } = await build({
  stdin: { resolveDir: process.cwd(), contents: "export * from './src/lib/dock.ts';" },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const dock = await import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);

test('the default dock is the four primary sections', () => {
  assert.deepEqual(dock.DEFAULT_DOCK.map((entry) => entry.id), [
    'section:games', 'section:apps', 'section:queue', 'section:collections',
  ]);
  assert.deepEqual(dock.parseDock(null), dock.DEFAULT_DOCK);
});

test('invalid shortcuts are dropped and duplicates collapse', () => {
  const parsed = dock.parseDock([
    { id: 'cl2048', kind: 'game', label: '2048' },
    { id: 'cl2048', kind: 'game', label: '2048' },
    { id: 'section:games', kind: 'section', label: 'Games' },
    { id: 'section:fake', kind: 'section', label: 'Fake' },
    { id: 'bad id', kind: 'game', label: 'Bad' },
    { id: 'x', kind: 'banana', label: 'Kind' },
    { id: 'y', kind: 'app', label: '' },
  ]);
  assert.deepEqual(parsed.map((entry) => entry.id), ['cl2048', 'section:games']);
});

test('shortcuts can be added, removed and reordered', () => {
  let list = dock.addDockShortcut([], { id: 'a', kind: 'game', label: 'A' });
  list = dock.addDockShortcut(list, { id: 'b', kind: 'game', label: 'B' });
  list = dock.addDockShortcut(list, { id: 'a', kind: 'game', label: 'A' });
  assert.deepEqual(list.map((entry) => entry.id), ['a', 'b']);
  assert.deepEqual(dock.moveDockShortcut(list, 0, 1).map((entry) => entry.id), ['b', 'a']);
  assert.deepEqual(dock.removeDockShortcut(list, 'a').map((entry) => entry.id), ['b']);
});

test('the dock is capped', () => {
  let list = [];
  for (let index = 0; index < 30; index += 1) {
    list = dock.addDockShortcut(list, { id: `g${index}`, kind: 'game', label: `G${index}` });
  }
  assert.equal(list.length, dock.MAX_DOCK_SHORTCUTS);
});

test('a catalog entry becomes a shortcut with its stable id', () => {
  assert.deepEqual(dock.shortcutForEntry({ id: 'cl2048', title: '2048', kind: 'game' }), {
    id: 'cl2048', kind: 'game', label: '2048',
  });
  assert.equal(dock.shortcutForEntry({ id: 'youtube', title: 'YouTube', kind: 'stream' }).kind, 'app');
});
