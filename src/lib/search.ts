// Fuzzy catalog search.
//
// Self-contained bounded-Levenshtein implementation — zero new dependencies.
// The index is built once per catalog + nickname set, never per keystroke.
//
// Ranking (best first):
//   0  exact canonical title
//   1  exact personal nickname (this account only)
//   2  exact verified alternative name
//   3  canonical title prefix
//   4  nickname or alternative-name prefix
//   5  category name
//   6+ fuzzy token match over title, alternatives and nicknames
//
// Normalisation removes punctuation, diacritics and repeated whitespace, so
// "1V1.LOL", "1v1 lol" and "1v1lol" behave predictably. A fuzzy match requires
// every query token to match, which keeps unrelated games out of the results.

import type { GameEntry } from '../types';
import { metadataAliases } from './gameMetadata';

const MAX_RESULTS = 12;
const FUZZY_THRESHOLD = 3;

/**
 * Compact queries where the official title is abbreviated and a plain exact
 * match would otherwise rank a shorthand card above the real game.
 * Only applied when the user typed a single compact token.
 */
const PRIORITY_ALIASES: Record<string, string> = {
  btd5: 'clbloonstd5',
};

function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function editDistance(a: string, b: string, max: number): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const d = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      cur.push(d);
      rowMin = Math.min(rowMin, d);
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

export interface IndexedEntry {
  entry: GameEntry;
  title: string;
  /** Canonical title without punctuation, e.g. "5 nights at freddys". */
  titleCompact: string;
  /** Verified global alternative names, normalised. */
  aliasPhrases: string[];
  /** This account's private nicknames for the entry, normalised. */
  nicknamePhrases: string[];
  categoryLabels: string[];
}

export type SearchMatchType =
  | 'exact'
  | 'nickname'
  | 'alias'
  | 'prefix'
  | 'category'
  | 'fuzzy';

export interface SearchResult {
  entry: GameEntry;
  matchType: SearchMatchType;
}

/**
 * Build the search index once per catalog and nickname set.
 * `nicknames` is the signed-in account's own map (see src/lib/nicknames.ts);
 * it is never merged with global data.
 */
export function buildSearchIndex(
  entries: GameEntry[],
  nicknames: Record<string, string> = {}
): IndexedEntry[] {
  return entries.map((entry) => {
    const aliases = [...(entry.aliases ?? []), ...metadataAliases(entry.id)]
      .map(normalize)
      .filter(Boolean);
    const personal = nicknames[entry.id] ? [normalize(nicknames[entry.id])] : [];
    return {
      entry,
      title: normalize(entry.title),
      titleCompact: normalize(entry.title).replace(/\s+/g, ''),
      aliasPhrases: [...new Set(aliases)],
      nicknamePhrases: personal.filter(Boolean),
      categoryLabels: entry.categories.map((c) => c.toLowerCase()),
    };
  });
}

interface Scored {
  idx: IndexedEntry;
  score: number;
  matchType: SearchMatchType;
}

/**
 * How many edits a token may absorb. Short tokens get a tight budget so that
 * four-letter words are not fuzzy-matched to unrelated four-letter words.
 */
function fuzzyBudget(token: string): number {
  if (token.length <= 5) return 1;
  if (token.length <= 8) return 2;
  return FUZZY_THRESHOLD;
}

/**
 * Best distance of every query token against the tokens of the given phrases.
 * Each query token must match something; otherwise the entry is unrelated.
 */
function tokenFuzzyScore(
  queryTokens: string[],
  queryCompact: string,
  phrases: string[]
): number {
  let total = 0;
  for (const qt of queryTokens) {
    // One- and two-character fragments may only match a whole token. This keeps
    // them from fuzzy-matching unrelated titles while still allowing a typo in
    // another token ("blons td 5") to resolve.
    if (qt.length < 3) {
      let exact = false;
      for (const phrase of phrases) {
        if (phrase.split(' ').includes(qt)) { exact = true; break; }
      }
      if (!exact) return Infinity;
      continue;
    }
    // Each token is judged against its own edit budget. Using the global
    // threshold here made every entry match every query: a rejected distance
    // came back as budget + 1, which was still below the global threshold.
    const budget = fuzzyBudget(qt);
    let best = budget + 1;
    for (const phrase of phrases) {
      if (!phrase) continue;
      // Punctuation-free comparison: "freddys" matches "freddy's".
      if (phrase.replace(/\s+/g, '') === queryCompact) return 0;
      for (const ft of phrase.split(' ')) {
        if (ft === qt) {
          best = 0;
          continue;
        }
        if (ft.startsWith(qt)) {
          best = Math.min(best, 1);
          continue;
        }
        // Four characters minimum: at three, one edit reaches a large share of
        // unrelated short words ("zzz" could match "izz" inside a long title).
        if (qt.length >= 4 && ft.length >= 4) {
          const d = editDistance(qt, ft, budget);
          if (d < best) best = d;
        }
      }
    }
    if (best > budget) return Infinity;
    total += best;
  }
  return total;
}

export function searchIndex(
  index: IndexedEntry[],
  rawQuery: string,
  maxResults = MAX_RESULTS
): SearchResult[] {
  const query = normalize(rawQuery);
  if (!query) return [];
  const queryTokens = query.split(' ');
  const queryCompact = query.replace(/\s+/g, '');
  const priorityId = query.includes(' ') ? undefined : PRIORITY_ALIASES[queryCompact];
  const scored: Scored[] = [];

  for (const idx of index) {
    let score = Infinity;
    let matchType: SearchMatchType = 'fuzzy';

    if (priorityId && idx.entry.id === priorityId) {
      score = -1;
      matchType = 'alias';
    } else if (idx.title === query) {
      score = 0;
      matchType = 'exact';
    } else if (idx.titleCompact === queryCompact) {
      // "five nights at freddys" matches "Five Nights at Freddy's".
      score = 1;
      matchType = 'exact';
    } else if (idx.nicknamePhrases.some((n) => n === query || n.replace(/\s+/g, '') === queryCompact)) {
      score = 2;
      matchType = 'nickname';
    } else if (
      idx.aliasPhrases.some((a) => a === query || a.replace(/\s+/g, '') === queryCompact)
    ) {
      score = 3;
      matchType = 'alias';
    } else if (idx.title.startsWith(query)) {
      score = 4;
      matchType = 'prefix';
    } else if (
      idx.nicknamePhrases.some((n) => n.startsWith(query)) ||
      idx.aliasPhrases.some((a) => a.startsWith(query))
    ) {
      score = 5;
      matchType = 'prefix';
    } else if (idx.categoryLabels.includes(query)) {
      score = 6;
      matchType = 'category';
    } else {
      const fields = [idx.title, ...idx.aliasPhrases, ...idx.nicknamePhrases];
      const tokenScore = tokenFuzzyScore(queryTokens, queryCompact, fields);
      if (tokenScore !== Infinity) {
        score = 7 + tokenScore;
        matchType = 'fuzzy';
      }
    }

    if (score < Infinity) scored.push({ idx, score, matchType });
  }

  scored.sort(
    (a, b) => a.score - b.score || a.idx.title.localeCompare(b.idx.title)
  );
  return scored.slice(0, maxResults).map((s) => ({ entry: s.idx.entry, matchType: s.matchType }));
}
