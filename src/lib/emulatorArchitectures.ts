// Shared emulator runtimes.
//
// Every emulator wrapper in the catalog boots the same EmulatorJS 4.2.3 runtime
// from cdn.emulatorjs.org and differs only in the libretro core it declares
// (`EJS_core`, or `window.gameconfig.core`). The runtime stores *all* save data
// in one IndexedDB database - `EJS_STORAGE("EmulatorJS-states", "states")` in
// that release carries the comment "This is not cache. This is save data" - so
// battery saves, save states and arcade NVRAM share one persistence path.
//
// Persistence is therefore implemented once, in saveAdapters: the generic
// adapter captures the `/data/saves` and `EmulatorJS-states` databases under the
// (game, account) prefix, and EmulatorJS-core / roms / bios are re-downloadable
// caches that are never captured and never deleted. A new core needs no new save
// code; it needs a row here so the player can describe which architecture it is.

/**
 * The databases that hold emulator progress. EmulatorJS mounts its writable
 * filesystem as an IDBFS database named `/data/saves` (battery saves and memory
 * cards land there) and stores save states in `EmulatorJS-states`. Both are
 * inside the (game, account) prefix, so both are captured and reset together.
 */
export const EMULATOR_PROGRESS_DATABASES = ['/data/saves', 'EmulatorJS-states'] as const;

/** Re-downloadable runtime caches. Never captured as a save, never reset. */
export const EMULATOR_CACHE_DATABASES = ['EmulatorJS-core', 'EmulatorJS-roms', 'EmulatorJS-bios'] as const;

/**
 * How a core's progress is written. This is a property of the core's libretro
 * save RAM, not of Geegle: a battery-backed cartridge writes an SRAM file, a
 * disc-based system writes a memory card, an arcade board writes NVRAM, and a
 * core with none of those still supports save states.
 */
export type EmulatorProgress = 'battery-save' | 'memory-card' | 'nvram' | 'save-states-only';

export interface CoreArchitecture {
  /** Hardware family, used to group cores in reports and documentation. */
  family: string;
  /** Player-facing name of the architecture. */
  label: string;
  progress: EmulatorProgress;
}

/**
 * Every core the catalog declares. `save-states-only` is not a failure: those
 * cores have no persistent cartridge memory, so EmulatorJS writes no battery
 * file and the only progress to capture is a save state.
 */
export const CORE_ARCHITECTURES: Record<string, CoreArchitecture> = {
  // Wrappers declare either the EmulatorJS alias (segaMD) or the libretro core
  // id (genesis_plus_gx), so both spellings are listed for the same hardware.
  nes: { family: 'Nintendo', label: 'NES', progress: 'battery-save' },
  snes: { family: 'Nintendo', label: 'SNES', progress: 'battery-save' },
  gb: { family: 'Nintendo', label: 'Game Boy', progress: 'battery-save' },
  gba: { family: 'Nintendo', label: 'Game Boy Advance', progress: 'battery-save' },
  mgba: { family: 'Nintendo', label: 'Game Boy Advance', progress: 'battery-save' },
  n64: { family: 'Nintendo', label: 'Nintendo 64', progress: 'battery-save' },
  parallel_n64: { family: 'Nintendo', label: 'Nintendo 64', progress: 'battery-save' },
  nds: { family: 'Nintendo', label: 'Nintendo DS', progress: 'battery-save' },
  desmume: { family: 'Nintendo', label: 'Nintendo DS', progress: 'battery-save' },
  desmume2015: { family: 'Nintendo', label: 'Nintendo DS', progress: 'battery-save' },
  segamd: { family: 'Sega', label: 'Mega Drive / Genesis', progress: 'battery-save' },
  genesis_plus_gx: { family: 'Sega', label: 'Mega Drive / Genesis', progress: 'battery-save' },
  segams: { family: 'Sega', label: 'Master System', progress: 'battery-save' },
  segagg: { family: 'Sega', label: 'Game Gear', progress: 'battery-save' },
  segacd: { family: 'Sega', label: 'Sega CD', progress: 'battery-save' },
  segasaturn: { family: 'Sega', label: 'Saturn', progress: 'battery-save' },
  psx: { family: 'Sony', label: 'PlayStation', progress: 'memory-card' },
  arcade: { family: 'Arcade', label: 'Arcade', progress: 'nvram' },
  fbneo: { family: 'Arcade', label: 'Arcade (FBNeo)', progress: 'nvram' },
  atari2600: { family: 'Atari', label: 'Atari 2600', progress: 'save-states-only' },
  jaguar: { family: 'Atari', label: 'Atari Jaguar', progress: 'save-states-only' },
  lynx: { family: 'Atari', label: 'Atari Lynx', progress: 'save-states-only' },
  coleco: { family: 'Coleco', label: 'ColecoVision', progress: 'save-states-only' },
  ngp: { family: 'SNK', label: 'Neo Geo Pocket', progress: 'battery-save' },
  mednafen_wswan: { family: 'Bandai', label: 'WonderSwan', progress: 'battery-save' },
};

/** Cores whose battery save was exercised end-to-end in a browser this run. */
export const VERIFIED_BATTERY_CORES = new Set<string>(['nes']);

export function architectureForCore(core: string | undefined): CoreArchitecture | null {
  if (!core) return null;
  // EmulatorJS core names are case-insensitive in practice (segaMD / segamd).
  return CORE_ARCHITECTURES[core.trim().toLowerCase()] ?? null;
}

/**
 * A core Geegle ships wrappers for but cannot describe is not a save failure:
 * the shared persistence path still applies. It is reported as unknown so the
 * gap is visible instead of being presented as a verified architecture.
 */
export function describeCore(core: string | undefined): string {
  const architecture = architectureForCore(core);
  if (!architecture) return core ? `EmulatorJS (${core})` : 'EmulatorJS';
  return architecture.label;
}
