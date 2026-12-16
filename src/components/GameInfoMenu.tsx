// The three-second information menu for a game or application card.
//
// It is rendered into a fixed layer at the card's position so it never covers a
// neighbouring card or the grid, and it stops pointer events from reaching the
// launch button. Opening it never launches the game. Keyboard and touch users
// open it with the always-visible details button; Escape or an outside click
// closes it.

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Download,
  Flag,
  Gamepad2,
  ListPlus,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  Share2,
  Star,
  Upload,
  X,
} from 'lucide-react';
import type { GameEntry } from '../types';
import type { RatingAggregate } from '../lib/gameMeta';
import { ratingLabel } from '../lib/gameMeta';
import { CATEGORIES } from '../data/types';
import { GameArt } from './GameArt';

export interface InfoMenuActions {
  signedIn: boolean;
  isFavorite: boolean;
  queued: boolean;
  nickname: string | null;
  note: string | null;
  aggregate?: RatingAggregate;
  myStars: number | null;
  collections: { id: string; name: string; owner: boolean }[];
  canReset: boolean;
  resetReason?: string;
  /** Resolves the lazy reset-capability check when the menu opens. */
  onResolveReset?: () => Promise<{ canReset: boolean; reason?: string }>;
  onPlay: () => void;
  onToggleFavorite: () => void;
  onRate: (stars: number) => Promise<void> | void;
  onClearRating: () => Promise<void> | void;
  onAddToQueue: () => void;
  onAddToCollection: (collectionId: string) => void;
  onCreateCollection: () => void;
  onSaveNickname: (value: string) => Promise<void>;
  onSaveNote: (value: string) => Promise<void>;
  onShare: () => void;
  onReport: () => void;
  onReset: () => Promise<string>;
  /** Cloud-only save management; no player toolbar is required. */
  onSaveNow?: () => Promise<string>;
  onRestoreSave?: () => Promise<string>;
  onExportSave?: () => Promise<string>;
  onImportSave?: (file: File) => Promise<string>;
}

function destinationOf(game: GameEntry): string {
  if (!/^https?:\/\//.test(game.path)) return 'Bundled in this library';
  try {
    return new URL(game.path).host;
  } catch {
    return 'External site';
  }
}

/** What the player opens for this entry: a URL, a bundled file or an in-app view. */
function destinationText(game: GameEntry): string {
  if (/^https?:\/\//i.test(game.path)) return game.path;
  if (game.path.startsWith('/games/') || game.path.startsWith('/apps/')) return 'Bundled with Geegle';
  return 'In-app view';
}

function categoryNames(game: GameEntry): string {
  if (game.categories.length === 0) return game.kind === 'app' ? 'Application' : 'Uncategorised';
  return game.categories
    .map((key) => CATEGORIES.find((entry) => entry.key === key)?.label ?? key)
    .slice(0, 3)
    .join(' · ');
}

export function GameInfoMenu({
  game,
  anchor,
  actions,
  onClose,
}: {
  game: GameEntry;
  /** Card rectangle in viewport coordinates. */
  anchor: { top: number; left: number; width: number; height: number; bottom: number };
  actions: InfoMenuActions;
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const openedAt = useRef(typeof performance === 'undefined' ? 0 : performance.now());
  const [nickname, setNickname] = useState(actions.nickname ?? '');
  const [note, setNote] = useState(actions.note ?? '');
  const [savingNickname, setSavingNickname] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const [saved, setSaved] = useState<'nickname' | 'note' | null>(null);
  // Each field owns its error: a rejected note must not print under the
  // nickname input, which is what one shared string did.
  const [fieldError, setFieldError] = useState<{ field: 'nickname' | 'note'; message: string } | null>(null);
  const [pendingStars, setPendingStars] = useState<number | null>(null);
  const [collectionId, setCollectionId] = useState('');
  const [saveBusy, setSaveBusy] = useState(false);
  const [resetCapability, setResetCapability] = useState<{ canReset: boolean; reason?: string } | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const importRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setNickname(actions.nickname ?? '');
    setNote(actions.note ?? '');
  }, [actions.nickname, actions.note, game.id]);

  // Reset capability needs the full save-coverage table. Resolve it when the
  // menu opens instead of shipping that table in the entry bundle. Signing out
  // clears the answer so a stale capability cannot outlive the session.
  const { signedIn: menuSignedIn, onResolveReset } = actions;
  useEffect(() => {
    if (!menuSignedIn || !onResolveReset) {
      setResetCapability(null);
      return;
    }
    let live = true;
    void onResolveReset()
      .then((capability) => {
        if (live) setResetCapability(capability);
      })
      .catch(() => {
        if (live) setResetCapability({ canReset: false, reason: 'Reset support could not be checked.' });
      });
    return () => {
      live = false;
    };
  }, [menuSignedIn, onResolveReset]);

  // The menu is a modal surface: move focus into it, keep Tab inside it, and
  // hand focus back to the card button that opened it. Escape and outside
  // presses close it. A page scroll closes so the panel never floats away from
  // its card, but scrolling inside the panel (the notes textarea, a long action
  // list) must never close it and lose a note.
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusTimer = window.setTimeout(() => closeRef.current?.focus(), 0);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.getClientRects().length > 0);
      if (focusable.length === 0) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    const onPointer = (event: PointerEvent) => {
      if (!panelRef.current?.contains(event.target as Node)) onCloseRef.current();
    };
    const onScroll = (event: Event) => {
      if (panelRef.current?.contains(event.target as Node)) return;
      // The scroll that brings the clicked card into view can arrive a tick
      // after this panel mounts; ignore that one instead of closing instantly.
      if (performance.now() - openedAt.current < 300) return;
      onCloseRef.current();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('scroll', onScroll, true);
      // The card button is still mounted when the menu closes; returning focus
      // there keeps keyboard navigation on the game the visitor was viewing.
      previous?.focus();
    };
  }, []);

  const width = Math.min(340, Math.max(280, anchor.width));
  const left = Math.min(
    Math.max(8, anchor.left + anchor.width / 2 - width / 2),
    Math.max(8, window.innerWidth - width - 8),
  );
  // Fit the panel to the side that actually has room. A tall panel anchored by
  // its bottom edge used to overflow past the top of the viewport whenever the
  // card sat mid-screen, which put the header and close button off-screen.
  const viewportHeight = typeof window === 'undefined' ? 800 : window.innerHeight;
  const viewportLimit = Math.max(160, viewportHeight - 16);
  const roomAbove = Math.max(0, anchor.top - 16);
  const roomBelow = Math.max(0, viewportHeight - anchor.bottom - 12);
  const openUp = roomBelow < 320 && roomAbove > roomBelow;
  // Never taller than the window, and never placed past either edge. On a
  // short viewport (a phone in landscape, a small Chromebook window) the old
  // minimums could push the panel below the bottom edge.
  const panelHeight = Math.min(460, viewportLimit, Math.max(160, openUp ? roomAbove : roomBelow));
  const preferredTop = openUp ? anchor.top - 8 - panelHeight : anchor.bottom + 6;
  const top = Math.max(8, Math.min(preferredTop, viewportHeight - panelHeight - 8));

  const saveNickname = async () => {
    setSavingNickname(true);
    setFieldError(null);
    try {
      await actions.onSaveNickname(nickname);
      setSaved('nickname');
      window.setTimeout(() => setSaved(null), 1500);
    } catch (error) {
      // A rejected write must not show the saved tick. The shell also raises a
      // sync banner, but the field itself has to say what happened.
      setFieldError({
        field: 'nickname',
        message: error instanceof Error ? error.message : 'Nickname was not saved',
      });
    } finally {
      setSavingNickname(false);
    }
  };

  const saveNote = async () => {
    setSavingNote(true);
    setFieldError(null);
    try {
      await actions.onSaveNote(note);
      setSaved('note');
      window.setTimeout(() => setSaved(null), 1500);
    } catch (error) {
      setFieldError({
        field: 'note',
        message: error instanceof Error ? error.message : 'Note was not saved',
      });
    } finally {
      setSavingNote(false);
    }
  };

  const rate = async (stars: number) => {
    setPendingStars(stars);
    try {
      if (actions.myStars === stars) await actions.onClearRating();
      else await actions.onRate(stars);
    } finally {
      setPendingStars(null);
    }
  };

  return createPortal(
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-label={`${game.title} details`}
      data-info-menu={game.id}
      tabIndex={-1}
      className="card fixed z-[60] flex flex-col overflow-hidden p-0 shadow-xl"
      style={{ width, left, top, maxHeight: panelHeight }}
      onClick={(event) => event.stopPropagation()}
    >
      <div className="flex items-start gap-3 border-b border-[var(--geegle-border)] p-3">
        <span className="flex h-16 w-24 shrink-0 items-center justify-center overflow-hidden rounded border border-[var(--geegle-border)] bg-neutral-200">
          <GameArt game={game} className="h-full w-full" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold" data-card-nickname>
            {actions.nickname || game.title}
          </p>
          {actions.nickname && <p className="truncate text-xs text-[var(--geegle-muted)]">{game.title}</p>}
          <p className="mt-0.5 truncate text-xs text-[var(--geegle-muted)]">{categoryNames(game)}</p>
          <p className="mt-1 text-xs text-[var(--geegle-muted)]" data-card-rating>
            {ratingLabel(actions.aggregate)}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-[var(--geegle-muted)]" title={game.source ?? destinationOf(game)} data-card-source>
            {destinationOf(game)}{game.source ? ` · ${game.source}` : ''}
          </p>
        </div>
        <button ref={closeRef} type="button" onClick={onClose} aria-label="Close details" className="rounded p-1 hover:bg-[var(--geegle-elevated)]">
          <X size={15} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {game.description && (
          <p className="mb-3 text-xs leading-relaxed text-[var(--geegle-text)]" data-card-description>
            {game.description}
          </p>
        )}

        {/* Destination and attribution belong here, not over the running
            application: the player shows only EXIT and FULLSCREEN. */}
        <div className="mb-3 space-y-0.5 text-[11px] leading-snug text-[var(--geegle-muted)]" data-card-provenance>
          {game.modes && game.modes.length > 0 && (
            <p data-card-modes>
              <span className="font-medium text-[var(--geegle-text)]">Modes: </span>
              {game.modes.join(' · ')}
            </p>
          )}
          <p className="break-all" data-card-destination>
            <span className="font-medium text-[var(--geegle-text)]">Destination: </span>
            {destinationText(game)}
          </p>
          {game.source && (
            <p className="break-words" data-card-source>
              <span className="font-medium text-[var(--geegle-text)]">Source: </span>
              {game.source}
            </p>
          )}
        </div>

        <div className="mb-3 flex items-center gap-2">
          <button type="button" className="btn-primary flex-1 py-1.5" onClick={actions.onPlay}>
            <Gamepad2 size={15} /> {game.kind === 'app' ? 'Open' : 'Play game'}
          </button>
          <button
            type="button"
            className="btn-secondary px-2 py-1.5"
            aria-pressed={actions.isFavorite}
            aria-label={actions.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
            onClick={actions.onToggleFavorite}
          >
            <Star
              size={16}
              className={actions.isFavorite ? 'fill-amber-400 text-amber-500' : 'text-[var(--geegle-muted)]'}
            />
          </button>
        </div>

        <div className="mb-3">
          <p className="mb-1 text-xs text-[var(--geegle-muted)]">Your rating</p>
          {actions.signedIn ? (
            <div className="flex items-center gap-1" role="group" aria-label="Rate this game">
              {[1, 2, 3, 4, 5].map((stars) => {
                const filled = (actions.myStars ?? 0) >= stars;
                return (
                  <button
                    key={stars}
                    type="button"
                    aria-label={`${stars} ${stars === 1 ? 'star' : 'stars'}`}
                    aria-pressed={actions.myStars === stars}
                    disabled={pendingStars !== null}
                    onClick={() => void rate(stars)}
                    className="rounded p-0.5 hover:bg-[var(--geegle-elevated)] disabled:opacity-60"
                  >
                    <Star
                      size={20}
                      className={filled ? 'fill-amber-400 text-amber-500' : 'text-[var(--geegle-muted)]'}
                    />
                  </button>
                );
              })}
              {actions.myStars && (
                <button
                  type="button"
                  className="ml-1 text-xs text-[var(--geegle-muted)] underline underline-offset-2"
                  onClick={() => void actions.onClearRating()}
                >
                  Remove
                </button>
              )}
            </div>
          ) : (
            <p className="text-xs text-[var(--geegle-muted)]">Sign in to rate games.</p>
          )}
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-2">
          <button type="button" className="btn-secondary py-1.5 text-xs" onClick={actions.onAddToQueue} disabled={actions.queued}>
            <ListPlus size={14} /> {actions.queued ? 'In queue' : 'Add to queue'}
          </button>
          <select
            className="input h-8 w-auto flex-1 py-1 text-xs"
            aria-label="Add to a collection"
            value={collectionId}
            onChange={(event) => {
              setCollectionId(event.target.value);
              if (event.target.value) actions.onAddToCollection(event.target.value);
            }}
          >
            <option value="">Add to collection…</option>
            {actions.collections.map((collection) => (
              <option key={collection.id} value={collection.id}>
                {collection.name}
                {collection.owner ? '' : ' (shared)'}
              </option>
            ))}
          </select>
          <button type="button" className="btn-secondary py-1.5 text-xs" onClick={actions.onCreateCollection}>
            New
          </button>
        </div>

        <div className="mb-3">
          <label className="mb-1 block text-xs text-[var(--geegle-muted)]" htmlFor={`nickname-${game.id}`}>
            Personal nickname
          </label>
          {actions.signedIn ? (
            <>
              <div className="flex gap-2">
                <input
                  id={`nickname-${game.id}`}
                  className="input py-1.5 text-sm"
                  value={nickname}
                  maxLength={40}
                  placeholder={game.title}
                  onChange={(event) => setNickname(event.target.value)}
                />
                <button type="button" className="btn-secondary px-2 py-1.5" onClick={() => void saveNickname()} disabled={savingNickname}>
                  {savingNickname ? <Loader2 size={14} className="animate-spin" /> : saved === 'nickname' ? <Check size={14} /> : 'Save'}
                </button>
              </div>
              <p className="mt-1 text-[11px] text-[var(--geegle-muted)]">Search finds both names. Only you can see this.</p>
              {fieldError?.field === 'nickname' && (
                <p className="mt-1 text-[11px] text-red-600 dark:text-red-400" role="alert">{fieldError.message}</p>
              )}
            </>
          ) : (
            <p className="text-xs text-[var(--geegle-muted)]">Sign in to keep a personal nickname.</p>
          )}
        </div>

        <div className="mb-3" data-tutorial="card-notes">
          <label className="mb-1 block text-xs text-[var(--geegle-muted)]" htmlFor={`note-${game.id}`}>
            Private notes
          </label>
          {actions.signedIn ? (
            <>
              <textarea
                id={`note-${game.id}`}
                className="input min-h-[64px] resize-y py-1.5 text-sm"
                value={note}
                maxLength={2000}
                placeholder="Where you left off, a code, anything useful…"
                onChange={(event) => setNote(event.target.value)}
              />
              <div className="mt-1 flex items-center justify-between">
                <span className="text-[11px] text-[var(--geegle-muted)]">{note.length}/2000</span>
                <button type="button" className="btn-secondary py-1 text-xs" onClick={() => void saveNote()} disabled={savingNote}>
                  {savingNote ? <Loader2 size={12} className="animate-spin" /> : saved === 'note' ? <Check size={12} /> : 'Save note'}
                </button>
              </div>
              {fieldError?.field === 'note' && (
                <p className="mt-1 text-[11px] text-red-600 dark:text-red-400" role="alert">{fieldError.message}</p>
              )}
            </>
          ) : (
            <p className="text-xs text-[var(--geegle-muted)]">Sign in to keep private notes.</p>
          )}
        </div>

        {actions.signedIn && (actions.onSaveNow || actions.onRestoreSave || actions.onExportSave || actions.onImportSave) && (
          <div className="mb-3 rounded border border-[var(--geegle-border)] p-2" data-card-save-management>
            <p className="mb-1 text-xs text-[var(--geegle-muted)]">Cloud save</p>
            <div className="flex flex-wrap gap-2">
              {actions.onSaveNow && (
                <button
                  type="button"
                  className="btn-secondary py-1.5 text-xs"
                  disabled={saveBusy}
                  onClick={async () => {
                    setSaveBusy(true);
                    setSaveMessage(null);
                    try {
                      setSaveMessage(await actions.onSaveNow!());
                    } finally {
                      setSaveBusy(false);
                    }
                  }}
                >
                  <Save size={14} /> Save now
                </button>
              )}
              {actions.onRestoreSave && (
                <button
                  type="button"
                  className="btn-secondary py-1.5 text-xs"
                  disabled={saveBusy}
                  onClick={async () => {
                    setSaveBusy(true);
                    setSaveMessage(null);
                    try {
                      setSaveMessage(await actions.onRestoreSave!());
                    } finally {
                      setSaveBusy(false);
                    }
                  }}
                >
                  <RefreshCw size={14} /> Restore from cloud
                </button>
              )}
              {actions.onExportSave && (
                <button
                  type="button"
                  className="btn-secondary py-1.5 text-xs"
                  disabled={saveBusy}
                  onClick={async () => {
                    setSaveBusy(true);
                    setSaveMessage(null);
                    try {
                      setSaveMessage(await actions.onExportSave!());
                    } finally {
                      setSaveBusy(false);
                    }
                  }}
                >
                  <Download size={14} /> Export save
                </button>
              )}
              {actions.onImportSave && (
                <>
                  <button
                    type="button"
                    className="btn-secondary py-1.5 text-xs"
                    disabled={saveBusy}
                    onClick={() => importRef.current?.click()}
                  >
                    <Upload size={14} /> Import save
                  </button>
                  <input
                    ref={importRef}
                    type="file"
                    accept="application/json,.json"
                    className="hidden"
                    onChange={async (event) => {
                      const file = event.target.files?.[0];
                      event.target.value = '';
                      if (!file) return;
                      setSaveBusy(true);
                      setSaveMessage(null);
                      try {
                        setSaveMessage(await actions.onImportSave!(file));
                      } finally {
                        setSaveBusy(false);
                      }
                    }}
                  />
                </>
              )}
            </div>
            {saveMessage && <p className="mt-1 text-[11px] text-[var(--geegle-muted)]" role="status">{saveMessage}</p>}
          </div>
        )}

        <div className="flex flex-wrap gap-2 border-t border-[var(--geegle-border)] pt-3">
          <button type="button" className="btn-secondary py-1.5 text-xs" onClick={actions.onShare} data-tutorial="card-share" data-card-share>
            <Share2 size={14} /> Share
          </button>
          <button type="button" className="btn-secondary py-1.5 text-xs" onClick={actions.onReport} data-card-report data-tutorial="card-report">
            <Flag size={14} /> Report an issue
          </button>
          {(resetCapability?.canReset ?? actions.canReset) ? (
            <button
              type="button"
              className="btn-secondary py-1.5 text-xs"
              disabled={saveBusy}
              onClick={async () => {
                setSaveBusy(true);
                setSaveMessage(null);
                try {
                  setSaveMessage(await actions.onReset());
                } finally {
                  setSaveBusy(false);
                }
              }}
              data-game-reset
            >
              <RotateCcw size={14} /> Reset game data
            </button>
          ) : (
            <span className="self-center text-[11px] text-[var(--geegle-muted)]">
              {resetCapability?.reason ?? actions.resetReason ?? 'Reset is unavailable for this game.'}
            </span>
          )}
        </div>
      </div>
      <span className="sr-only" aria-live="polite">
        {saved ? `${saved} saved` : ''}
      </span>
    </div>,
    document.body,
  );
}
