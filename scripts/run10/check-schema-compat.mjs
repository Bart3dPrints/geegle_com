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

const calls = new Map();
const tables = new Map();
for (const file of await sourceFiles('src')) {
  const text = await readFile(file, 'utf8');
  for (const match of text.matchAll(/\.rpc\(\s*['"]([a-z_0-9]+)['"]/g)) {
    if (!calls.has(match[1])) calls.set(match[1], new Set());
    calls.get(match[1]).add(file);
  }
  for (const match of text.matchAll(/\.from\(\s*['"]([a-z_0-9]+)['"]/g)) {
    if (!tables.has(match[1])) tables.set(match[1], new Set());
    tables.get(match[1]).add(file);
  }
}

const catalog = JSON.parse(await readFile(catalogPath, 'utf8'));
const availableFunctions = new Set(catalog.functions ?? []);
const availableTables = new Set(catalog.tables ?? []);

const missingFunctions = [...calls.keys()].filter((name) => !availableFunctions.has(name)).sort();
const missingTables = [...tables.keys()].filter((name) => !availableTables.has(name)).sort();

console.log(`catalog: ${catalog.project ?? catalogPath} captured ${catalog.capturedAt ?? 'unknown'}`);
console.log(`functions required: ${calls.size}; tables required: ${tables.size}`);
console.log(`functions available: ${availableFunctions.size}; tables available: ${availableTables.size}`);

if (missingFunctions.length === 0 && missingTables.length === 0) {
  console.log('PASS  every frontend database dependency exists in the catalog');
  process.exit(0);
}

console.log(`FAIL  ${missingFunctions.length} missing function(s), ${missingTables.length} missing table(s)`);
for (const name of missingFunctions) {
  console.log(`  function ${name}  <- ${[...calls.get(name)].join(', ')}`);
}
for (const name of missingTables) {
  console.log(`  table    ${name}  <- ${[...tables.get(name)].join(', ')}`);
}
process.exit(1);
