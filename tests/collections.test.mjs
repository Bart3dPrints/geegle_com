// Collections: owner-only management, contributor editing, private/friends
// visibility and 30-day recovery.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const { outputFiles: [{ text }] } = await build({
  stdin: { resolveDir: process.cwd(), contents: "export * from './src/lib/collections.ts';" },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const collections = await import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);

const base = {
  id: 'col-1',
  ownerId: 'owner',
  name: 'Co-op night',
  description: '',
  visibility: 'friends',
  games: ['a', 'b'],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const members = [
  { collectionId: 'col-1', userId: 'friend', role: 'contributor', addedAt: '2026-01-02T00:00:00.000Z' },
];

test('names and descriptions are validated', () => {
  assert.equal(collections.validateCollectionName('   ').ok, false);
  assert.deepEqual(collections.validateCollectionName('  Favorites '), { ok: true, value: 'Favorites' });
  assert.equal(collections.validateCollectionName('x'.repeat(61)).ok, false);
  assert.equal(collections.validateCollectionDescription('x'.repeat(281)).ok, false);
});

test('only the owner may rename, delete, share or manage members', () => {
  for (const action of ['view', 'edit-games', 'rename', 'delete', 'share', 'manage-members']) {
    assert.equal(collections.can(base, members, 'owner', action), true, `owner ${action}`);
  }
  assert.equal(collections.can(base, members, 'friend', 'edit-games'), true);
  assert.equal(collections.can(base, members, 'friend', 'view'), false, 'view is governed by canView');
  for (const action of ['rename', 'delete', 'share', 'manage-members']) {
    assert.equal(collections.can(base, members, 'friend', action), false, `contributor ${action}`);
  }
  assert.equal(collections.can(base, members, 'stranger', 'edit-games'), false);
  assert.equal(collections.can(base, members, null, 'view'), false);
});

test('private collections are owner-only; friends-only needs a friendship', () => {
  const privateCollection = { ...base, visibility: 'private' };
  assert.equal(collections.canView(privateCollection, [], 'friend', true), false);
  assert.equal(collections.canView(base, members, 'friend', false), true, 'explicit membership wins');
  assert.equal(collections.canView(base, [], 'friend', true), true);
  assert.equal(collections.canView(base, [], 'stranger', false), false);
  assert.equal(collections.canView(base, [], 'owner', false), true);
});

test('deleted collections are recoverable for 30 days', () => {
  const deleted = collections.softDelete(base, new Date('2026-02-01T00:00:00Z'));
  assert.equal(deleted.purgeAt, '2026-03-03T00:00:00.000Z');
  assert.equal(collections.isDeleted(deleted, new Date('2026-02-28T00:00:00Z')), true);
  assert.equal(collections.isDeleted(deleted, new Date('2026-03-04T00:00:00Z')), false);
  assert.equal(collections.restore(deleted).deletedAt, null);
});

test('game ids are unique and bounded', () => {
  assert.deepEqual(collections.uniqueGames(['a', 'a', '', 'b']), ['a', 'b']);
});

test('share payloads use stable ids and parse defensively', () => {
  const payload = collections.collectionSharePayload(base, 'Owner');
  assert.deepEqual(payload, {
    kind: 'collection',
    collectionId: 'col-1',
    name: 'Co-op night',
    gameIds: ['a', 'b'],
    ownerName: 'Owner',
  });
  assert.deepEqual(collections.parseSharedCollection(payload), payload);
  assert.equal(collections.parseSharedCollection({ kind: 'collection', collectionId: 'x' }), null);
  assert.equal(collections.parseSharedCollection(null), null);
});
