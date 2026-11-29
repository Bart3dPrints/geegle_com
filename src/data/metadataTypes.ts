/**
 * Run 4.4 game metadata types.
 *
 * Capability fields are tri-state on purpose:
 *   true  = verified supported
 *   false = verified not supported
 *   null  = unknown
 * Unknown is never treated as "unsupported": a positive filter only matches
 * entries whose metadata says yes, and the interface offers an explicit opt-in
 * to include unverified entries.
 */

export type Platform =
  | 'html5'
  | 'flash'
  | 'unity'
  | 'gba'
  | 'gbc'
  | 'gb'
  | 'nds'
  | 'nes'
  | 'snes'
  | 'n64'
  | 'genesis'
  | 'gamegear'
  | 'mastersystem'
  | 'saturn'
  | 'psx'
  | 'arcade'
  | 'atari2600'
  | 'jaguar'
  | 'ngp'
  | 'wonderswan'
  | 'lynx'
  | 'coleco'
  | 'external'
  | 'unknown';

export type InputMethod = 'keyboard' | 'mouse' | 'touch' | 'controller';

export type MetadataStatus = 'verified' | 'partial' | 'derived' | 'unknown';

export type SourceKind =
  | 'official'
  | 'publisher'
  | 'platform-docs'
  | 'local-artifact'
  | 'reference';

export interface MetadataSource {
  kind: SourceKind;
  url?: string;
  title?: string;
  note?: string;
}

export interface GameMetadata {
  /** Alternative names verified for this game (global, not per account). */
  aliases?: string[];
  playersMin?: number;
  playersMax?: number;
  singleplayer?: boolean | null;
  multiplayer?: boolean | null;
  localMultiplayer?: boolean | null;
  onlineMultiplayer?: boolean | null;
  coop?: boolean | null;
  competitive?: boolean | null;
  inputs?: InputMethod[];
  platform?: Platform;
  features?: string[];
  status?: MetadataStatus;
  sources?: MetadataSource[];
  notes?: string;
}

export const PLATFORM_LABELS: Record<Platform, string> = {
  html5: 'HTML5',
  flash: 'Flash',
  unity: 'Unity WebGL',
  gba: 'Game Boy Advance',
  gbc: 'Game Boy Color',
  gb: 'Game Boy',
  nds: 'Nintendo DS',
  nes: 'NES',
  snes: 'SNES',
  n64: 'Nintendo 64',
  genesis: 'Sega Genesis',
  gamegear: 'Game Gear',
  mastersystem: 'Master System',
  saturn: 'Saturn',
  psx: 'PlayStation',
  arcade: 'Arcade',
  atari2600: 'Atari 2600',
  jaguar: 'Atari Jaguar',
  ngp: 'Neo Geo Pocket',
  wonderswan: 'WonderSwan',
  lynx: 'Atari Lynx',
  coleco: 'ColecoVision',
  external: 'External site',
  unknown: 'Unknown',
};

/** Platform families shown as one row of the advanced filter. */
export const PLATFORM_FAMILIES: { key: string; label: string; platforms: Platform[] }[] = [
  { key: 'web', label: 'Web', platforms: ['html5', 'unity', 'external'] },
  { key: 'flash', label: 'Flash', platforms: ['flash'] },
  {
    key: 'nintendo',
    label: 'Nintendo',
    platforms: ['nes', 'snes', 'n64', 'gb', 'gbc', 'gba', 'nds'],
  },
  {
    key: 'sega',
    label: 'Sega',
    platforms: ['genesis', 'gamegear', 'mastersystem', 'saturn'],
  },
  {
    key: 'other',
    label: 'Other consoles',
    platforms: ['psx', 'arcade', 'atari2600', 'jaguar', 'ngp', 'wonderswan', 'lynx', 'coleco'],
  },
];

export const INPUT_LABELS: Record<InputMethod, string> = {
  keyboard: 'Keyboard',
  mouse: 'Mouse',
  touch: 'Touchscreen',
  controller: 'Controller',
};

export const PLATFORM_VALUES: Platform[] = Object.keys(PLATFORM_LABELS) as Platform[];
export const INPUT_VALUES: InputMethod[] = ['keyboard', 'mouse', 'touch', 'controller'];
