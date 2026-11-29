// Saved accounts and switching.
//
// Supabase persists exactly one session (under its own storage key). To offer
// "Switch accounts" we keep a small, separate directory of refresh tokens — the
// same credential and storage trust boundary Supabase itself uses — and never a
// password. Switching exchanges the stored refresh token for a fresh session and
// reloads the page, which guarantees complete isolation of component state,
// subscriptions, presence, pending requests and cloud-save caches.
//
// Removing an account from the directory does not sign it out remotely.

import type { Session } from '@supabase/supabase-js';
import { supabase, usernameFor } from './supabase';

const STORAGE_KEY = 'geegle-saved-accounts-v1';

export interface SavedAccount {
  userId: string;
  username: string;
  refreshToken: string;
  lastUsedAt: string;
}

function read(): SavedAccount[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((entry) => {
        if (!entry || typeof entry !== 'object') return null;
        const row = entry as Record<string, unknown>;
        const userId = typeof row.userId === 'string' ? row.userId : '';
        const refreshToken = typeof row.refreshToken === 'string' ? row.refreshToken : '';
        if (!userId || !refreshToken) return null;
        return {
          userId,
          refreshToken,
          username: typeof row.username === 'string' ? row.username : 'Account',
          lastUsedAt: typeof row.lastUsedAt === 'string' ? row.lastUsedAt : new Date(0).toISOString(),
        } as SavedAccount;
      })
      .filter((entry): entry is SavedAccount => Boolean(entry));
  } catch {
    return [];
  }
}

function write(accounts: SavedAccount[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(accounts));
  } catch {
    /* storage disabled: switching is simply unavailable */
  }
}

export function listSavedAccounts(): SavedAccount[] {
  return read().sort((a, b) => b.lastUsedAt.localeCompare(a.lastUsedAt));
}

/** Records the current session so it can be resumed without a password. */
export function rememberSession(session: Session | null): void {
  if (!session?.user || !session.refresh_token) return;
  const accounts = read().filter((entry) => entry.userId !== session.user.id);
  accounts.unshift({
    userId: session.user.id,
    username: usernameFor(session.user),
    refreshToken: session.refresh_token,
    lastUsedAt: new Date().toISOString(),
  });
  write(accounts.slice(0, 8));
}

/** Keeps the stored refresh token current as Supabase rotates it. */
export function refreshRememberedToken(session: Session | null): void {
  if (!session?.user || !session.refresh_token) return;
  const accounts = read();
  const index = accounts.findIndex((entry) => entry.userId === session.user.id);
  if (index === -1) {
    rememberSession(session);
    return;
  }
  accounts[index] = {
    ...accounts[index],
    username: usernameFor(session.user),
    refreshToken: session.refresh_token,
    lastUsedAt: new Date().toISOString(),
  };
  write(accounts);
}

export function forgetSavedAccount(userId: string): void {
  write(read().filter((entry) => entry.userId !== userId));
}

export class AccountSwitchError extends Error {}

/**
 * Exchanges a saved refresh token for a live session. The page is reloaded by
 * the caller so no previous account state survives the switch.
 */
export async function switchToAccount(userId: string): Promise<void> {
  const account = read().find((entry) => entry.userId === userId);
  if (!account) throw new AccountSwitchError('That account is no longer saved.');

  const { data, error } = await supabase.auth.refreshSession({
    refresh_token: account.refreshToken,
  });
  if (error || !data.session) {
    forgetSavedAccount(userId);
    throw new AccountSwitchError('That account session expired. Sign in again to add it.');
  }

  // refreshSession already installed the new session; make the directory
  // reflect the rotated token before navigating.
  refreshRememberedToken(data.session);
}

/** True when the signed-in account is already in the directory. */
export function isSavedAccount(userId: string | null): boolean {
  if (!userId) return false;
  return read().some((entry) => entry.userId === userId);
}
