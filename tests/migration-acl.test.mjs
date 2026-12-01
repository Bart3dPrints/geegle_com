// The database ACL a client actually ends up with is the last grant or revoke
// that touched a function, so a later migration can silently undo an earlier
// grant. That happened once: 0016 granted EXECUTE on geegle_are_friends to
// authenticated so the avatar storage policy could call it, and 0017 revoked it
// again without restoring it. Nothing failed in CI, because a policy expression
// is only evaluated as the querying role at runtime.
//
// These tests walk the migration chain in order and check the resulting ACL,
// which is the property the policies depend on.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const FILES = readdirSync('supabase/migrations')
  .filter((name) => name.endsWith('.sql'))
  .sort();

function migrationSql() {
  return FILES.map((name) => ({
    name,
    sql: readFileSync(`supabase/migrations/${name}`, 'utf8'),
  }));
}

/**
 * Every grant/revoke statement that names the function, in chain order.
 * `to`/`from` lists are tokenised so "public, anon, authenticated" is caught.
 */
function aclStatements(functionName) {
  const out = [];
  const pattern = new RegExp(
    String.raw`(grant|revoke)\s+(?:all|execute)(?:\s+on\s+function)?\s+public\.${functionName}\s*\([^)]*\)\s+(?:to|from)\s+([^;]+);`,
    'gi',
  );
  for (const { name, sql } of migrationSql()) {
    for (const match of sql.matchAll(pattern)) {
      const verb = match[1].toLowerCase();
      const roles = match[2]
        .split(',')
        .map((role) => role.trim().toLowerCase())
        .filter(Boolean);
      out.push({ migration: name, verb, roles });
    }
  }
  return out;
}

/** Role -> whether EXECUTE survives the whole chain. */
function finalExecuteRoles(functionName) {
  const state = new Map();
  for (const { verb, roles } of aclStatements(functionName)) {
    for (const role of roles) {
      state.set(role, verb === 'grant');
    }
  }
  return state;
}

test('authenticated may execute geegle_are_friends at the end of the chain', () => {
  const state = finalExecuteRoles('geegle_are_friends');
  assert.equal(
    state.get('authenticated'),
    true,
    'a storage or table policy calls public.geegle_are_friends directly, so ' +
      'authenticated needs EXECUTE after the last migration',
  );
});

test('anonymous callers may not execute geegle_are_friends', () => {
  const state = finalExecuteRoles('geegle_are_friends');
  assert.equal(state.get('anon'), false);
  assert.equal(state.get('public'), false);
});

test('the helper every other client callable function keeps its grant', () => {
  // The same regression class, guarded for the helper the attachment storage
  // policies from 0021 call directly.
  const state = finalExecuteRoles('geegle_is_conversation_member');
  assert.equal(state.get('authenticated'), true);
  assert.equal(state.get('anon'), false);
});

test('the chain is contiguous and 0022 restores the revoked grant', () => {
  const versions = FILES.map((name) => Number(name.slice(0, 4)));
  for (let index = 0; index < versions.length; index += 1) {
    assert.equal(versions[index], index + 1, `migration ${FILES[index]} is out of order`);
  }
  assert.ok(FILES.some((name) => name.startsWith('0022')), 'the ACL repair migration must ship');
  const repair = FILES.find((name) => name.startsWith('0022'));
  assert.match(
    readFileSync(`supabase/migrations/${repair}`, 'utf8'),
    /grant execute on function public\.geegle_are_friends\(uuid, uuid\) to authenticated/,
  );
});

test('the migration manifest lists every migration file', () => {
  const manifest = JSON.parse(readFileSync('scripts/qa/migration-manifest.json', 'utf8'));
  const listed = manifest.migrations.map((entry) => entry.file);
  for (const name of FILES) {
    assert.ok(listed.includes(name), `${name} is missing from scripts/qa/migration-manifest.json`);
  }
});
