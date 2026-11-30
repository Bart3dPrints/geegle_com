// Layout editor: desktop and mobile arrangements, named layouts, locking,
// undo/redo and 30-day recovery through the account.
//
// Editing applies immediately to the library (a live preview) and can be
// undone. Saving a layout writes only layout fields: theme, typography,
// favorites and every other account preference are untouched.

import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Lock,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Trash2,
  Undo2,
  Unlock,
  X,
} from 'lucide-react';
import {
  DEFAULT_LAYOUT,
  LAYOUT_ELEMENTS,
  LAYOUT_LABELS,
  commitLayout,
  createLayout,
  layoutHistory,
  moveSection,
  normalizeLayout,
  redoLayout,
  toggleSection,
  undoLayout,
  type LayoutDoc,
  type LayoutTarget,
  type SavedLayout,
} from '../lib/layouts';

export function LayoutEditor({
  target,
  doc,
  saved,
  signedIn,
  onTarget,
  onApply,
  onSaveNew,
  onUpdate,
  onDuplicate,
  onRename,
  onDelete,
  onRestore,
  onClose,
}: {
  target: LayoutTarget;
  doc: LayoutDoc;
  saved: SavedLayout[];
  signedIn: boolean;
  onTarget: (target: LayoutTarget) => void;
  onApply: (doc: LayoutDoc) => void;
  onSaveNew: (name: string, doc: LayoutDoc) => Promise<void>;
  onUpdate: (id: string, name: string, doc: LayoutDoc) => Promise<void>;
  onDuplicate: (id: string) => Promise<void>;
  onRename: (id: string, name: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onRestore: (id: string) => Promise<void>;
  onClose: () => void;
}) {
  const [history, setHistory] = useState(() => layoutHistory(doc));
  const [name, setName] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const present = history.present;
  const list = saved.filter((entry) => entry.target === target);

  const change = (next: LayoutDoc) => {
    if (present.locked) return;
    const normalized = normalizeLayout(next);
    setHistory((current) => commitLayout(current, normalized));
    onApply(normalized);
  };

  const undo = () => {
    const next = undoLayout(history);
    setHistory(next);
    if (next !== history) onApply(next.present);
  };

  const redo = () => {
    const next = redoLayout(history);
    setHistory(next);
    if (next !== history) onApply(next.present);
  };

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'That change could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const activeSaved = list.filter((entry) => !entry.deletedAt);
  const deletedSaved = list.filter((entry) => Boolean(entry.deletedAt));

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center bg-neutral-950/60 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Layout editor"
      data-layout-editor
      data-tutorial="appearance-layout"
    >
      <div className="card flex max-h-[88vh] w-full max-w-3xl flex-col p-4" onClick={(event) => event.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2>Layout</h2>
          <button type="button" onClick={onClose} aria-label="Close layout editor">
            <X size={18} />
          </button>
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="flex rounded-md border border-[var(--geegle-border)] p-0.5" role="group" aria-label="Device layout" data-tutorial="appearance-mobile-layout">
            {(['desktop', 'mobile'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={target === value}
                className={`rounded px-2 py-1 text-xs capitalize ${target === value ? 'accent-surface' : 'hover:bg-[var(--geegle-elevated)]'}`}
                onClick={() => onTarget(value)}
              >
                {value}
              </button>
            ))}
          </div>
          <span data-tutorial="appearance-layout-history" className="flex gap-1">
          <button type="button" className="btn-secondary py-1 text-xs" onClick={undo} disabled={history.past.length === 0} aria-label="Undo layout change">
            <Undo2 size={13} /> Undo
          </button>
          <button type="button" className="btn-secondary py-1 text-xs" onClick={redo} disabled={history.future.length === 0} aria-label="Redo layout change">
            <Redo2 size={13} /> Redo
          </button>
          </span>
          <button
            type="button"
            className="btn-secondary py-1 text-xs"
            onClick={() => change(DEFAULT_LAYOUT)}
            aria-label="Start from the default layout"
          >
            <RotateCcw size={13} /> Default
          </button>
          <button
            type="button"
            className="btn-secondary py-1 text-xs"
            aria-pressed={present.locked}
            onClick={() => change({ ...present, locked: !present.locked })}
          >
            {present.locked ? <Lock size={13} /> : <Unlock size={13} />} {present.locked ? 'Locked' : 'Lock layout'}
          </button>
        </div>

        {present.locked && (
          <p className="mb-2 rounded border border-[var(--geegle-border)] p-2 text-xs text-[var(--geegle-muted)]">
            The layout is locked, so accidental clicks cannot move anything. Unlock to edit.
          </p>
        )}
        {error && <p className="mb-2 text-sm text-red-600 dark:text-red-400" role="alert">{error}</p>}

        <div className="min-h-0 flex-1 overflow-y-auto">
          <section aria-label="Sections" className="mb-4">
            <p className="mb-1 text-xs text-[var(--geegle-muted)]">
              Drag order with the arrows. Account, settings, navigation and search always stay available.
            </p>
            <ul className="space-y-1">
              {LAYOUT_ELEMENTS.map((element) => {
                const visible = present.sections.includes(element);
                const index = present.sections.indexOf(element);
                return (
                  <li key={element} className="flex items-center gap-2 rounded border border-[var(--geegle-border)] px-2 py-1">
                    <input
                      type="checkbox"
                      checked={visible}
                      disabled={present.locked}
                      aria-label={`Show ${LAYOUT_LABELS[element]}`}
                      onChange={() => change(toggleSection(present, element))}
                    />
                    <span className="min-w-0 flex-1 truncate text-sm">{LAYOUT_LABELS[element]}</span>
                    <button
                      type="button"
                      className="rounded p-1 hover:bg-[var(--geegle-elevated)] disabled:opacity-30"
                      aria-label={`Move ${LAYOUT_LABELS[element]} up`}
                      disabled={present.locked || index <= 0}
                      onClick={() => change(moveSection(present, index, index - 1))}
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      type="button"
                      className="rounded p-1 hover:bg-[var(--geegle-elevated)] disabled:opacity-30"
                      aria-label={`Move ${LAYOUT_LABELS[element]} down`}
                      disabled={present.locked || index < 0 || index >= present.sections.length - 1}
                      onClick={() => change(moveSection(present, index, index + 1))}
                    >
                      <ArrowDown size={13} />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          <section aria-label="Card display" className="mb-4 flex flex-wrap items-center gap-3">
            <label className="text-sm">
              Card size{' '}
              <select
                className="input ml-1 inline-block w-auto py-1 text-sm"
                value={present.cardSize}
                disabled={present.locked}
                onChange={(event) => change({ ...present, cardSize: event.target.value as LayoutDoc['cardSize'] })}
              >
                <option value="compact">Compact</option>
                <option value="default">Default</option>
                <option value="large">Large</option>
              </select>
            </label>
            <label className="text-sm">
              View{' '}
              <select
                className="input ml-1 inline-block w-auto py-1 text-sm"
                value={present.view}
                disabled={present.locked}
                onChange={(event) => change({ ...present, view: event.target.value as LayoutDoc['view'] })}
              >
                <option value="grid">Grid</option>
                <option value="list">List</option>
              </select>
            </label>
          </section>

          <section aria-label="Saved layouts" data-tutorial="appearance-layouts">
            <p className="mb-1 text-xs text-[var(--geegle-muted)]">
              Saved {target} layouts {signedIn ? 'sync to your account' : 'need an account to keep across devices'}.
            </p>
            <form
              className="mb-2 flex gap-1"
              onSubmit={(event) => {
                event.preventDefault();
                const draftName = name.trim();
                if (!draftName) return;
                const result = createLayout(draftName, target, present, saved);
                if (!result.ok) {
                  setError(result.error);
                  return;
                }
                void run(async () => {
                  await onSaveNew(draftName, present);
                  setName('');
                });
              }}
            >
              <input
                className="input py-1 text-sm"
                value={name}
                maxLength={40}
                placeholder="Name this layout"
                aria-label="New layout name"
                onChange={(event) => setName(event.target.value)}
              />
              <button type="submit" className="btn-primary px-2 py-1 text-xs" disabled={busy || present.locked}>
                <Save size={13} /> Save as new
              </button>
            </form>

            <ul className="space-y-1">
              {activeSaved.map((entry) => (
                <li key={entry.id} className="rounded border border-[var(--geegle-border)] p-1.5">
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      className="min-w-0 flex-1 truncate text-left text-sm underline-offset-2 hover:underline"
                      onClick={() => {
                        const next = normalizeLayout(entry.doc);
                        setHistory(layoutHistory(next));
                        onApply(next);
                        setSelectedId(entry.id);
                        setEditingName(entry.name);
                      }}
                      title="Load this layout"
                    >
                      {entry.name}
                    </button>
                    <button
                      type="button"
                      className="btn-secondary py-0.5 text-[11px]"
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm(`Overwrite “${entry.name}” with the current layout?`)) {
                          void run(() => onUpdate(entry.id, entry.name, present));
                        }
                      }}
                    >
                      Overwrite
                    </button>
                    <button type="button" className="rounded p-1" aria-label={`Duplicate ${entry.name}`} onClick={() => void run(() => onDuplicate(entry.id))}>
                      <Copy size={12} />
                    </button>
                    <button type="button" className="rounded p-1" aria-label={`Delete ${entry.name}`} onClick={() => void run(() => onDelete(entry.id))}>
                      <Trash2 size={12} />
                    </button>
                  </div>
                  {selectedId === entry.id && (
                    <form
                      className="mt-1 flex gap-1"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void run(async () => {
                          await onRename(entry.id, editingName);
                          setSelectedId(null);
                        });
                      }}
                    >
                      <input
                        className="input py-0.5 text-xs"
                        value={editingName}
                        maxLength={40}
                        aria-label={`Rename ${entry.name}`}
                        onChange={(event) => setEditingName(event.target.value)}
                      />
                      <button type="submit" className="btn-secondary px-2 py-0.5 text-[11px]">Rename</button>
                    </form>
                  )}
                </li>
              ))}
              {activeSaved.length === 0 && <li className="text-xs text-[var(--geegle-muted)]">No saved {target} layouts yet.</li>}
            </ul>

            {deletedSaved.length > 0 && (
              <div className="mt-2 border-t border-[var(--geegle-border)] pt-2">
                <p className="mb-1 text-[11px] uppercase tracking-wide text-[var(--geegle-muted)]">Deleted · recoverable for 30 days</p>
                {deletedSaved.map((entry) => (
                  <div key={entry.id} className="flex items-center gap-2 py-0.5 text-xs">
                    <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                    <button type="button" className="underline underline-offset-2" onClick={() => void run(() => onRestore(entry.id))}>
                      Restore
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

/** Small dialog for adding section shortcuts to the single dock. */
export function DockEditor({
  current,
  onAdd,
  onRemove,
  onMove,
  onClose,
}: {
  current: { id: string; label: string }[];
  onAdd: (id: string, label: string) => void;
  onRemove: (id: string) => void;
  onMove: (from: number, to: number) => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[66] flex items-center justify-center bg-neutral-950/60 p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label="Edit dock">
      <div className="card w-full max-w-md p-4" onClick={(event) => event.stopPropagation()}>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-base">Dock shortcuts</h2>
          <button type="button" onClick={onClose} aria-label="Close dock editor"><X size={18} /></button>
        </div>
        <p className="mb-2 text-xs text-[var(--geegle-muted)]">Games and apps are added from their details menu.</p>
        <ul className="mb-3 space-y-1">
          {current.map((entry, index) => (
            <li key={entry.id} className="flex items-center gap-1 rounded border border-[var(--geegle-border)] px-2 py-1 text-sm">
              <span className="min-w-0 flex-1 truncate">{entry.label}</span>
              <button type="button" aria-label={`Move ${entry.label} up`} disabled={index === 0} onClick={() => onMove(index, index - 1)} className="rounded p-1 disabled:opacity-30">↑</button>
              <button type="button" aria-label={`Move ${entry.label} down`} disabled={index === current.length - 1} onClick={() => onMove(index, index + 1)} className="rounded p-1 disabled:opacity-30">↓</button>
              <button type="button" aria-label={`Remove ${entry.label}`} onClick={() => onRemove(entry.id)} className="rounded p-1"><Trash2 size={13} /></button>
            </li>
          ))}
          {current.length === 0 && <li className="text-xs text-[var(--geegle-muted)]">The dock is empty.</li>}
        </ul>
        <p className="mb-1 text-xs text-[var(--geegle-muted)]">Add a Geegle section</p>
        <div className="flex flex-wrap gap-1">
          {[
            ['section:games', 'Games'],
            ['section:apps', 'Apps'],
            ['section:proxies', 'Proxies'],
            ['section:friends', 'Friends'],
            ['section:chat', 'Chat'],
            ['section:queue', 'Queue'],
            ['section:collections', 'Collections'],
            ['section:settings', 'Settings'],
          ].map(([id, label]) => (
            <button key={id} type="button" className="chip" onClick={() => onAdd(id, label)}>
              <Plus size={11} /> {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
