// Compatibility parsing for the retired quick-access dock.
//
// Run 7F consolidated navigation into one primary dock in the header and
// removed the second, customizable dock. This module only reads the stored
// shortcut list so an older account's data survives a save unchanged; nothing
// in the interface renders or edits it any more.

import { stripControlChars } from './text';

export type DockShortcutKind = 'game' | 'app' | 'section';

export interface DockShortcut {
  /** Stable catalog id, or `section:<name>`. */
  id: string;
  kind: DockShortcutKind;
  label: string;
}

/** Geegle sections that a stored shortcut may still name. */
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
