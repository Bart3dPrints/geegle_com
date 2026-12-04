#!/usr/bin/env bash
# Run 8.2: rehearse the migration chain against the real production shape and
# against an empty database, then compare the two outcomes.
#
#   bash scripts/qa/run82-rehearsal.sh
#
# Uses the isolated stack only. Never points at production. Every step's real
# exit status is preserved and the first failing migration is reported.
set -uo pipefail

DB_CONTAINER="${DB_CONTAINER:-supabase_db_geegle-run8-qa}"
DB_USER="${DB_USER:-postgres}"
FIXTURE="$(dirname "$0")/run82-prod-fixture.sql"
MIGRATIONS="$(dirname "$0")/../../supabase/migrations"
OUT="${OUT:-/tmp/run82-rehearsal}"
mkdir -p "$OUT"

psql_db() {
  local db="$1"
  shift
  docker exec -i "$DB_CONTAINER" psql -U "$DB_USER" -d "$db" -v ON_ERROR_STOP=1 -q "$@"
}

# A database created inside the Supabase image has no auth/storage schemas.
# Recreate the platform schemas from the image's own postgres database before
# applying the Geegle fixture, so policies and auth.users exist as they do in a
# real project. Cached once per run.
AUX_SCHEMA="$OUT/aux-schema.sql"

ensure_aux() {
  if [ ! -s "$AUX_SCHEMA" ]; then
    # The source database already carries Geegle's auth.users triggers; the
    # fixture adds them itself, after its stub functions exist.
    docker exec -i "$DB_CONTAINER" pg_dump -U "$DB_USER" -d postgres \
      --schema-only --schema=auth --schema=storage --no-owner --no-privileges \
      | grep -v -e '^CREATE TRIGGER geegle_' -e '^CREATE POLICY' >"$AUX_SCHEMA" || return 1
  fi
}

recreate() {
  local db="$1"
  ensure_aux || return 1
  docker exec -i "$DB_CONTAINER" psql -U "$DB_USER" -d postgres -q \
    -c "drop database if exists $db with (force)" \
    -c "create database $db" >/dev/null || return 1
  psql_db "$db" -f - <"$AUX_SCHEMA" >>"$OUT/aux-restore.log" 2>&1 || return 1
}

run_chain() {
  local db="$1"
  local report="$2"
  : >"$report"
  local applied=0 failed_at=""
  for file in "$MIGRATIONS"/*.sql; do
    local name
    name="$(basename "$file")"
    if psql_db "$db" -f - <"$file" >>"$OUT/$name.log" 2>&1; then
      applied=$((applied + 1))
      printf 'applied %s\n' "$name" >>"$report"
    else
      failed_at="$name"
      printf 'FAILED %s\n' "$name" >>"$report"
      break
    fi
  done
  printf 'RESULT applied=%d failed_at=%s\n' "$applied" "${failed_at:-none}" >>"$report"
  [ -z "$failed_at" ]
}

snapshot() {
  local db="$1"
  local out="$2"
  psql_db "$db" -A -F $'\t' -c "
    select 'table', schemaname || '.' || tablename, '' from pg_tables
      where schemaname in ('public','storage') order by 2;
    select 'function', n.nspname || '.' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
           md5(pg_get_functiondef(p.oid)) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' order by 2;
    select 'policy', schemaname || '.' || tablename || '.' || policyname, cmd || ' ' || coalesce(qual,'')
      from pg_policies where schemaname in ('public','storage') order by 2;
    select 'trigger', c.relname || '.' || t.tgname, pg_get_triggerdef(t.oid)
      from pg_trigger t join pg_class c on c.oid = t.tgrelid
      join pg_namespace n on n.oid = c.relnamespace
      where not t.tgisinternal and n.nspname in ('public','auth') order by 2;
    select 'count', 'geegle_messages', count(*)::text from public.geegle_messages;
    select 'count', 'geegle_game_saves', count(*)::text from public.geegle_game_saves;
    select 'count', 'geegle_profiles', count(*)::text from public.geegle_profiles;
    select 'count', 'geegle_conversations', count(*)::text from public.geegle_conversations;
    select 'count', 'geegle_user_settings', count(*)::text from public.geegle_user_settings;
    select 'count', 'geegle_favorites', count(*)::text from public.geegle_favorites;
    select 'count', 'geegle_friendships', count(*)::text from public.geegle_friendships;
    select 'count', 'auth_users', count(*)::text from auth.users;
    select 'unrelated', 'client_sites', count(*)::text from public.client_sites;
    select 'unrelated', 'leads', count(*)::text from public.leads;
    select 'unrelated', 'billing_accounts', count(*)::text from public.billing_accounts;
    select 'geegle', 'moderation_actions_present',
           (to_regclass('public.geegle_moderation_actions') is not null)::text;
  " >"$out" 2>&1
}

echo "== production-shaped fixture =="
recreate prod_sim82 || { echo "could not create prod_sim82"; exit 1; }
if ! psql_db prod_sim82 -f - <"$FIXTURE" >"$OUT/fixture.log" 2>&1; then
  echo "FIXTURE FAILED (see $OUT/fixture.log)"
  tail -20 "$OUT/fixture.log"
  exit 1
fi
snapshot prod_sim82 "$OUT/prod-before.tsv"

run_chain prod_sim82 "$OUT/prod-chain.txt"
PROD_CHAIN=$?
snapshot prod_sim82 "$OUT/prod-after.tsv"
echo "production-shaped chain:"; tail -1 "$OUT/prod-chain.txt"

echo "== empty database =="
recreate fresh_sim82 || { echo "could not create fresh_sim82"; exit 1; }
run_chain fresh_sim82 "$OUT/fresh-chain.txt"
FRESH_CHAIN=$?
snapshot fresh_sim82 "$OUT/fresh-after.tsv"
echo "fresh chain:"; tail -1 "$OUT/fresh-chain.txt"

echo "== comparison =="
if diff -u "$OUT/prod-after.tsv" "$OUT/fresh-after.tsv" >"$OUT/prod-vs-fresh.diff"; then
  echo "identical schema snapshot (production-shaped vs fresh)"
else
  echo "DIFFERENCES (production-shaped vs fresh):"
  sed -n '1,40p' "$OUT/prod-vs-fresh.diff"
fi

echo "== unrelated application isolation =="
grep -E '^unrelated' "$OUT/prod-before.tsv" >"$OUT/unrelated-before.txt"
grep -E '^unrelated' "$OUT/prod-after.tsv" >"$OUT/unrelated-after.txt"
if diff -u "$OUT/unrelated-before.txt" "$OUT/unrelated-after.txt"; then
  echo "unrelated objects unchanged"
else
  echo "UNRELATED OBJECT CHANGED"
fi

echo "== data preservation (production-shaped) =="
grep -E '^count' "$OUT/prod-before.tsv" >"$OUT/counts-before.txt"
grep -E '^count' "$OUT/prod-after.tsv" >"$OUT/counts-after.txt"
diff -u "$OUT/counts-before.txt" "$OUT/counts-after.txt" || true

[ "$PROD_CHAIN" -eq 0 ] && [ "$FRESH_CHAIN" -eq 0 ]
