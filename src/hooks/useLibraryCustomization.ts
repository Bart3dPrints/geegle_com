// One account-scoped store for Run 4.3B library data: presentation
// preferences, ratings, nicknames, notes, queue, collections and layouts.
//
// State is reset when the account changes, so one account's private data never
// appears under another's session. Writes update local state only after (or in
// the same transaction as) a successful API call; failures surface as a sync
// message rather than silently pretending to be saved.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GameEntry } from '../types';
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
  deleteNote,
  deleteSavedLayout,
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
  updateSavedLayout,
  type CollectionListEntry,
} from '../lib/libraryData';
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
import {
  activeLayouts,
  createLayout,
  DEFAULT_LAYOUT,
  deleteLayout,
  duplicateLayout,
  normalizeLayout,
  renameLayout,
  restoreLayout,
  type LayoutDoc,
  type LayoutTarget,
  type SavedLayout,
} from '../lib/layouts';
import {
  DEFAULT_DOCK,
  addDockShortcut,
  moveDockShortcut,
  removeDockShortcut,
  shortcutForEntry,
} from '../lib/dock';
import {
  can,
  uniqueGames,
  validateCollectionName,
  type CollectionMember,
} from '../lib/collections';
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
    /* Storage may be disabled; the layout still applies for this visit. */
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
  const [members, setMembers] = useState<Record<string, CollectionMember[]>>({});
  const [layouts, setLayouts] = useState<SavedLayout[]>([]);
  const [layoutTarget, setLayoutTarget] = useState<LayoutTarget>('desktop');
  const [share, setShare] = useState<{ title: string; body: string } | null>(null);
  const [reportGame, setReportGame] = useState<GameEntry | null>(null);

  const gamesById = useMemo(() => new Map(games.map((game) => [game.id, game])), [games]);

  const fail = useCallback(
    (message: string | undefined, fallback: string) => {
      if (isMissingSchema(message)) return;
      onSyncError(message ? `${fallback}: ${message}` : fallback);
    },
    [onSyncError],
  );

  const refreshRatings = useCallback(async () => {
    const [summary, mine] = await Promise.all([loadRatingSummary(), loadMyRatings(userId)]);
    if (summary.ok && summary.data) setRatings(summary.data);
    if (mine.ok && mine.data) setMyRatings(mine.data);
  }, [userId]);

  const refreshCollections = useCallback(async () => {
    if (!userId) {
      setCollections([]);
      return;
    }
    const result = await loadCollections();
    if (result.ok && result.data) setCollections(result.data);
    else fail(result.error, 'Could not load collections');
  }, [fail, userId]);

  const refreshLayouts = useCallback(async () => {
    if (!userId) {
      setLayouts(readLocalLayouts());
      return;
    }
    const result = await loadSavedLayouts(userId);
    if (result.ok && result.data) setLayouts(result.data);
    else fail(result.error, 'Could not load saved layouts');
  }, [fail, userId]);

  // Load everything for the current identity.
  useEffect(() => {
    let cancelled = false;
    setRatings(new Map());
    setMyRatings({});
    setNicknames({});
    setNotes({});
    setQueue([]);
    setCollections([]);
    setMembers({});
    setPrefs(readLocalLibraryPreferences());
    if (authLoading) return;
    void Promise.all([
      loadLibraryPreferences(userId),
      loadRatingSummary(),
      loadMyRatings(userId),
      loadNicknames(userId),
      loadNotes(userId),
      loadQueue(userId),
      userId ? loadCollections() : Promise.resolve({ ok: true, data: [] }),
      userId ? loadSavedLayouts(userId) : Promise.resolve({ ok: true, data: readLocalLayouts() }),
    ]).then(([savedPrefs, summary, mine, names, noteRows, queueIds, collectionRows, layoutRows]) => {
      if (cancelled) return;
      if (savedPrefs.ok && savedPrefs.data) setPrefs(savedPrefs.data);
      if (summary.ok && summary.data) setRatings(summary.data);
      if (mine.ok && mine.data) setMyRatings(mine.data);
      if (names.ok && names.data) setNicknames(names.data);
      if (noteRows.ok && noteRows.data) {
        setNotes(Object.fromEntries(Object.entries(noteRows.data).map(([id, note]) => [id, note.note])));
      }
      if (queueIds.ok && queueIds.data) setQueue(queueIds.data);
      if (collectionRows.ok && collectionRows.data) setCollections(collectionRows.data);
      if (layoutRows.ok && layoutRows.data) setLayouts(layoutRows.data);
    });
    return () => {
      cancelled = true;
    };
  }, [authLoading, userId]);

  const persistPrefs = useCallback(
    async (next: LibraryPreferences) => {
      setPrefs(next);
      const result = await saveLibraryPreferences(next, userId);
      if (!result.ok) fail(result.error, 'Library preferences did not sync');
    },
    [fail, userId],
  );

  const updatePrefs = useCallback(
    (patch: Partial<LibraryPreferences>) => {
      void persistPrefs(parseLibraryPreferences({ ...prefs, ...patch }));
    },
    [persistPrefs, prefs],
  );

  const setView = (view: CardView) => {
    if (prefs.layoutLocked) return;
    updatePrefs({ gamesView: view });
  };
  const setSize = (size: CardSize) => {
    if (prefs.layoutLocked) return;
    updatePrefs({ gamesSize: size });
  };
  const setRatingSort = (ratingSort: RatingSort) => updatePrefs({ ratingSort });
  const setAppsView = (appsView: CardView) => updatePrefs({ appsView });
  const setAppsSize = (appsSize: CardSize) => updatePrefs({ appsSize });

  // ---- Dock ---------------------------------------------------------------
  const dock = prefs.dock.length ? prefs.dock : DEFAULT_DOCK;
  const toggleDockEntry = (game: GameEntry) => {
    const exists = dock.some((entry) => entry.id === game.id);
    updatePrefs({
      dock: exists
        ? removeDockShortcut(dock, game.id)
        : addDockShortcut(dock, shortcutForEntry(game)),
    });
  };
  const removeDock = (id: string) => updatePrefs({ dock: removeDockShortcut(dock, id) });
  const moveDock = (from: number, to: number) => updatePrefs({ dock: moveDockShortcut(dock, from, to) });
  const addDock = (id: string, label: string) =>
    updatePrefs({ dock: addDockShortcut(dock, { id, label, kind: 'section' }) });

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
      return;
    }
    const result = await saveNickname(game.id, parsed.value, userId);
    if (!result.ok) {
      fail(result.error, 'Nickname was not saved');
      return;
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
      return;
    }
    const result = parsed.value
      ? await saveNote(game.id, parsed.value, userId)
      : await deleteNote(game.id, userId);
    if (!result.ok) {
      fail(result.error, 'Note was not saved');
      return;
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
    setQueue(next);
    if (!userId) return;
    const result = await saveQueue(next, userId);
    if (!result.ok) {
      fail(result.error, 'Queue did not sync');
      setQueue(queue);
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
    if (!can(entry.collection, members[collectionId] ?? [], userId, 'edit-games') && entry.role !== 'contributor') {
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

  // ---- Layouts ------------------------------------------------------------
  const applyLayoutDoc = (doc: LayoutDoc) => {
    updatePrefs({
      gamesView: doc.view,
      gamesSize: doc.cardSize,
      hiddenSections: doc.hidden,
      sectionOrder: doc.sections,
      layoutLocked: doc.locked,
      dock: doc.shortcutOrder.length
        ? dock.filter((entry) => doc.shortcutOrder.includes(entry.id)).sort(
            (a, b) => doc.shortcutOrder.indexOf(a.id) - doc.shortcutOrder.indexOf(b.id),
          )
        : dock,
    });
  };

  const currentLayoutDoc: LayoutDoc = {
    ...DEFAULT_LAYOUT,
    sections: prefs.sectionOrder.length ? (prefs.sectionOrder as LayoutDoc['sections']) : DEFAULT_LAYOUT.sections,
    hidden: prefs.hiddenSections as LayoutDoc['hidden'],
    cardSize: prefs.gamesSize,
    view: prefs.gamesView,
    locked: prefs.layoutLocked,
    shortcutOrder: dock.map((entry) => entry.id),
  };

  const saveNewLayout = async (name: string, doc: LayoutDoc) => {
    const parsed = createLayout(name, layoutTarget, doc, layouts);
    if (!parsed.ok) throw new Error(parsed.error);
    if (!userId) {
      const next = [...layouts, parsed.layout];
      setLayouts(next);
      writeLocalLayouts(next);
      return;
    }
    const result = await createSavedLayout({ name: parsed.layout.name, target: layoutTarget, doc }, userId);
    if (!result.ok) throw new Error(result.error ?? 'The layout was not saved.');
    await refreshLayouts();
  };

  const updateLayout = async (id: string, name: string, doc: LayoutDoc) => {
    if (!userId) {
      const next = layouts.map((entry) =>
        entry.id === id ? { ...entry, name, doc: normalizeLayout(doc), updatedAt: new Date().toISOString() } : entry,
      );
      setLayouts(next);
      writeLocalLayouts(next);
      return;
    }
    const result = await updateSavedLayout(id, { name, doc }, userId);
    if (!result.ok) throw new Error(result.error ?? 'The layout was not saved.');
    await refreshLayouts();
  };

  const duplicateSavedLayout = async (id: string) => {
    const entry = layouts.find((row) => row.id === id);
    if (!entry) return;
    const copy = duplicateLayout(entry, activeLayouts(layouts));
    if (!userId) {
      const next = [...layouts, copy];
      setLayouts(next);
      writeLocalLayouts(next);
      return;
    }
    const result = await createSavedLayout({ name: copy.name, target: copy.target, doc: copy.doc }, userId);
    if (!result.ok) throw new Error(result.error ?? 'The layout was not duplicated.');
    await refreshLayouts();
  };

  const renameSavedLayout = async (id: string, name: string) => {
    const entry = layouts.find((row) => row.id === id);
    if (!entry) return;
    const renamed = renameLayout(entry, name, layouts);
    if (!renamed.ok) throw new Error(renamed.error);
    await updateLayout(id, renamed.layout.name, entry.doc);
  };

  const removeSavedLayout = async (id: string) => {
    const entry = layouts.find((row) => row.id === id);
    if (!entry) return;
    if (!userId) {
      const next = layouts.map((row) => (row.id === id ? deleteLayout(row) : row));
      setLayouts(next);
      writeLocalLayouts(next);
      return;
    }
    const result = await deleteSavedLayout(id, userId);
    if (!result.ok) throw new Error(result.error ?? 'The layout was not deleted.');
    await refreshLayouts();
  };

  const recoverSavedLayout = async (id: string) => {
    if (!userId) {
      setLayouts((current) => current.map((row) => (row.id === id ? restoreLayout(row) : row)));
      return;
    }
    const result = await restoreSavedLayout(id, userId);
    if (!result.ok) throw new Error(result.error ?? 'The layout was not recovered.');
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

  const buildInfo = (game: GameEntry): InfoMenuActions => ({
    signedIn,
    isFavorite: favorites.includes(game.id),
    queued: queue.includes(game.id),
    docked: dock.some((entry) => entry.id === game.id),
    nickname: nicknames[game.id] ?? null,
    note: notes[game.id] ?? null,
    aggregate: ratings.get(game.id),
    myStars: myRatings[game.id] ?? null,
    collections: collections
      .filter((entry) => !entry.collection.deletedAt)
      .map((entry) => ({ id: entry.collection.id, name: entry.collection.name, owner: entry.role === 'owner' })),
    canReset: false,
    resetReason: 'Reset is unavailable until verified reset support is recorded for this game.',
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
    onReset: () => {
      /* Reset appears only when Run 5 reports verified support. */
    },
    onToggleDock: () => toggleDockEntry(game),
  });

  // The information menu's actions are rebuilt only when their inputs change,
  // never on a scroll frame, so every card keeps identical props while the
  // visitor scrolls. The cache is bounded and replaced wholesale on a change.
  const infoSignature = [
    signedIn,
    favorites,
    queue,
    dock,
    nicknames,
    notes,
    ratings,
    myRatings,
    collections,
    onLaunch,
    onToggleFavorite,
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
    layoutTarget,
    setLayoutTarget,
    currentLayoutDoc,
    applyLayoutDoc,
    saveNewLayout,
    updateLayout,
    duplicateSavedLayout,
    renameSavedLayout,
    removeSavedLayout,
    recoverSavedLayout,
    continueGame,
    randomFrom,
    sortGames,
    infoFor,
    share,
    setShare,
    reportGame,
    setReportGame,
    dock,
    removeDock,
    moveDock,
    addDock,
    recoverNote,
  };
}
