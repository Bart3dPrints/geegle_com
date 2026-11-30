// Layouts: repair of hostile records, essential controls, per-device named
// layouts, 30-day recovery, undo/redo and the "one section stays visible" rule.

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

test('a stored layout is repaired instead of trusted', () => {
  const doc = layouts.normalizeLayout({
    sections: ['starred', 'starred', 'unknown', 'dock'],
    hidden: ['categories', 'unknown', 'starred'],
    cardSize: 'gigantic',
    view: 'carousel',
    panelSizes: { starred: 99, recent: 0.1, hack: 5 },
    shortcutOrder: ['a', 'a', 7],
    locked: 'yes',
  });
  assert.deepEqual(doc.sections, ['starred', 'dock']);
  assert.deepEqual(doc.hidden, ['categories']);
  assert.equal(doc.cardSize, 'default');
  assert.equal(doc.view, 'grid');
  assert.deepEqual(doc.panelSizes, { starred: 2, recent: 0.5 });
  assert.deepEqual(doc.shortcutOrder, ['a']);
  assert.equal(doc.locked, false);
});

test('a layout cannot hide the account, settings, navigation or search', () => {
  const doc = layouts.normalizeLayout({
    sections: ['starred'],
    hidden: ['account', 'settings', 'navigation', 'search'],
  });
  assert.deepEqual(doc.hidden, [], 'essential controls are not hideable layout elements');
  assert.equal(layouts.ESSENTIAL_ELEMENTS.includes('account'), true);
});

test('a layout with no library section is rejected', () => {
  const empty = { ...layouts.DEFAULT_LAYOUT, sections: [] };
  assert.equal(layouts.createLayout('Empty', 'desktop', empty, []).ok, false);
});

test('named layouts are unique per device and create a full record', () => {
  const first = layouts.createLayout('Work', 'desktop', layouts.DEFAULT_LAYOUT, [], new Date('2026-01-01T00:00:00Z'), 'one');
  assert.equal(first.ok, true);
  assert.equal(first.layout.id, 'layout-one');
  assert.equal(first.layout.target, 'desktop');
  const duplicate = layouts.createLayout('work', 'desktop', layouts.DEFAULT_LAYOUT, [first.layout]);
  assert.equal(duplicate.ok, false, 'names are compared case-insensitively per device');
  const mobile = layouts.createLayout('work', 'mobile', layouts.DEFAULT_LAYOUT, [first.layout]);
  assert.equal(mobile.ok, true, 'desktop and mobile names are independent');
});

test('delete keeps a layout recoverable for exactly 30 days', () => {
  const created = layouts.createLayout('Mine', 'desktop', layouts.DEFAULT_LAYOUT, [], new Date('2026-01-01T00:00:00Z'), 'x').layout;
  const deleted = layouts.deleteLayout(created, new Date('2026-02-01T00:00:00Z'));
  assert.equal(deleted.deletedAt, '2026-02-01T00:00:00.000Z');
  assert.equal(deleted.purgeAt, '2026-03-03T00:00:00.000Z');
  assert.equal(layouts.deletedLayouts([deleted], new Date('2026-03-02T23:59:00Z')).length, 1);
  assert.equal(layouts.deletedLayouts([deleted], new Date('2026-03-03T00:01:00Z')).length, 0);
  assert.equal(layouts.activeLayouts([deleted]).length, 0);
  assert.equal(layouts.restoreLayout(deleted).deletedAt, null);
});

test('duplicate produces a new id and a distinct name', () => {
  const created = layouts.createLayout('Mine', 'desktop', layouts.DEFAULT_LAYOUT, [], new Date(), 'a').layout;
  const copy = layouts.duplicateLayout(created, [created]);
  assert.notEqual(copy.id, created.id);
  assert.equal(copy.name, 'Mine copy');
  const second = layouts.duplicateLayout(created, [created, copy]);
  assert.equal(second.name, 'Mine copy 2');
});

test('rename refuses an occupied name', () => {
  const a = layouts.createLayout('One', 'desktop', layouts.DEFAULT_LAYOUT, [], new Date(), 'a').layout;
  const b = layouts.createLayout('Two', 'desktop', layouts.DEFAULT_LAYOUT, [], new Date(), 'b').layout;
  assert.equal(layouts.renameLayout(a, 'Two', [a, b]).ok, false);
  assert.equal(layouts.renameLayout(a, 'Three', [a, b]).ok, true);
});

test('undo and redo walk the layout history', () => {
  let history = layouts.layoutHistory(layouts.DEFAULT_LAYOUT);
  const list = layouts.commitLayout(history, { ...layouts.DEFAULT_LAYOUT, view: 'list' });
  assert.equal(list.present.view, 'list');
  const undone = layouts.undoLayout(list);
  assert.equal(undone.present.view, 'grid');
  const redone = layouts.redoLayout(undone);
  assert.equal(redone.present.view, 'list');
  assert.equal(layouts.undoLayout(layouts.layoutHistory(layouts.DEFAULT_LAYOUT)).present.view, 'grid');
});

test('toggling a section hides and restores it without losing its place', () => {
  const hidden = layouts.toggleSection(layouts.DEFAULT_LAYOUT, 'recent');
  assert.equal(hidden.sections.includes('recent'), false);
  assert.equal(hidden.hidden.includes('recent'), true);
  const restored = layouts.toggleSection(hidden, 'recent');
  assert.equal(restored.sections.includes('recent'), true);
  assert.equal(restored.hidden.includes('recent'), false);
});

test('moving a section keeps every other entry', () => {
  const moved = layouts.moveSection(layouts.DEFAULT_LAYOUT, 0, 2);
  assert.deepEqual(moved.sections.slice(0, 3), ['recent', 'categories', 'starred']);
  assert.equal(moved.sections.length, layouts.DEFAULT_LAYOUT.sections.length);
  assert.equal(layouts.moveSection(layouts.DEFAULT_LAYOUT, 0, 99), layouts.DEFAULT_LAYOUT);
});
