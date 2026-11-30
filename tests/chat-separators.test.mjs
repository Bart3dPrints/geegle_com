// Date and time separators for private and group conversations.
//
// A separator appears when the calendar day changes, or when the gap between
// two messages is long enough to be a meaningful pause. The threshold is
// centralised here so the rule is testable and not scattered through JSX.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const { outputFiles: [{ text }] } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: "export { messageSeparator, SEPARATOR_INACTIVITY_MS, dayKey, clampChatSidebarWidth, CHAT_SIDEBAR_MIN, CHAT_SIDEBAR_MAX, CHAT_SIDEBAR_DEFAULT } from './src/lib/chat.ts';",
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const { messageSeparator, SEPARATOR_INACTIVITY_MS, dayKey, clampChatSidebarWidth, CHAT_SIDEBAR_MIN, CHAT_SIDEBAR_MAX, CHAT_SIDEBAR_DEFAULT } = await import(
  `data:text/javascript;base64,${Buffer.from(text).toString('base64')}`
);

const at = (iso) => new Date(iso);

test('the first message of a thread gets a date separator', () => {
  const separator = messageSeparator(null, '2026-11-29T18:00:00.000Z', at('2026-11-29T19:00:00.000Z'));
  assert.equal(separator.kind, 'date');
  assert.equal(separator.label, 'Today');
});

test('a new calendar day gets a date separator', () => {
  const separator = messageSeparator(
    '2026-11-28T23:50:00.000Z',
    '2026-11-29T00:10:00.000Z',
    at('2026-11-29T12:00:00.000Z'),
  );
  assert.equal(separator.kind, 'date');
});

test('a meaningful same-day pause gets a time separator', () => {
  const separator = messageSeparator(
    '2026-11-29T14:00:00.000Z',
    '2026-11-29T14:31:00.000Z',
    at('2026-11-29T16:00:00.000Z'),
  );
  assert.equal(separator.kind, 'time');
  assert.match(separator.label, /\d/);
});

test('rapid messages and sub-threshold gaps get no separator', () => {
  assert.equal(
    messageSeparator('2026-11-29T14:00:00.000Z', '2026-11-29T14:00:30.000Z', at('2026-11-29T15:00:00.000Z')),
    null,
  );
  const justUnder = new Date('2026-11-29T14:00:00.000Z').getTime() + SEPARATOR_INACTIVITY_MS - 1000;
  assert.equal(
    messageSeparator('2026-11-29T14:00:00.000Z', new Date(justUnder).toISOString(), at('2026-11-29T16:00:00.000Z')),
    null,
  );
});

test('the threshold is exactly thirty minutes and exported once', () => {
  assert.equal(SEPARATOR_INACTIVITY_MS, 30 * 60 * 1000);
  const exactly = new Date('2026-11-29T14:00:00.000Z').getTime() + SEPARATOR_INACTIVITY_MS;
  assert.equal(
    messageSeparator('2026-11-29T14:00:00.000Z', new Date(exactly).toISOString(), at('2026-11-29T16:00:00.000Z')).kind,
    'time',
  );
});

test('a stored sidebar width is clamped to the usable range', () => {
  assert.equal(clampChatSidebarWidth(CHAT_SIDEBAR_MIN - 50), CHAT_SIDEBAR_MIN);
  assert.equal(clampChatSidebarWidth(CHAT_SIDEBAR_MAX + 50), CHAT_SIDEBAR_MAX);
  assert.equal(clampChatSidebarWidth('nonsense'), CHAT_SIDEBAR_DEFAULT);
  assert.equal(clampChatSidebarWidth(287.6), 288);
});

test('invalid timestamps never produce a broken separator', () => {
  assert.equal(messageSeparator(null, 'not-a-date', at('2026-11-29T16:00:00.000Z')), null);
  assert.equal(messageSeparator('not-a-date', '2026-11-29T14:00:00.000Z', at('2026-11-29T16:00:00.000Z')), null);
  assert.equal(dayKey('not-a-date'), '');
});
