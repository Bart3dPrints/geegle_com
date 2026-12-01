// Account-owned library data: community ratings, personal nicknames and notes,
// the play queue, saved layouts and collections.
//
// Every operation is scoped by the signed-in account. Ratings and collections
// are written through security-definer RPCs, so a client cannot supply another
// account's id; the table RLS policies also restrict direct reads. Errors are
// returned, never swallowed, and callers keep local state only when the write
// succeeded.

import { supabase, isSupabaseConfigured, T } from './supabase';
import type { OpResult } from '../types';
import {
  aggregateRatings,
  isValidStars,
  normalizeQueue,
  MAX_QUEUE,
  type GameRatingRow,
  type RatingAggregate,
} from './gameMeta';
import {
  normalizeLayout,
  purgeExpiredLayouts,
  type SavedLayout,
  type LayoutTarget,
} from './layouts';
import {
  uniqueGames,
  type CollectionMember,
  type GameCollection,
} from './collections';

function offline<T>(data: T): OpResult<T> {
  return { ok: true, data };
}

// ---------------------------------------------------------------------------
// Ratings
// ---------------------------------------------------------------------------

function parseSummary(value: unknown): Map<string, RatingAggregate> {
  const out = new Map<string, RatingAggregate>();
  if (!value || typeof value !== 'object') return out;
  for (const [gameId, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    const average = typeof row.average === 'number' ? row.average : Number(row.average);
    const count = Number(row.count);
    if (!Number.isFinite(average) || !Number.isFinite(count) || count <= 0) continue;
    out.set(gameId, { average: Math.round(average * 100) / 100, count: Math.floor(count) });
  }
  return out;
}

/** Community averages from genuine rows; unrated games are absent. */
export async function loadRatingSummary(): Promise<OpResult<Map<string, RatingAggregate>>> {
  if (!isSupabaseConfigured) return offline(new Map());
  const { data, error } = await supabase.rpc('geegle_game_rating_summary');
  return error ? { ok: false, error: error.message } : { ok: true, data: parseSummary(data) };
}

export async function loadMyRatings(userId: string | null): Promise<OpResult<Record<string, number>>> {
  if (!userId || !isSupabaseConfigured) return offline({});
  const { data, error } = await supabase.rpc('geegle_my_ratings');
  if (error) return { ok: false, error: error.message };
  const out: Record<string, number> = {};
  if (data && typeof data === 'object') {
    for (const [gameId, stars] of Object.entries(data as Record<string, unknown>)) {
      if (isValidStars(stars)) out[gameId] = stars;
    }
  }
  return { ok: true, data: out };
}

/**
 * Aggregates straight from rows are used by tests and offline composition; the
 * database is the source of truth for what other accounts have rated.
 */
export function summarizeRows(rows: GameRatingRow[]): Map<string, RatingAggregate> {
  return aggregateRatings(rows);
}

export async function rateGame(gameId: string, stars: number): Promise<OpResult<null>> {
  if (!isValidStars(stars)) return { ok: false, error: 'Choose between one and five stars.' };
  if (!isSupabaseConfigured) return { ok: false, error: 'Sign in to rate games.' };
  const { error } = await supabase.rpc('geegle_rate_game', { p_game_id: gameId, p_stars: stars });
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function clearRating(gameId: string): Promise<OpResult<null>> {
  if (!isSupabaseConfigured) return { ok: false, error: 'Sign in to rate games.' };
  const { error } = await supabase.rpc('geegle_clear_rating', { p_game_id: gameId });
  return error ? { ok: false, error: error.message } : { ok: true };
}

// ---------------------------------------------------------------------------
// Nicknames and notes
// ---------------------------------------------------------------------------

export async function loadNicknames(userId: string | null): Promise<OpResult<Record<string, string>>> {
  if (!userId || !isSupabaseConfigured) return offline({});
  const { data, error } = await supabase
    .from(T.nicknames)
    .select('game_id,nickname')
    .eq('user_id', userId);
  if (error) return { ok: false, error: error.message };
  const out: Record<string, string> = {};
  for (const row of data ?? []) {
    if (typeof row.game_id === 'string' && typeof row.nickname === 'string') out[row.game_id] = row.nickname;
  }
  return { ok: true, data: out };
}

// The recovery trigger raises P0001 when a fresh write touches a deleted row
// whose 30-day window has passed. PostgREST reports that as HTTP 500, which is
// what made saving a note or nickname fail for older accounts. The cleanup job
// may not have removed the row yet, so replace that expired row explicitly.
function isExpiredRecovery(error: { message: string; code?: string }): boolean {
  return error.code === 'P0001' || /recovery_window_expired/i.test(error.message);
}

export async function saveNickname(
  gameId: string,
  nickname: string | null,
  userId: string | null,
): Promise<OpResult<null>> {
  if (!userId || !isSupabaseConfigured) return { ok: false, error: 'Sign in to keep nicknames.' };
  if (!nickname) {
    const { error } = await supabase.from(T.nicknames).delete().eq('user_id', userId).eq('game_id', gameId);
    return error ? { ok: false, error: error.message } : { ok: true };
  }
  const write = await supabase
    .from(T.nicknames)
    .upsert(
      { user_id: userId, game_id: gameId, nickname, deleted_at: null },
      { onConflict: 'user_id,game_id' },
    );
  if (!write.error) return { ok: true };
  if (!isExpiredRecovery(write.error)) return { ok: false, error: write.error.message };
  const cleared = await supabase.from(T.nicknames).delete().eq('user_id', userId).eq('game_id', gameId);
  if (cleared.error) return { ok: false, error: cleared.error.message };
  const inserted = await supabase
    .from(T.nicknames)
    .insert({ user_id: userId, game_id: gameId, nickname });
  return inserted.error ? { ok: false, error: inserted.error.message } : { ok: true };
}

export interface GameNote {
  gameId: string;
  note: string;
  updatedAt: string;
  deletedAt: string | null;
  purgeAt: string | null;
}

function parseNoteRow(row: Record<string, unknown>): GameNote | null {
  if (typeof row.game_id !== 'string' || typeof row.note !== 'string') return null;
  return {
    gameId: row.game_id,
    note: row.note,
    updatedAt: String(row.updated_at ?? ''),
    deletedAt: typeof row.deleted_at === 'string' ? row.deleted_at : null,
    purgeAt: typeof row.purge_at === 'string' ? row.purge_at : null,
  };
}

/** Active notes only; deleted notes are handled by the recovery surface. */
export async function loadNotes(userId: string | null): Promise<OpResult<Record<string, GameNote>>> {
  if (!userId || !isSupabaseConfigured) return offline({});
  const { data, error } = await supabase
    .from(T.notes)
    .select('game_id,note,updated_at,deleted_at,purge_at')
    .eq('user_id', userId)
    .is('deleted_at', null);
  if (error) return { ok: false, error: error.message };
  const out: Record<string, GameNote> = {};
  for (const raw of data ?? []) {
    const note = parseNoteRow(raw as Record<string, unknown>);
    if (note) out[note.gameId] = note;
  }
  return { ok: true, data: out };
}

export async function saveNote(
  gameId: string,
  note: string | null,
  userId: string | null,
): Promise<OpResult<null>> {
  if (!userId || !isSupabaseConfigured) return { ok: false, error: 'Sign in to keep notes.' };
  if (!note) {
    const { error } = await supabase.from(T.notes).delete().eq('user_id', userId).eq('game_id', gameId);
    return error ? { ok: false, error: error.message } : { ok: true };
  }
  const write = await supabase.from(T.notes).upsert(
    { user_id: userId, game_id: gameId, note, deleted_at: null },
    { onConflict: 'user_id,game_id' },
  );
  if (!write.error) return { ok: true };
  if (!isExpiredRecovery(write.error)) return { ok: false, error: write.error.message };
  const cleared = await supabase.from(T.notes).delete().eq('user_id', userId).eq('game_id', gameId);
  if (cleared.error) return { ok: false, error: cleared.error.message };
  const inserted = await supabase.from(T.notes).insert({ user_id: userId, game_id: gameId, note });
  return inserted.error ? { ok: false, error: inserted.error.message } : { ok: true };
}

/** Moves a note into the 30-day Deleted section; the trigger sets purge_at. */
export async function deleteNote(gameId: string, userId: string | null): Promise<OpResult<null>> {
  if (!userId || !isSupabaseConfigured) return { ok: false, error: 'Sign in to manage notes.' };
  const { error } = await supabase
    .from(T.notes)
    .update({ deleted_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('game_id', gameId);
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function restoreNote(gameId: string, userId: string | null): Promise<OpResult<null>> {
  if (!userId || !isSupabaseConfigured) return { ok: false, error: 'Sign in to recover notes.' };
  const { data, error } = await supabase
    .from(T.notes)
    .update({ deleted_at: null })
    .eq('user_id', userId)
    .eq('game_id', gameId)
    .gt('purge_at', new Date().toISOString())
    .select('game_id');
  if (error) return { ok: false, error: error.message };
  // A zero-row UPDATE with maybeSingle() is HTTP 406 (object Accept on a
  // non-GET request); read the array so an expired note reports the intended
  // message instead of a transport error.
  return data && data.length > 0 ? { ok: true } : { ok: false, error: 'That note is no longer recoverable.' };
}

// ---------------------------------------------------------------------------
// Queue
// ---------------------------------------------------------------------------

export async function loadQueue(userId: string | null): Promise<OpResult<string[]>> {
  if (!userId || !isSupabaseConfigured) return offline([]);
  const { data, error } = await supabase
    .from(T.queue)
    .select('game_id,position')
    .eq('user_id', userId)
    .order('position', { ascending: true });
  if (error) return { ok: false, error: error.message };
  const ids = (data ?? [])
    .map((row) => row.game_id)
    .filter((id): id is string => typeof id === 'string');
  return { ok: true, data: normalizeQueue(ids).slice(0, MAX_QUEUE) };
}

/** Persists the exact order; the table only ever holds the current queue. */
export async function saveQueue(ids: string[], userId: string | null): Promise<OpResult<string[]>> {
  const queue = normalizeQueue(ids).slice(0, MAX_QUEUE);
  if (!userId || !isSupabaseConfigured) return { ok: true, data: queue };
  const removed = await supabase.from(T.queue).delete().eq('user_id', userId);
  if (removed.error) return { ok: false, error: removed.error.message };
  if (queue.length === 0) return { ok: true, data: queue };
  const { error } = await supabase.from(T.queue).insert(
    queue.map((gameId, position) => ({ user_id: userId, game_id: gameId, position })),
  );
  return error ? { ok: false, error: error.message } : { ok: true, data: queue };
}

// ---------------------------------------------------------------------------
// Saved layouts
// ---------------------------------------------------------------------------

function parseSavedLayout(row: Record<string, unknown>): SavedLayout | null {
  if (typeof row.id !== 'string' || typeof row.name !== 'string') return null;
  const target: LayoutTarget = row.target === 'mobile' ? 'mobile' : 'desktop';
  return {
    id: row.id,
    name: row.name,
    target,
    doc: normalizeLayout(row.doc),
    createdAt: String(row.created_at ?? ''),
    updatedAt: String(row.updated_at ?? ''),
    deletedAt: typeof row.deleted_at === 'string' ? row.deleted_at : null,
    purgeAt: typeof row.purge_at === 'string' ? row.purge_at : null,
  };
}

export async function loadSavedLayouts(userId: string | null): Promise<OpResult<SavedLayout[]>> {
  if (!userId || !isSupabaseConfigured) return offline([]);
  const { data, error } = await supabase
    .from(T.layouts)
    .select('id,name,target,doc,created_at,updated_at,deleted_at,purge_at')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false });
  if (error) return { ok: false, error: error.message };
  const layouts = (data ?? [])
    .map((row) => parseSavedLayout(row as Record<string, unknown>))
    .filter((layout): layout is SavedLayout => Boolean(layout));
  return { ok: true, data: purgeExpiredLayouts(layouts) };
}

export async function createSavedLayout(
  layout: { name: string; target: LayoutTarget; doc: SavedLayout['doc'] },
  userId: string | null,
): Promise<OpResult<SavedLayout>> {
  if (!userId || !isSupabaseConfigured) return { ok: false, error: 'Sign in to save layouts.' };
  const { data, error } = await supabase
    .from(T.layouts)
    .insert({ user_id: userId, name: layout.name, target: layout.target, doc: normalizeLayout(layout.doc) })
    .select('id,name,target,doc,created_at,updated_at,deleted_at,purge_at')
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  const parsed = data ? parseSavedLayout(data as Record<string, unknown>) : null;
  return parsed ? { ok: true, data: parsed } : { ok: false, error: 'The layout could not be read back.' };
}

export async function deleteSavedLayout(id: string, userId: string | null): Promise<OpResult<null>> {
  if (!userId || !isSupabaseConfigured) return { ok: false, error: 'Sign in to manage layouts.' };
  const { error } = await supabase
    .from(T.layouts)
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', userId);
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function restoreSavedLayout(id: string, userId: string | null): Promise<OpResult<null>> {
  if (!userId || !isSupabaseConfigured) return { ok: false, error: 'Sign in to recover layouts.' };
  const { error } = await supabase
    .from(T.layouts)
    .update({ deleted_at: null })
    .eq('id', id)
    .eq('user_id', userId)
    .gt('purge_at', new Date().toISOString());
  return error ? { ok: false, error: error.message } : { ok: true };
}

// ---------------------------------------------------------------------------
// Collections
// ---------------------------------------------------------------------------

function parseCollection(value: unknown): GameCollection | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== 'string' || typeof row.ownerId !== 'string' || typeof row.name !== 'string') return null;
  return {
    id: row.id,
    ownerId: row.ownerId,
    name: row.name,
    description: typeof row.description === 'string' ? row.description : '',
    visibility: row.visibility === 'friends' ? 'friends' : 'private',
    games: uniqueGames(Array.isArray(row.games) ? row.games.filter((id): id is string => typeof id === 'string') : []),
    createdAt: String(row.createdAt ?? row.created_at ?? ''),
    updatedAt: String(row.updatedAt ?? row.updated_at ?? ''),
    deletedAt: typeof row.deletedAt === 'string' ? row.deletedAt : null,
    purgeAt: typeof row.purgeAt === 'string' ? row.purgeAt : null,
  };
}

export interface CollectionListEntry {
  collection: GameCollection;
  role: 'owner' | 'contributor';
}

export async function loadCollections(): Promise<OpResult<CollectionListEntry[]>> {
  if (!isSupabaseConfigured) return offline([]);
  const { data, error } = await supabase.rpc('geegle_list_collections');
  if (error) return { ok: false, error: error.message };
  if (!Array.isArray(data)) return { ok: true, data: [] };
  const out: CollectionListEntry[] = [];
  for (const raw of data) {
    const collection = parseCollection(raw);
    if (!collection) continue;
    const role = (raw as Record<string, unknown>).role === 'owner' ? 'owner' : 'contributor';
    out.push({ collection, role });
  }
  return { ok: true, data: out };
}

export async function createCollection(
  name: string,
  description: string,
  visibility: 'private' | 'friends',
): Promise<OpResult<string>> {
  if (!isSupabaseConfigured) return { ok: false, error: 'Sign in to create collections.' };
  const { data, error } = await supabase.rpc('geegle_create_collection', {
    p_name: name,
    p_description: description,
    p_visibility: visibility,
  });
  return error ? { ok: false, error: error.message } : { ok: true, data: String(data) };
}

export async function updateCollection(
  id: string,
  name: string,
  description: string,
  visibility: 'private' | 'friends',
): Promise<OpResult<null>> {
  const { error } = await supabase.rpc('geegle_update_collection', {
    p_id: id,
    p_name: name,
    p_description: description,
    p_visibility: visibility,
  });
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function setCollectionGames(id: string, games: string[]): Promise<OpResult<null>> {
  const { error } = await supabase.rpc('geegle_set_collection_games', {
    p_id: id,
    p_games: uniqueGames(games),
  });
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function deleteCollection(id: string): Promise<OpResult<null>> {
  const { error } = await supabase.rpc('geegle_delete_collection', { p_id: id });
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function restoreCollection(id: string): Promise<OpResult<null>> {
  const { error } = await supabase.rpc('geegle_restore_collection', { p_id: id });
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function addCollectionMember(id: string, userId: string): Promise<OpResult<null>> {
  const { error } = await supabase.rpc('geegle_add_collection_member', { p_id: id, p_user: userId });
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function removeCollectionMember(id: string, userId: string): Promise<OpResult<null>> {
  const { error } = await supabase.rpc('geegle_remove_collection_member', { p_id: id, p_user: userId });
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function loadCollectionMembers(collectionId: string): Promise<OpResult<CollectionMember[]>> {
  if (!isSupabaseConfigured) return offline([]);
  const { data, error } = await supabase
    .from(T.collectionMembers)
    .select('collection_id,user_id,role,added_at')
    .eq('collection_id', collectionId);
  if (error) return { ok: false, error: error.message };
  return {
    ok: true,
    data: (data ?? []).map((row) => ({
      collectionId: String(row.collection_id),
      userId: String(row.user_id),
      role: row.role === 'owner' ? 'owner' : 'contributor',
      addedAt: String(row.added_at ?? ''),
    })),
  };
}
