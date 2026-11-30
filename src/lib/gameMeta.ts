// Ratings, personal nicknames and notes, queue order and rating sort.
//
// Everything here is pure. Community averages are computed only from rows that
// actually exist; a game with no ratings is `null`, never 0, so "unrated" and
// "rated one star" stay distinguishable in the UI and in sorting.

import type { GameEntry } from '../types';
import { stripControlChars } from './text';

export const MAX_NICKNAME = 40;
export const MAX_NOTE = 2000;
export const MAX_QUEUE = 100;

export interface GameRatingRow {
  gameId: string;
  userId: string;
  stars: number;
}

export interface RatingAggregate {
  /** Null when nobody has rated the game; otherwise 1–5 with two decimals. */
  average: number | null;
  count: number;
}

function cleanText(value: string): string {
  return stripControlChars(value).trim();
}

/** Nicknames are per account; an empty value clears the nickname. */
export function validateNickname(value: string): { ok: true; value: string | null } | { ok: false; error: string } {
  const clean = cleanText(value);
  if (!clean) return { ok: true, value: null };
  if (clean.length > MAX_NICKNAME) return { ok: false, error: `Keep nicknames under ${MAX_NICKNAME} characters.` };
  return { ok: true, value: clean };
}

export function validateNote(value: string): { ok: true; value: string | null } | { ok: false; error: string } {
  const clean = stripControlChars(value.replace(/\r\n/g, '\n'), 'newlines');
  const trimmed = clean.trim();
  if (!trimmed) return { ok: true, value: null };
  if (trimmed.length > MAX_NOTE) return { ok: false, error: `Keep notes under ${MAX_NOTE} characters.` };
  return { ok: true, value: trimmed };
}

export function isValidStars(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5;
}

/**
 * One rating per account per game: a later row from the same account replaces
 * the earlier one, and invalid rows are ignored rather than counted.
 */
export function aggregateRatings(rows: GameRatingRow[]): Map<string, RatingAggregate> {
  const byGame = new Map<string, Map<string, number>>();
  for (const row of rows) {
    if (!row.gameId || !row.userId || !isValidStars(row.stars)) continue;
    let voters = byGame.get(row.gameId);
    if (!voters) {
      voters = new Map();
      byGame.set(row.gameId, voters);
    }
    voters.set(row.userId, row.stars);
  }
  const out = new Map<string, RatingAggregate>();
  for (const [gameId, voters] of byGame) {
    const values = [...voters.values()];
    const total = values.reduce((sum, value) => sum + value, 0);
    out.set(gameId, {
      average: values.length ? Math.round((total / values.length) * 100) / 100 : null,
      count: values.length,
    });
  }
  return out;
}

export type RatingSort = 'default' | 'highest' | 'lowest' | 'unrated';

export function parseRatingSort(value: unknown): RatingSort {
  return value === 'highest' || value === 'lowest' || value === 'unrated' ? value : 'default';
}

/**
 * Sorts a filtered list by community rating. Unrated games are never treated as
 * zero: they are either excluded from the ranked ends ('highest'/'lowest') or
 * grouped explicitly ('unrated').
 */
export function sortByRating(
  entries: GameEntry[],
  aggregates: Map<string, RatingAggregate>,
  sort: RatingSort,
): GameEntry[] {
  if (sort === 'default') return entries;
  const rating = (entry: GameEntry) => aggregates.get(entry.id)?.average ?? null;
  const byTitle = (a: GameEntry, b: GameEntry) => a.title.localeCompare(b.title);
  const next = [...entries];
  if (sort === 'highest') {
    next.sort((a, b) => {
      const ra = rating(a);
      const rb = rating(b);
      if (ra === null && rb === null) return byTitle(a, b);
      if (ra === null) return 1;
      if (rb === null) return -1;
      return rb - ra || byTitle(a, b);
    });
  } else if (sort === 'lowest') {
    next.sort((a, b) => {
      const ra = rating(a);
      const rb = rating(b);
      if (ra === null && rb === null) return byTitle(a, b);
      if (ra === null) return 1;
      if (rb === null) return -1;
      return ra - rb || byTitle(a, b);
    });
  } else {
    next.sort((a, b) => {
      const ra = rating(a);
      const rb = rating(b);
      if (ra === null && rb !== null) return -1;
      if (ra !== null && rb === null) return 1;
      return byTitle(a, b);
    });
  }
  return next;
}

/** Display label that never implies a made-up score. */
export function ratingLabel(aggregate: RatingAggregate | undefined): string {
  if (!aggregate || aggregate.average === null || aggregate.count === 0) return 'Not rated yet';
  return `${aggregate.average.toFixed(1)} ★ · ${aggregate.count} ${aggregate.count === 1 ? 'rating' : 'ratings'}`;
}

export function normalizeQueue(ids: string[]): string[] {
  const seen = new Set<string>();
  return ids
    .filter((id): id is string => typeof id === 'string' && id.length > 0)
    .filter((id) => (seen.has(id) ? false : (seen.add(id), true)))
    .slice(0, MAX_QUEUE);
}

export function addToQueue(ids: string[], gameId: string): string[] {
  if (ids.includes(gameId)) return normalizeQueue(ids);
  return normalizeQueue([...ids, gameId]);
}

export function removeFromQueue(ids: string[], gameId: string): string[] {
  return ids.filter((id) => id !== gameId);
}

export function moveInQueue(ids: string[], from: number, to: number): string[] {
  if (from === to || from < 0 || to < 0 || from >= ids.length || to >= ids.length) return ids;
  const next = [...ids];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/** Continue-playing target from genuine recent launches, skipping stale ids. */
export function lastPlayedId(recent: string[], known: Set<string>): string | null {
  return recent.find((id) => known.has(id)) ?? null;
}
