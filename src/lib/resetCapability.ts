// Stable reset-capability contract shared with Run 4.3B's game information menu.
//
// The menu must not advertise Reset for a game whose progress Geegle cannot
// actually clear. Capability is derived from the same save classification the
// player uses, so the two surfaces cannot disagree.
import type { GameEntry } from '../types';
import { attemptsAutomaticSave, saveSupportFor } from './saveManifest';

/**
 * Catalog entries whose local file is absent. Reset would only write a cloud
 * tombstone for a game that cannot launch, so it is not offered. Kept in sync
 * with docs/game-compatibility.json by tests/reset-capability.test.mjs.
 */
export const MISSING_GAME_FILES = new Set([
  'clgdwaveover100mb',
  'clkengriffeyjr',
  'clprecisionclient',
  'clu-can-t-believe',
  'clundertale-gameboy-1',
]);

export interface ResetCapability {
  canReset: boolean;
  /** Player-facing explanation when reset is not offered. */
  reason?: string;
}

export function resetCapabilityFor(game: Pick<GameEntry, 'id' | 'path' | 'kind'>): ResetCapability {
  if (MISSING_GAME_FILES.has(game.id)) {
    return { canReset: false, reason: 'The game file is missing, so there is no progress to reset.' };
  }
  if (game.kind === 'proxy' || game.kind === 'stream') {
    return { canReset: false, reason: 'This game runs on another service, so its progress is not stored here.' };
  }
  const support = saveSupportFor(game as GameEntry);
  if (!attemptsAutomaticSave(support)) {
    return { canReset: false, reason: 'This game does not keep progress that Geegle can reset.' };
  }
  return { canReset: true };
}
