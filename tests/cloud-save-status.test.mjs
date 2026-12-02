// Player surface guards for the Run 9 minimal player.
//
// The old player carried a persistent cloud-save toolbar. That chrome is gone:
// exit and fullscreen are the only persistent Geegle controls, while export,
// import and conflict recovery live in the library information menu or appear
// only as a genuine, actionable warning. These tests pin that contract.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

const player = readFileSync('src/components/GamePlayer.tsx', 'utf8');
const controls = readFileSync('src/components/PlayerControls.tsx', 'utf8');
const menu = readFileSync('src/components/GameInfoMenu.tsx', 'utf8');
const hook = readFileSync('src/hooks/useLibraryCustomization.ts', 'utf8');
const saves = readFileSync('src/lib/cloudSaves.ts', 'utf8');

test('the player keeps exactly exit and fullscreen as persistent chrome', () => {
  assert.equal(player.match(/<PlayerExitButton/g)?.length, 1, 'one exit control');
  assert.equal(player.match(/<PlayerFullscreenButton/g)?.length, 1, 'one fullscreen control');
  assert.ok(!/manualSave|manualRestore|Export save|Import save|saveControls/.test(player), 'no save toolbar');
  assert.ok(!/inset-x-3 bottom-3/.test(player), 'no routine status strip over the game');
});

test('notices are compact, pointer-transparent and temporary', () => {
  assert.match(controls, /pointer-events-none absolute inset-x-3 bottom-4/, 'the notice ignores pointer input');
  assert.match(controls, /rounded-full bg-black\/60/, 'small translucent pill');
  assert.match(player, /<PlayerNotice>\{fullscreen\.message \?\? saveNotice \?\? ''\}<\/PlayerNotice>/);
  assert.ok(!/setInterval\(/.test(player), 'no polling status bar');
});

test('routine sync never raises a player notice', () => {
  const syncCallback = player.slice(
    player.indexOf('const sync = startCloudSync'),
    player.indexOf('await sync.restored'),
  );
  assert.ok(!/setSaveNotice\(/.test(syncCallback), 'the 15-second sync only updates machine status');
  assert.match(syncCallback, /setSyncStatus\(status\)/);
});

test('manual restore claims success only after a real restore', () => {
  assert.match(player, /result\.restored \? 'Cloud save restored\.'/);
  assert.match(player, /result\.error \?\? 'No cloud save found for this game yet\.'/);
  assert.ok(!/Progress saved to cloud\./.test(player), 'restored is not treated as an upload');
});

test('a conflict stays visible with direct recovery actions', () => {
  assert.match(player, /const conflict = syncStatus === 'conflict'/);
  assert.match(player, /Cloud progress differs from this device\./);
  assert.match(player, /onClick=\{\(\) => void restoreCloud\(\)\} disabled=\{busy\}>Restore from Cloud</);
  assert.match(player, /onClick=\{\(\) => void keepLocal\(\)\} disabled=\{busy\}>Keep This Device</);
  assert.match(player, /data-cloud-conflict/);
});

test('a missing or unsupported game never pretends cloud saves exist', () => {
  assert.match(player, /if \(IS_FILE_PROTOCOL\)/);
  assert.match(player, /if \(!sync\.canLaunch\(\)\)/);
  assert.match(saves, /getStatus: \(\) => userId \? 'unsupported' : 'idle', canLaunch: \(\) => true/);
  assert.ok(!/Cloud Saves Unsupported/.test(player), 'no standing unsupported badge');
});

test('save export and import live in the information menu and report their result', () => {
  assert.match(menu, /onExportSave\?: \(\) => Promise<string>/);
  assert.match(menu, /onImportSave\?: \(file: File\) => Promise<string>/);
  assert.match(menu, /role="status"/);
  assert.match(hook, /exportCloudSave\(game\.id, game\.path, userId\)/);
  assert.match(hook, /writeCloudSave\(game\.id, game\.path, userId, await file\.text\(\)\)/);
  assert.match(saves, /No cloud save has been recorded for this game yet\./);
  assert.match(saves, /Cloud progress changed on another device\. Reload and try again\./);
});

test('the opaque persistent banner is gone', () => {
  assert.ok(!/manualMsg/.test(player), 'the old persistent message state is removed');
  assert.ok(!/bg-neutral-900\/95/.test(player), 'the opaque banner background is gone');
  assert.ok(!/Saved to Cloud/.test(player), 'no standing title-case status label');
});
