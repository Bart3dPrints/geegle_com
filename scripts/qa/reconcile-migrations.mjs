#!/usr/bin/env node
// Reconcile Geegle's migration files with the history a database actually
// records. Read-only by default: --plan inspects, --verify asserts, and only
// --apply / --record-applied write, each one behind an explicit confirmation.
//
// The rules this tool enforces:
//   * a migration is applied at most once, in version order, with no gaps;
//   * DDL and its supabase_migrations row commit in one transaction;
//   * an interrupted run is classified from probes, never guessed;
//   * a partially applied migration stops the run for a human to inspect;
//   * a file that is already applied but unrecorded is recorded, not replayed;
//   * production writes require three independent confirmations.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const DEFAULT_MANIFEST = join(ROOT, 'scripts/qa/migration-manifest.json');
export const DEFAULT_JOURNAL = join(ROOT, 'supabase/.temp/run7c-migration-journal.json');
const LOCK_KEY = 'geegle:run7c:migrations';

const help = `Usage: node scripts/qa/reconcile-migrations.mjs [options]

  --plan                 Inspect history and probes; write nothing (default).
  --verify               Like --plan, but exit 1 unless every file is recorded.
  --apply                Record applied-but-unrecorded files, then apply pending ones.
  --record-applied       Only record files whose probes all pass.
  --migration <version>  Limit a write to one version (repeatable).
  --container <name>     Run psql inside a local Docker container (isolated dev only).
  --database <name>      Database inside that container (default postgres).
  --db-url <url>         Postgres URL; defaults to GEEGLE_DB_URL.
  --production           Acknowledge that the URL is a hosted production project.
  --yes                  Skip the interactive prompt (still needs the env gates).
  --json                 Print the plan as JSON.

Write gates:
  GEEGLE_BACKUP_CONFIRMED=1     a restorable backup exists (not needed for --container)
  GEEGLE_PRODUCTION_CONFIRMED=1 and --production and --yes (hosted targets only)

Local example:
  node scripts/qa/reconcile-migrations.mjs --plan --container supabase_db_geegle-run7c-local
`;

export function normaliseVersion(value) {
  const text = String(value ?? '').trim();
  if (!/^\d{4}$/.test(text)) throw new Error(`migration version must be four digits, got ${JSON.stringify(value)}`);
  return text;
}

// 0019 carries its own BEGIN/COMMIT. Nested inside our single transaction that
// would commit early, so the outer pair is removed. Anything less ordinary is
// refused rather than guessed at.
export function stripExplicitTransaction(sql) {
  const lines = sql.split('\n');
  const begins = [];
  const commits = [];
  lines.forEach((line, index) => {
    if (/^\s*begin;\s*$/i.test(line)) begins.push(index);
    if (/^\s*commit;\s*$/i.test(line)) commits.push(index);
    if (/^\s*(rollback|abort|savepoint|release|start transaction)\b/i.test(line)) {
      throw new Error(`unsupported transaction control on line ${index + 1}`);
    }
  });
  if (begins.length === 0 && commits.length === 0) return sql;
  if (begins.length !== 1 || commits.length !== 1 || begins[0] > commits[0]) {
    throw new Error('migration has unbalanced or repeated BEGIN/COMMIT lines');
  }
  return lines.filter((_, index) => index !== begins[0] && index !== commits[0]).join('\n');
}

export function classifyMigration(recorded, probes) {
  const all = probes.length > 0 && probes.every(Boolean);
  const none = probes.every((value) => !value);
  if (recorded) return all ? 'recorded' : 'drift';
  if (all) return 'applied-unrecorded';
  if (none) return 'pending';
  return 'partial';
}

export function validateManifest(manifest) {
  if (!manifest || !Array.isArray(manifest.migrations)) throw new Error('manifest.migrations must be an array');
  const seen = new Set();
  let previous = 0;
  for (const migration of manifest.migrations) {
    const version = normaliseVersion(migration.version);
    if (seen.has(version)) throw new Error(`duplicate version ${version}`);
    seen.add(version);
    if (Number(version) !== previous + 1) throw new Error(`version gap before ${version}`);
    previous = Number(version);
    if (!migration.file || !migration.file.startsWith(version)) throw new Error(`${version} has no matching file name`);
    if (!Array.isArray(migration.probes) || migration.probes.length === 0) throw new Error(`${version} needs at least one probe`);
    for (const probe of migration.probes) if (typeof probe !== 'string' || !probe.trim()) throw new Error(`${version} has an empty probe`);
    for (const required of migration.requires ?? []) {
      if (!seen.has(required)) throw new Error(`${version} requires ${required}, which does not sort earlier`);
    }
  }
  return manifest.migrations.map((migration) => ({ ...migration, version: normaliseVersion(migration.version) }));
}

export function planMigrations(manifest, recordedVersions, probeResults) {
  const migrations = validateManifest(manifest);
  const recorded = new Set(recordedVersions);
  const entries = migrations.map((migration) => {
    const expected = migration.probes.length;
    const probes = probeResults[migration.version] ?? [];
    const status = classifyMigration(recorded.has(migration.version), probes);
    return { ...migration, expected, probes, status, action: status === 'recorded' ? 'none' : status === 'applied-unrecorded' ? 'record' : status === 'pending' ? 'apply' : 'stop' };
  });
  const errors = [];
  for (const entry of entries) {
    if (entry.probes.filter((value) => typeof value === 'boolean').length !== entry.expected) {
      errors.push(`${entry.version} has missing probe results`);
    }
    if (entry.status === 'drift') errors.push(`${entry.version} is recorded but its probes fail: the schema has drifted from history`);
    if (entry.status === 'partial') errors.push(`${entry.version} is partially applied: inspect before writing anything`);
    // A pending migration is expected to wait for its dependencies; only a
    // migration that is already present can reveal a broken dependency.
    if (entry.status === 'recorded' || entry.status === 'applied-unrecorded') {
      for (const required of entry.requires ?? []) {
        const earlier = entries.find((row) => row.version === required);
        if (earlier && (earlier.status === 'pending' || earlier.status === 'partial' || earlier.status === 'drift')) {
          errors.push(`${entry.version} is present but requires ${required}, which is ${earlier.status}`);
        }
      }
    }
  }
  // A recorded later file with an unrecorded earlier one is a history gap:
  // the earlier work may be present without its row, so recording it is fine,
  // but a pending earlier file means the later schema was built on sand.
  for (const entry of entries) {
    if (entry.status !== 'recorded') continue;
    const earlierProblem = entries.filter((row) => Number(row.version) < Number(entry.version) && row.status === 'pending');
    if (earlierProblem.length > 0) errors.push(`${entry.version} is recorded while ${earlierProblem[0].version} is pending: history has a gap`);
  }
  return { entries, errors };
}

export function probeQueryFor(migrations) {
  const rows = [];
  for (const migration of migrations) {
    migration.probes.forEach((probe, index) => {
      rows.push(`select '${migration.version}:${index}' as id, coalesce((${probe}), false) as ok`);
    });
  }
  return `${rows.join('\nunion all\n')};`;
}

export function probeQuery(manifest) {
  return probeQueryFor(validateManifest(manifest));
}

export function parseProbeOutput(text) {
  const result = {};
  for (const line of text.split('\n')) {
    const match = /^(\d{4}):(\d+)\|([tf])$/.exec(line.trim());
    if (!match) continue;
    const [, version, index, value] = match;
    if (!result[version]) result[version] = [];
    result[version][Number(index)] = value === 't';
  }
  return result;
}

function literal(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function parseArgs(argv) {
  const options = { mode: 'plan', production: false, yes: false, json: false, versions: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--plan') options.mode = 'plan';
    else if (arg === '--verify') options.mode = 'verify';
    else if (arg === '--apply') options.mode = 'apply';
    else if (arg === '--record-applied') options.mode = 'record';
    else if (arg === '--production') options.production = true;
    else if (arg === '--yes') options.yes = true;
    else if (arg === '--json') options.json = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--container' || arg === '--database' || arg === '--db-url' || arg === '--migration' || arg === '--manifest' || arg === '--journal') {
      const value = argv[index + 1];
      if (!value) throw new Error(`${arg} needs a value`);
      index += 1;
      if (arg === '--container') options.container = value;
      if (arg === '--database') options.database = value;
      if (arg === '--db-url') options.dbUrl = value;
      if (arg === '--migration') options.versions.push(normaliseVersion(value));
      if (arg === '--manifest') options.manifest = value;
      if (arg === '--journal') options.journal = value;
    } else if (arg.startsWith('--container=') || arg.startsWith('--db-url=')) {
      const [key, ...rest] = arg.slice(2).split('=');
      const value = rest.join('=');
      if (key === 'container') options.container = value;
      else options.dbUrl = value;
    } else throw new Error(`unknown option ${arg}`);
  }
  return options;
}

export function targetFromOptions(options) {
  if (options.container) {
    const database = options.database ?? 'postgres';
    return { label: `docker:${options.container}/${database}`, container: options.container, database };
  }
  const url = options.dbUrl ?? process.env.GEEGLE_DB_URL;
  if (!url) throw new Error('set GEEGLE_DB_URL, pass --db-url, or use --container <local-stack>');
  let host = '';
  try { host = new URL(url).hostname; } catch { throw new Error('the database URL is not a valid postgres:// URL'); }
  const hosted = /\.supabase\.co$|\.pooler\.supabase\.com$|^db\./.test(host);
  return { label: host, url, hosted };
}

function runPsql(target, sql, { readonly = false, tuples = true, singleTransaction = false } = {}) {
  const flags = ['-X', '-q', '-v', 'ON_ERROR_STOP=1'];
  if (tuples) flags.push('-tA');
  if (singleTransaction) flags.push('--single-transaction');
  const args = target.container
    ? ['exec', '-i', target.container, 'psql', '-U', 'postgres', '-d', target.database, ...flags]
    : [...flags, '-d', target.url];
  const command = target.container ? 'docker' : (process.env.GEEGLE_PSQL || 'psql');
  const env = { ...process.env };
  if (readonly && !target.container) env.PGOPTIONS = '-c default_transaction_read_only=on';
  const result = spawnSync(command, args, { input: sql, encoding: 'utf8', env, maxBuffer: 32 * 1024 * 1024 });
  if (result.error) throw new Error(`could not start psql: ${result.error.message}`);
  if (result.status !== 0) {
    const detail = (result.stderr || result.stdout || '').trim();
    throw new Error(`psql failed (${result.status}): ${detail.slice(0, 4000)}`);
  }
  return result.stdout;
}

function historyExists(target) {
  const out = runPsql(target, "select to_regclass('supabase_migrations.schema_migrations') is not null;", { readonly: true });
  return out.trim() === 't';
}

function readHistory(target) {
  if (!historyExists(target)) return [];
  const out = runPsql(target, "select version || '|' || coalesce(name, '') from supabase_migrations.schema_migrations order by version;", { readonly: true });
  return out.split('\n').filter(Boolean).map((line) => {
    const [version, name] = line.split('|');
    return { version, name };
  });
}

function readJournal(path) {
  if (!existsSync(path)) return { target: null, entries: {} };
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    return { ...parsed, entries: parsed.entries ?? {} };
  } catch { return { target: null, entries: {}, corrupted: true }; }
}

function writeJournal(path, journal) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(journal, null, 2)}\n`);
}

function sha256(text) { return createHash('sha256').update(text).digest('hex'); }

function assertWriteAllowed(options, target) {
  if (target.hosted) {
    if (!options.production) throw new Error('hosted target refused: pass --production only after a verified backup');
    if (process.env.GEEGLE_PRODUCTION_CONFIRMED !== '1') throw new Error('hosted target refused: set GEEGLE_PRODUCTION_CONFIRMED=1 after approval');
    if (!options.yes) throw new Error('hosted target refused: pass --yes to confirm');
  }
  if (!target.container && process.env.GEEGLE_BACKUP_CONFIRMED !== '1') {
    throw new Error('write refused: create a restorable backup, verify it, then set GEEGLE_BACKUP_CONFIRMED=1');
  }
}

function printBackupInstructions(target) {
  console.log('\nBefore writing, take and verify a restorable backup:');
  console.log(`  pg_dump ${target.container ? '<database-url>' : target.url} --format=custom --no-owner --file=geegle-before-$(date +%Y%m%d-%H%M%S).dump`);
  console.log('  pg_restore --list geegle-before-*.dump | head');
  console.log('Keep the dump until the post-migration verification has passed.\n');
}

function readManifest(path) {
  const manifest = JSON.parse(readFileSync(path, 'utf8'));
  validateManifest(manifest);
  for (const migration of manifest.migrations) {
    const file = join(ROOT, 'supabase/migrations', migration.file);
    if (!existsSync(file)) throw new Error(`${migration.version}: missing ${file}`);
    migration.checksum = sha256(readFileSync(file, 'utf8'));
    migration.name = migration.file.replace(/^\d{4}_/, '').replace(/\.sql$/, '');
  }
  return manifest;
}

function probe(target, migrations) {
  return parseProbeOutput(runPsql(target, probeQueryFor(migrations), { readonly: true }));
}

function applyOne(target, migration) {
  const path = join(ROOT, 'supabase/migrations', migration.file);
  const sql = stripExplicitTransaction(readFileSync(path, 'utf8'));
  const wrapped = [
    `select pg_advisory_xact_lock(hashtext(${literal(LOCK_KEY)}));`,
    sql,
    `insert into supabase_migrations.schema_migrations (version, name, statements) values (${literal(migration.version)}, ${literal(migration.name ?? migration.version)}, '{}'::text[]) on conflict (version) do nothing;`,
  ].join('\n');
  runPsql(target, wrapped, { readonly: false, tuples: false, singleTransaction: true });
}

function recordOne(target, migration) {
  const sql = `insert into supabase_migrations.schema_migrations (version, name, statements) values (${literal(migration.version)}, ${literal(migration.name ?? migration.version)}, '{}'::text[]) on conflict (version) do nothing;`;
  runPsql(target, sql, { readonly: false, tuples: false });
}

function describe(entry) {
  switch (entry.status) {
    case 'recorded': return 'recorded';
    case 'applied-unrecorded': return 'applied, history row missing -> record';
    case 'pending': return 'pending -> apply';
    case 'partial': return 'PARTIAL -> stop and inspect';
    default: return 'DRIFT (recorded but probes fail) -> stop';
  }
}

function main() {
  let options;
  try { options = parseArgs(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exit(2); }
  if (options.help) { console.log(help); return; }
  const manifestPath = options.manifest ?? DEFAULT_MANIFEST;
  const journalPath = options.journal ?? DEFAULT_JOURNAL;
  let target;
  try {
    target = targetFromOptions(options);
    if (target.hosted && !options.production) {
      throw new Error(`refusing hosted target ${target.label} without --production: production is read-only to this tool until the owner approves`);
    }
    const manifest = readManifest(manifestPath);
    const history = readHistory(target);
    const recorded = history.map((row) => row.version);
    const known = new Set(manifest.migrations.map((migration) => migration.version));
    // A history written by another numbering scheme (for example the old
    // timestamp versions in a legacy project) cannot be merged by guessing.
    const foreign = recorded.filter((version) => !known.has(version));
    const probes = probe(target, manifest.migrations);
    const plan = planMigrations(manifest, recorded, probes);
    const journal = readJournal(journalPath);
    const interrupted = Object.entries(journal.entries ?? {}).filter(([, entry]) => entry.state === 'applying');

    if (options.json) {
      console.log(JSON.stringify({ target: target.label, recorded, foreign, plan, interrupted }, null, 2));
    } else {
      console.log(`target: ${target.label}`);
      console.log(`recorded history: ${recorded.length ? recorded.join(', ') : '(none)'}`);
      if (foreign.length) console.log(`warning: foreign history versions present: ${foreign.join(', ')} (writes are refused until they are mapped)`);
      for (const entry of plan.entries) console.log(`  ${entry.version}  ${describe(entry)}`);
      if (journal.corrupted) console.log('warning: the local journal could not be parsed');
      for (const [version, entry] of interrupted) console.log(`interrupted: ${version} was ${entry.state} at ${entry.at}`);
    }

    if (options.mode === 'verify') {
      const missing = plan.entries.filter((entry) => entry.status !== 'recorded');
      if (plan.errors.length || missing.length) {
        for (const error of plan.errors) console.error(`error: ${error}`);
        for (const entry of missing) console.error(`unrecorded: ${entry.version} (${entry.status})`);
        process.exit(1);
      }
      console.log('verified: every migration is recorded and its probes pass');
      return;
    }

    if (options.mode === 'plan') {
      if (plan.errors.length) { for (const error of plan.errors) console.error(`error: ${error}`); process.exit(1); }
      return;
    }

    // Write modes.
    if (foreign.length) throw new Error(`refusing to write: history contains versions this manifest does not own (${foreign.join(', ')})`);
    assertWriteAllowed(options, target);
    if (plan.errors.length) {
      for (const error of plan.errors) console.error(`error: ${error}`);
      console.error('refusing to write while the plan has errors');
      process.exit(1);
    }
    const wanted = options.versions.length ? new Set(options.versions) : null;
    const selected = plan.entries.filter((entry) => !wanted || wanted.has(entry.version));
    if (wanted) {
      for (const version of wanted) if (!plan.entries.some((entry) => entry.version === version)) throw new Error(`unknown migration ${version}`);
    }
    if (options.mode === 'record') {
      const candidates = selected.filter((entry) => entry.action === 'record');
      if (candidates.length === 0) console.log('nothing to record');
      for (const entry of candidates) {
        recordOne(target, entry);
        journal.entries[entry.version] = { state: 'recorded', at: new Date().toISOString(), checksum: entry.checksum };
        writeJournal(journalPath, { ...journal, target: target.label, updatedAt: new Date().toISOString() });
        console.log(`recorded ${entry.version} (was applied, history row was missing)`);
      }
      return;
    }

    if (options.mode === 'apply') {
      for (const entry of selected.filter((row) => row.action === 'apply')) {
        const blocker = plan.entries.find(
          (row) => Number(row.version) < Number(entry.version) && row.status !== 'recorded' && row.status !== 'applied-unrecorded',
        );
        if (blocker) throw new Error(`${entry.version} cannot run while ${blocker.version} is ${blocker.status}: apply in order`);
      }
    }

    // --apply: record first, then apply pending files strictly in order.
    for (const entry of selected.filter((row) => row.action === 'record')) {
      recordOne(target, entry);
      journal.entries[entry.version] = { state: 'recorded', at: new Date().toISOString(), checksum: entry.checksum };
      writeJournal(journalPath, { ...journal, target: target.label, updatedAt: new Date().toISOString() });
      console.log(`recorded ${entry.version} (was applied, history row was missing)`);
    }

    const pending = selected.filter((entry) => entry.action === 'apply');
    if (pending.length === 0) { console.log('nothing to apply'); return; }
    printBackupInstructions(target);
    for (const entry of pending) {
      // Re-probe immediately before writing: a plan made minutes ago, or by
      // another operator, must not authorise a replay.
      const now = probe(target, [entry]);
      const status = classifyMigration(false, now[entry.version] ?? []);
      if (status !== 'pending') throw new Error(`${entry.version} changed state to ${status} after the plan; re-run --plan`);
      journal.entries[entry.version] = { state: 'applying', at: new Date().toISOString(), checksum: entry.checksum, name: entry.name };
      writeJournal(journalPath, { ...journal, target: target.label, updatedAt: new Date().toISOString(), lastStarted: entry.version });
      try {
        applyOne(target, entry);
      } catch (error) {
        // The whole transaction rolled back, including the history row.
        journal.entries[entry.version] = { state: 'failed', at: new Date().toISOString(), checksum: entry.checksum, error: String(error.message).slice(0, 2000) };
        writeJournal(journalPath, { ...journal, target: target.label, updatedAt: new Date().toISOString() });
        throw error;
      }
      const after = probe(target, [entry])[entry.version] ?? [];
      const finalState = classifyMigration(true, after);
      journal.entries[entry.version] = { state: 'applied', at: new Date().toISOString(), checksum: entry.checksum };
      writeJournal(journalPath, { ...journal, target: target.label, updatedAt: new Date().toISOString() });
      if (finalState !== 'recorded') throw new Error(`${entry.version} was applied but its probes do not all pass (${finalState})`);
      console.log(`applied ${entry.version} ${entry.name ?? ''} (verified)`);
    }
    console.log('done: every applied migration was recorded in the same transaction and its probes pass');
  } catch (error) {
    console.error(`error: ${error.message}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();