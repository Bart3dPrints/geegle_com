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
    knownErrors: ['This build keeps no progress of its own: every script loads from a CDN and no storage is written.'],
    testEnvironment: 'local browser, 2026-11-26',
    evidence: ['docs/CLOUD_SAVE_VERIFICATION.md — real play score=16 tiles=9, 0 storage keys written'],
  },
  clspacebarclicker: {
    gameplay: 'broken',
    localSave: 'not-detected',
    knownErrors: ['The page throws during init ("init is not defined") and loadGame() leaves reloading set, so saveGame() is skipped.'],
    testEnvironment: 'local browser, 2026-11-26',
    evidence: ['docs/CLOUD_SAVE_VERIFICATION.md — counter=13, 0 game keys, init crash recorded'],
  },
  clquantumclicker: {
    gameplay: 'unverified',
    localSave: 'not-detected',
    knownErrors: ['No progress was written after 18 clicks; gameplay itself was not exercised to a save point.'],
    testEnvironment: 'local browser, 2026-11-26',
    evidence: ['docs/CLOUD_SAVE_VERIFICATION.md — 18 clicks, no storage written'],
  },
  clohflip: {
    gameplay: 'unverified',
    localSave: 'not-detected',
    knownErrors: ['No progress was written after canvas clicks; gameplay was not exercised to a save point.'],
    testEnvironment: 'local browser, 2026-11-26',
    evidence: ['docs/CLOUD_SAVE_VERIFICATION.md — 12 canvas clicks, no storage written'],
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
  return {
    id: entry.id,
    title: entry.title,
    kind: entry.kind,
    runtime,
    launch,
    gameplay: external ? 'external-service' : observation?.gameplay ?? 'unverified',
    localSave,
    cloudSave,
    reset: launch !== 'missing-file' && attemptsAutomaticSave(cloudSave) ? 'supported' : 'unsupported',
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
    schemaVersion: 1,
    generatedFrom: 'scripts/generate-compatibility-manifest.mjs',
    games,
    summary: summarize(games),
  };
}
