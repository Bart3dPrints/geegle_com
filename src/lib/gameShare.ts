// Stable payloads for sharing a game or collection through the existing chat.
//
// A payload carries the permanent catalog identifier and the real name; Chat
// renders it as a card. Nothing is trusted on the way in: malformed payloads
// return null and are shown as ordinary text.

export interface SharedGame {
  kind: 'game';
  gameId: string;
  title: string;
}

export interface SharedCollectionMessage {
  kind: 'collection';
  collectionId: string;
  name: string;
}

const GAME_PREFIX = 'geegle-game:';
const COLLECTION_PREFIX = 'geegle-collection:';

export function gameShareBody(gameId: string, title: string): string {
  return `${GAME_PREFIX}${gameId}|${title.replace(/[|\r\n]/g, ' ').trim()}`;
}

export function collectionShareBody(collectionId: string, name: string): string {
  return `${COLLECTION_PREFIX}${collectionId}|${name.replace(/[|\r\n]/g, ' ').trim()}`;
}

function splitOnce(body: string, prefix: string): { id: string; label: string } | null {
  if (!body.startsWith(prefix)) return null;
  const rest = body.slice(prefix.length);
  const bar = rest.indexOf('|');
  if (bar <= 0) return null;
  const id = rest.slice(0, bar).trim();
  const label = rest.slice(bar + 1).trim();
  if (!/^[\w:.-]{1,120}$/.test(id) || !label) return null;
  return { id, label: label.slice(0, 120) };
}

export function parseSharedGame(body: string | null | undefined): SharedGame | null {
  if (!body) return null;
  const parsed = splitOnce(body, GAME_PREFIX);
  return parsed ? { kind: 'game', gameId: parsed.id, title: parsed.label } : null;
}

export function parseSharedCollectionMessage(body: string | null | undefined): SharedCollectionMessage | null {
  if (!body) return null;
  const parsed = splitOnce(body, COLLECTION_PREFIX);
  return parsed ? { kind: 'collection', collectionId: parsed.id, name: parsed.label } : null;
}
