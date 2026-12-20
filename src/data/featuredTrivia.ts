// Featured Trivia: popular and recognizable trivia games shown under both
// Applications and Trivia Games.
//
// This module owns the stable id list and resolves it against the centralized
// Trivia Games catalog. Applications and Trivia use the same entry objects,
// artwork, launch paths and favorites keys. Never add a second record for a
// game listed here.
import type { GameEntry } from '../types';
import { TRIVIA_CORE_ENTRIES } from './external';
import { TRIVIA_GUST_ENTRIES } from './triviaGames';

export const FEATURED_TRIVIA_IDS = [
  'clkrillion',
  'clkrillion-backup',
  'eraly-unlimited',
  'clueffy',
  'stranded',
  'cosmillion',
  'hopdown',
  'anthropeum',
  'minellion',
  'minecraft-krillion',
  'noillirk',
  'perceptle',
  'farflung',
  'fairway',
  'wonderhop',
  'riddler',
  'fermi',
  'scale-of-things',
  'wordle',
  'connections',
  'contexto',
  'worldle',
  'worldguessr',
  'timeguessr',
  'globle',
  'flagle',
  'travle',
  'chronophoto',
  'foodguessr',
  'minecraftle-random',
  'framed',
  'bandle',
  'guessthe-game',
  'costcodle',
  'google-feud',
  'jinxed',
] as const;

const TRIVIA_BY_ID = new Map<string, GameEntry>(
  [...TRIVIA_CORE_ENTRIES, ...TRIVIA_GUST_ENTRIES].map((entry) => [entry.id, entry]),
);

export const FEATURED_TRIVIA_ENTRIES: GameEntry[] = FEATURED_TRIVIA_IDS
  .map((id) => {
    const entry = TRIVIA_BY_ID.get(id);
    if (!entry) throw new Error(`Featured Trivia id "${id}" is missing from the Trivia Games catalog.`);
    return entry;
  })
  .sort((a, b) => a.title.localeCompare(b.title, 'en', { sensitivity: 'base' }));

export const FEATURED_TRIVIA_ID_SET: ReadonlySet<string> = new Set(
  FEATURED_TRIVIA_ENTRIES.map((entry) => entry.id),
);
