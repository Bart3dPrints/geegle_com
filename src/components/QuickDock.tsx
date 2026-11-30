// The single quick-access dock. Games, apps and sections share one list; the
// order is the account's saved order. Shortcuts can be removed here and added
// from any card's details menu.

import { useState } from 'react';
import { Gamepad2, LayoutGrid, X } from 'lucide-react';
import type { DockShortcut } from '../lib/dock';

export function QuickDock({
  shortcuts,
  onOpen,
  onRemove,
  onMove,
  onEdit,
}: {
  shortcuts: DockShortcut[];
  onOpen: (shortcut: DockShortcut) => void;
  onRemove: (id: string) => void;
  onMove: (from: number, to: number) => void;
  onEdit: () => void;
}) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);

  return (
    <div
      className="mx-auto flex max-w-7xl items-center gap-1 overflow-x-auto px-4 py-1.5 sm:px-6"
      data-quick-dock
      data-tutorial="quick-dock"
      aria-label="Quick access"
    >
      <button
        type="button"
        className="shrink-0 rounded p-1 text-[var(--geegle-muted)] hover:bg-[var(--geegle-elevated)]"
        aria-label={editing ? 'Finish editing the dock' : 'Edit the dock'}
        aria-pressed={editing}
        onClick={() => setEditing((value) => !value)}
        title="Edit dock"
      >
        <LayoutGrid size={14} />
      </button>
      {shortcuts.length === 0 && (
        <button type="button" className="text-xs text-[var(--geegle-muted)] underline underline-offset-2" onClick={onEdit}>
          Add a shortcut from any game's details menu
        </button>
      )}
      {shortcuts.map((shortcut, index) => (
        <span
          key={shortcut.id}
          className={`group relative inline-flex shrink-0 items-center ${dragIndex === index ? 'opacity-60' : ''}`}
          draggable
          onDragStart={() => setDragIndex(index)}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            if (dragIndex !== null) onMove(dragIndex, index);
            setDragIndex(null);
          }}
          onDragEnd={() => setDragIndex(null)}
        >
          <button
            type="button"
            className="inline-flex max-w-40 items-center gap-1.5 rounded-md px-2 py-1 text-xs text-[var(--geegle-text)] hover:bg-[var(--geegle-elevated)]"
            onClick={() => onOpen(shortcut)}
            title={shortcut.label}
          >
            <Gamepad2 size={13} className="shrink-0 text-[var(--geegle-muted)]" />
            <span className="truncate">{shortcut.label}</span>
          </button>
          {editing && (
            <button
              type="button"
              className="ml-0.5 rounded p-0.5 text-[var(--geegle-muted)] hover:bg-[var(--geegle-elevated)]"
              aria-label={`Remove ${shortcut.label} from the dock`}
              onClick={() => onRemove(shortcut.id)}
            >
              <X size={11} />
            </button>
          )}
        </span>
      ))}
      <button
        type="button"
        className="ml-auto shrink-0 text-[11px] text-[var(--geegle-muted)] underline underline-offset-2 hover:text-[var(--geegle-text)]"
        onClick={onEdit}
      >
        Manage dock
      </button>
    </div>
  );
}
