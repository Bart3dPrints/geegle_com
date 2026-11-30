// Persistent compatibility record for every catalog entry.
//
// The manifest separates three questions that are easy to conflate:
//   1. Does the wrapper exist and can it be launched?
//   2. Did someone actually play this game and reach gameplay?
//   3. Can this game's progress be captured for cloud saves and reset?
//
// A wrapper returning HTTP 200 proves only the first. `gameplay` stays
// 'unverified' unless a recorded observation in this file (or an evidence file)
// says otherwise.

import { attemptsAutomaticSave, saveSupportFor, type SaveSupport } from './saveManifest';
import { ENGINE_BY_GAME, type SaveEngine } from '../data/saveCoverage';

export type GameRuntime =
  | 'html5'
  | 'unity-webgl'
  | 'ruffle-flash'
  | 'emscripten'
  | 'external-frame'
  | 'external-service'
  | 'missing-file'
  | 'unknown';

export type LaunchStatus = 'available' | 'external' | 'missing-file';
export type GameplayStatus = 'unverified' | 'playable' | 'broken' | 'blocked' | 'external-service';
export type LocalSaveStatus = 'detected' | 'not-detected' | 'unknown';
export type ResetStatus = 'supported' | 'unsupported';
export type CompatibilityClass = 'verified' | 'experimental' | 'unsupported' | 'external-service' | 'broken' | 'blocked';

/**
 * Independent facts about one game. These are deliberately not collapsed into a
 * single "works" value: a loaded wrapper says nothing about gameplay, a game
 * that plays says nothing about persistence, and a captured save says nothing
 * about whether another account can read it.
 */
export interface VerificationRecord {
  /** The wrapper reached the player and opened a document. */
  wrapperLoaded: 'observed' | 'unobserved';
  /** A person/script reached real gameplay, not just a loading screen. */
  gameplayVerified: boolean;
  /** The game itself wrote progress (not a test-written key). */
  nativePersistence: 'observed' | 'not-observed' | 'not-tested';
  /** The game's own progress was captured and restored in a browser. */
  localSaveVerified: boolean;
  /** A second authenticated session received the game's own save. */
  cloudSaveVerified: boolean;
  /** Reset was exercised for this game (not just the platform mechanism). */
  resetVerified: boolean;
  /** A recovery copy was restored for this game after a reset. */
  recoveryVerified: boolean;
}

export interface CompatibilityRecord {
  /** Canonical catalog identifier; permanent, never the file name. */
  id: string;
  title: string;
  kind: string;
  runtime: GameRuntime;
  launch: LaunchStatus;
  gameplay: GameplayStatus;
  localSave: LocalSaveStatus;
  cloudSave: SaveSupport;
  reset: ResetStatus;
  compatibility: CompatibilityClass;
  verification: VerificationRecord;
  knownErrors: string[];
  testEnvironment: string;
  evidence: string[];
}

export interface CompatibilityInput {
  id: string;
  title: string;
  path: string;
  kind: string;
}

interface Observation {
  gameplay: GameplayStatus;
  knownErrors?: string[];
  testEnvironment: string;
  evidence: string[];
  localSave?: LocalSaveStatus;
  wrapperLoaded?: 'observed' | 'unobserved';
  gameplayVerified?: boolean;
  nativePersistence?: 'observed' | 'not-observed' | 'not-tested';
  localSaveVerified?: boolean;
  cloudSaveVerified?: boolean;
  resetVerified?: boolean;
  recoveryVerified?: boolean;
}

/**
 * Recorded observations only. Every entry names the document it came from.
 * `cl2048` is playable but writes no progress at all; `clspacebarclicker`
 * crashes during initialisation, so it cannot be called playable.
 */
const OBSERVATIONS: Record<string, Observation> = {
  cl2048: {
    gameplay: 'playable',
    localSave: 'not-detected',
    wrapperLoaded: 'observed',
    gameplayVerified: true,
    nativePersistence: 'not-observed',
    knownErrors: ['This build keeps no progress of its own: every script loads from a CDN and no storage is written.'],
    testEnvironment: 'local browser, 2026-11-26',
    evidence: ['docs/CLOUD_SAVE_VERIFICATION.md — real play score=16 tiles=9, 0 storage keys written'],
  },
  clspacebarclicker: {
    gameplay: 'broken',
    localSave: 'not-detected',
    wrapperLoaded: 'observed',
    gameplayVerified: false,
    nativePersistence: 'not-observed',
    knownErrors: ['The page throws during init ("init is not defined") and loadGame() leaves reloading set, so saveGame() is skipped.'],
    testEnvironment: 'local browser, 2026-11-26',
    evidence: ['docs/CLOUD_SAVE_VERIFICATION.md — counter=13, 0 game keys, init crash recorded'],
  },
  clquantumclicker: {
    gameplay: 'playable',
    localSave: 'detected',
    wrapperLoaded: 'observed',
    gameplayVerified: true,
    nativePersistence: 'observed',
    localSaveVerified: true,
    cloudSaveVerified: true,
    resetVerified: true,
    recoveryVerified: true,
    knownErrors: ['Earlier probe (2026-11-26) clicked the wrong frame and saw no save; the real game writes qcSave on each click.'],
    testEnvironment: 'local browser + isolated Supabase, 2026-11-29',
    evidence: ['docs/evidence/run5/game-save-verification.json — c=25 played, stored, restored in a new session; another account saw c=0; reset then recovery restored c=25'],
  },
  clohflip: {
    gameplay: 'unverified',
    localSave: 'not-detected',
    wrapperLoaded: 'observed',
    nativePersistence: 'not-observed',
    knownErrors: ['No progress was written after canvas clicks; gameplay was not exercised to a save point.'],
    testEnvironment: 'local browser, 2026-11-26',
    evidence: ['docs/CLOUD_SAVE_VERIFICATION.md — 12 canvas clicks, no storage written'],
  },
  clthedude: {
    gameplay: 'unverified',
    localSave: 'not-detected',
    wrapperLoaded: 'observed',
    gameplayVerified: false,
    nativePersistence: 'not-tested',
    knownErrors: ['The platform save mechanism was exercised here with a test-written key; the game itself was not played to a save point.'],
    testEnvironment: 'local browser, isolated Supabase, 2026-11-29',
    evidence: ['docs/evidence/run5/cloud-save-verification.json'],
  },
  clblockblast: {
    gameplay: 'unverified',
    localSave: 'unknown',
    wrapperLoaded: 'observed',
    nativePersistence: 'not-observed',
    knownErrors: ['Loaded, but scripted input reached no save point; progress not verified.'],
    testEnvironment: 'local browser batch, 2026-11-29',
    evidence: ['docs/evidence/run5/gameplay-probe.json'],
  },
  cl3dash: {
    gameplay: 'unverified',
    localSave: 'unknown',
    wrapperLoaded: 'observed',
    nativePersistence: 'not-observed',
    knownErrors: ['Loaded, but scripted input reached no save point; progress not verified.'],
    testEnvironment: 'local browser batch, 2026-11-29',
    evidence: ['docs/evidence/run5/gameplay-probe.json'],
  },
  cl10bullets: {
    gameplay: 'blocked',
    localSave: 'unknown',
    wrapperLoaded: 'observed',
    nativePersistence: 'not-tested',
    knownErrors: ['Its SWF is fetched from games.mochiads.com and blocked there by CORS, so the game cannot start locally.'],
    testEnvironment: 'local browser batch, 2026-11-29',
    evidence: ['docs/evidence/run5/gameplay-probe.json'],
  },
  clbrainrot: {
    gameplay: 'unverified',
    localSave: 'detected',
    wrapperLoaded: 'observed',
    nativePersistence: 'observed',
    knownErrors: ['The Unity build wrote an /idbfs database and a first-session flag; meaningful progress was not reached.'],
    testEnvironment: 'local browser batch, 2026-11-29',
    evidence: ['docs/evidence/run5/gameplay-probe.json — key and IndexedDB restored in a second session'],
  },
  cl13bones: {
    gameplay: 'unverified',
    localSave: 'unknown',
    wrapperLoaded: 'observed',
    nativePersistence: 'not-observed',
    knownErrors: ['Loaded, but scripted input reached no save point; progress not verified.'],
    testEnvironment: 'local browser batch, 2026-11-29',
    evidence: ['docs/evidence/run5/gameplay-probe.json'],
  },
};

const RUNTIME_BY_ENGINE: Record<SaveEngine, GameRuntime> = {
  unity: 'unity-webgl',
  ruffle: 'ruffle-flash',
  emscripten: 'emscripten',
  indexeddb: 'html5',
  localstorage: 'html5',
};

const EXTERNAL_SERVICE_KINDS = new Set(['proxy', 'stream']);
const LOCAL_SAVE_ENGINES = new Set<SaveEngine>(['unity', 'ruffle', 'emscripten', 'indexeddb', 'localstorage']);

function compatibilityClass(
  launch: LaunchStatus,
  gameplay: GameplayStatus,
  cloudSave: SaveSupport,
): CompatibilityClass {
  if (gameplay === 'external-service') return 'external-service';
  if (launch === 'missing-file' || gameplay === 'broken') return 'broken';
  if (gameplay === 'blocked') return 'blocked';
  if (cloudSave === 'unsupported' || cloudSave === 'manual' || cloudSave === 'external-service') return 'unsupported';
  if (cloudSave === 'verified') return 'verified';
  return 'experimental';
}

function isAbsolute(path: string): boolean {
  return /^https?:\/\//i.test(path);
}

export function runtimeFor(entry: CompatibilityInput, engine?: SaveEngine, exists = true): GameRuntime {
  if (EXTERNAL_SERVICE_KINDS.has(entry.kind)) return 'external-service';
  if (isAbsolute(entry.path)) return 'external-frame';
  if (!exists) return 'missing-file';
  const detected = engine ?? ENGINE_BY_GAME[entry.id];
  return detected ? RUNTIME_BY_ENGINE[detected] : 'html5';
}

export function compatibilityFor(
  entry: CompatibilityInput,
  options: { engine?: SaveEngine; exists?: boolean } = {},
): CompatibilityRecord {
  const exists = options.exists ?? true;
  const external = EXTERNAL_SERVICE_KINDS.has(entry.kind) || isAbsolute(entry.path);
  const runtime = runtimeFor(entry, options.engine, exists);
  const cloudSave = saveSupportFor(entry as never);
  const launch: LaunchStatus = external ? 'external' : exists ? 'available' : 'missing-file';
  const observation = OBSERVATIONS[entry.id];
  const engine = options.engine ?? ENGINE_BY_GAME[entry.id];
  const localSave: LocalSaveStatus = observation?.localSave
    ?? (engine && LOCAL_SAVE_ENGINES.has(engine) ? 'detected' : 'unknown');
  const gameplay: GameplayStatus = external ? 'external-service' : observation?.gameplay ?? 'unverified';
  const verification: VerificationRecord = {
    wrapperLoaded: external || !exists ? 'unobserved' : observation?.wrapperLoaded ?? 'unobserved',
    gameplayVerified: observation?.gameplayVerified ?? false,
    nativePersistence: observation?.nativePersistence ?? 'not-tested',
    localSaveVerified: observation?.localSaveVerified ?? false,
    cloudSaveVerified: observation?.cloudSaveVerified ?? false,
    resetVerified: observation?.resetVerified ?? false,
    recoveryVerified: observation?.recoveryVerified ?? false,
  };
  const reset: ResetStatus = launch !== 'missing-file' && attemptsAutomaticSave(cloudSave) ? 'supported' : 'unsupported';
  return {
    id: entry.id,
    title: entry.title,
    kind: entry.kind,
    runtime,
    launch,
    gameplay,
    localSave,
    cloudSave,
    reset,
    compatibility: compatibilityClass(launch, gameplay, cloudSave),
    verification,
    knownErrors: observation?.knownErrors ?? [],
    testEnvironment: observation?.testEnvironment ?? (external ? 'not applicable — external origin' : 'not tested yet'),
    evidence: observation?.evidence ?? [],
  };
}

export interface CompatibilityManifest {
  schemaVersion: number;
  generatedFrom: string;
  games: CompatibilityRecord[];
  summary: {
    total: number;
    launch: Record<string, number>;
    gameplay: Record<string, number>;
    cloudSave: Record<string, number>;
    reset: Record<string, number>;
    compatibility: Record<string, number>;
    verification: {
      wrapperLoaded: Record<string, number>;
      gameplayVerified: number;
      nativePersistence: Record<string, number>;
      localSaveVerified: number;
      cloudSaveVerified: number;
      resetVerified: number;
      recoveryVerified: number;
    };
    runtime: Record<string, number>;
  };
}

export function summarize(games: CompatibilityRecord[]): CompatibilityManifest['summary'] {
  const count = (values: string[]) => values.reduce<Record<string, number>>((acc, value) => {
    acc[value] = (acc[value] ?? 0) + 1;
    return acc;
  }, {});
  const sorted = (record: Record<string, number>) =>
    Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)));
  return {
    total: games.length,
    launch: sorted(count(games.map((game) => game.launch))),
    gameplay: sorted(count(games.map((game) => game.gameplay))),
    cloudSave: sorted(count(games.map((game) => game.cloudSave))),
    reset: sorted(count(games.map((game) => game.reset))),
    compatibility: sorted(count(games.map((game) => game.compatibility))),
    verification: {
      wrapperLoaded: sorted(count(games.map((game) => game.verification.wrapperLoaded))),
      gameplayVerified: games.filter((game) => game.verification.gameplayVerified).length,
      nativePersistence: sorted(count(games.map((game) => game.verification.nativePersistence))),
      localSaveVerified: games.filter((game) => game.verification.localSaveVerified).length,
      cloudSaveVerified: games.filter((game) => game.verification.cloudSaveVerified).length,
      resetVerified: games.filter((game) => game.verification.resetVerified).length,
      recoveryVerified: games.filter((game) => game.verification.recoveryVerified).length,
    },
    runtime: sorted(count(games.map((game) => game.runtime))),
  };
}

export function buildCompatibilityManifest(
  entries: CompatibilityInput[],
  options: { missing?: Set<string> } = {},
): CompatibilityManifest {
  const games = [...entries]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((entry) => compatibilityFor(entry, { exists: !(options.missing?.has(entry.id)) }));
  return {
    schemaVersion: 2,
    generatedFrom: 'scripts/generate-compatibility-manifest.mjs',
    games,
    summary: summarize(games),
  };
}
