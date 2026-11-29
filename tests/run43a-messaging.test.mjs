// Run 4.3A messaging and notification parsing.
//
// Server JSON is untrusted: only known fields survive, malformed rows are
// dropped, and an unsent message is never rendered as a placeholder.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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

test('a message keeps replies, reactions, pins, saved state and receipts', () => {
  const [row] = chat.parseMessages([
    {
      id: 'm2',
      conversationId: 'c1',
      body: 'hi',
      createdAt: '2026-11-29T10:00:00.000Z',
      authorName: 'Ann',
      mine: true,
      replyTo: {
        messageId: 'm1',
        authorName: 'Ben',
        body: 'original',
        createdAt: '2026-11-29T09:00:00.000Z',
        available: true,
        secret: 'x',
      },
      reactions: [
        { emoji: '❤️', count: 2, mine: false, users: ['leak'] },
        { emoji: '', count: 1, mine: true },
      ],
      pinned: true,
      saved: true,
      receipts: { deliveredAt: '2026-11-29T10:00:01.000Z', seenAt: null },
      extra: 'drop me',
    },
  ]);
  assert.equal(row.replyTo.available, true);
  assert.equal(row.replyTo.body, 'original');
  assert.deepEqual(Object.keys(row.replyTo).sort(), [
    'authorName', 'available', 'body', 'createdAt', 'messageId',
  ]);
  assert.deepEqual(row.reactions, [{ emoji: '❤️', count: 2, mine: false }]);
  assert.equal(row.pinned, true);
  assert.equal(row.saved, true);
  assert.equal(row.receipts.deliveredAt, '2026-11-29T10:00:01.000Z');
  assert.equal(row.receipts.seenAt, null);
  assert.equal(row.extra, undefined);
});

test('an unavailable reply exposes no identity or body', () => {
  const [row] = chat.parseMessages([
    {
      id: 'm3',
      conversationId: 'c1',
      body: 'reply',
      createdAt: '2026-11-29T10:00:00.000Z',
      replyTo: { available: false, authorName: 'Leak', body: 'secret' },
    },
  ]);
  assert.equal(row.replyTo.available, false);
  assert.equal(row.replyTo.authorName, 'Unknown');
  assert.equal(row.replyTo.body, '');
});

test('a group invitation payload is validated, not trusted', () => {
  const [row] = chat.parseMessages([
    {
      id: 'm4',
      conversationId: 'c1',
      kind: 'group_invite',
      payload: { invitationId: 'i1', conversationId: 'g1', title: 'Crew', inviterName: 'Ann' },
      body: null,
      createdAt: '2026-11-29T10:00:00.000Z',
    },
    {
      id: 'm5',
      conversationId: 'c1',
      kind: 'group_invite',
      payload: { title: 'Missing id' },
      createdAt: '2026-11-29T10:00:00.000Z',
    },
  ]);
  assert.equal(row.kind, 'group_invite');
  assert.equal(row.payload.invitationId, 'i1');
  const invalid = chat.parseMessages([
    { id: 'm6', conversationId: 'c1', kind: 'group_invite', payload: { title: 'x' }, createdAt: 't' },
  ])[0];
  assert.equal(invalid.payload, null);
});

test('conversations expose mute and icon state', () => {
  const [row] = chat.parseConversations([
    {
      id: 'c1',
      kind: 'group',
      title: 'Crew',
      muted: true,
      iconPath: 'c1/1.jpg',
      memberCount: 3,
      lastActivityAt: 't',
    },
  ]);
  assert.equal(row.muted, true);
  assert.equal(row.iconPath, 'c1/1.jpg');
  assert.equal(row.otherAvatarPath, null);
});

test('notifications keep only known categories and fields', () => {
  const parsed = notifications.parseNotification({
    id: 'n1',
    category: 'mention',
    title: 'Ann mentioned you',
    body: 'hello @you',
    conversationId: 'c1',
    messageId: 'm1',
    link: { tab: 'chat', conversationId: 'c1', messageId: 'm1', email: 'leak' },
    createdAt: 't',
    read: false,
    token: 'secret',
  });
  assert.equal(parsed.category, 'mention');
  assert.equal(parsed.read, false);
  assert.deepEqual(Object.keys(parsed.link).sort(), ['conversationId', 'messageId', 'tab']);
  assert.equal(notifications.parseNotification({ id: 'n2', category: 'unknown', title: 'x' }), null);
  assert.equal(notifications.parseNotification({ id: 'n3', category: 'message', title: 'x' }).body, null);
});

test('session descriptions are honest about unknown agents', () => {
  assert.equal(
    notifications.describeUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15'),
    'Safari on macOS',
  );
  assert.equal(
    notifications.describeUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0 Safari/537.36'),
    'Chrome on Windows',
  );
  assert.equal(notifications.describeUserAgent(null), 'Unknown browser');
});

test('unsend leaves no placeholder in the conversation surface', async () => {
  const source = await readFile('src/components/Chat.tsx', 'utf8');
  assert.equal(source.includes('Message unsent'), false);
  assert.ok(source.includes('data-receipt'), 'the receipt state is rendered');
  assert.ok(source.includes('data-invite-accept'), 'invitations can be accepted');
  assert.ok(source.includes('data-saved-message'), 'saved messages are reachable');
});
