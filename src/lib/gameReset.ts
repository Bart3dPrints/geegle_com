// Reset a game from outside the player (the game information menu).
//
// The player has its own session-aware reset with a recovery copy. This entry
// point exists for Run 4.3B's menu, which acts on a game that is not currently
// open. It uses the same database transaction as the player, so exactly one
// recovery copy is created and a concurrent write loses cleanly.
//
// The caller owns confirmation: never call this without an explicit,
// player-visible confirmation step.
import { supabase, T } from './supabase';
import { adapterFor } from './saveAdapters';
import { isResetMarker } from './cloudSaves';
import { resetCapabilityFor } from './resetCapability';
import type { GameEntry } from '../types';

export interface GameResetOutcome {
  ok: boolean;
  error?: string;
  /** Present when the previous progress was kept for 30 days. */
  snapshotId?: string;
}

export async function resetGameForAccount(
  game: Pick<GameEntry, 'id' | 'path' | 'kind'>,
  userId: string,
): Promise<GameResetOutcome> {
  const capability = resetCapabilityFor(game);
  if (!capability.canReset) return { ok: false, error: capability.reason };
  const adapter = adapterFor(game.id, game.path);
  if (!adapter) return { ok: false, error: 'Reset is unavailable for this game.' };

  const { data, error } = await supabase.from(T.saves)
    .select('revision,save_data')
    .match({ user_id: userId, game_id: game.id, save_key: 'default' })
    .maybeSingle();
  if (error) return { ok: false, error: error.message };

  // No cloud row or an existing tombstone: clearing local progress is the whole
  // reset. There is nothing meaningful to snapshot.
  if (!data || isResetMarker(data.save_data)) {
    await adapter.clear(userId);
    return { ok: true };
  }

  const { data: receipt, error: resetError } = await supabase.rpc('geegle_reset_game_save', {
    p_game_id: game.id,
    p_save_key: 'default',
    p_expected_revision: data.revision,
  }).maybeSingle();
  if (resetError) {
    if (/revision_conflict|save_not_found/i.test(resetError.message)) {
      return { ok: false, error: 'Cloud progress changed on another device. Reopen the game and try again.' };
    }
    return { ok: false, error: resetError.message };
  }
  await adapter.clear(userId);
  const created = receipt as { snapshot_id?: string | null } | null;
  return { ok: true, snapshotId: created?.snapshot_id ?? undefined };
}
