// Personal play queue: launch, remove, and drag (or keyboard) reorder.
// The order sent to the account is exactly the order shown here.

import { useState } from 'react';
import { GripVertical, Play, Trash2, X } from 'lucide-react';
import type { GameEntry } from '../types';
import { moveInQueue } from '../lib/gameMeta';
import { useDialogDismiss } from '../lib/useDialogDismiss';
import { GameArt } from './GameArt';

export function QueuePanel({
  entries,
  onReorder,
  onLaunch,
  onRemove,
  onClear,
  onClose,
}: {
  entries: GameEntry[];
  onReorder: (ids: string[]) => void;
  onLaunch: (game: GameEntry) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  useDialogDismiss(onClose);
  const ids = entries.map((entry) => entry.id);

  const move = (from: number, to: number) => {
    const next = moveInQueue(ids, from, to);
    if (next !== ids) onReorder(next);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/60 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Game queue"
    >
      <div className="card flex max-h-[80vh] w-full max-w-lg flex-col p-4" onClick={(event) => event.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2>Queue</h2>
          <div className="flex items-center gap-3">
            {entries.length > 0 && (
              <button type="button" className="text-xs text-[var(--geegle-muted)] underline underline-offset-2" onClick={onClear}>
                Clear all
              </button>
            )}
            <button type="button" onClick={onClose} aria-label="Close queue">
              <X size={18} />
            </button>
          </div>
        </div>

        {entries.length === 0 ? (
          <p className="py-8 text-center text-sm text-[var(--geegle-muted)]">
            Your queue is empty. Add a game from its details menu.
          </p>
        ) : (
          <ol className="min-h-0 flex-1 space-y-1 overflow-y-auto" aria-label="Queued games, in order">
            {entries.map((game, index) => (
              <li
                key={game.id}
                draggable
                onDragStart={() => setDragIndex(index)}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  if (dragIndex !== null) move(dragIndex, index);
                  setDragIndex(null);
                }}
                onDragEnd={() => setDragIndex(null)}
                className={`flex items-center gap-2 rounded border border-transparent p-1.5 hover:border-[var(--geegle-border)] ${
                  dragIndex === index ? 'opacity-60' : ''
                }`}
              >
                <GripVertical size={16} className="shrink-0 cursor-grab text-[var(--geegle-muted)]" aria-hidden="true" />
                <span className="w-5 shrink-0 text-center text-xs tabular-nums text-[var(--geegle-muted)]">{index + 1}</span>
                <span className="flex h-9 w-14 shrink-0 items-center justify-center overflow-hidden rounded bg-neutral-200">
                  <GameArt game={game} className="h-full w-full" />
                </span>
                <span className="min-w-0 flex-1 truncate text-sm">{game.title}</span>
                <button
                  type="button"
                  className="rounded p-1.5 hover:bg-[var(--geegle-elevated)]"
                  aria-label={`Move ${game.title} earlier`}
                  disabled={index === 0}
                  onClick={() => move(index, index - 1)}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="rounded p-1.5 hover:bg-[var(--geegle-elevated)]"
                  aria-label={`Move ${game.title} later`}
                  disabled={index === entries.length - 1}
                  onClick={() => move(index, index + 1)}
                >
                  ↓
                </button>
                <button
                  type="button"
                  className="rounded p-1.5 hover:bg-[var(--geegle-elevated)]"
                  aria-label={`Play ${game.title}`}
                  onClick={() => onLaunch(game)}
                >
                  <Play size={15} />
                </button>
                <button
                  type="button"
                  className="rounded p-1.5 hover:bg-[var(--geegle-elevated)]"
                  aria-label={`Remove ${game.title} from the queue`}
                  onClick={() => onRemove(game.id)}
                >
                  <Trash2 size={15} />
                </button>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
