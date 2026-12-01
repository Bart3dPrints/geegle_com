// Saved views: repair of hostile documents, naming, 30-day recovery and the
// cap. Section ordering, dock shortcuts and undo/redo were retired with the
// cancelled rearrangement work and are no longer part of the contract.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const { outputFiles: [{ text }] } = await build({
  stdin: { resolveDir: process.cwd(), contents: "export * from './src/lib/layouts.ts';" },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const layouts = await import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);

test('a stored view is repaired instead of trusted', () => {
  const doc = layouts.normalizeLayout({
    sections: ['starred', 'unknown'],
    hidden: ['categories'],
    cardSize: 'gigantic',
    view: 'carousel',
    panelSizes: { starred: 99 },
    shortcutOrder: ['a'],
    locked: 'yes',
  });
  assert.deepEqual(doc, { cardSize: 'default', view: 'grid' });
  assert.deepEqual(layouts.normalizeLayout({ cardSize: 'large', view: 'list' }), {
    cardSize: 'large',
    view: 'list',
  });
});

test('names are trimmed, required and unique per target', () => {
  const doc = { cardSize: 'compact', view: 'list' };
  assert.equal(layouts.createLayout('  ', 'desktop', doc, []).ok, false);
  const one = layouts.createLayout('  Reading list  ', 'desktop', doc, []);
  assert.equal(one.ok, true);
  assert.equal(one.layout.name, 'Reading list');
  const duplicate = layouts.createLayout('reading list', 'desktop', doc, [one.layout]);
  assert.equal(duplicate.ok, false);
  const mobile = layouts.createLayout('reading list', 'mobile', doc, [one.layout]);
  assert.equal(mobile.ok, true);
});

test('at most 30 active views are kept', () => {
  const doc = { cardSize: 'default', view: 'grid' };
  let list = [];
  for (let index = 0; index < 30; index += 1) {
    const created = layouts.createLayout(`View ${index}`, 'desktop', doc, list);
    assert.equal(created.ok, true);
    list = [...list, created.layout];
  }
  assert.equal(layouts.createLayout('One more', 'desktop', doc, list).ok, false);
});

test('deleted views are recoverable for 30 days, then purged', () => {
  const doc = { cardSize: 'default', view: 'grid' };
  const created = layouts.createLayout('Night', 'desktop', doc, [], new Date('2026-01-01T00:00:00Z'));
  assert.equal(created.ok, true);
  const deleted = layouts.deleteLayout(created.layout, new Date('2026-01-01T00:00:00Z'));
  assert.equal(layouts.activeLayouts([deleted]).length, 0);
  assert.equal(layouts.deletedLayouts([deleted], new Date('2026-01-15T00:00:00Z')).length, 1);
  assert.equal(layouts.deletedLayouts([deleted], new Date('2026-03-15T00:00:00Z')).length, 0);
  const restored = layouts.restoreLayout(deleted, new Date('2026-01-10T00:00:00Z'));
  assert.equal(restored.deletedAt, null);
  assert.equal(restored.purgeAt, null);
  assert.equal(layouts.activeLayouts([restored]).length, 1);
});