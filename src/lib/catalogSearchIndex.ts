// Catalog search indexes, built on demand.
//
// The indexes cover the whole catalog plus this account's nicknames, and used
// to be built during the shell's first render — before the landing page had
// painted. They are now built the first time a search needs them (and warmed
// during idle time after the library opens), so browsing the catalog without
// searching never pays for them.
import type { GameEntry } from '../types';
import { buildSearchIndex, type IndexedEntry } from './search';

type NicknameMap = Record<string, string>;

interface Cache {
  key: NicknameMap | null;
  games: IndexedEntry[] | null;
  apps: IndexedEntry[] | null;
  trivia: IndexedEntry[] | null;
}

const cache: Cache = { key: null, games: null, apps: null, trivia: null };

function prepare(nicknames: NicknameMap): Cache {
  if (cache.key !== nicknames) {
    cache.key = nicknames;
    cache.games = null;
    cache.apps = null;
    cache.trivia = null;
  }
  return cache;
}

export function gameIndex(games: GameEntry[], nicknames: NicknameMap): IndexedEntry[] {
  const current = prepare(nicknames);
  if (!current.games) current.games = buildSearchIndex(games, nicknames);
  return current.games;
}

export function appIndex(apps: GameEntry[], nicknames: NicknameMap): IndexedEntry[] {
  const current = prepare(nicknames);
  if (!current.apps) current.apps = buildSearchIndex(apps, nicknames);
  return current.apps;
}

export function triviaIndex(trivia: GameEntry[], nicknames: NicknameMap): IndexedEntry[] {
  const current = prepare(nicknames);
  if (!current.trivia) current.trivia = buildSearchIndex(trivia, nicknames);
  return current.trivia;
}

/**
 * Two independent idle tasks rather than one long callback: the game catalog is
 * warmed first because that is the index a first keystroke needs.
 */
export function warmCatalogIndexes(
  games: GameEntry[],
  apps: GameEntry[],
  nicknames: NicknameMap,
): () => void {
  const timers: number[] = [];
  const schedule = (run: () => void, delay: number) => {
    const idle = (window as unknown as {
      requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    }).requestIdleCallback;
    if (typeof idle === 'function') {
      const handle = idle(run, { timeout: 2000 });
      return () => (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(handle);
    }
    const handle = window.setTimeout(run, delay);
    timers.push(handle);
    return () => window.clearTimeout(handle);
  };
  const cancelGames = schedule(() => void gameIndex(games, nicknames), 600);
  const cancelApps = schedule(() => void appIndex(apps, nicknames), 1400);
  return () => {
    cancelGames();
    cancelApps();
    for (const timer of timers) window.clearTimeout(timer);
  };
}
