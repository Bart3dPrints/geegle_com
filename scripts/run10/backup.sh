#!/usr/bin/env bash
# Run 10: Geegle-scoped backup.
#
#   bash scripts/run10/backup.sh <database> [output-directory]
#
# Runs against the isolated local stack by default (DB_CONTAINER). Point
# DB_CONTAINER/DB_USER at another database only when that database is the
# intended target; this tool never guesses a production connection.
#
# What is captured (see docs/run10/backup-restore.md):
#   * table definitions, data, constraints, indexes, triggers and policies
#   * function definitions with owner and grants
#   * sequences (definition and current value)
#   * realtime publication membership
#   * the complete migration ledger
#   * storage object metadata and, when STORAGE_URL/SERVICE_KEY are supplied,
#     the object contents themselves
#
# Backups are written outside Git. The default directory is
# $TMPDIR/geegle-backups; override with BACKUP_DIR or the second argument.
set -uo pipefail

DB_CONTAINER="${DB_CONTAINER:-supabase_db_geegle-run8-qa}"
DB_USER="${DB_USER:-postgres}"
DB="${1:-}"
OUT_ARG="${2:-}"

if [ -z "$DB" ]; then
  echo "usage: backup.sh <database> [output-directory]" >&2
  exit 2
fi

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="${OUT_ARG:-${BACKUP_DIR:-${TMPDIR:-/tmp}/geegle-backups}/$STAMP-$DB}"
mkdir -p "$OUT" || exit 1

psql_db() {
  docker exec -i "$DB_CONTAINER" psql -U "$DB_USER" -d "$DB" -v ON_ERROR_STOP=1 -q "$@"
}

dump_db() {
  docker exec -i "$DB_CONTAINER" pg_dump -U "$DB_USER" -d "$DB" "$@"
}

echo "[backup] database=$DB container=$DB_CONTAINER"
echo "[backup] output=$OUT"

# 1. Schema: public.geegle_* tables, their constraints, indexes, triggers,
#    policies and table/sequence grants (privileges are kept; ownership is not,
#    because the restore target may name the owner role differently).
#    `--strict-names` fails loudly if the pattern matches nothing.
if ! dump_db --schema-only --schema=public --table='public.geegle_*' \
  --no-owner --strict-names >"$OUT/schema.sql" 2>"$OUT/schema.err"; then
  echo "[backup] FAILED schema dump:" >&2
  cat "$OUT/schema.err" >&2
  exit 1
fi

# 2. Data. Restore disables triggers for the COPY session so rows land exactly
#    as they were, including rows a live validity trigger would now reject.
#    (`--disable-triggers` is not used: the Supabase postgres role is not a
#    superuser, and disabling a system RI trigger needs one.)
if ! dump_db --data-only --schema=public --table='public.geegle_*' \
  --no-owner --strict-names >"$OUT/data.sql" 2>"$OUT/data.err"; then
  echo "[backup] FAILED data dump:" >&2
  cat "$OUT/data.err" >&2
  exit 1
fi

# 3. Functions with their owner and exact grants. pg_dump cannot filter
#    functions, and dumping the whole public schema would include the unrelated
#    application that shares this database.
if ! psql_db -At >"$OUT/functions.sql" <<'SQL'
select pg_get_functiondef(p.oid) || E';\n'
  || format('alter function public.%I(%s) owner to %I;',
            p.proname, pg_get_function_identity_arguments(p.oid),
            pg_get_userbyid(p.proowner)) || E'\n'
  || format('revoke all on function public.%I(%s) from public;',
            p.proname, pg_get_function_identity_arguments(p.oid)) || E'\n'
  || coalesce((
       select string_agg(
         format('grant %s on function public.%I(%s) to %s%s;',
                a.privilege_type, p.proname,
                pg_get_function_identity_arguments(p.oid),
                case when a.grantee = 0 then 'public' else quote_ident(pg_get_userbyid(a.grantee)) end,
                case when a.is_grantable then ' with grant option' else '' end),
         E'\n' order by a.grantee, a.privilege_type)
       from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     ), '')
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname like 'geegle\_%'
order by p.proname, pg_get_function_identity_arguments(p.oid);
SQL
then
  echo "[backup] FAILED function dump" >&2
  exit 1
fi

# 4. Metadata that is neither data nor a table definition.
psql_db -At -F '|' -c "
  select schemaname, tablename, policyname, cmd, qual, with_check
  from pg_policies
  where schemaname = 'public' and tablename like 'geegle\\_%'
  order by 1,2,3" >"$OUT/policies.tsv" || exit 1

psql_db -At -F '|' -c "
  select c.relname, t.tgname, pg_get_triggerdef(t.oid)
  from pg_trigger t
  join pg_class c on c.oid = t.tgrelid
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname like 'geegle\\_%' and not t.tgisinternal
  order by 1,2" >"$OUT/triggers.tsv" || exit 1

psql_db -At -F '|' -c "
  select schemaname, sequencename, coalesce(last_value::text, 'never')
  from pg_sequences
  where schemaname = 'public' and sequencename like 'geegle\\_%'
  order by 1,2" >"$OUT/sequences.tsv" || exit 1

psql_db -At -F '|' -c "
  select pubname, schemaname, tablename, coalesce(array_to_string(attnames, ','), '')
  from pg_publication_tables
  where tablename like 'geegle\\_%' order by 1,2,3" >"$OUT/realtime.tsv" || exit 1

# Publication membership is a global object, so it is not part of a table dump.
# Each table's column list is preserved (0014 deliberately publishes only safe
# message columns), and the statement is a no-op when the member already exists.
psql_db -At >"$OUT/realtime.sql" <<'SQL'
select format(
  'do $run10$ begin if exists (select 1 from pg_publication where pubname = %L) and not exists (select 1 from pg_publication_tables where pubname = %L and schemaname = %L and tablename = %L) then alter publication %I add table %I.%I%s; end if; end $run10$;',
  pubname, pubname, schemaname, tablename, pubname, schemaname, tablename,
  case when attnames is null or cardinality(attnames) = 0 then ''
       else ' (' || array_to_string(attnames, ', ') || ')' end)
from pg_publication_tables
where tablename like 'geegle\_%'
order by pubname, schemaname, tablename;
SQL

psql_db -At -F '|' -c "
  select version, name from supabase_migrations.schema_migrations order by version" \
  >"$OUT/ledger.tsv" || exit 1

psql_db -At -F '|' -c "
  select bucket_id, name, coalesce(metadata->>'size', '-'), coalesce(metadata->>'mimetype', '-')
  from storage.objects where bucket_id like 'geegle-%' order by 1,2" \
  >"$OUT/storage-manifest.tsv" || exit 1

# 5. The canonical fingerprint this backup must reproduce.
if ! docker exec -i "$DB_CONTAINER" psql -U "$DB_USER" -d "$DB" -At \
   -f - <"$(dirname "$0")/fingerprint.sql" >"$OUT/fingerprint.txt" 2>"$OUT/fingerprint.err"; then
  echo "[backup] FAILED fingerprint:" >&2
  cat "$OUT/fingerprint.err" >&2
  exit 1
fi

# 6. Storage contents. Optional because a database-only rehearsal does not need
#    them; a production backup does. The service key is read from the
#    environment and never written to the backup.
STORAGE_STATUS="skipped"
if [ -n "${STORAGE_URL:-}" ] && [ -n "${SERVICE_KEY:-}" ]; then
  if node "$(dirname "$0")/storage-backup.mjs" backup \
      --url "$STORAGE_URL" --key "$SERVICE_KEY" --out "$OUT" >>"$OUT/storage.log" 2>&1; then
    STORAGE_STATUS="ok"
  else
    echo "[backup] FAILED storage backup; see $OUT/storage.log" >&2
    exit 1
  fi
fi

# 7. Manifest: hashes, sizes and the source identity. No credential is stored.
{
  printf 'created_utc=%s\n' "$STAMP"
  printf 'database=%s\n' "$DB"
  printf 'container=%s\n' "$DB_CONTAINER"
  printf 'storage=%s\n' "$STORAGE_STATUS"
  printf 'fingerprint_sha256=%s\n' "$(shasum -a 256 "$OUT/fingerprint.txt" | awk '{print $1}')"
  printf 'geegle_tables=%s\n' "$(psql_db -At -c "select count(*) from pg_tables where schemaname='public' and tablename like 'geegle\\_%'")"
  printf 'geegle_functions=%s\n' "$(psql_db -At -c "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'geegle\\_%'")"
  printf 'schema_sha256=%s\n' "$(shasum -a 256 "$OUT/schema.sql" | awk '{print $1}')"
  printf 'data_sha256=%s\n' "$(shasum -a 256 "$OUT/data.sql" | awk '{print $1}')"
  printf 'functions_sha256=%s\n' "$(shasum -a 256 "$OUT/functions.sql" | awk '{print $1}')"
  printf 'realtime_sha256=%s\n' "$(shasum -a 256 "$OUT/realtime.sql" | awk '{print $1}')"
} >"$OUT/MANIFEST"

if ! grep -q '^fingerprint_sha256=.' "$OUT/MANIFEST"; then
  echo "[backup] FAILED: no fingerprint" >&2
  exit 1
fi

echo "[backup] OK tables=$(grep '^geegle_tables=' "$OUT/MANIFEST" | cut -d= -f2) functions=$(grep '^geegle_functions=' "$OUT/MANIFEST" | cut -d= -f2) storage=$STORAGE_STATUS"
echo "[backup] dir=$OUT"
