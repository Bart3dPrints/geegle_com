// Central Supabase client. Configuration comes from Vite env vars at build
// time: VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY (public credentials; all
// data protection comes from Row Level Security).
//
// All Geegle tables live in the `public` schema with a `geegle_` prefix —
// public is always exposed through Supabase's Data API, and the prefix keeps
// them separate from other applications sharing this project.

import { createClient } from '@supabase/supabase-js';
import { installStorageGuard, platformStorage } from './storageGuard';
import { isFileProtocol } from './localFile';

// The session must be written to the real Storage, not the guarded facade that
// hides it from same-origin game frames. Install the guard first, then keep
// this private reference for our own client.
installStorageGuard();

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

if (!url || !anonKey) {
  // Accounts and cloud sync are unavailable until the deployment supplies
  // both public values at build time.
  console.warn('[geegle] Supabase is not configured; accounts and cloud sync are unavailable.');
}

export const isSupabaseConfigured = Boolean(url && anonKey);

/** Public deployment values; used for direct storage requests (upload progress). */
export const supabaseUrl = url ?? '';
export const supabaseAnonKey = anonKey ?? '';

/**
 * Session lock. The SDK's default rejects a background refresh tick that asks
 * with a zero timeout while another operation holds the lock, and Firefox
 * reports that refusal as an uncaught page error; waiting keeps refreshes
 * serialized (the reason the lock exists) without the spurious failure.
 *
 * The wait is bounded: a lock held by a dead tab must not block sign-in
 * forever, so after the bound the operation runs directly. A file:// document
 * is not a secure context in every browser and has no other tab to coordinate
 * with, so it runs directly from the start.
 */
function sessionLock<R>(name: string, acquireTimeout: number, run: () => Promise<R>): Promise<R> {
  const locks = !isFileProtocol() && typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (!locks || typeof locks.request !== 'function') return run();
  const controller = new AbortController();
  const bound = Math.max(acquireTimeout, 10_000);
  const timer = window.setTimeout(() => controller.abort(), bound);
  let started = false;
  return locks
    .request(name, { signal: controller.signal }, () => {
      started = true;
      return run();
    })
    .catch((error: unknown) => {
      // Only a refused acquisition falls back. Once the wrapped operation has
      // started, any error (including its own AbortError) reaches the SDK
      // unchanged, so an aborted request is never retried behind its back.
      if (!started && (error as { name?: string } | null)?.name === 'AbortError') return run();
      throw error;
    })
    .finally(() => window.clearTimeout(timer));
}

export const supabase = createClient(
  url ?? 'https://placeholder.invalid',
  anonKey ?? 'placeholder-anon-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      storageKey: 'geegle-auth-session',
      // Never the guarded window.localStorage: it redacts this very key.
      ...(platformStorage ? { storage: platformStorage } : {}),
      lock: sessionLock,
    },
  }
);

// Geegle table names (public schema, geegle_ prefix).
export const T = {
  profiles: 'geegle_profiles',
  settings: 'geegle_user_settings',
  favorites: 'geegle_favorites',
  recent: 'geegle_recently_played',
  saves: 'geegle_game_saves',
  saveSnapshots: 'geegle_game_save_snapshots',
  entryAttempts: 'geegle_entry_attempts',
  ratings: 'geegle_game_ratings',
  nicknames: 'geegle_game_nicknames',
  notes: 'geegle_game_notes',
  queue: 'geegle_game_queue',
  layouts: 'geegle_layouts',
  collections: 'geegle_collections',
  collectionMembers: 'geegle_collection_members',
  collectionGames: 'geegle_collection_games',
} as const;

/**
 * Username-only authentication: Supabase Auth requires an email field, so we
 * derive a stable, unique synthetic address from the username. No real email
 * is ever collected. Duplicate usernames are impossible because two accounts
 * cannot share one email.
 */
export function usernameToEmail(username: string): string {
  return `${username.trim().toLowerCase()}@users.geegle.internal`;
}

/** Extracts the username from a session user's synthetic email. */
export function usernameFromEmail(email: string | undefined): string {
  if (!email) return 'user';
  const local = email.split('@')[0];
  return local || 'user';
}

/**
 * The name to show for a signed-in account. Accounts created from now on carry
 * the capitalisation the user typed (the stored identity stays lowercase);
 * older accounts fall back to the lowercase synthetic address.
 */
export function usernameFor(
  user: { email?: string; user_metadata?: Record<string, unknown> } | null | undefined
): string {
  const canonical = usernameFromEmail(user?.email);
  const typed = user?.user_metadata?.username;
  // Metadata is client-supplied, so it may only change the capitalisation of
  // the real identity, never replace it with a different name.
  if (typeof typed === 'string' && typed.trim().toLowerCase() === canonical.toLowerCase()) {
    return typed.trim();
  }
  return canonical;
}
