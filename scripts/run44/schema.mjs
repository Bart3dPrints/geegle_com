#!/usr/bin/env node
// Run 4.4 shared metadata schema and validation.
//
// Every researched batch file under scripts/run44/research/ uses this shape.
// The build script (build-metadata.mjs) validates against it, so a batch cannot
// silently introduce an unknown field, an unsupported enum value, or a claim
// with no source.
//
// Values are deliberately tri-state for gameplay capabilities:
//   true  = verified supported
//   false = verified NOT supported
//   null  = unknown (never treat unknown as confirmed unsupported)

export const PLATFORMS = [
  'html5',
  'flash',
  'unity',
  'gba',
  'gbc',
  'gb',
  'nds',
  'nes',
  'snes',
  'n64',
  'genesis',
  'gamegear',
  'mastersystem',
  'saturn',
  'psx',
  'arcade',
  'atari2600',
  'jaguar',
  'ngp',
  'wonderswan',
  'lynx',
  'coleco',
  'external',
  'unknown',
];

export const INPUTS = ['keyboard', 'mouse', 'touch', 'controller'];

export const RECORD_STATUS = ['verified', 'partial', 'derived', 'unknown'];

export const SOURCE_KINDS = [
  'official',
  'publisher',
  'platform-docs',
  'local-artifact',
  'reference',
];

/**
 * @typedef {{
 *   id: string,
 *   aliases?: string[],
 *   playersMin?: number|null,
 *   playersMax?: number|null,
 *   singleplayer?: boolean|null,
 *   multiplayer?: boolean|null,
 *   localMultiplayer?: boolean|null,
 *   onlineMultiplayer?: boolean|null,
 *   coop?: boolean|null,
 *   competitive?: boolean|null,
 *   inputs?: string[]|null,
 *   platform?: string,
 *   features?: string[],
 *   status?: string,
 *   sources?: {kind: string, url?: string, note?: string}[],
 *   notes?: string,
 * }} GameRecord
 */

const BOOLEAN_FIELDS = [
  'singleplayer',
  'multiplayer',
  'localMultiplayer',
  'onlineMultiplayer',
  'coop',
  'competitive',
];

const ALLOWED_FIELDS = new Set([
  'id',
  'aliases',
  'playersMin',
  'playersMax',
  ...BOOLEAN_FIELDS,
  'inputs',
  'platform',
  'features',
  'status',
  'sources',
  'notes',
]);

export function validateRecord(record, label = 'record') {
  const errors = [];
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return [`${label}: not an object`];
  }
  for (const key of Object.keys(record)) {
    if (!ALLOWED_FIELDS.has(key)) errors.push(`${label}: unknown field "${key}"`);
  }
  if (typeof record.id !== 'string' || !record.id.trim()) {
    errors.push(`${label}: missing id`);
  }
  if (record.aliases !== undefined) {
    if (!Array.isArray(record.aliases)) errors.push(`${label}: aliases must be an array`);
    else {
      for (const alias of record.aliases) {
        if (typeof alias !== 'string' || !alias.trim()) errors.push(`${label}: empty alias`);
      }
    }
  }
  for (const field of BOOLEAN_FIELDS) {
    const value = record[field];
    if (value !== undefined && value !== null && typeof value !== 'boolean') {
      errors.push(`${label}: ${field} must be true, false or null`);
    }
  }
  for (const field of ['playersMin', 'playersMax']) {
    const value = record[field];
    if (value !== undefined && value !== null && (!Number.isInteger(value) || value < 1)) {
      errors.push(`${label}: ${field} must be a positive integer or null`);
    }
  }
  if (
    Number.isInteger(record.playersMin) &&
    Number.isInteger(record.playersMax) &&
    record.playersMax < record.playersMin
  ) {
    errors.push(`${label}: playersMax below playersMin`);
  }
  if (record.inputs !== undefined && record.inputs !== null) {
    if (!Array.isArray(record.inputs)) errors.push(`${label}: inputs must be an array`);
    else {
      for (const input of record.inputs) {
        if (!INPUTS.includes(input)) errors.push(`${label}: unsupported input "${input}"`);
      }
    }
  }
  if (record.platform !== undefined && !PLATFORMS.includes(record.platform)) {
    errors.push(`${label}: unsupported platform "${record.platform}"`);
  }
  if (record.features !== undefined) {
    if (!Array.isArray(record.features)) errors.push(`${label}: features must be an array`);
  }
  if (record.status !== undefined && !RECORD_STATUS.includes(record.status)) {
    errors.push(`${label}: unsupported status "${record.status}"`);
  }
  if (record.sources !== undefined) {
    if (!Array.isArray(record.sources)) errors.push(`${label}: sources must be an array`);
    else {
      for (const source of record.sources) {
        if (!source || !SOURCE_KINDS.includes(source.kind)) {
          errors.push(`${label}: source needs a supported kind`);
        }
        if (source && source.url !== undefined && !/^https?:\/\//.test(source.url)) {
          errors.push(`${label}: source url must be http(s)`);
        }
      }
    }
  }
  // A claimed capability must be attributable. Locally inspected artifacts are
  // their own source; anything richer needs a reference.
  const claimsCapability = BOOLEAN_FIELDS.some(
    (field) => typeof record[field] === 'boolean'
  );
  if (claimsCapability && !(record.sources ?? []).length) {
    errors.push(`${label}: gameplay claims require at least one source`);
  }
  return errors;
}

export function validateBatch(batch) {
  const errors = [];
  if (!batch || !Array.isArray(batch.games)) {
    return ['batch: missing games array'];
  }
  const seen = new Set();
  batch.games.forEach((record, index) => {
    errors.push(...validateRecord(record, `games[${index}]`));
    if (record?.id) {
      if (seen.has(record.id)) errors.push(`games[${index}]: duplicate id "${record.id}"`);
      seen.add(record.id);
    }
  });
  return errors;
}
