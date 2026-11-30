// Advanced catalog filters (Run 4.4).
//
// Facets combine with AND; values inside one facet combine with OR. A positive
// capability filter (singleplayer, multiplayer, co-op …) matches only entries
// whose metadata says yes. Unknown metadata is never treated as "unsupported":
// it is simply not matched unless the visitor opts into unverified entries.

import type { GameEntry } from '../types';
import type { InputMethod, Platform } from '../data/metadataTypes';
import { PLATFORM_FAMILIES } from '../data/metadataTypes';
import type { GameCapabilities } from './gameMetadata';

export type GameMode = 'singleplayer' | 'multiplayer';
export type MultiplayerScope = 'local' | 'online';
export type GameplayFeature = 'coop' | 'competitive';

export interface AdvancedFilters {
  /** "Supports N players"; null means any. */
  players: number | null;
  modes: GameMode[];
  scopes: MultiplayerScope[];
  inputs: InputMethod[];
  platforms: Platform[];
  features: GameplayFeature[];
  /** Include entries whose relevant metadata is unknown. */
  includeUnknown: boolean;
}

export const EMPTY_FILTERS: AdvancedFilters = {
  players: null,
  modes: [],
  scopes: [],
  inputs: [],
  platforms: [],
  features: [],
  includeUnknown: false,
};

export const PLAYER_COUNT_OPTIONS = [1, 2, 3, 4] as const;

export function activeFilterCount(filters: AdvancedFilters): number {
  return (
    (filters.players ? 1 : 0) +
    filters.modes.length +
    filters.scopes.length +
    filters.inputs.length +
    filters.platforms.length +
    filters.features.length +
    (filters.includeUnknown ? 1 : 0)
  );
}

export function filtersActive(filters: AdvancedFilters): boolean {
  return activeFilterCount(filters) > 0;
}

function matchesTri(value: boolean | null, includeUnknown: boolean): boolean {
  return value === true || (includeUnknown && value === null);
}

function matchesPlayers(caps: GameCapabilities, players: number | null, includeUnknown: boolean): boolean {
  if (!players) return true;
  if (!caps.players) return includeUnknown;
  return caps.players.min <= players && caps.players.max >= players;
}

function matchesInputs(caps: GameCapabilities, inputs: InputMethod[], includeUnknown: boolean): boolean {
  if (inputs.length === 0) return true;
  if (!caps.inputs || caps.inputs.length === 0) return includeUnknown;
  // A game may support several input methods; asking for any of them is useful.
  return inputs.some((input) => caps.inputs?.includes(input));
}

function matchesPlatform(caps: GameCapabilities, platforms: Platform[], includeUnknown: boolean): boolean {
  if (platforms.length === 0) return true;
  if (caps.platform === 'unknown') return includeUnknown;
  return platforms.includes(caps.platform);
}

function matchesFeatures(
  caps: GameCapabilities,
  features: GameplayFeature[],
  includeUnknown: boolean
): boolean {
  if (features.length === 0) return true;
  return features.some((feature) =>
    feature === 'coop' ? matchesTri(caps.coop, includeUnknown) : matchesTri(caps.competitive, includeUnknown)
  );
}

/** Does one entry satisfy every active facet? */
export function matchesFilters(
  caps: GameCapabilities,
  filters: AdvancedFilters
): boolean {
  const { includeUnknown } = filters;

  if (!matchesPlayers(caps, filters.players, includeUnknown)) return false;
  if (!matchesPlatform(caps, filters.platforms, includeUnknown)) return false;
  if (!matchesInputs(caps, filters.inputs, includeUnknown)) return false;
  if (!matchesFeatures(caps, filters.features, includeUnknown)) return false;

  if (filters.modes.length > 0) {
    const modeMatch = filters.modes.some((mode) =>
      mode === 'singleplayer'
        ? matchesTri(caps.singleplayer, includeUnknown)
        : matchesTri(caps.multiplayer, includeUnknown)
    );
    if (!modeMatch) return false;
  }

  if (filters.scopes.length > 0) {
    const scopeMatch = filters.scopes.some((scope) =>
      scope === 'local'
        ? matchesTri(caps.localMultiplayer, includeUnknown)
        : matchesTri(caps.onlineMultiplayer, includeUnknown)
    );
    if (!scopeMatch) return false;
  }

  return true;
}

/** Apply the advanced facets to an already searched/categorised list. */
export function applyAdvancedFilters(
  entries: GameEntry[],
  filters: AdvancedFilters,
  capabilities: (id: string) => GameCapabilities
): GameEntry[] {
  if (!filtersActive(filters)) return entries;
  return entries.filter((entry) => matchesFilters(capabilities(entry.id), filters));
}

/** Counts per facet value, computed from the entries currently in view. */
export interface FacetCounts {
  players: Record<number, number>;
  modes: Record<GameMode, number>;
  scopes: Record<MultiplayerScope, number>;
  inputs: Record<InputMethod, number>;
  platforms: Partial<Record<Platform, number>>;
  features: Record<GameplayFeature, number>;
}

export function countFacets(
  entries: GameEntry[],
  capabilities: (id: string) => GameCapabilities
): FacetCounts {
  const counts: FacetCounts = {
    players: {},
    modes: { singleplayer: 0, multiplayer: 0 },
    scopes: { local: 0, online: 0 },
    inputs: { keyboard: 0, mouse: 0, touch: 0, controller: 0 },
    platforms: {},
    features: { coop: 0, competitive: 0 },
  };
  for (const entry of entries) {
    const caps = capabilities(entry.id);
    if (caps.players) {
      for (const n of PLAYER_COUNT_OPTIONS) {
        if (caps.players.min <= n && caps.players.max >= n) {
          counts.players[n] = (counts.players[n] ?? 0) + 1;
        }
      }
    }
    if (caps.singleplayer === true) counts.modes.singleplayer += 1;
    if (caps.multiplayer === true) counts.modes.multiplayer += 1;
    if (caps.localMultiplayer === true) counts.scopes.local += 1;
    if (caps.onlineMultiplayer === true) counts.scopes.online += 1;
    if (caps.coop === true) counts.features.coop += 1;
    if (caps.competitive === true) counts.features.competitive += 1;
    for (const input of caps.inputs ?? []) counts.inputs[input] += 1;
    if (caps.platform !== 'unknown') {
      counts.platforms[caps.platform] = (counts.platforms[caps.platform] ?? 0) + 1;
    }
  }
  return counts;
}

/** Platforms in a family that actually occur in the current view. */
export function familyPlatforms(
  family: (typeof PLATFORM_FAMILIES)[number],
  counts: FacetCounts
): Platform[] {
  return family.platforms.filter((platform) => (counts.platforms[platform] ?? 0) > 0);
}
