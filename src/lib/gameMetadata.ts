// Runtime accessor for Run 4.4 game metadata.
//
// The generated data module is compact (space-separated platform id lists), so
// this module builds one id → platform map on first use and answers every query
// from it. Nothing here scans the catalog; callers pass ids.

import {
  ARTIFACT_PLAYERS,
  EMULATORJS_IDS,
  PLATFORM_LISTS,
  RESEARCH,
} from '../data/gameMetadata';
import type { GameMetadata, InputMethod, Platform } from '../data/metadataTypes';

let platformById: Map<string, Platform> | null = null;

function platformMap(): Map<string, Platform> {
  if (platformById) return platformById;
  const map = new Map<string, Platform>();
  for (const [platform, list] of Object.entries(PLATFORM_LISTS)) {
    for (const id of (list ?? '').split(' ')) {
      if (id) map.set(id, platform as Platform);
    }
  }
  platformById = map;
  return map;
}

let emulatorJsSet: Set<string> | null = null;

function emulatorJsIds(): Set<string> {
  if (!emulatorJsSet) emulatorJsSet = new Set(EMULATORJS_IDS.split(' ').filter(Boolean));
  return emulatorJsSet;
}

/** Verified platform from the shipped artifact, or 'unknown'. */
export function platformOf(id: string): Platform {
  return platformMap().get(id) ?? 'unknown';
}

/** Researched record, when one exists. */
export function metadataOf(id: string): GameMetadata | undefined {
  return RESEARCH[id];
}

/** Verified global alternative names for a game (never personal nicknames). */
export function metadataAliases(id: string): string[] {
  return RESEARCH[id]?.aliases ?? [];
}

/**
 * Input methods attributable to this entry.
 *
 * - researched record inputs win
 * - Flash content: Ruffle documents keyboard and mouse input
 * - EmulatorJS builds: the emulator documents keyboard, Gamepad API and the
 *   on-screen virtual gamepad
 * Everything else is unknown rather than assumed.
 */
export function inputsOf(id: string): InputMethod[] | null {
  const record = RESEARCH[id];
  if (record?.inputs && record.inputs.length > 0) return record.inputs;
  if (platformOf(id) === 'flash') return ['keyboard', 'mouse'];
  if (emulatorJsIds().has(id)) return ['keyboard', 'controller', 'touch'];
  return null;
}

/** Supported player range: researched value first, then the artifact's own config. */
export function playersOf(id: string): { min: number; max: number } | null {
  const record = RESEARCH[id];
  if (record && (record.playersMin !== undefined || record.playersMax !== undefined)) {
    const min = record.playersMin ?? 1;
    const max = record.playersMax ?? min;
    if (max >= min) return { min, max };
  }
  const artifact = ARTIFACT_PLAYERS[id];
  if (artifact) {
    const [min, max] = artifact;
    if (Number.isInteger(min) && Number.isInteger(max) && max >= min) return { min, max };
  }
  return null;
}

export interface GameCapabilities {
  platform: Platform;
  inputs: InputMethod[] | null;
  players: { min: number; max: number } | null;
  singleplayer: boolean | null;
  multiplayer: boolean | null;
  localMultiplayer: boolean | null;
  onlineMultiplayer: boolean | null;
  coop: boolean | null;
  competitive: boolean | null;
}

const UNKNOWN: GameCapabilities = {
  platform: 'unknown',
  inputs: null,
  players: null,
  singleplayer: null,
  multiplayer: null,
  localMultiplayer: null,
  onlineMultiplayer: null,
  coop: null,
  competitive: null,
};

function tri(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

/** Normalised capability view used by the advanced filter and the player UI. */
export function capabilitiesOf(id: string): GameCapabilities {
  const record = RESEARCH[id];
  return {
    ...UNKNOWN,
    platform: platformOf(id),
    inputs: inputsOf(id),
    players: playersOf(id),
    singleplayer: tri(record?.singleplayer),
    multiplayer: tri(record?.multiplayer),
    localMultiplayer: tri(record?.localMultiplayer),
    onlineMultiplayer: tri(record?.onlineMultiplayer),
    coop: tri(record?.coop),
    competitive: tri(record?.competitive),
  };
}

/** Short, honest summary for a game card or detail view. */
export function capabilitySummary(id: string): string[] {
  const caps = capabilitiesOf(id);
  const parts: string[] = [];
  if (caps.players) {
    parts.push(
      caps.players.min === caps.players.max
        ? `${caps.players.min} player${caps.players.min === 1 ? '' : 's'}`
        : `${caps.players.min}–${caps.players.max} players`
    );
  }
  if (caps.singleplayer === true) parts.push('Singleplayer');
  if (caps.multiplayer === true) {
    if (caps.localMultiplayer === true) parts.push('Local multiplayer');
    if (caps.onlineMultiplayer === true) parts.push('Online multiplayer');
  }
  if (caps.coop === true) parts.push('Co-op');
  if (caps.inputs?.length) {
    parts.push(caps.inputs.map((input) => input[0].toUpperCase() + input.slice(1)).join(' / '));
  }
  return parts;
}
