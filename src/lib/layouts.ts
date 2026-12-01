// Saved library views: a named pair of view mode and card size, restorable for
// 30 days after deletion.
//
// The owner cancelled interface rearrangement, so a saved document no longer
// carries section order, panel widths, dock shortcuts or a lock. Documents
// written by the retired editor are still parsed (unknown fields ignored) and
// are never rewritten destructively; only view and card size are applied.

import { stripControlChars } from './text';

export type LayoutTarget = 'desktop' | 'mobile';

export type CardSize = 'compact' | 'default' | 'large';
export type LibraryView = 'grid' | 'list';

export interface LayoutDoc {
  cardSize: CardSize;
  view: LibraryView;
}

export const DEFAULT_LAYOUT: LayoutDoc = { cardSize: 'default', view: 'grid' };

export interface SavedLayout {
  id: string;
  name: string;
  target: LayoutTarget;
  doc: LayoutDoc;
  createdAt: string;
  updatedAt: string;
  /** Set when the view is deleted; recoverable until `purgeAt`. */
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

/** Repairs any stored view document: unknown values fall back to defaults. */
export function normalizeLayout(value: unknown): LayoutDoc {
  const row = record(value);
  const size = row.cardSize === 'compact' || row.cardSize === 'large' ? row.cardSize : 'default';
  const view = row.view === 'list' ? 'list' : 'grid';
  return { cardSize: size, view };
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
  if (!clean) return { ok: false, error: 'Give the view a name.' };
  if (existing.some((layout) => !layout.deletedAt && layout.target === target && layout.name.toLowerCase() === clean.toLowerCase())) {
    return { ok: false, error: 'A saved view with that name already exists.' };
  }
  if (existing.filter((layout) => !layout.deletedAt).length >= MAX_LAYOUTS) {
    return { ok: false, error: `You can keep up to ${MAX_LAYOUTS} saved views.` };
  }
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

/** Moves a view to the recoverable Deleted state for 30 days. */
export function deleteLayout(layout: SavedLayout, now = new Date()): SavedLayout {
  const stamp = now.toISOString();
  const purge = new Date(now.getTime() + LAYOUT_RECOVERY_DAYS * 86_400_000).toISOString();
  return { ...layout, deletedAt: stamp, purgeAt: purge };
}

export function restoreLayout(layout: SavedLayout, now = new Date()): SavedLayout {
  return { ...layout, deletedAt: null, purgeAt: null, updatedAt: now.toISOString() };
}

/** Drops views whose 30-day recovery window has elapsed. */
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