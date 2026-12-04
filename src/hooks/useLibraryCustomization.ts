// One account-scoped store for Run 4.3B library data: presentation
// preferences, ratings, nicknames, notes, queue, collections and layouts.
//
// State is reset when the account changes, so one account's private data never
// appears under another's session. Writes update local state only after (or in
// the same transaction as) a successful API call; failures surface as a sync
// message rather than silently pretending to be saved.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GameEntry, OpResult } from '../types';
import {
  loadLibraryPreferences,
  parseLibraryPreferences,
  readLocalLibraryPreferences,
  saveLibraryPreferences,
  type LibraryPreferences,
} from '../lib/userData';
import {
  addCollectionMember,
  clearRating,
  createCollection,
  createSavedLayout,
  deleteCollection,
  deleteSavedLayout,
  deleteNote,
  loadCollectionMembers,
  loadCollections,
  loadMyRatings,
  loadNicknames,
  loadNotes,
  loadQueue,
  loadRatingSummary,
  loadSavedLayouts,
  rateGame,
  removeCollectionMember,
  restoreCollection,
  restoreNote,
  restoreSavedLayout,
  saveNickname,
  saveNote,
  saveQueue,
  setCollectionGames,
  updateCollection,
  type CollectionListEntry,
} from '../lib/libraryData';
import {
  activeLayouts,
  createLayout,
  DEFAULT_LAYOUT,
  deleteLayout,
  restoreLayout,
  type LayoutDoc,
  type SavedLayout,
} from '../lib/layouts';
import {
  addToQueue,
  isValidStars,
  lastPlayedId,
  removeFromQueue,
  sortByRating,
  validateNickname,
  validateNote,
  type RatingAggregate,
  type RatingSort,
} from '../lib/gameMeta';
// Saved layouts keep their stored contract, but the retired rearrangement UI is
// gone. Only the presentation fields (view and card size) are exposed, through
// "Saved views"; stored section/dock ordering is parsed and left untouched.
import {
  can,
  uniqueGames,
  validateCollectionName,
  type CollectionMember,
} from '../lib/collections';
import { exportCloudSave, importCloudSave as writeCloudSave, restoreCloudSave, saveCloudNow } from '../lib/cloudSaves';
import type { InfoMenuActions } from '../components/GameInfoMenu';
import type { CardSize, CardView } from '../components/GameCard';

const LOCAL_LAYOUTS_KEY = 'geegle-saved-layouts';

function readLocalLayouts(): SavedLayout[] {
  try {
    const raw = localStorage.getItem(LOCAL_LAYOUTS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is SavedLayout => Boolean(entry && typeof entry.id === 'string'));
  } catch {
    return [];
  }
}

function writeLocalLayouts(layouts: SavedLayout[]): void {
  try {
    localStorage.setItem(LOCAL_LAYOUTS_KEY, JSON.stringify(layouts));
  } catch {
    /* Storage may be disabled; the saved view still applies for this visit. */
  }
}

function isMissingSchema(message: string | undefined): boolean {
  return Boolean(message && /schema cache|Could not find the (table|function)|does not exist/i.test(message));
}

export function useLibraryCustomization({
  userId,
  authLoading,
  games,
  favorites,
  recent,
  onLaunch,
  onToggleFavorite,
  onSyncError,
  signedIn,
}: {
  userId: string | null;
  authLoading: boolean;
  games: GameEntry[];
  favorites: string[];
  /** Genuine launch history, newest first. */
  recent: string[];
  onLaunch: (game: GameEntry) => void;
  onToggleFavorite: (id: string) => void;
  onSyncError: (error: string | null) => void;
  signedIn: boolean;
}) {
  const [prefs, setPrefs] = useState<LibraryPreferences>(() => readLocalLibraryPreferences());
  const [ratings, setRatings] = useState<Map<string, RatingAggregate>>(new Map());
  const [myRatings, setMyRatings] = useState<Record<string, number>>({});
  const [nicknames, setNicknames] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [queue, setQueue] = useState<string[]>([]);
  const [collections, setCollections] = useState<CollectionListEntry[]>([]);
  const [layouts, setLayouts] = useState<SavedLayout[]>([]);
  const [members, setMembers] = useState<Record<string, CollectionMember[]>>({});
  const [share, setShare] = useState<{ title: string; body: string } | null>(null);
  const [reportGame, setReportGame] = useState<GameEntry | null>(null);

  const gamesById = useMemo(() => new Map(games.map((game) => [game.id, game])), [games]);
  // The newest preference value, readable by an in-flight save without
  // depending on a stale render closure.
  const prefsRef = useRef<LibraryPreferences>(prefs);
  const prefsWriteRef = useRef(false);

  const fail = useCallback(
    (message: string | undefined, fallback: string) => {
      if (isMissingSchema(message)) return;
      onSyncError(message ? `${fallback}: ${message}` : fallback);
    },
    [onSyncError],
  );
  // The load effect must not depend on the inline error callback (it changes
  // every render), but a failed load still has to be visible instead of
  // silently showing an empty queue, note list or collection list.
  const reportLoadError = useRef(onSyncError);
  useEffect(() => {
    reportLoadError.current = onSyncError;
  }, [onSyncError]);

  const refreshRatings = useCallback(async () => {
    const [summary, mine] = await Promise.all([loadRatingSummary(), loadMyRatings(userId)]);
    if (summary.ok && summary.data) setRatings(summary.data);
    if (mine.ok && mine.data) setMyRatings(mine.data);
  }, [userId]);

  const refreshLayouts = useCallback(async () => {
    if (!userId) {
      setLayouts(readLocalLayouts());
      return;
    }
    const result = await loadSavedLayouts(userId);
    if (result.ok && result.data) setLayouts(result.data);
    else fail(result.error, 'Could not load saved views');
  }, [fail, userId]);

  // Role from `geegle_list_collections` only distinguishes owner from
  // non-owner; a friend who can merely view a friends-only collection is also
  // reported as `contributor`. Edit permission therefore comes from the real
  // membership rows, which are loaded alongside the list.
  const refreshMembers = useCallback(async (entries: CollectionListEntry[], ownerId: string | null) => {
    const shared = entries.filter((entry) => entry.collection.ownerId !== ownerId);
    if (shared.length === 0) {
      setMembers({});
      return;
    }
    const rows = await Promise.all(
      shared.map(async (entry) => {
        const result = await loadCollectionMembers(entry.collection.id);
        return [entry.collection.id, result.ok && result.data ? result.data : []] as const;
      }),
    );
    setMembers(Object.fromEntries(rows));
  }, []);

  const refreshCollections = useCallback(async () => {
    if (!userId) {
      setCollections([]);
      setMembers({});
      return;
    }
    const result = await loadCollections();
    if (result.ok && result.data) {
      setCollections(result.data);
      await refreshMembers(result.data, userId);
    } else fail(result.error, 'Could not load collections');
  }, [fail, refreshMembers, userId]);

  // Load everything for the current identity.
  useEffect(() => {
    let cancelled = false;
    setRatings(new Map());
    setMyRatings({});
    setNicknames({});
    setNotes({});
    setQueue([]);
    setCollections([]);
    setLayouts([]);
    setMembers({});
    prefsRef.current = readLocalLibraryPreferences();
    setPrefs(prefsRef.current);
    if (authLoading) return;
    void Promise.all([
      loadLibraryPreferences(userId),
      loadRatingSummary(),
      loadMyRatings(userId),
      loadNicknames(userId),
      loadNotes(userId),
      loadQueue(userId),
      userId
        ? loadCollections()
        : Promise.resolve<OpResult<CollectionListEntry[]>>({ ok: true, data: [] }),
      userId
        ? loadSavedLayouts(userId)
        : Promise.resolve<OpResult<SavedLayout[]>>({ ok: true, data: readLocalLayouts() }),
    ]).then(([savedPrefs, summary, mine, names, noteRows, queueIds, collectionRows, layoutRows]) => {
      if (cancelled) return;
      if (savedPrefs.ok && savedPrefs.data) {
        prefsRef.current = savedPrefs.data;
        setPrefs(savedPrefs.data);
      }
      if (summary.ok && summary.data) setRatings(summary.data);
      if (mine.ok && mine.data) setMyRatings(mine.data);
      if (names.ok && names.data) setNicknames(names.data);
      if (noteRows.ok && noteRows.data) {
        setNotes(Object.fromEntries(Object.entries(noteRows.data).map(([id, note]) => [id, note.note])));
      }
      if (queueIds.ok && queueIds.data) setQueue(queueIds.data);
      if (collectionRows.ok && collectionRows.data) setCollections(collectionRows.data);
      if (layoutRows.ok && layoutRows.data) setLayouts(layoutRows.data);
      const loadError = [savedPrefs, mine, names, noteRows, queueIds, collectionRows, layoutRows]
        .find((result) => !result.ok)?.error;
      if (loadError && !isMissingSchema(loadError)) {
        reportLoadError.current(`Some library data could not be loaded: ${loadError}`);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [authLoading, userId]);

  const userIdRef = useRef(userId);
  userIdRef.current = userId;

  // Serialised, coalescing preference write: a burst of clicks (view then size,
  // a preset burst) sends the newest merged value once the previous save has
  // finished, so an older payload can never land last. The account is
  // re-checked around the await so a switch cannot write the wrong account.
  const flushPrefs = useCallback(async () => {
    if (prefsWriteRef.current) return;
    prefsWriteRef.current = true;
    try {
      for (;;) {
        const value = prefsRef.current;
        const result = await saveLibraryPreferences(value, userIdRef.current);
        if (userIdRef.current !== userId) return;
        if (!result.ok) {
          fail(result.error, 'Library preferences did not sync');
          return;
        }
        if (prefsRef.current === value) return;
      }
    } finally {
      prefsWriteRef.current = false;
    }
  }, [fail, userId]);

  const updatePrefs = useCallback(
    (patch: Partial<LibraryPreferences>) => {
      const next = parseLibraryPreferences({ ...prefsRef.current, ...patch });
      prefsRef.current = next;
      setPrefs(next);
      void flushPrefs();
    },
    [flushPrefs],
  );

  const setView = (view: CardView) => updatePrefs({ gamesView: view });
  const setSize = (size: CardSize) => updatePrefs({ gamesSize: size });
  const setRatingSort = (ratingSort: RatingSort) => updatePrefs({ ratingSort });
  const setAppsView = (appsView: CardView) => updatePrefs({ appsView });
  const setAppsSize = (appsSize: CardSize) => updatePrefs({ appsSize });

  // ---- Ratings ------------------------------------------------------------
  const submitRating = async (game: GameEntry, stars: number) => {
    if (!signedIn) {
      onSyncError('Sign in to rate games.');
      return;
    }
    if (!isValidStars(stars)) return;
    const result = await rateGame(game.id, stars);
    if (!result.ok) {
      fail(result.error, 'Rating was not saved');
      return;
    }
    await refreshRatings();
  };

  const removeRating = async (game: GameEntry) => {
    const result = await clearRating(game.id);
    if (!result.ok) {
      fail(result.error, 'Rating was not removed');
      return;
    }
    await refreshRatings();
  };

  // ---- Nicknames and notes -----------------------------------------------
  const saveGameNickname = async (game: GameEntry, value: string) => {
    const parsed = validateNickname(value);
    if (!parsed.ok) {
      onSyncError(parsed.error);
      // Reject, do not resolve: the menu shows its saved tick for any resolved
      // save, and an invalid nickname was never saved.
      throw new Error(parsed.error);
    }
    const result = await saveNickname(game.id, parsed.value, userId);
    if (!result.ok) {
      fail(result.error, 'Nickname was not saved');
      // The menu must not show a success tick for a rejected write.
      throw new Error(result.error ?? 'Nickname was not saved');
    }
    setNicknames((current) => {
      const next = { ...current };
      if (parsed.value) next[game.id] = parsed.value;
      else delete next[game.id];
      return next;
    });
  };

  const saveGameNote = async (game: GameEntry, value: string) => {
    const parsed = validateNote(value);
    if (!parsed.ok) {
      onSyncError(parsed.error);
      throw new Error(parsed.error);
    }
    const result = parsed.value
      ? await saveNote(game.id, parsed.value, userId)
      : await deleteNote(game.id, userId);
    if (!result.ok) {
      fail(result.error, 'Note was not saved');
      throw new Error(result.error ?? 'Note was not saved');
    }
    setNotes((current) => {
      const next = { ...current };
      if (parsed.value) next[game.id] = parsed.value;
      else delete next[game.id];
      return next;
    });
  };

  const recoverNote = async (gameId: string) => {
    const result = await restoreNote(gameId, userId);
    if (!result.ok) fail(result.error, 'Note was not restored');
    else {
      const rows = await loadNotes(userId);
      if (rows.ok && rows.data) {
        setNotes(Object.fromEntries(Object.entries(rows.data).map(([id, note]) => [id, note.note])));
      }
    }
  };

  // ---- Queue --------------------------------------------------------------
  const queueEntries = useMemo(
    () => queue.map((id) => gamesById.get(id)).filter((game): game is GameEntry => Boolean(game)),
    [queue, gamesById],
  );

  const commitQueue = async (next: string[]) => {
    const previous = queue;
    setQueue(next);
    if (!userId) return;
    const result = await saveQueue(next, userId);
    if (!result.ok) {
      fail(result.error, 'Queue did not sync');
      // Revert only if nothing newer replaced this optimistic value; a slower
      // failure must not overwrite a later add, remove or reorder.
      setQueue((current) => (current === next ? previous : current));
    } else if (result.data) setQueue(result.data);
  };

  const addQueue = (game: GameEntry) => {
    if (queue.includes(game.id)) return;
    void commitQueue(addToQueue(queue, game.id));
  };
  const removeQueue = (id: string) => void commitQueue(removeFromQueue(queue, id));
  const reorderQueue = (ids: string[]) => void commitQueue(ids);
  const clearQueue = () => void commitQueue([]);

  // ---- Collections --------------------------------------------------------
  const createGameCollection = async (
    name: string,
    description: string,
    visibility: 'private' | 'friends',
  ): Promise<string | null> => {
    const parsed = validateCollectionName(name);
    if (!parsed.ok) {
      onSyncError(parsed.error);
      return null;
    }
    const result = await createCollection(parsed.value, description, visibility);
    if (!result.ok) {
      fail(result.error, 'Collection was not created');
      return null;
    }
    await refreshCollections();
    return result.data ?? null;
  };

  const updateGameCollection = async (id: string, name: string, description: string, visibility: 'private' | 'friends') => {
    const result = await updateCollection(id, name, description, visibility);
    if (!result.ok) {
      fail(result.error, 'Collection was not saved');
      return;
    }
    await refreshCollections();
  };

  const changeCollectionGames = async (id: string, gameIds: string[]) => {
    const result = await setCollectionGames(id, uniqueGames(gameIds));
    if (!result.ok) {
      fail(result.error, 'Collection games were not saved');
      return;
    }
    await refreshCollections();
  };

  const addGameToCollection = (game: GameEntry, collectionId: string) => {
    const entry = collections.find((row) => row.collection.id === collectionId);
    if (!entry) return;
    // `entry.role` is not an edit grant: the list RPC calls every non-owner a
    // contributor, including friends who may only view the collection. The
    // membership rows are the authority the database also uses.
    if (!can(entry.collection, members[collectionId] ?? [], userId, 'edit-games')) {
      onSyncError('You do not have permission to change that collection.');
      return;
    }
    void changeCollectionGames(collectionId, [...entry.collection.games, game.id]);
  };

  const removeGameCollection = async (id: string) => {
    const result = await deleteCollection(id);
    if (!result.ok) {
      fail(result.error, 'Collection was not deleted');
      return;
    }
    await refreshCollections();
  };

  const restoreGameCollection = async (id: string) => {
    const result = await restoreCollection(id);
    if (!result.ok) {
      fail(result.error, 'Collection was not restored');
      return;
    }
    await refreshCollections();
  };

  const loadMembers = async (collectionId: string) => {
    if (!userId) return;
    const result = await loadCollectionMembers(collectionId);
    if (result.ok && result.data) {
      setMembers((current) => ({ ...current, [collectionId]: result.data ?? [] }));
    }
  };

  const addMember = async (id: string, memberId: string) => {
    const result = await addCollectionMember(id, memberId);
    if (!result.ok) {
      fail(result.error, 'Collaborator was not added');
      return;
    }
    await loadMembers(id);
  };

  const removeMember = async (id: string, memberId: string) => {
    const result = await removeCollectionMember(id, memberId);
    if (!result.ok) {
      fail(result.error, 'Collaborator was not removed');
      return;
    }
    await loadMembers(id);
  };

  const shareCollection = (entry: CollectionListEntry) => {
    setShare({
      title: entry.collection.name,
      body: `geegle-collection:${entry.collection.id}|${entry.collection.name.replace(/\|/g, ' ')}`,
    });
  };

  // ---- Saved views --------------------------------------------------------
  // A saved view is only the library view and card size. The owner cancelled
  // layout rearrangement, so section order, dock shortcuts, panel widths and
  // locking are no longer editable. Older stored documents keep those fields
  // and are read, never destructively rewritten.
  const savedViewDoc = (): LayoutDoc => ({
    ...DEFAULT_LAYOUT,
    view: prefs.gamesView,
    cardSize: prefs.gamesSize,
  });

  const saveView = async (name: string) => {
    const parsed = createLayout(name, 'desktop', savedViewDoc(), activeLayouts(layouts));
    if (!parsed.ok) throw new Error(parsed.error);
    if (!userId) {
      const next = [...layouts, parsed.layout];
      setLayouts(next);
      writeLocalLayouts(next);
      return;
    }
    const result = await createSavedLayout(
      { name: parsed.layout.name, target: 'desktop', doc: savedViewDoc() },
      userId,
    );
    if (!result.ok) throw new Error(result.error ?? 'The view was not saved.');
    await refreshLayouts();
  };

  const applyView = (id: string) => {
    const entry = layouts.find((row) => row.id === id);
    if (!entry) return;
    updatePrefs({ gamesView: entry.doc.view, gamesSize: entry.doc.cardSize });
  };

  const deleteView = async (id: string) => {
    if (!userId) {
      const next = layouts.map((row) => (row.id === id ? deleteLayout(row) : row));
      setLayouts(next);
      writeLocalLayouts(next);
      return;
    }
    const result = await deleteSavedLayout(id, userId);
    if (!result.ok) throw new Error(result.error ?? 'The view was not deleted.');
    await refreshLayouts();
  };

  const recoverView = async (id: string) => {
    if (!userId) {
      setLayouts((current) => current.map((row) => (row.id === id ? restoreLayout(row) : row)));
      return;
    }
    const result = await restoreSavedLayout(id, userId);
    if (!result.ok) throw new Error(result.error ?? 'The view was not recovered.');
    await refreshLayouts();
  };

  // ---- Derived ------------------------------------------------------------
  const knownIds = useMemo(() => new Set(games.map((game) => game.id)), [games]);
  // Continue is based on genuine launches only, never favorites or the queue.
  const continueGame = useMemo(() => {
    const id = lastPlayedId(recent, knownIds);
    return id ? gamesById.get(id) ?? null : null;
  }, [recent, knownIds, gamesById]);

  // One sort per rating data or sort mode change instead of one per App render.
  const sortGames = useMemo(
    () => (entries: GameEntry[]) => sortByRating(entries, ratings, prefs.ratingSort),
    [ratings, prefs.ratingSort],
  );

  const randomFrom = (entries: GameEntry[]): GameEntry | null =>
    entries.length ? entries[Math.floor(Math.random() * entries.length)] : null;

  // Save management used to live in the player toolbar. It now belongs to the
  // library information menu, so the player keeps only exit and fullscreen.
  const exportSaveFor = useCallback(async (game: GameEntry): Promise<string> => {
    const result = await exportCloudSave(game.id, game.path, userId);
    if (!result.ok || !result.json) return result.error ?? 'Nothing to export yet.';
    const blob = new Blob([result.json], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${game.id}-save.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    return 'Save file downloaded.';
  }, [userId]);

  const importSaveFor = useCallback(async (game: GameEntry, file: File): Promise<string> => {
    // Import overwrites the cloud copy, which may be newer than the file. Say so
    // before writing; the library refuses an unconfirmed import on its own.
    if (!window.confirm('Import this save file? It replaces the cloud save for this game, and newer progress saved on another device will be lost.')) {
      return 'Import cancelled.';
    }
    const result = await writeCloudSave(game.id, game.path, userId, await file.text(), { confirmed: true });
    return result.ok
      ? 'Save imported into your cloud account. Open the game and choose Restore from Cloud to load it.'
      : result.error ?? 'Import failed.';
  }, [userId]);

  const saveNowFor = useCallback(async (game: GameEntry): Promise<string> => {
    const result = await saveCloudNow(game.id, game.path, userId);
    if (!result.ok) return result.error ?? 'Save failed.';
    if (result.uploaded) return 'Progress saved to cloud.';
    return result.reason === 'empty'
      ? 'There is no progress on this device to save yet.'
      : 'Already up to date with the cloud.';
  }, [userId]);

  const restoreSaveFor = useCallback(async (game: GameEntry): Promise<string> => {
    if (!window.confirm('Replace the progress on this device with the saved cloud copy? The cloud copy is not changed.')) {
      return 'Restore cancelled.';
    }
    const result = await restoreCloudSave(game.id, game.path, userId);
    return result.ok ? 'Cloud save restored. Open the game to load it.' : result.error ?? 'Restore failed.';
  }, [userId]);

  const resetSaveFor = useCallback(async (game: GameEntry): Promise<string> => {
    if (!userId) return 'Sign in to reset progress.';
    if (!window.confirm('Reset all progress for this game? A recovery copy is kept for 30 days.')) {
      return 'Reset cancelled.';
    }
    // Save classification and the reset transaction are only needed when the
    // player actually resets, so they stay out of the entry chunk.
    const [{ resetGameForAccount }, { resetCapabilityFor }] = await Promise.all([
      import('../lib/gameReset'),
      import('../lib/resetCapability'),
    ]);
    const capability = resetCapabilityFor(game);
    if (!capability.canReset) return capability.reason ?? 'Reset is unavailable for this game.';
    const result = await resetGameForAccount(game, userId);
    if (!result.ok) return result.error ?? 'Reset failed.';
    return result.snapshotId
      ? 'Progress reset. A recovery copy is kept for 30 days.'
      : 'Progress reset.';
  }, [userId]);

  // One stable resolver per game. The information menu re-runs its capability
  // check whenever this identity changes and the action object is rebuilt on
  // every library render, so a fresh closure here re-checked on each of those
  // renders. Caching keeps the effect tied to the menu opening instead.
  const resetResolvers = useRef(new Map<string, () => Promise<{ canReset: boolean; reason?: string }>>());
  const resetResolverFor = (game: GameEntry) => {
    const cached = resetResolvers.current.get(game.id);
    if (cached) return cached;
    const resolver = async () => {
      const { resetCapabilityFor } = await import('../lib/resetCapability');
      return resetCapabilityFor(game);
    };
    // Bounded: a long session that opens hundreds of cards must not keep every
    // resolver alive. Dropping the cache only costs one re-created closure.
    if (resetResolvers.current.size >= 64) resetResolvers.current.clear();
    resetResolvers.current.set(game.id, resolver);
    return resolver;
  };

  const buildInfo = (game: GameEntry): InfoMenuActions => ({
    signedIn,
    isFavorite: favorites.includes(game.id),
    queued: queue.includes(game.id),
    nickname: nicknames[game.id] ?? null,
    note: notes[game.id] ?? null,
    aggregate: ratings.get(game.id),
    myStars: myRatings[game.id] ?? null,
    // Only collections this account can change are offered for adding games.
    collections: collections
      .filter((entry) => !entry.collection.deletedAt)
      .filter((entry) => can(entry.collection, members[entry.collection.id] ?? [], userId, 'edit-games'))
      .map((entry) => ({ id: entry.collection.id, name: entry.collection.name, owner: entry.collection.ownerId === userId })),
    canReset: false,
    resetReason: signedIn ? 'Checking reset support…' : 'Sign in to reset saved progress.',
    onResolveReset: signedIn ? resetResolverFor(game) : undefined,
    onPlay: () => onLaunch(game),
    onToggleFavorite: () => onToggleFavorite(game.id),
    onRate: (stars) => submitRating(game, stars),
    onClearRating: () => removeRating(game),
    onAddToQueue: () => addQueue(game),
    onAddToCollection: (collectionId) => addGameToCollection(game, collectionId),
    onCreateCollection: () => {
      const name = window.prompt('Name the new collection');
      if (name) {
        void createGameCollection(name, '', 'private').then((id) => {
          if (id) void changeCollectionGames(id, [game.id]);
        });
      }
    },
    onSaveNickname: (value) => saveGameNickname(game, value),
    onSaveNote: (value) => saveGameNote(game, value),
    onShare: () =>
      setShare({
        title: game.title,
        body: `geegle-game:${game.id}|${game.title.replace(/\|/g, ' ')}`,
      }),
    onReport: () => setReportGame(game),
    onReset: () => resetSaveFor(game),
    onSaveNow: signedIn ? () => saveNowFor(game) : undefined,
    onRestoreSave: signedIn ? () => restoreSaveFor(game) : undefined,
    onExportSave: signedIn ? () => exportSaveFor(game) : undefined,
    onImportSave: signedIn ? (file) => importSaveFor(game, file) : undefined,
  });

  // The information menu's actions are rebuilt only when their inputs change,
  // never on a scroll frame, so every card keeps identical props while the
  // visitor scrolls. The cache is bounded and replaced wholesale on a change.
  const infoSignature = [
    signedIn,
    favorites,
    queue,
    nicknames,
    notes,
    ratings,
    myRatings,
    collections,
    members,
    onLaunch,
    onToggleFavorite,
    saveNowFor,
    restoreSaveFor,
    resetSaveFor,
    exportSaveFor,
    importSaveFor,
  ];
  const infoCache = useRef<{ signature: unknown[]; map: Map<string, InfoMenuActions> }>({
    signature: [],
    map: new Map(),
  });
  const infoFor = (game: GameEntry): InfoMenuActions => {
    const cache = infoCache.current;
    if (
      cache.signature.length !== infoSignature.length ||
      infoSignature.some((value, index) => value !== cache.signature[index])
    ) {
      cache.signature = infoSignature;
      cache.map = new Map();
    }
    let actions = cache.map.get(game.id);
    if (!actions) {
      if (cache.map.size > 600) cache.map.clear();
      actions = buildInfo(game);
      cache.map.set(game.id, actions);
    }
    return actions;
  };

  return {
    prefs,
    setView,
    setSize,
    setRatingSort,
    setAppsView,
    setAppsSize,
    ratings,
    myRatings,
    nicknames,
    notes,
    queue,
    queueEntries,
    addQueue,
    removeQueue,
    reorderQueue,
    clearQueue,
    collections,
    members,
    loadMembers,
    createGameCollection,
    updateGameCollection,
    changeCollectionGames,
    deleteGameCollection: removeGameCollection,
    restoreGameCollection,
    addMember,
    removeMember,
    shareCollection,
    layouts,
    saveView,
    applyView,
    deleteView,
    recoverView,
    continueGame,
    randomFrom,
    sortGames,
    infoFor,
    share,
    setShare,
    reportGame,
    setReportGame,
    recoverNote,
  };
}
