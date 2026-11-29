import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const app = readFileSync('src/App.tsx', 'utf8');
const settings = readFileSync('src/components/Settings.tsx', 'utf8');
const blocked = readFileSync('src/components/BlockedAccounts.tsx', 'utf8');

test('the Suggestions application is presented as Feedback', () => {
  const entry = app.slice(app.indexOf("id: 'suggestions'"), app.indexOf('},', app.indexOf("id: 'suggestions'")));
  assert.match(entry, /title: 'Feedback'/);
  assert.ok(!/title: 'Suggestions'/.test(entry), 'no visible Suggestions title remains');
  assert.match(entry, /path: '\/games\/suggestions\.html'/, 'the existing form URL is preserved');
  assert.match(entry, /'suggestions'/, 'the old alias still finds it');
});

test('Settings renders the complete blocked-account list with unblock', () => {
  assert.match(settings, /<BlockedAccounts username=\{username\} \/>/);
  assert.match(blocked, /loadSocial\(\)/);
  assert.match(blocked, /unblockUser\(userId\)/);
  assert.match(blocked, /data-blocked-list/);
  assert.match(blocked, /data-blocked-empty/);
  assert.match(blocked, /data-tutorial="settings-blocked"/);
});

test('the chat surface occupies the viewport and has a resizable, persisted list', () => {
  const appSurface = app.slice(app.indexOf("tab === 'chat'"), app.indexOf('aria-label="Proxies"'));
  assert.match(appSurface, /flex min-h-0 w-full max-w-none flex-1 flex-col/);
  const chat = readFileSync('src/components/Chat.tsx', 'utf8');
  assert.match(chat, /relative flex min-h-0 w-full flex-1 flex-col/);
  assert.ok(!/heightOffset/.test(chat), 'the chat no longer guesses the header height');
  assert.match(chat, /data-chat-resizer/);
  assert.match(chat, /role="separator"/);
  assert.match(chat, /saveChatSidebarWidth\(userId, sidebarWidthRef\.current\)/);
  assert.match(chat, /md:w-\[var\(--chat-sidebar-width\)\]/);
  assert.ok(!/h-\[min\(72vh,620px\)\]/.test(chat), 'the floating island height is gone');
});

test('private and group messages use the central separator rule', () => {
  const chat = readFileSync('src/components/Chat.tsx', 'utf8');
  assert.match(chat, /messageSeparator\(previous\?\.createdAt \?\? null, message\.createdAt\)/);
  assert.match(chat, /data-chat-separator=\{separator\.kind\}/);
});
