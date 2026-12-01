// Saved views: the library presentation (grid/list and card size) saved under
// a name and restored later. Section order, dock shortcuts and panel sizing
// were retired with the cancelled rearrangement work; their stored values are
// left untouched but are not editable here. Deleted views stay recoverable for
// 30 days, and every action reports a real failure instead of failing quietly.

import { useState } from 'react';
import { Loader2, RotateCcw, Trash2, X } from 'lucide-react';
import { deletedLayouts, type SavedLayout } from '../lib/layouts';
import { useDialogDismiss } from '../lib/useDialogDismiss';

export function SavedViews({
  layouts,
  onSave,
  onApply,
  onDelete,
  onRecover,
  onClose,
}: {
  layouts: SavedLayout[];
  onSave: (name: string) => Promise<void>;
  onApply: (id: string) => void;
  onDelete: (id: string) => Promise<void>;
  onRecover: (id: string) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useDialogDismiss(onClose);

  const active = layouts.filter((entry) => !entry.deletedAt);
  const deleted = deletedLayouts(layouts);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'That action did not finish.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-neutral-950/60 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Saved views"
      data-saved-views
    >
      <div className="card max-h-[85vh] w-full max-w-md overflow-y-auto p-4" onClick={(event) => event.stopPropagation()}>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-base">Saved views</h2>
          <button type="button" onClick={onClose} aria-label="Close saved views">
            <X size={18} />
          </button>
        </div>
        <p className="mb-3 text-xs text-[var(--geegle-muted)]">
          A saved view remembers whether the library is a grid or a list and its card size.
          Themes, favourites and account preferences are not part of it.
        </p>

        <form
          className="mb-4 flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!name.trim()) return;
            void run(async () => {
              await onSave(name);
              setName('');
            });
          }}
        >
          <input
            className="min-w-0 flex-1 rounded border border-[var(--geegle-border)] bg-[var(--geegle-bg)] px-2 py-1.5 text-sm"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Name this view"
            aria-label="Name this view"
            maxLength={60}
          />
          <button type="submit" className="btn-secondary py-1.5 text-sm" disabled={busy || !name.trim()}>
            Save current
          </button>
        </form>

        {error && (
          <p className="mb-2 text-sm text-red-600 dark:text-red-400" role="alert">{error}</p>
        )}

        <ul className="space-y-1" aria-label="Saved views">
          {active.map((entry) => (
            <li key={entry.id} className="flex items-center gap-2 rounded px-2 py-1.5 text-sm">
              <span className="min-w-0 flex-1 truncate">{entry.name}</span>
              <span className="text-xs capitalize text-[var(--geegle-muted)]">{entry.doc.view} · {entry.doc.cardSize}</span>
              <button
                type="button"
                className="btn-secondary px-2 py-1 text-xs"
                disabled={busy}
                onClick={() => onApply(entry.id)}
              >
                Load
              </button>
              <button
                type="button"
                className="px-1 py-1 text-[var(--geegle-muted)] hover:text-red-600"
                aria-label={`Delete ${entry.name}`}
                disabled={busy}
                onClick={() => void run(() => onDelete(entry.id))}
              >
                <Trash2 size={14} />
              </button>
            </li>
          ))}
        </ul>
        {active.length === 0 && (
          <p className="text-sm text-[var(--geegle-muted)]">No saved views yet.</p>
        )}

        {deleted.length > 0 && (
          <div className="mt-4">
            <h3 className="mb-1 text-xs font-medium text-[var(--geegle-muted)]">Recently deleted</h3>
            <ul className="space-y-1" aria-label="Deleted saved views">
              {deleted.map((entry) => (
                <li key={entry.id} className="flex items-center gap-2 rounded px-2 py-1.5 text-sm">
                  <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                  <button
                    type="button"
                    className="btn-secondary flex items-center gap-1 px-2 py-1 text-xs"
                    disabled={busy}
                    onClick={() => void run(() => onRecover(entry.id))}
                  >
                    {busy ? <Loader2 className="animate-spin" size={12} /> : <RotateCcw size={12} />} Restore
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}