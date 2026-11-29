// Interface layouts: device-specific arrangements of optional sections, saved
// and restorable for 30 days after deletion.
//
// Essential controls (account, settings, navigation, search) can never be
// hidden by a layout; a corrupted or hostile record is repaired by
// `normalizeLayout` rather than applied. Loading a layout only replaces layout
// fields; account preferences such as theme, fonts and what is favorited are
// never part of a layout document.

import { stripControlChars } from './text';

export const LAYOUT_ELEMENTS = [
  'starred',
  'recent',
  'categories',
  'letter-rail',
  'dock',
  'clock',
  'announcement',
  'footer',
] as const;
export type LayoutElement = (typeof LAYOUT_ELEMENTS)[number];

/** Controls a layout may never remove or reorder away from reach. */
export const ESSENTIAL_ELEMENTS = ['account', 'settings', 'navigation', 'search'] as const;

export const LAYOUT_LABELS: Record<LayoutElement, string> = {
  starred: 'Starred games',
  recent: 'Recently Played',
  categories: 'Category filters',
  'letter-rail': 'A–Z rail',
  dock: 'Quick-access dock',
  clock: 'Clock and date',
  announcement: 'Release announcement',
  footer: 'Footer',
};

export type LayoutTarget = 'desktop' | 'mobile';

export type CardSize = 'compact' | 'default' | 'large';
export type LibraryView = 'grid' | 'list';

export interface LayoutDoc {
  /** Visible optional sections, in display order. */
  sections: LayoutElement[];
  /** Sections the user hid; they remain restorable. */
  hidden: LayoutElement[];
  cardSize: CardSize;
  view: LibraryView;
  /** Relative panel widths for supported panels (0.5–2). */
  panelSizes: Record<string, number>;
  /** Quick-dock shortcut ids, in display order. */
  shortcutOrder: string[];
  locked: boolean;
}

export const DEFAULT_LAYOUT: LayoutDoc = {
  sections: ['starred', 'recent', 'categories', 'letter-rail', 'dock', 'clock', 'footer'],
  hidden: [],
  cardSize: 'default',
  view: 'grid',
  panelSizes: {},
  shortcutOrder: [],
  locked: false,
};

export interface SavedLayout {
  id: string;
  name: string;
  target: LayoutTarget;
  doc: LayoutDoc;
  createdAt: string;
  updatedAt: string;
  /** Set when the layout is deleted; recoverable until `purgeAt`. */
  deletedAt: string | null;
  purgeAt: string | null;
}

export const LAYOUT_RECOVERY_DAYS = 30;
const MAX_LAYOUTS = 30;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function elementList(value: unknown): LayoutElement[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value
    .filter((item): item is LayoutElement => LAYOUT_ELEMENTS.includes(item as LayoutElement))
    .filter((item) => (seen.has(item) ? false : (seen.add(item), true)));
}

/** Repairs any stored layout: unknown ids dropped, essentials never hidden. */
export function normalizeLayout(value: unknown): LayoutDoc {
  const row = record(value);
  const sections = elementList(row.sections);
  const hidden = elementList(row.hidden).filter((item) => !sections.includes(item));
  const size = row.cardSize === 'compact' || row.cardSize === 'large' ? row.cardSize : 'default';
  const view = row.view === 'list' ? 'list' : 'grid';
  const panels = record(row.panelSizes);
  const panelSizes: Record<string, number> = {};
  for (const key of ['starred', 'recent', 'categories', 'sidebar']) {
    const entry = panels[key];
    if (typeof entry === 'number' && Number.isFinite(entry)) {
      panelSizes[key] = Math.min(2, Math.max(0.5, entry));
    }
  }
  const shortcutOrder = Array.isArray(row.shortcutOrder)
    ? [...new Set(row.shortcutOrder.filter((item): item is string => typeof item === 'string'))].slice(0, 20)
    : [];
  return {
    sections,
    hidden,
    cardSize: size,
    view,
    panelSizes,
    shortcutOrder,
    locked: row.locked === true,
  };
}

export function isLayoutComplete(doc: LayoutDoc): boolean {
  // A layout must keep at least one library section visible.
  return doc.sections.length > 0 && !doc.sections.some((section) => (ESSENTIAL_ELEMENTS as readonly string[]).includes(section));
}

function safeName(name: string): string {
  return stripControlChars(name).trim().slice(0, 40);
}

function newId(seed: string): string {
  return `layout-${seed}`.replace(/[^\w-]/g, '').slice(0, 48);
}

export function createLayout(
  name: string,
  target: LayoutTarget,
  doc: LayoutDoc,
  existing: SavedLayout[],
  now = new Date(),
  idSeed = Math.random().toString(36).slice(2, 10),
): { ok: true; layout: SavedLayout } | { ok: false; error: string } {
  const clean = safeName(name);
  if (!clean) return { ok: false, error: 'Give the layout a name.' };
  if (existing.some((layout) => !layout.deletedAt && layout.target === target && layout.name.toLowerCase() === clean.toLowerCase())) {
    return { ok: false, error: 'A saved layout with that name already exists.' };
  }
  if (existing.filter((layout) => !layout.deletedAt).length >= MAX_LAYOUTS) {
    return { ok: false, error: `You can keep up to ${MAX_LAYOUTS} saved layouts.` };
  }
  if (!isLayoutComplete(doc)) return { ok: false, error: 'Keep at least one library section visible.' };
  const stamp = now.toISOString();
  return {
    ok: true,
    layout: {
      id: newId(idSeed),
      name: clean,
      target,
      doc: normalizeLayout(doc),
      createdAt: stamp,
      updatedAt: stamp,
      deletedAt: null,
      purgeAt: null,
    },
  };
}

export function renameLayout(layout: SavedLayout, name: string, existing: SavedLayout[]): { ok: true; layout: SavedLayout } | { ok: false; error: string } {
  const clean = safeName(name);
  if (!clean) return { ok: false, error: 'Give the layout a name.' };
  if (existing.some((entry) => entry.id !== layout.id && !entry.deletedAt && entry.target === layout.target && entry.name.toLowerCase() === clean.toLowerCase())) {
    return { ok: false, error: 'A saved layout with that name already exists.' };
  }
  return { ok: true, layout: { ...layout, name: clean, updatedAt: new Date().toISOString() } };
}

/** Duplicates a layout with a new id and a distinct name. */
export function duplicateLayout(layout: SavedLayout, existing: SavedLayout[], now = new Date()): SavedLayout {
  const base = `${layout.name} copy`.slice(0, 40);
  let name = base;
  let index = 2;
  while (existing.some((entry) => !entry.deletedAt && entry.target === layout.target && entry.name.toLowerCase() === name.toLowerCase())) {
    name = `${base} ${index}`.slice(0, 40);
    index += 1;
  }
  const stamp = now.toISOString();
  return {
    ...layout,
    id: newId(Math.random().toString(36).slice(2, 10)),
    name,
    createdAt: stamp,
    updatedAt: stamp,
    deletedAt: null,
    purgeAt: null,
    doc: normalizeLayout(layout.doc),
  };
}

/** Moves a layout to the recoverable Deleted state for 30 days. */
export function deleteLayout(layout: SavedLayout, now = new Date()): SavedLayout {
  const stamp = now.toISOString();
  const purge = new Date(now.getTime() + LAYOUT_RECOVERY_DAYS * 86_400_000).toISOString();
  return { ...layout, deletedAt: stamp, purgeAt: purge };
}

export function restoreLayout(layout: SavedLayout, now = new Date()): SavedLayout {
  return { ...layout, deletedAt: null, purgeAt: null, updatedAt: now.toISOString() };
}

/** Drops layouts whose 30-day recovery window has elapsed. */
export function purgeExpiredLayouts(layouts: SavedLayout[], now = new Date()): SavedLayout[] {
  return layouts.filter((layout) => {
    if (!layout.deletedAt || !layout.purgeAt) return true;
    return new Date(layout.purgeAt).getTime() > now.getTime();
  });
}

export function activeLayouts(layouts: SavedLayout[]): SavedLayout[] {
  return layouts.filter((layout) => !layout.deletedAt);
}

export function deletedLayouts(layouts: SavedLayout[], now = new Date()): SavedLayout[] {
  return purgeExpiredLayouts(layouts, now).filter((layout) => Boolean(layout.deletedAt));
}

// ---------------------------------------------------------------------------
// Undo / redo
// ---------------------------------------------------------------------------

export interface LayoutHistory {
  past: LayoutDoc[];
  present: LayoutDoc;
  future: LayoutDoc[];
}

export function layoutHistory(present: LayoutDoc): LayoutHistory {
  return { past: [], present, future: [] };
}

export function commitLayout(history: LayoutHistory, next: LayoutDoc): LayoutHistory {
  return {
    past: [...history.past, history.present].slice(-50),
    present: normalizeLayout(next),
    future: [],
  };
}

export function undoLayout(history: LayoutHistory): LayoutHistory {
  if (history.past.length === 0) return history;
  const previous = history.past[history.past.length - 1];
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future].slice(0, 50),
  };
}

export function redoLayout(history: LayoutHistory): LayoutHistory {
  if (history.future.length === 0) return history;
  const [next, ...rest] = history.future;
  return {
    past: [...history.past, history.present].slice(-50),
    present: next,
    future: rest,
  };
}

/** Toggles one optional section; hidden sections stay listed for restoring. */
export function toggleSection(doc: LayoutDoc, section: LayoutElement): LayoutDoc {
  const visible = doc.sections.includes(section);
  return normalizeLayout({
    ...doc,
    sections: visible ? doc.sections.filter((item) => item !== section) : [...doc.sections, section],
    hidden: visible ? [...doc.hidden, section] : doc.hidden.filter((item) => item !== section),
  });
}

/** Reorders a visible section by drag index. */
export function moveSection(doc: LayoutDoc, from: number, to: number): LayoutDoc {
  if (from === to || from < 0 || to < 0 || from >= doc.sections.length || to >= doc.sections.length) return doc;
  const sections = [...doc.sections];
  const [moved] = sections.splice(from, 1);
  sections.splice(to, 0, moved);
  return { ...doc, sections };
}
