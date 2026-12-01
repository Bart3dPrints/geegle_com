// Personal gameplay history. Every row comes from a genuine launch recorded by
// the shell (the same tracker that feeds Continue); nothing is inferred from
// favourites, the queue, search or opening a details menu.

import { Clock3, Play, X } from 'lucide-react';
import type { GameEntry } from '../types';
import { GameArt } from './GameArt';
import { useDialogDismiss } from '../lib/useDialogDismiss';

export interface HistoryRow {
  game: GameEntry;
  playedAt: string | null;
}

function playedLabel(playedAt: string | null): string {
  if (!playedAt) return 'Played on this device';
  const then = new Date(playedAt).getTime();
  if (!Number.isFinite(then)) return 'Played previously';
  const minutes = Math.max(0, Math.round((Date.now() - then) / 60000));
  if (minutes < 1) return 'Played just now';
  if (minutes < 60) return `Played ${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `Played ${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return 'Played yesterday';
  if (days < 30) return `Played ${days} days ago`;
  return `Played on ${new Date(playedAt).toLocaleDateString()}`;
}

export function HistoryPanel({
  rows,
  onLaunch,
  onClose,
}: {
  rows: HistoryRow[];
  onLaunch: (game: GameEntry) => void;
  onClose: () => void;
}) {
  useDialogDismiss(onClose);
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/60 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Gameplay history"
    >
      <div
        className="card flex max-h-[80vh] w-full max-w-lg flex-col p-4"
        onClick={(event) => event.stopPropagation()}
        data-tutorial="library-history"
      >
        <div className="mb-1 flex items-center justify-between">
          <h2 className="text-base">Gameplay history</h2>
          <button type="button" onClick={onClose} aria-label="Close gameplay history">
            <X size={18} />
          </button>
        </div>
        <p className="mb-3 text-xs text-[var(--geegle-muted)]">
          Games you actually launched on this account, most recent first.
        </p>
        {rows.length === 0 ? (
          <p className="rounded-md border border-[var(--geegle-border)] p-4 text-sm text-[var(--geegle-muted)]">
            No games played yet. Launch a game and it will appear here.
          </p>
        ) : (
          <ul className="flex min-h-0 flex-col gap-1 overflow-y-auto">
            {rows.map(({ game, playedAt }) => (
              <li key={game.id} className="flex items-center gap-3 rounded-md p-1.5 hover:bg-[var(--geegle-elevated)]">
                <div className="h-10 w-10 shrink-0 overflow-hidden rounded">
                  <GameArt game={game} className="h-full w-full object-cover" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{game.title}</p>
                  <p className="flex items-center gap-1 text-[11px] text-[var(--geegle-muted)]">
                    <Clock3 size={11} /> {playedLabel(playedAt)}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-secondary shrink-0 py-1 text-xs"
                  onClick={() => onLaunch(game)}
                  aria-label={`Play ${game.title}`}
                >
                  <Play size={13} /> Play
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
