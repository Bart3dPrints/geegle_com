// Ratings, nicknames/notes and queue order: real averages only, one vote per
// account, unrated distinct from zero, stable queue rearrangement.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const { outputFiles: [{ text }] } = await build({
  stdin: { resolveDir: process.cwd(), contents: "export * from './src/lib/gameMeta.ts';" },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const meta = await import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);

const games = [
  { id: 'a', title: 'Alpha' },
  { id: 'b', title: 'Beta' },
  { id: 'c', title: 'Charlie' },
];

test('averages use one rating per account and ignore invalid rows', () => {
  const aggregates = meta.aggregateRatings([
    { gameId: 'a', userId: 'u1', stars: 5 },
    { gameId: 'a', userId: 'u1', stars: 3 },
    { gameId: 'a', userId: 'u2', stars: 4 },
    { gameId: 'a', userId: 'u3', stars: 9 },
    { gameId: 'b', userId: 'u1', stars: 1 },
  ]);
  assert.equal(aggregates.get('a').count, 2);
  assert.equal(aggregates.get('a').average, 3.5);
  assert.equal(aggregates.get('b').average, 1);
  assert.equal(aggregates.get('c'), undefined);
});

test('a game without ratings is null, never zero', () => {
  assert.equal(meta.ratingLabel({ average: null, count: 0 }), 'Not rated yet');
  assert.equal(meta.ratingLabel(undefined), 'Not rated yet');
  assert.match(meta.ratingLabel({ average: 1, count: 2 }), /^1\.0 ★ · 2 ratings$/);
});

test('sorting distinguishes rated and unrated games', () => {
  const aggregates = new Map([
    ['a', { average: 2, count: 1 }],
    ['b', { average: 5, count: 1 }],
  ]);
  assert.deepEqual(meta.sortByRating(games, aggregates, 'default').map((g) => g.id), ['a', 'b', 'c']);
  assert.deepEqual(meta.sortByRating(games, aggregates, 'highest').map((g) => g.id), ['b', 'a', 'c']);
  assert.deepEqual(meta.sortByRating(games, aggregates, 'lowest').map((g) => g.id), ['a', 'b', 'c']);
  assert.deepEqual(
    meta.sortByRating(games, aggregates, 'unrated').map((g) => g.id),
    ['c', 'a', 'b'],
    'unrated games are grouped first, then rated by name',
  );
});

test('nicknames are trimmed, bounded and clearable', () => {
  assert.deepEqual(meta.validateNickname('  My Game  '), { ok: true, value: 'My Game' });
  assert.deepEqual(meta.validateNickname('   '), { ok: true, value: null });
  assert.equal(meta.validateNickname('x'.repeat(41)).ok, false);
  assert.equal(meta.validateNickname('a\u0000b').value, 'ab');
});

test('notes are private text with a bound, and empty clears them', () => {
  assert.deepEqual(meta.validateNote('  hello\r\nworld  '), { ok: true, value: 'hello\nworld' });
  assert.deepEqual(meta.validateNote('   '), { ok: true, value: null });
  assert.equal(meta.validateNote('x'.repeat(2001)).ok, false);
});

test('queue add is idempotent and order preserving', () => {
  let queue = [];
  queue = meta.addToQueue(queue, 'a');
  queue = meta.addToQueue(queue, 'b');
  queue = meta.addToQueue(queue, 'a');
  assert.deepEqual(queue, ['a', 'b']);
  assert.deepEqual(meta.removeFromQueue(queue, 'a'), ['b']);
  assert.deepEqual(meta.moveInQueue(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);
  assert.deepEqual(meta.moveInQueue(['a', 'b'], 0, 9), ['a', 'b']);
  assert.deepEqual(meta.normalizeQueue(['a', 'a', '', 'b']), ['a', 'b']);
});

test('continue playing uses the most recent genuine launch of a known game', () => {
  const known = new Set(['a', 'c']);
  assert.equal(meta.lastPlayedId(['removed', 'c', 'a'], known), 'c');
  assert.equal(meta.lastPlayedId([], known), null);
});
