// Cloud-save feedback guards: routine results are compact and transient,

// while conflicts and failures stay actionable without covering the game.


import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

const player = readFileSync('src/components/GamePlayer.tsx', 'utf8');

test('the opaque persistent banner is gone', () => {
  assert.ok(!/manualMsg/.test(player), 'the old persistent message state is removed');
  assert.ok(!/bg-neutral-900\/95/.test(player), 'the opaque banner background is gone');
  assert.ok(!/Saved to Cloud/.test(player), 'no standing title-case status label');
  assert.ok(!/Cloud Saves Unsupported/.test(player), 'no standing unsupported badge');
});

test('the indicator is compact and does not intercept gameplay input', () => {
  assert.match(player, /bg-neutral-950\/35/, 'indicator sits at roughly one third opacity');
  assert.match(player, /pointer-events-none absolute inset-x-3 bottom-3/, 'the chip container ignores pointer input');
  assert.match(player, /pointer-events-auto/, 'only explicit actions accept clicks');
  assert.equal(player.match(/inset-x-3 bottom-3/g)?.length, 1);
  assert.ok(!/backdrop-blur/.test(player), 'no expensive backdrop blur');
});

test('routine notices expire but actionable failures do not', () => {
  assert.match(player, /notice\.ttl <= 0/, 'ttl zero marks a persistent notice');
  assert.match(player, /setNotice\(\(current\) => current\?\.id === notice\.id \? null : current\)/);
  assert.match(player, /showNotice\(result\.error \?\? 'Save failed\.', 'error', 0\)/);
  assert.match(player, /if \(!result\.ok\) \{\n\s+showNotice\(result\.error \?\? 'Reset failed\.', 'error', 0\)/);
});

test('routine startCloudSync does not write player messages', () => {
  const setter = player.slice(player.indexOf('const sync = startCloudSync'), player.indexOf('await sync.restored'));
  assert.ok(!/showNotice\(/.test(setter), 'the 15-second sync only updates machine status');
  assert.match(player, /syncStatus === 'saved' && previous !== 'saved'/, 'a real upload is acknowledged once');
  assert.match(player, /syncStatus === 'offline'/, 'offline keeps progress on the device and says so');
});

test('manual save reports the real upload result instead of claiming success', () => {
  assert.match(player, /if \(result\.uploaded\) showNotice\('Saved to cloud', 'success', 2400\)/);
  assert.match(player, /result\.reason === 'empty'/);
  assert.match(player, /showNotice\('Already up to date\.', 'success', 2600\)/);
  assert.ok(!/Progress saved to cloud\./.test(player), 'status restored is no longer treated as an upload');
});

test('manual restore, export and import still report their own result', () => {
  assert.match(player, /showNotice\('Cloud save restored\.', 'success', 3000\)/);
  assert.match(player, /showNotice\('Save file downloaded\.', 'success', 3000\)/);
  assert.match(player, /'Save file imported and synced to the cloud\.'/);
});

test('conflicts and failures stay visible with direct actions', () => {
  assert.match(player, /syncStatus === 'conflict'/);
  assert.match(player, /Cloud progress differs\. Restore or keep this device\./);
  assert.match(player, /Cloud save failed\. Progress is on this device\./);
  assert.match(player, /onClick=\{\(\) => void manualRestore\(\)\} disabled=\{busy\}>Restore</);
  assert.match(player, /onClick=\{\(\) => void keepLocal\(\)\} disabled=\{busy\}>Keep device</);
  assert.match(player, /aria-label="Dismiss save warning"/);
});

test('unsupported games show no save controls or false cloud claims', () => {
  assert.match(player, /const saveControls = supported \?/);
  assert.match(player, /const conflict = supported && syncStatus === 'conflict'/);
  assert.match(player, /const failure = supported && syncStatus === 'error' && !errorDismissed;/);
});