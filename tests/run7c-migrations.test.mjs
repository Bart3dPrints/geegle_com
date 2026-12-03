// Run 7C: the reconciliation planner must classify history honestly and
// refuse to write over partial, drifted or out-of-order schemas.

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  classifyMigration,
  planMigrations,
  probeQuery,
  stripExplicitTransaction,
  validateManifest,
} from '../scripts/qa/reconcile-migrations.mjs';

const mini = () => ({
  migrations: [
    { version: '0001', file: '0001_init.sql', requires: [], probes: ['select true', 'select true'] },
    { version: '0002', file: '0002_next.sql', requires: ['0001'], probes: ['select true', 'select false'] },
    { version: '0003', file: '0003_last.sql', requires: ['0002'], probes: ['select false', 'select false'] },
  ],
});

const results = (values) => Object.fromEntries(Object.entries(values).map(([version, list]) => [version, list]));

test('explicit 0019-style BEGIN/COMMIT is removed, unusual control refused', () => {
  const sql = '-- header\nbegin;\nselect 1;\ncommit;\n';
  const stripped = stripExplicitTransaction(sql);
  assert.equal(/^\s*(begin|commit);/im.test(stripped), false);
  assert.match(stripped, /select 1;/);
  assert.throws(() => stripExplicitTransaction('begin;\nbegin;\ncommit;'), /unbalanced/);
  assert.throws(() => stripExplicitTransaction('rollback;'), /unsupported/);
  assert.equal(stripExplicitTransaction('select 1;'), 'select 1;');
});

test('classification separates pending, applied-unrecorded, recorded and partial', () => {
  assert.equal(classifyMigration(false, [false, false]), 'pending');
  assert.equal(classifyMigration(false, [true, true]), 'applied-unrecorded');
  assert.equal(classifyMigration(true, [true, true]), 'recorded');
  assert.equal(classifyMigration(true, [false, false]), 'drift');
  assert.equal(classifyMigration(false, [true, false]), 'partial');
});

test('a recorded later migration with a pending earlier one is a history gap', () => {
  const plan = planMigrations(mini(), ['0001', '0003'], results({
    '0001': [true, true],
    '0002': [false, false],
    '0003': [true, true],
  }));
  assert.ok(plan.errors.some((error) => /history has a gap/.test(error)));
});

test('applied-but-unrecorded files are recorded, not replayed', () => {
  const plan = planMigrations(mini(), ['0001'], results({
    '0001': [true, true],
    '0002': [true, true],
    '0003': [false, false],
  }));
  assert.deepEqual(plan.entries.map((entry) => entry.status), ['recorded', 'applied-unrecorded', 'pending']);
  assert.deepEqual(plan.entries.map((entry) => entry.action), ['none', 'record', 'apply']);
  assert.deepEqual(plan.errors, []);
});

test('a partial migration stops the plan and blocks its dependants', () => {
  const plan = planMigrations(mini(), [], results({
    '0001': [true, true],
    '0002': [true, false],
    '0003': [false, false],
  }));
  assert.equal(plan.entries[1].status, 'partial');
  assert.ok(plan.errors.some((error) => /partially applied/.test(error)));
});

test('a present migration cannot depend on a partial or pending file', () => {
  const plan = planMigrations(mini(), ['0001', '0003'], results({
    '0001': [true, true],
    '0002': [true, false],
    '0003': [true, true],
  }));
  assert.ok(plan.errors.some((error) => /0003 is present but requires 0002, which is partial/.test(error)));
});

test('missing probe answers are an error, not a silent pass', () => {
  const plan = planMigrations(mini(), ['0001'], results({ '0001': [true] }));
  assert.ok(plan.errors.some((error) => /0001 has missing probe results/.test(error)));
});

test('manifest versions are contiguous and probes are labelled', () => {
  const manifest = mini();
  assert.equal(validateManifest(manifest).length, 3);
  assert.throws(() => validateManifest({ migrations: [{ version: '0001', file: '0001_x.sql', probes: ['select true'] }, { version: '0003', file: '0003_y.sql', probes: ['select true'] }] }), /gap/);
  assert.match(probeQuery(manifest), /'0001:0' as id/);
  assert.match(probeQuery(manifest), /'0003:1' as id/);
});

test('the committed manifest describes every migration on disk, in order', () => {
  const root = process.cwd();
  const manifest = JSON.parse(readFileSync(join(root, 'scripts/qa/migration-manifest.json'), 'utf8'));
  const migrations = validateManifest(manifest);
  // Derive the expected set from the files rather than a hard-coded count: a new
  // migration must be registered in the manifest, and the manifest may not name
  // a file that does not exist. Both directions are checked.
  const onDisk = readdirSync(join(root, 'supabase/migrations'))
    .filter((name) => name.endsWith('.sql'))
    .sort();
  assert.deepEqual(migrations.map((migration) => migration.file), onDisk);
  assert.deepEqual(
    migrations.map((migration) => migration.version),
    onDisk.map((name) => name.slice(0, 4)),
  );
  assert.ok(migrations.every((migration) => existsSync(join(root, 'supabase/migrations', migration.file))));
  assert.equal(migrations.at(-1).version, onDisk.at(-1).slice(0, 4));
  // Every migration names its owner, and this run's migration stays registered
  // after a later run appends its own. Do not pin the newest entry to Run 10B:
  // that would force the next run to edit this assertion instead of adding a
  // manifest row.
  assert.ok(migrations.every((migration) => typeof migration.owner === 'string' && migration.owner.trim().length > 0));
  assert.ok(migrations.some((migration) => migration.owner === 'Run 10B'));
});
