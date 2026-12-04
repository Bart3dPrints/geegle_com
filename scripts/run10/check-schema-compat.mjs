#!/usr/bin/env node
// Run 10: frontend/database compatibility gate.
//
//   node scripts/run10/check-schema-compat.mjs --catalog docs/run10/production-catalog.json
//
// Extracts every `supabase.rpc('...')` and `supabase.from('...')` dependency from
// src/ and checks it against a catalog captured from a target database. Exit 1
// when a dependency is missing: deploying this frontend against that database
// would produce "function not found" / "table not found" errors.
//
// RPCs are checked by name *and* by the number of parameters the caller passes
// when the catalog records signatures. A name that exists only as a different
// overload (the two-argument `geegle_chat_send` production still has) is a real
// incompatibility, so it is reported separately instead of passing silently.
//
// The catalog is generated read-only (see docs/run10/database-reconciliation.md)
// and contains no credentials. Run it twice in a release: once against the
// current production catalog (expected to fail before the migration) and once
// against the post-upgrade catalog (must pass).

import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const args = process.argv.slice(2);
function option(name) {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
}
const catalogPath = option('catalog');
if (!catalogPath) {
  console.error('usage: check-schema-compat.mjs --catalog <catalog.json>');
  process.exit(2);
}

async function sourceFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...await sourceFiles(path));
    else if (/\.(ts|tsx)$/.test(entry.name)) files.push(path);
  }
  return files;
}

/**
 * RPC calls with a literal parameter object: `.rpc('name', { p_a: ..., ... })`.
 * Returns the number of top-level keys. Calls that pass a variable are skipped:
 * their shape cannot be known statically.
 */
function rpcCalls(text, file) {
  const out = [];
  const pattern = /\.rpc\(\s*['"]([a-z_0-9]+)['"]\s*/g;
  let match;
  while ((match = pattern.exec(text))) {
    let i = pattern.lastIndex;
    while (i < text.length && /\s/.test(text[i])) i += 1;
    if (text[i] !== ',') continue;
    i += 1;
    while (i < text.length && /\s/.test(text[i])) i += 1;
    if (text[i] !== '{') continue; // argument variable, not a literal
    let depth = 0;
    let keys = 0;
    let quote = null;
    let escaped = false;
    for (let j = i; j < text.length; j += 1) {
      const ch = text[j];
      if (quote) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === quote) quote = null;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
      if (ch === '{' || ch === '[' || ch === '(') depth += 1;
      else if (ch === '}' || ch === ']' || ch === ')') {
        depth -= 1;
        if (depth === 0) break;
      } else if (ch === ':' && depth === 1) keys += 1;
    }
    out.push({ name: match[1], args: keys, file });
  }
  return out;
}

const calls = new Map();
const signatures = [];
const tables = new Map();
for (const file of await sourceFiles('src')) {
  const text = await readFile(file, 'utf8');
  for (const match of text.matchAll(/\.rpc\(\s*['"]([a-z_0-9]+)['"]/g)) {
    if (!calls.has(match[1])) calls.set(match[1], new Set());
    calls.get(match[1]).add(file);
  }
  signatures.push(...rpcCalls(text, file));
  for (const match of text.matchAll(/\.from\(\s*['"]([a-z_0-9]+)['"]/g)) {
    if (!tables.has(match[1])) tables.set(match[1], new Set());
    tables.get(match[1]).add(file);
  }
}

const catalog = JSON.parse(await readFile(catalogPath, 'utf8'));
const availableFunctions = new Set(catalog.functions ?? []);
const availableTables = new Set(catalog.tables ?? []);
const availableSignatures = catalog.signatures ?? {};

const missingFunctions = [...calls.keys()].filter((name) => !availableFunctions.has(name)).sort();
const missingTables = [...tables.keys()].filter((name) => !availableTables.has(name)).sort();

// Every literal call site must match an overload the target actually has.
// The one documented exception is a legacy retry that is deliberately written
// against an older schema: it is listed per catalog in `fallbackSignatures` and
// must never be the primary path. A lower-arity call that is not on that list is
// a real incompatibility.
const fallbacks = catalog.fallbackSignatures ?? {};
const uniqueMismatches = [];
for (const call of signatures) {
  if (call.args === 0) continue; // no literal params to check
  const accepted = availableSignatures[call.name];
  if (!accepted) continue; // not catalogued
  if (accepted.includes(call.args)) continue;
  if ((fallbacks[call.name] ?? []).includes(call.args)) continue;
  const existing = uniqueMismatches.find((entry) => entry.name === call.name);
  if (existing) {
    existing.calls.push(call);
    existing.widest = Math.max(existing.widest, call.args);
  } else {
    uniqueMismatches.push({ name: call.name, calls: [call], accepted, widest: call.args });
  }
}
uniqueMismatches.sort((a, b) => a.name.localeCompare(b.name));

console.log(`catalog: ${catalog.project ?? catalogPath} captured ${catalog.capturedAt ?? 'unknown'}`);
console.log(`functions required: ${calls.size}; tables required: ${tables.size}; literal-arg RPC calls: ${signatures.length}`);
console.log(`functions available: ${availableFunctions.size}; tables available: ${availableTables.size}`);

if (missingFunctions.length === 0 && missingTables.length === 0 && uniqueMismatches.length === 0) {
  console.log('PASS  every frontend database dependency exists in the catalog');
  process.exit(0);
}

console.log(
  `FAIL  ${missingFunctions.length} missing function(s), ${missingTables.length} missing table(s), ` +
  `${uniqueMismatches.length} signature mismatch(es)`,
);
for (const name of missingFunctions) {
  console.log(`  function ${name}  <- ${[...calls.get(name)].join(', ')}`);
}
for (const mismatch of uniqueMismatches) {
  console.log(
    `  signature ${mismatch.name} is called with ${mismatch.widest} argument(s), ` +
    `catalog overloads have [${mismatch.accepted.join(', ')}]  <- ` +
    [...new Set(mismatch.calls.map((call) => `${call.file} (${call.args} params)`))].join(', '),
  );
}
for (const name of missingTables) {
  console.log(`  table    ${name}  <- ${[...tables.get(name)].join(', ')}`);
}
process.exit(1);
