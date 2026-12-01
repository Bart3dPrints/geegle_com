// The stored dock list is compatibility data only: validated entries, duplicates
// ignored, ordering preserved, capped. Run 7F removed the dock UI, so these
// tests guard that old accounts still load and re-save without losing data.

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

test('the legacy default dock is the four primary sections', () => {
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

test('the stored list is capped', () => {
  const parsed = dock.parseDock(
    Array.from({ length: 30 }, (_, index) => ({ id: `g${index}`, kind: 'game', label: `G${index}` })),
  );
  assert.equal(parsed.length, dock.MAX_DOCK_SHORTCUTS);
});