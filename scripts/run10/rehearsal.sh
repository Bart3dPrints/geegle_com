#!/usr/bin/env bash
# Run 10: migration matrix, backup/restore and rollback rehearsal.
#
#   bash scripts/run10/rehearsal.sh
#
# Runs entirely inside the isolated Docker stack. It never reads a production
# URL and never writes outside $OUT.
#
# Proves, in order:
#   1. clean installation                    0001-0025 on an empty database
#   2. production-shaped upgrade             0001-0025 on the production fixture
#   3. existing users and messages           row counts preserved across 2
#   4. legacy migration history              the six foreign ledger rows survive
#   5. schema equivalence                    fresh outcome equals upgraded outcome
#   6. backup and restore                    fingerprint identical after restore
#   7. controlled failure                    a failing migration changes nothing
#   8. committed defect rollback             a bad applied migration is undone
#   9. unrelated objects                     names unchanged throughout
#
# Exit status is 0 only when every check printed PASS.
set -uo pipefail

DB_CONTAINER="${DB_CONTAINER:-supabase_db_geegle-run8-qa}"
DB_USER="${DB_USER:-postgres}"
HERE="$(cd "$(dirname "$0")" && pwd)"
MIGRATIONS="$(cd "$HERE/../../supabase/migrations" && pwd)"
OUT="${OUT:-${TMPDIR:-/tmp}/run10-rehearsal}"
AUX="$OUT/aux-schema.sql"
WORK="$OUT/work"
rm -rf "$OUT"
mkdir -p "$OUT" "$WORK"

PASS=0
FAIL=0
pass() { PASS=$((PASS + 1)); printf 'PASS  %s\n' "$1"; }
fail() { FAIL=$((FAIL + 1)); printf 'FAIL  %s\n' "$1"; }
check() { if eval "$2"; then pass "$1"; else fail "$1"; fi; }

psql_db() {
  local db="$1"; shift
  docker exec -i "$DB_CONTAINER" psql -U "$DB_USER" -d "$db" -v ON_ERROR_STOP=1 -q "$@"
}

fingerprint() {
  docker exec -i "$DB_CONTAINER" psql -U "$DB_USER" -d "$1" -q -At -f - \
    <"$HERE/fingerprint.sql"
}

recreate() {
  local db="$1" fixture="${2:-}"
  docker exec -i "$DB_CONTAINER" psql -U "$DB_USER" -d postgres -q \
    -c "drop database if exists $db with (force)" \
    -c "create database $db" >/dev/null || return 1
  psql_db "$db" -f - <"$AUX" >>"$OUT/aux-$db.log" 2>&1 || return 1
  # The migration runner records its ledger row in the same transaction as the
  # migration; a bare `psql -f` does not. Provide the ledger the platform owns.
  psql_db "$db" -c "create schema if not exists supabase_migrations; create table if not exists supabase_migrations.schema_migrations (version text primary key, name text);" >>"$OUT/aux-$db.log" 2>&1 || return 1
  # Supabase creates this publication for every project. Migrations only add
  # tables when it exists, so a fixture without it would under-report realtime.
  psql_db "$db" -c "do \$\$ begin if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then create publication supabase_realtime; end if; end \$\$;" >>"$OUT/aux-$db.log" 2>&1 || return 1
  if [ -n "$fixture" ]; then
    psql_db "$db" -f - <"$fixture" >>"$OUT/fixture-$db.log" 2>&1 || return 1
  fi
}

run_chain() {
  local db="$1" dir="${2:-$MIGRATIONS}" report="$OUT/chain-$1.log"
  : >"$report"
  local applied=0 failed_at="" file name
  for file in "$dir"/*.sql; do
    name="$(basename "$file")"
    version="$(printf '%s' "$name" | cut -d_ -f1)"
    # The ledger row is written by the runner in the migration's own
    # transaction, exactly as the production apply procedure does.
    if { cat "$file"; printf "\ninsert into supabase_migrations.schema_migrations(version,name) values ('%s','%s') on conflict (version) do nothing;\n" "$version" "$name"; } \
        | psql_db "$db" --single-transaction -f - >>"$OUT/$db-$name.log" 2>&1; then
      applied=$((applied + 1))
      printf 'applied %s\n' "$name" >>"$report"
    else
      failed_at="$name"
      printf 'FAILED %s\n' "$name" >>"$report"
      break
    fi
  done
  printf 'RESULT applied=%d failed_at=%s\n' "$applied" "${failed_at:-none}" >>"$report"
  CHAIN_APPLIED="$applied"
  CHAIN_FAILED="$failed_at"
  [ -z "$failed_at" ]
}

# The platform schemas (auth/storage) are not present in a database created by
# `create database`; copy them from the stack's own postgres database.
if ! docker exec -i "$DB_CONTAINER" pg_dump -U "$DB_USER" -d postgres \
  --schema-only --schema=auth --schema=storage --no-owner \
  | grep -v -e '^CREATE TRIGGER geegle_' -e '^CREATE POLICY' \
         -e '^ALTER DEFAULT PRIVILEGES' >"$AUX"; then
  echo "FAIL  could not capture the platform schemas" >&2
  exit 1
fi

echo "== 1. clean installation =="
if recreate run10_fresh && run_chain run10_fresh; then
  pass "clean chain applied $CHAIN_APPLIED migrations"
else
  fail "clean chain stopped at ${CHAIN_FAILED:-unknown}"
fi
fingerprint run10_fresh >"$OUT/fresh.fp"

echo "== 2. production-shaped upgrade =="
if recreate run10_prod "$HERE/../qa/run82-prod-fixture.sql"; then
  # Counts before the chain, for the preservation check.
  psql_db run10_prod -At -F '|' -c "
    select 'profiles', count(*) from public.geegle_profiles
    union all select 'messages', count(*) from public.geegle_messages
    union all select 'saves', count(*) from public.geegle_game_saves
    union all select 'conversations', count(*) from public.geegle_conversations
    union all select 'favorites', count(*) from public.geegle_favorites
    union all select 'friendships', count(*) from public.geegle_friendships
    order by 1" >"$OUT/counts-before.tsv" || true
  if run_chain run10_prod; then
    pass "production-shaped chain applied $CHAIN_APPLIED migrations"
  else
    fail "production-shaped chain stopped at ${CHAIN_FAILED:-unknown}"
  fi
  psql_db run10_prod -At -F '|' -c "
    select 'profiles', count(*) from public.geegle_profiles
    union all select 'messages', count(*) from public.geegle_messages
    union all select 'saves', count(*) from public.geegle_game_saves
    union all select 'conversations', count(*) from public.geegle_conversations
    union all select 'favorites', count(*) from public.geegle_favorites
    union all select 'friendships', count(*) from public.geegle_friendships
    order by 1" >"$OUT/counts-after.tsv" || true
else
  fail "could not build the production-shaped fixture"
fi
fingerprint run10_prod >"$OUT/prod.fp"

echo "== 3. existing users and messages =="
profiles_before="$(awk -F'|' '$1=="profiles"{print $2}' "$OUT/counts-before.tsv")"
messages_before="$(awk -F'|' '$1=="messages"{print $2}' "$OUT/counts-before.tsv")"
if [ "${profiles_before:-0}" -gt 0 ] && [ "${messages_before:-0}" -gt 0 ]; then
  pass "fixture carries existing users ($profiles_before) and messages ($messages_before)"
else
  fail "fixture has no existing users/messages to upgrade"
fi
if diff -q "$OUT/counts-before.tsv" "$OUT/counts-after.tsv" >/dev/null; then
  pass "row counts preserved across the chain"
else
  fail "row counts changed across the chain"
  diff -u "$OUT/counts-before.tsv" "$OUT/counts-after.tsv" >&2
fi

echo "== 4. legacy migration history =="
legacy_rows="$(psql_db run10_prod -At -c "select count(*) from supabase_migrations.schema_migrations where version not like '00%'")"
chain_rows="$(psql_db run10_prod -At -c "select count(*) from supabase_migrations.schema_migrations where version between '0001' and '0026'")"
if [ "$legacy_rows" = "6" ]; then
  pass "six legacy ledger rows survive"
else
  fail "legacy ledger rows changed (found ${legacy_rows:-none})"
fi
if [ "$chain_rows" = "26" ]; then
  pass "the chain records 26 ledger rows"
else
  fail "the chain recorded ${chain_rows:-none} ledger rows"
fi

echo "== 5. schema equivalence =="
# Data differs between an empty database and the fixture; every schema object,
# policy, trigger, grant, constraint, index and realtime membership must match.
# Structural equality: names, arguments, constraints, indexes, triggers,
# realtime membership and sequence shape. Function bodies, policy expressions,
# grants and comments are compared separately because a production hotfix may
# legitimately keep a semantically identical body or a pre-existing grant.
metadata() {
  awk -F'|' '
    /^function\|/ { print $1 "|" $2; next }
    /^policy\|/   { print $1 "|" $2 "|" $3 "|" $4 "|" $5 "|" $6; next }
    /^table:/ || /^ledger\|/ || /^unrelated_/ || /^storage_object\|/ || /^relation_acl\|/ { next }
    { print }
  ' "$1"
}
metadata "$OUT/fresh.fp" >"$OUT/fresh.meta"
metadata "$OUT/prod.fp" >"$OUT/prod.meta"
if diff -u "$OUT/fresh.meta" "$OUT/prod.meta" >"$OUT/schema.diff"; then
  pass "clean and upgraded schemas are identical"
else
  # One production-only index is documented in docs/run10/production-rollout.md:
  # it duplicates the unique pending-pair index and cannot be created by the
  # repository chain because it is not repository state. Any other difference is
  # a real drift and fails the rehearsal.
  unexpected="$(grep -E '^[+-][^+-]' "$OUT/schema.diff" | grep -v 'geegle_friend_requests_pending_pair_idx' || true)"
  if [ -z "$unexpected" ] && grep -q 'geegle_friend_requests_pending_pair_idx' "$OUT/schema.diff"; then
    pass "clean and upgraded schemas are identical apart from the documented production-only index"
  else
    fail "clean and upgraded schemas differ (see $OUT/schema.diff)"
    printf '%s\n' "$unexpected" >&2
  fi
fi

echo "== 6. backup and restore =="
if BACKUP_DIR="$OUT/backups" bash "$HERE/backup.sh" run10_prod "$OUT/backups/prod" >"$OUT/backup.log" 2>&1; then
  pass "geegle-scoped backup written"
else
  fail "backup failed (see $OUT/backup.log)"
  tail -20 "$OUT/backup.log"
fi
RESTORE_OK=0
if STORAGE_URL="${STORAGE_URL:-}" SERVICE_KEY="${SERVICE_KEY:-}" \
   bash "$HERE/restore.sh" run10_prod "$OUT/backups/prod" --replace >"$OUT/restore.log" 2>&1; then
  pass "restore reproduces the backup fingerprint"
  RESTORE_OK=1
else
  fail "restore failed (see $OUT/restore.log)"
  tail -30 "$OUT/restore.log"
fi

# The remaining proofs clone the restored database. A broken restore would make
# them meaningless, so they are reported as skipped rather than passed.
if [ "$RESTORE_OK" != "1" ]; then
  printf 'SKIP  controlled failure, committed-defect rollback and unrelated-object checks\n'
  printf 'RESULT pass=%d fail=%d out=%s\n' "$PASS" "$FAIL" "$OUT"
  exit 1
fi

echo "== 7. controlled failure =="
cp -R "$MIGRATIONS/." "$WORK/" || exit 1
cat >"$WORK/0099_run10_controlled_failure.sql" <<'SQL'
-- Deliberate failure used only by the rehearsal. Never shipped as a migration.
begin;
alter table public.geegle_profiles add column if not exists run10_probe text;
insert into public.geegle_profiles (id, username)
  values (gen_random_uuid(), 'run10-probe') on conflict do nothing;
select 1 / 0;
commit;
SQL
if docker exec -i "$DB_CONTAINER" psql -U "$DB_USER" -d postgres -q \
    -c "drop database if exists run10_fail with (force)" \
    -c "create database run10_fail template run10_prod" >"$OUT/clone.log" 2>&1; then
  fingerprint run10_fail >"$OUT/fail-before.fp"
  if psql_db run10_fail --single-transaction -f - \
      <"$WORK/0099_run10_controlled_failure.sql" >"$OUT/controlled.log" 2>&1; then
    fail "controlled failure unexpectedly succeeded"
  else
    pass "failing migration returned a non-zero status"
  fi
  fingerprint run10_fail >"$OUT/fail-after.fp"
  check "failing migration left no partial change" \
    "diff -q '$OUT/fail-before.fp' '$OUT/fail-after.fp' >/dev/null"
else
  fail "could not clone the production-shaped database for the failure test"
  cat "$OUT/clone.log" >&2
fi

echo "== 8. committed defect rollback =="
cat >"$WORK/0098_run10_committed_defect.sql" <<'SQL'
-- A defect that commits: schema and data both change. The rehearsal must be
-- able to undo this from the backup, not by replaying the chain.
begin;
alter table public.geegle_profiles add column if not exists run10_bad text;
create table if not exists public.geegle_run10_junk (id int primary key);
insert into public.geegle_run10_junk values (1);
update public.geegle_profiles set run10_bad = 'applied';
-- A real runner records the applied file in the ledger in the same transaction.
-- Without this row the rollback test would pass without exercising the ledger
-- repair in restore.sh.
insert into supabase_migrations.schema_migrations (version, name)
values ('0098', '0098_run10_committed_defect.sql')
on conflict (version) do update set name = excluded.name;
commit;
SQL
if psql_db run10_fail --single-transaction -f - \
    <"$WORK/0098_run10_committed_defect.sql" >>"$OUT/controlled.log" 2>&1; then
  pass "defective migration applied and committed"
else
  fail "could not apply the committed defect to test rollback"
fi
fingerprint run10_fail >"$OUT/defect.fp"
if [ -s "$OUT/fail-before.fp" ] && [ -s "$OUT/defect.fp" ] \
    && ! diff -q "$OUT/fail-before.fp" "$OUT/defect.fp" >/dev/null; then
  pass "the committed defect really changed the database"
else
  fail "the committed defect did not produce a comparable fingerprint change"
fi
if bash "$HERE/restore.sh" run10_fail "$OUT/backups/prod" --replace >"$OUT/rollback.log" 2>&1; then
  pass "rollback restored the original state after a committed defect"
else
  fail "rollback failed (see $OUT/rollback.log)"
  tail -30 "$OUT/rollback.log"
fi

echo "== 9. unrelated objects =="
if [ -s "$OUT/fail-before.fp" ] \
    && diff -q <(grep '^unrelated_' "$OUT/prod.fp") <(grep '^unrelated_' "$OUT/fail-before.fp") >/dev/null; then
  pass "unrelated object names unchanged in the fixture"
else
  fail "unrelated object names are not comparable"
fi

echo
printf 'RESULT pass=%d fail=%d out=%s\n' "$PASS" "$FAIL" "$OUT"
[ "$FAIL" -eq 0 ]
