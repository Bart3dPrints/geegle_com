/**
 * Central catalog types. Single source of truth shared by every card grid,
 * the fuzzy-search index, and the category filter.
 */

export type Category =
  | 'action'
  | 'adventure'
  | 'arcade'
  | 'racing'
  | 'sports'
  | 'puzzle'
  | 'strategy'
  | 'simulation'
  | 'platformer'
  | 'multiplayer'
  | 'pokemon'
  | 'retro'
  | 'horror'
  | 'casual'
  | 'rhythm'
  | 'shooting'
  | 'fighting'
  | 'idle'
  | 'rpg'
  | 'party'
  | 'sandbox'
  | 'trivia'
  | 'history'
  | 'geography'
  | 'movies'
  | 'music'
  | 'gaming'
  | 'anime'
  | 'food'
  | 'math'
  | 'word'
  | 'science'
  | 'estimation'
  | 'art'
  | 'literature'
  | 'medical';

/** Gameplay modes shown on cards and in the details menu. */
export type GameMode =
  | 'Unlimited'
  | 'Endless'
  | 'Practice'
  | 'Random'
  | 'Daily'
  | 'Archive'
  | 'Free Play'
  | 'Multiplayer';

export type EntryKind = 'game' | 'app' | 'proxy' | 'stream';

export interface GameEntry {
  /** Stable slug — never changes. Used as the favorites/saves key. */
  id: string;
  /** Corrected display title. */
  title: string;
  /** Launch path (site-relative) or absolute external URL. */
  path: string;
  categories: Category[];
  /** Supported play modes; shown on cards and in the details menu. */
  modes?: GameMode[];
  kind: EntryKind;
  /** Extra search terms: misspellings, series names, keywords. */
  aliases?: string[];
  /** Artwork URL (16:9 preferred). Overrides the automatic asset mapping. */
  thumb?: string;
  /** Provenance note for the audit trail. */
  source?: string;
  description?: string;
  /** YouTube video id when kind === 'stream'. */
  videoId?: string;
}

export interface CategoryDef {
  key: Category;
  label: string;
}

/** Category buttons shown under the search bar and in the grid toolbar. */
export const CATEGORIES: CategoryDef[] = [
  { key: 'action', label: 'Action' },
  { key: 'adventure', label: 'Adventure' },
  { key: 'arcade', label: 'Arcade' },
  { key: 'racing', label: 'Racing' },
  { key: 'sports', label: 'Sports' },
  { key: 'puzzle', label: 'Puzzle' },
  { key: 'strategy', label: 'Strategy' },
  { key: 'simulation', label: 'Simulation' },
  { key: 'platformer', label: 'Platformer' },
  { key: 'multiplayer', label: 'Multiplayer' },
  { key: 'pokemon', label: 'Pokemon' },
  { key: 'retro', label: 'Retro' },
  { key: 'horror', label: 'Horror' },
  { key: 'casual', label: 'Casual' },
  { key: 'rhythm', label: 'Rhythm' },
  { key: 'shooting', label: 'Shooting' },
  { key: 'fighting', label: 'Fighting' },
  { key: 'idle', label: 'Idle' },
  { key: 'rpg', label: 'RPG' },
  { key: 'party', label: 'Party' },
  { key: 'sandbox', label: 'Sandbox' },
  { key: 'trivia', label: 'Trivia' },
  { key: 'history', label: 'History' },
  { key: 'geography', label: 'Geography' },
  { key: 'movies', label: 'Movies & TV' },
  { key: 'music', label: 'Music' },
  { key: 'gaming', label: 'Gaming' },
  { key: 'anime', label: 'Anime & Manga' },
  { key: 'food', label: 'Food & Drink' },
  { key: 'math', label: 'Math' },
  { key: 'word', label: 'Word' },
  { key: 'science', label: 'Science' },
  { key: 'estimation', label: 'Estimation' },
  { key: 'art', label: 'Art' },
  { key: 'literature', label: 'Literature' },
  { key: 'medical', label: 'Medical' },
];
