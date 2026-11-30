// Personal game nicknames (Run 4.4 search layer).
//
// Nicknames are private to one account: they live under a per-account storage
// key, never in the global metadata, and they are only added to the search index
// of the signed-in account that owns them. Guests get their own key, so a
// nickname never leaks to another visitor on the same device or another account.
//
// Run 4.3B owns the library/nickname interface and account sync. This module is
// the storage contract that interface should use; global alternative names
// (src/data/gameMetadata.ts) are deliberately separate and always lower priority
// than an exact personal nickname match.

export const NICKNAME_MAX_LENGTH = 40;

const KEY_PREFIX = 'geegle-game-nicknames';

function storageKey(userId: string | null): string {
  return `${KEY_PREFIX}:${userId ?? 'guest'}`;
}

export type NicknameMap = Record<string, string>;

function sanitize(value: unknown): NicknameMap {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: NicknameMap = {};
  for (const [id, nickname] of Object.entries(value)) {
    if (typeof id !== 'string' || !id || typeof nickname !== 'string') continue;
    const trimmed = nickname.trim().slice(0, NICKNAME_MAX_LENGTH);
    if (trimmed) out[id] = trimmed;
  }
  return out;
}

/** Load the nicknames owned by this account (or the guest key). */
export function loadNicknames(userId: string | null): NicknameMap {
  try {
    const raw = localStorage.getItem(storageKey(userId));
    return raw ? sanitize(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

/** Persist the whole map; storage failures are reported, never swallowed silently. */
export function saveNicknames(userId: string | null, nicknames: NicknameMap): { ok: boolean; error?: string } {
  try {
    localStorage.setItem(storageKey(userId), JSON.stringify(sanitize(nicknames)));
    return { ok: true };
  } catch {
    return { ok: false, error: 'Nicknames could not be saved in this browser.' };
  }
}

/** Set or clear one nickname. An empty value removes it. */
export function setNickname(
  userId: string | null,
  gameId: string,
  nickname: string
): { ok: boolean; nicknames: NicknameMap; error?: string } {
  const current = loadNicknames(userId);
  const trimmed = nickname.trim().slice(0, NICKNAME_MAX_LENGTH);
  if (trimmed) current[gameId] = trimmed;
  else delete current[gameId];
  const result = saveNicknames(userId, current);
  return { ...result, nicknames: current };
}

/** Nicknames cannot collide with another game's nickname for the same account. */
export function nicknameTaken(nicknames: NicknameMap, gameId: string, nickname: string): boolean {
  const needle = nickname.trim().toLowerCase();
  if (!needle) return false;
  return Object.entries(nicknames).some(
    ([id, value]) => id !== gameId && value.trim().toLowerCase() === needle
  );
}
