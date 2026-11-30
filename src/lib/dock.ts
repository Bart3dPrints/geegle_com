// The single quick-access dock.
//
// One dock only: shortcuts to games, applications and Geegle sections are all
// entries in the same ordered list. A duplicate id is ignored rather than
// drawn twice, and the list is capped so it stays usable on a phone.

import { stripControlChars } from './text';

export type DockShortcutKind = 'game' | 'app' | 'section';

export interface DockShortcut {
  /** Stable catalog id, or `section:<name>`. */
  id: string;
  kind: DockShortcutKind;
  label: string;
}

/** Geegle sections that may be pinned to the dock. */
export const DOCK_SECTIONS = [
  { id: 'section:games', label: 'Games' },
  { id: 'section:apps', label: 'Apps' },
  { id: 'section:proxies', label: 'Proxies' },
  { id: 'section:friends', label: 'Friends' },
  { id: 'section:chat', label: 'Chat' },
  { id: 'section:queue', label: 'Queue' },
  { id: 'section:collections', label: 'Collections' },
  { id: 'section:settings', label: 'Settings' },
] as const;

export const MAX_DOCK_SHORTCUTS = 12;

export const DEFAULT_DOCK: DockShortcut[] = [
  { id: 'section:games', kind: 'section', label: 'Games' },
  { id: 'section:apps', kind: 'section', label: 'Apps' },
  { id: 'section:queue', kind: 'section', label: 'Queue' },
  { id: 'section:collections', kind: 'section', label: 'Collections' },
];

const ID = /^[\w:.-]{1,120}$/;

export function parseDockShortcut(value: unknown): DockShortcut | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  const id = typeof row.id === 'string' ? row.id.trim() : '';
  const label = typeof row.label === 'string' ? stripControlChars(row.label).trim().slice(0, 40) : '';
  const kind = row.kind === 'game' || row.kind === 'app' || row.kind === 'section' ? row.kind : null;
  if (!ID.test(id) || !label || !kind) return null;
  // Section shortcuts must name a section that actually exists.
  if (kind === 'section' && !DOCK_SECTIONS.some((section) => section.id === id)) return null;
  return { id, kind, label };
}

export function parseDock(value: unknown): DockShortcut[] {
  if (!Array.isArray(value)) return [...DEFAULT_DOCK];
  const seen = new Set<string>();
  return value
    .map(parseDockShortcut)
    .filter((entry): entry is DockShortcut => Boolean(entry))
    .filter((entry) => (seen.has(entry.id) ? false : (seen.add(entry.id), true)))
    .slice(0, MAX_DOCK_SHORTCUTS);
}

export function addDockShortcut(list: DockShortcut[], entry: DockShortcut): DockShortcut[] {
  if (list.some((item) => item.id === entry.id)) return list;
  if (list.length >= MAX_DOCK_SHORTCUTS) return list;
  return [...list, entry];
}

export function removeDockShortcut(list: DockShortcut[], id: string): DockShortcut[] {
  return list.filter((item) => item.id !== id);
}

export function moveDockShortcut(list: DockShortcut[], from: number, to: number): DockShortcut[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = [...list];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/** Shortcut for a catalog entry, using its real title. */
export function shortcutForEntry(entry: { id: string; title: string; kind: string }): DockShortcut {
  return {
    id: entry.id,
    kind: entry.kind === 'game' ? 'game' : 'app',
    label: entry.title.slice(0, 40),
  };
}
