// Collections and collaboration permissions.
//
// A collection always has one owner. Sharing adds contributor membership rows;
// only the owner may rename, delete, share or manage members. Every check is
// duplicated in the database (RLS and security-definer functions); these pure
// helpers drive the UI and are the tested specification for that policy.

import { stripControlChars } from './text';

export type CollectionVisibility = 'private' | 'friends';
export type CollectionRole = 'owner' | 'contributor';

export interface CollectionMember {
  collectionId: string;
  userId: string;
  role: CollectionRole;
  addedAt: string;
}

export interface GameCollection {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  visibility: CollectionVisibility;
  games: string[];
  createdAt: string;
  updatedAt: string;
  /** Set while the collection sits in the 30-day Deleted section. */
  deletedAt?: string | null;
  purgeAt?: string | null;
}

export const MAX_COLLECTION_NAME = 60;
export const MAX_COLLECTION_DESCRIPTION = 280;
export const MAX_COLLECTION_GAMES = 500;
export const MAX_COLLABORATORS = 20;
export const COLLECTION_RECOVERY_DAYS = 30;

export type CollectionAction = 'view' | 'edit-games' | 'rename' | 'delete' | 'share' | 'manage-members';

function clean(value: string): string {
  return stripControlChars(value).trim();
}

export function validateCollectionName(value: string): { ok: true; value: string } | { ok: false; error: string } {
  const name = clean(value);
  if (!name) return { ok: false, error: 'Give the collection a name.' };
  if (name.length > MAX_COLLECTION_NAME) return { ok: false, error: `Keep the name under ${MAX_COLLECTION_NAME} characters.` };
  return { ok: true, value: name };
}

export function validateCollectionDescription(value: string): { ok: true; value: string } | { ok: false; error: string } {
  const description = clean(value);
  if (description.length > MAX_COLLECTION_DESCRIPTION) {
    return { ok: false, error: `Keep the description under ${MAX_COLLECTION_DESCRIPTION} characters.` };
  }
  return { ok: true, value: description };
}

export function uniqueGames(games: string[]): string[] {
  const seen = new Set<string>();
  return games
    .filter((id): id is string => typeof id === 'string' && id.length > 0)
    .filter((id) => (seen.has(id) ? false : (seen.add(id), true)))
    .slice(0, MAX_COLLECTION_GAMES);
}

export function isMember(members: CollectionMember[], collectionId: string, userId: string | null): CollectionMember | null {
  if (!userId) return null;
  return members.find((member) => member.collectionId === collectionId && member.userId === userId) ?? null;
}

/** Owners do everything; contributors may only change the game list. */
export function can(
  collection: GameCollection,
  members: CollectionMember[],
  userId: string | null,
  action: CollectionAction,
): boolean {
  if (!userId) return false;
  if (collection.ownerId === userId) return true;
  const membership = isMember(members, collection.id, userId);
  if (!membership) return false;
  return membership.role === 'contributor' && action === 'edit-games';
}

/**
 * Viewing a shared collection needs membership, or a friendship for a
 * friends-only collection. Private collections are owner-only.
 */
export function canView(
  collection: GameCollection,
  members: CollectionMember[],
  userId: string | null,
  isFriend: boolean,
): boolean {
  if (!userId) return false;
  if (collection.ownerId === userId) return true;
  if (members.some((member) => member.collectionId === collection.id && member.userId === userId)) return true;
  return collection.visibility === 'friends' && isFriend;
}

export function deletedAtFor(collection: GameCollection): string | null {
  return collection.deletedAt ?? null;
}

export function isDeleted(collection: GameCollection, now = new Date()): boolean {
  if (!collection.deletedAt) return false;
  if (!collection.purgeAt) return true;
  return new Date(collection.purgeAt).getTime() > now.getTime();
}

export function softDelete(collection: GameCollection, now = new Date()): GameCollection {
  return {
    ...collection,
    deletedAt: now.toISOString(),
    purgeAt: new Date(now.getTime() + COLLECTION_RECOVERY_DAYS * 86_400_000).toISOString(),
  };
}

export function restore(collection: GameCollection): GameCollection {
  return { ...collection, deletedAt: null, purgeAt: null };
}

/** Chat payload for sharing a collection; stable ids only. */
export interface SharedCollectionPayload {
  kind: 'collection';
  collectionId: string;
  name: string;
  gameIds: string[];
  ownerName: string;
}

export function collectionSharePayload(collection: GameCollection, ownerName: string): SharedCollectionPayload {
  return {
    kind: 'collection',
    collectionId: collection.id,
    name: collection.name,
    gameIds: uniqueGames(collection.games),
    ownerName: ownerName.slice(0, 40),
  };
}

/** Parses a shared-collection message; unknown fields never leak through. */
export function parseSharedCollection(value: unknown): SharedCollectionPayload | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (row.kind !== 'collection' || typeof row.collectionId !== 'string' || typeof row.name !== 'string') return null;
  const gameIds = Array.isArray(row.gameIds)
    ? row.gameIds.filter((id): id is string => typeof id === 'string').slice(0, MAX_COLLECTION_GAMES)
    : [];
  return {
    kind: 'collection',
    collectionId: row.collectionId.slice(0, 64),
    name: row.name.slice(0, MAX_COLLECTION_NAME),
    gameIds,
    ownerName: typeof row.ownerName === 'string' ? row.ownerName.slice(0, 40) : '',
  };
}
