// Run 14 owner announcement contracts.
//
// The copy is owner-authored: an edit here is a product change, not a test
// fix. Dismissal is versioned and split by scope (session vs browser), and the
// modal must never mount on the landing page or over a game.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const announcement = readFileSync('src/lib/ownerAnnouncement.ts', 'utf8');
const component = readFileSync('src/components/OwnerAnnouncement.tsx', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');

const EXACT_TEXT =
  "hi guys :) if ygs arent gonna use chat notifs or friends ima remove it cus it lowk adds like 3 gb's of code and it takes me ages to clone the github repo. if you want it kept, send a message in the public channel.";

test('the announcement copy is exact owner copy', () => {
  assert.ok(announcement.includes(EXACT_TEXT), 'owner copy must be preserved verbatim');
  assert.ok(component.includes('OWNER_ANNOUNCEMENT_TEXT'));
});

test('the versioned key lets a future announcement appear again', () => {
  assert.ok(announcement.includes("OWNER_ANNOUNCEMENT_VERSION = 'owner-2026-12'"));
  assert.ok(announcement.includes('geegle-owner-announcement:${OWNER_ANNOUNCEMENT_VERSION}'));
  assert.ok(announcement.includes('geegle-owner-announcement-session:${OWNER_ANNOUNCEMENT_VERSION}'));
});

test('Close is session-scoped and Never show again is browser-scoped', () => {
  assert.ok(announcement.includes('sessionStorage'));
  assert.ok(announcement.includes('localStorage'));
  assert.ok(announcement.includes('closeOwnerAnnouncementForSession'));
  assert.ok(announcement.includes('neverShowOwnerAnnouncement'));
  assert.ok(component.includes('onNeverShow'));
  assert.ok(component.includes('onClose'));
  assert.ok(component.includes('Close'));
  assert.ok(component.includes('Never show again'));
});

test('the dialog has no heading, title, developer label or icon', () => {
  assert.ok(!component.includes('<h1'), 'no h1');
  assert.ok(!component.includes('<h2'), 'no h2');
  assert.ok(!component.includes('<h3'), 'no h3');
  assert.ok(!component.includes('title='), 'no title attribute');
  assert.ok(!component.includes('Megaphone'), 'no megaphone icon');
  // The only icon is the small close cross.
  const icons = [...component.matchAll(/from 'lucide-react'/g)];
  assert.equal(icons.length, 1);
  assert.ok(component.includes("import { X } from 'lucide-react'"));
});

test('the dialog is accessible and responsive', () => {
  assert.ok(component.includes('role="dialog"'));
  assert.ok(component.includes('aria-modal="true"'));
  assert.ok(component.includes('aria-label="Owner announcement"'), 'the dialog needs an accessible name');
  assert.ok(component.includes('aria-describedby'));
  assert.ok(component.includes('Escape'));
  assert.ok(component.includes("event.key !== 'Tab'"), 'Tab must be trapped');
  assert.ok(component.includes('sm:'), 'small screens need a responsive size');
  assert.ok(component.includes('flex-wrap'), 'buttons must wrap on narrow screens');
  assert.ok(component.includes('useReducedMotion'));
});

test('the announcement never mounts on the landing page or over a game', () => {
  assert.ok(app.includes("import { OwnerAnnouncement } from './components/OwnerAnnouncement'"));
  // Read the real mount condition instead of pinning the whole expression, so
  // adding a safety gate does not fail this contract. Every gate below is
  // still required.
  const lines = app.split('\n');
  const mountAt = lines.findIndex((line) => line.includes('<OwnerAnnouncement'));
  assert.ok(mountAt > 0, 'App must mount OwnerAnnouncement');
  // The condition sits on the JSX line just before the element.
  const mount = lines.slice(Math.max(0, mountAt - 1), mountAt + 1).join(' ');
  for (const gate of ["ownerNoticeOpen", "!showLanding", "startupStage === 'off'",
    '!active', '!activeProxy', '!youtubeOpen', '!tutorial.active', 'tab !== \'chat\'']) {
    assert.ok(mount.includes(gate), `mount condition must keep ${gate}`);
  }
  // It queues behind the existing notice, reminders and dialogs.
  for (const gate of ['!noticeOpen', '!reminderOpen', '!authOpen', '!settingsOpen', '!pendingProxy']) {
    assert.ok(mount.includes(gate), `mount condition must keep ${gate}`);
  }
  // It survives ordinary navigation instead of reopening: one mount per tab.
  assert.ok(app.includes('ownerNoticeShownRef.current = true'));
});

test('closing, never-showing and starting a game each clear the dialog', () => {
  assert.ok(app.includes('closeOwnerAnnouncementForSession()'));
  assert.ok(app.includes('neverShowOwnerAnnouncement()'));
  assert.ok(app.includes('setOwnerNoticeOpen(false)'));
});

test('the announcement never removes chat, notifications or friends', () => {
  for (const surface of ['Chat', 'Notifications', 'Friends']) {
    const files = readFileSync('src/App.tsx', 'utf8');
    assert.ok(files.includes(surface), `${surface} must stay mounted in App`);
  }
  assert.ok(!app.includes('removeSocialFeatures'));
});
