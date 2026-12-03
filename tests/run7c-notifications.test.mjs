// Run 7C: public chat ordering, notification merging and the unread store.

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
const notifications = await load("export * from './src/lib/notifications.ts';");

const conversation = (id, kind, extra = {}) => ({
  id,
  kind,
  title: id,
  iconPath: null,
  otherUserId: null,
  otherAvatarPath: null,
  role: 'member',
  pinned: false,
  muted: false,
  memberCount: kind === 'dm' ? 2 : 8,
  lastActivityAt: '2026-11-28T10:00:00.000Z',
  lastMessage: null,
  unread: 0,
  ...extra,
});

test('public chat is first regardless of recency, unread or pins', () => {
  const sorted = chat.sortConversations([
    conversation('dm-pinned', 'dm', { pinned: true, unread: 12 }),
    conversation('group', 'group', { unread: 4 }),
    conversation('public', 'public'),
    conversation('dm-new', 'dm', { unread: 1 }),
  ]);
  assert.equal(sorted[0].kind, 'public');
  assert.deepEqual(sorted.map((entry) => entry.id).slice(1), ['dm-pinned', 'group', 'dm-new']);
});

test('duplicate conversation rows collapse to one', () => {
  const sorted = chat.sortConversations([
    conversation('public', 'public'),
    conversation('public', 'public'),
  ]);
  assert.equal(sorted.length, 1);
});

test('notification pages merge by id, newest first, bounded', () => {
  const base = {
    category: 'message',
    title: 'hi',
    body: null,
    conversationId: null,
    messageId: null,
    link: null,
  };
  const merged = notifications.mergeNotifications(
    [{ ...base, id: 'a', createdAt: '2026-11-28T10:00:00.000Z', read: false }],
    [
      { ...base, id: 'a', createdAt: '2026-11-28T10:00:00.000Z', read: true },
      { ...base, id: 'b', createdAt: '2026-11-28T11:00:00.000Z', read: false },
    ],
  );
  assert.deepEqual(merged.map((entry) => entry.id), ['b', 'a']);
  assert.equal(merged.find((entry) => entry.id === 'a').read, true);

  const many = Array.from({ length: 80 }, (_, index) => ({
    ...base,
    id: `n${index}`,
    createdAt: new Date(Date.UTC(2026, 10, 28, 10, index)).toISOString(),
    read: false,
  }));
  assert.equal(notifications.mergeNotifications([], many).length, 50);
  assert.equal(notifications.mergeNotifications([], many, 10).length, 10);
});

test('the unread store is shared, clamped and observable', () => {
  const seen = [];
  const stop = notifications.watchNotificationUnread(() => seen.push(notifications.getNotificationUnread()));
  notifications.setNotificationUnread(3);
  notifications.setNotificationUnread(-5);
  notifications.setNotificationUnread(2.9);
  stop();
  notifications.setNotificationUnread(9);
  assert.equal(notifications.getNotificationUnread(), 9);
  assert.deepEqual(seen, [3, 0, 2]);
});

test('the notification header reads the shared counter, not a page slice', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync('src/components/Notifications.tsx', 'utf8');
  assert.match(source, /const unreadCount = unreadTotal/);
  assert.doesNotMatch(source, /const unreadCount = items\.filter/);
  assert.match(source, /watchNotificationUnread/);
});
