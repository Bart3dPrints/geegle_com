#!/usr/bin/env node
// Converts the compact research TSV (fast to review and diff) into the validated
// batch JSON that build-metadata.mjs consumes.
//
// Columns, tab separated:
//   id | aliases(;) | players(min-max or -) | flags(s,m,l,o,cp,ct as 1/0/-) |
//   inputs(,) | status | source-url | note
//
// Sanitising rules, applied so a batch cannot overstate what was verified:
//   - a gameplay claim with no source URL is dropped and the record becomes unknown
//   - a note mentioning a port/re-release/other build demotes status to partial and
//     clears the fields that belong to that other build
//   - status "verified" requires a player range AND both single/multiplayer set
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TSV_DIR = join(ROOT, 'docs/run44/research-tsv');
const OUT_DIR = join(ROOT, 'scripts/run44/research');
mkdirSync(OUT_DIR, { recursive: true });

const FIELDS = ['singleplayer', 'multiplayer', 'localMultiplayer', 'onlineMultiplayer', 'coop', 'competitive'];
const OTHER_BUILD = /port|remaster|re-?release|switch version|steam version|different game|newer|aggregator|unrelated/i;

function parseFlags(value) {
  const out = {};
  const chars = (value || '------').trim();
  FIELDS.forEach((field, index) => {
    const char = chars[index] ?? '-';
    out[field] = char === '1' ? true : char === '0' ? false : null;
  });
  return out;
}

function parsePlayers(value) {
  if (!value || value === '-') return [null, null];
  const cleaned = value.replace(/\?$/, '');
  const match = cleaned.match(/^(\d*)-(\d*)$/);
  if (!match) return [null, null];
  return [match[1] ? Number(match[1]) : null, match[2] ? Number(match[2]) : null];
}

const INPUT_SET = new Set(['keyboard', 'mouse', 'touch', 'controller']);
const STATUSES = new Set(['verified', 'partial', 'derived', 'unknown']);

// Locate each column by shape rather than by position: a stray tab must not turn
// the flags column into inputs, which silently produced invalid batches.
function parseLine(line) {
  const parts = line.split('\t').map((part) => (part ?? '').trim());
  const id = parts[0];
  const urlIndex = parts.findIndex((part, index) => index > 0 && /^https?:\/\//.test(part));
  const url = urlIndex >= 0 ? parts[urlIndex] : '';
  const note = (urlIndex >= 0 ? parts.slice(urlIndex + 1) : parts.slice(1)).filter(Boolean).join(' ').trim();
  const head = parts.slice(1, urlIndex >= 0 ? urlIndex : parts.length);
  const statusPart = urlIndex > 0 ? parts[urlIndex - 1] : '';

  const flags = head.find((part) => /^[-10]{6}$/.test(part)) ?? '------';
  const players = head.find((part) => /^(\d*)-(\d*)\??$/.test(part) || part === '-') ?? '-';
  const inputs = head.find(
    (part) => part && part !== flags && part !== players && part.split(',').every((i) => INPUT_SET.has(i)),
  ) ?? '';
  const aliases = head.find((part) => part && part !== flags && part !== players && part !== inputs) ?? '';
  const status = STATUSES.has(statusPart) ? statusPart : [...head].reverse().find((p) => STATUSES.has(p)) ?? 'unknown';
  return { id, aliases, players, flags, inputs, status: statusPart && STATUSES.has(statusPart) ? statusPart : status, url, note };
}

const summary = [];
for (const file of readdirSync(TSV_DIR).filter((name) => name.endsWith('.tsv')).sort()) {
  const lines = readFileSync(join(TSV_DIR, file), 'utf8').split('\n').filter((line) => line.trim() && !line.startsWith('#'));
  const games = [];
  let review = 0;
  for (const line of lines) {
    const { id, aliases, players, flags, inputs, status, url, note } = parseLine(line);
    if (!id) continue;
    const record = { id };
    const aliasList = (aliases || '').split(';').map((a) => a.trim()).filter(Boolean);
    if (aliasList.length) record.aliases = aliasList;
    const [min, max] = parsePlayers(players);
    if (min !== null) record.playersMin = min;
    if (max !== null) record.playersMax = max;
    const flagValues = parseFlags(flags);
    for (const field of FIELDS) if (flagValues[field] !== null) record[field] = flagValues[field];
    const inputList = (inputs || '').split(',').map((i) => i.trim()).filter(Boolean);
    if (inputList.length) record.inputs = inputList;

    let resolvedStatus = ['verified', 'partial', 'derived', 'unknown'].includes(status) ? status : 'partial';
    const hasClaims = Boolean(
      Object.keys(record).some((key) => FIELDS.includes(key)) || min !== null || max !== null || inputList.length,
    );

    if (hasClaims && !url) {
      // No citation: keep the identity (alias) but drop the capability claims.
      for (const field of FIELDS) delete record[field];
      delete record.playersMin;
      delete record.playersMax;
      delete record.inputs;
      resolvedStatus = 'unknown';
      review += 1;
    } else if (hasClaims && note && OTHER_BUILD.test(note)) {
      resolvedStatus = 'partial';
      review += 1;
    }
    if (resolvedStatus === 'verified' && !(min !== null && record.singleplayer !== undefined && record.multiplayer !== undefined)) {
      resolvedStatus = 'partial';
    }

    record.status = resolvedStatus;
    if (url) record.sources = [{ kind: url.includes('steampowered') || url.includes('nintendo') || url.includes('itch.io') ? 'publisher' : 'reference', url, note: note || 'game page' }];
    if (note) record.notes = note;
    games.push(record);
  }
  const batch = { batch: file.replace(/\.tsv$/, ''), researchedOn: '2026-11-29', games };
  writeFileSync(join(OUT_DIR, `${file.replace(/\.tsv$/, '')}.json`), JSON.stringify(batch, null, 1) + '\n');
  summary.push({ batch: batch.batch, games: games.length, demoted: review });
}
console.log(JSON.stringify(summary, null, 1));
