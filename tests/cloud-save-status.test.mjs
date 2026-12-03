// Player surface guards.
//
// Run 9 replaced the old play chrome with a full-viewport surface: EXIT (top
// left) and FULLSCREEN (top right) are the only persistent controls. Favourite,
// reload and save management live in a secondary cluster that stays collapsed
// until the corner target is hovered, focused or tapped, and routine sync shows
// a small temporary pill rather than a toolbar. These tests pin that contract
// against the implementation that is actually shipped.
//
// The information menu is a separate, equally supported path: a signed-in
// player can save, restore, export, import and reset a game without opening it.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

const player = readFileSync('src/components/GamePlayer.tsx', 'utf8');
const external = readFileSync('src/components/ExternalAppPlayer.tsx', 'utf8');
const chrome = readFileSync('src/lib/playerChrome.ts', 'utf8');
const menu = readFileSync('src/components/GameInfoMenu.tsx', 'utf8');
const hook = readFileSync('src/hooks/useLibraryCustomization.ts', 'utf8');

test('exit and fullscreen are the only persistent player controls', () => {
  assert.equal(player.match(/aria-label="Back to library"/g)?.length, 1, 'exactly one exit control');
  assert.equal(
    player.match(/aria-label=\{isFullscreen \? 'Exit fullscreen' : 'Fullscreen'\}/g)?.length,
    1,
    'exactly one fullscreen control',
  );
  // Exit sits in the top-left cluster, fullscreen in the top-right one.
  assert.match(player, /absolute left-3 top-3 flex items-center gap-1\.5">\s*\{backButton\}/);
  assert.match(player, /absolute right-3 top-3 flex items-center gap-1\.5">\s*\{fullscreenButton\}/);
  // Both players take their chrome from one module, so neither can drift.
  assert.match(player, /from '\.\.\/lib\/playerChrome'/);
  assert.match(external, /from '\.\.\/lib\/playerChrome'/);
  assert.match(external, /playerToolsTrigger/);
});

test('secondary actions stay collapsed until the player opens them', () => {
  // Closed by default: no pointer events and fully transparent.
  assert.match(chrome, /playerSecondary =\s*'pointer-events-none absolute bottom-0 right-full[^']*opacity-0/);
  assert.match(chrome, /playerSecondaryOpen = 'pointer-events-auto opacity-100'/);
  assert.equal(player.match(/data-player-secondary/g)?.length, 1, 'one secondary cluster');
  assert.match(player, /toolsOpen \? playerSecondaryOpen : ''/, 'the cluster follows one state');
  assert.equal(player.match(/aria-label="Player tools"/g)?.length, 1, 'one corner target');
});

test('save management lives in the cluster, never in a permanent toolbar', () => {
  assert.equal(player.match(/const saveControls = /g)?.length, 1, 'save controls are defined once');
  const clusterAt = player.indexOf('data-player-secondary');
  const usedAt = player.indexOf('{isGame && saveControls}');
  assert.ok(clusterAt > 0 && usedAt > clusterAt, 'save controls render inside the collapsed cluster');
  for (const label of [
    'aria-label="Save progress to cloud"',
    'aria-label="Restore progress from cloud"',
    'aria-label="Export this save as a file"',
    'aria-label="Import a save file"',
  ]) {
    assert.equal(player.match(new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'))?.length, 1, label);
  }
  // None of them may sit in the two persistent corner clusters.
  const topLeft = player.slice(player.indexOf('absolute left-3 top-3'), player.indexOf('absolute right-3 top-3'));
  const topRight = player.slice(player.indexOf('absolute right-3 top-3'), player.indexOf('ref={toolsRef}'));
  for (const block of [topLeft, topRight]) {
    assert.ok(!/Save progress to cloud|Restore progress from cloud|Export this save/.test(block));
  }
});

test('routine sync raises a temporary pill, never a status bar', () => {
  // A positive ttl means the pill clears itself; 0 is reserved for a real
  // failure the player must act on.
  assert.match(player, /showNotice\('Saved to cloud', 'success', 2400\)/);
  assert.match(player, /if \(!notice \|\| notice\.ttl <= 0\) return;/);
  assert.match(player, /\{chipText && \(/, 'the pill only exists while there is something to say');
  assert.match(player, /pointer-events-none absolute inset-x-3 bottom-3/, 'it never swallows a game click');
  assert.match(player, /rounded-full border bg-neutral-950\/35/, 'it is a small translucent pill');
  assert.ok(!/setInterval\(/.test(player), 'no polling status bar');
});

test('save management is also reachable from the card information menu', () => {
  assert.match(menu, /data-card-save-management/);
  assert.match(menu, /<Save size=\{14\} \/> Save now/);
  assert.match(menu, /<RefreshCw size=\{14\} \/> Restore from cloud/);
  assert.match(menu, /onExportSave/);
  assert.match(menu, /onImportSave/);
  assert.match(menu, /data-game-reset/);
  assert.match(hook, /onSaveNow: signedIn \? \(\) => saveNowFor\(game\) : undefined/);
  assert.match(hook, /onRestoreSave: signedIn \? \(\) => restoreSaveFor\(game\) : undefined/);
});
