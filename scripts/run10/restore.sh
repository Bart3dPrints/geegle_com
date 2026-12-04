#!/usr/bin/env bash
# Run 10: Geegle-scoped restore (rollback).
#
#   bash scripts/run10/restore.sh <target-database> <backup-directory> [--replace]
#
# The target must already exist and must carry the platform auth/storage
# schemas. With --replace, only public.geegle_* objects are dropped and
# recreated; the unrelated application that shares the database is never
# touched. The preflight refuses to continue when a non-Geegle object depends on
# a Geegle object, because dropping it would have side effects outside scope.
#
# This is the rollback path. It is not `supabase db reset` and not a
# project-wide pg_restore; it never drops a role, a schema or an unrelated table.
set -uo pipefail

DB_CONTAINER="${DB_CONTAINER:-supabase_db_geegle-run8-qa}"
DB_USER="${DB_USER:-postgres}"
DB="${1:-}"
BACKUP="${2:-}"
MODE="${3:-}"

if [ -z "$DB" ] || [ -z "$BACKUP" ]; then
  echo "usage: restore.sh <target-database> <backup-directory> [--replace]" >&2
  exit 2
fi

if [ ! -f "$BACKUP/fingerprint.txt" ] || [ ! -f "$BACKUP/MANIFEST" ]; then
  echo "[restore] FAILED: $BACKUP is not a Run 10 backup" >&2
  exit 1
fi

psql_db() {
  docker exec -i "$DB_CONTAINER" psql -U "$DB_USER" -d "$DB" -v ON_ERROR_STOP=1 -q "$@"
}

echo "[restore] target=$DB backup=$BACKUP mode=${MODE:-additive}"

# 1. Integrity of the backup itself, before touching the target.
manifest_key() {
  case "$1" in
    schema.sql) echo schema_sha256 ;;
    data.sql) echo data_sha256 ;;
    functions.sql) echo functions_sha256 ;;
    fingerprint.txt) echo fingerprint_sha256 ;;
    *) echo '' ;;
  esac
}
for file in schema.sql data.sql functions.sql fingerprint.txt; do
  keyname="$(manifest_key "$file")"
  expected="$(sed -n "s/^${keyname}=//p" "$BACKUP/MANIFEST")"
  if [ -n "$expected" ]; then
    actual="$(shasum -a 256 "$BACKUP/$file" | awk '{print $1}')"
    if [ "$expected" != "$actual" ]; then
      echo "[restore] FAILED: $file does not match its manifest hash" >&2
      exit 1
    fi
  fi
done

# 2. Preflight: nothing outside the Geegle scope may depend on Geegle objects.
if ! psql_db -At -F '|' >"$BACKUP/preflight.txt" <<'SQL'
select 'view', c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relkind in ('v','m')
  and c.relname not like 'geegle\_%'
  and pg_get_viewdef(c.oid) like '%geegle\_%'
union all
select 'policy', tablename || '.' || policyname from pg_policies
where schemaname='public' and tablename not like 'geegle\_%'
  and (coalesce(qual,'') like '%geegle\_%' or coalesce(with_check,'') like '%geegle\_%')
union all
select 'trigger', c.relname || '.' || t.tgname from pg_trigger t
join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname not like 'geegle\_%' and not t.tgisinternal
  and t.tgfoid in (select p.oid from pg_proc p where p.proname like 'geegle\_%')
union all
select 'foreign_key', conrelid::regclass::text || '.' || conname from pg_constraint
where contype='f' and connamespace='public'::regnamespace
  and conrelid::regclass::text not like 'geegle\_%'
  and confrelid::regclass::text like 'geegle\_%';
SQL
then
  echo "[restore] FAILED preflight query" >&2
  exit 1
fi
if [ -s "$BACKUP/preflight.txt" ]; then
  echo "[restore] REFUSED: non-Geegle objects depend on Geegle objects:" >&2
  cat "$BACKUP/preflight.txt" >&2
  exit 1
fi

# 3. Replace only when explicitly asked.
if [ "$MODE" = "--replace" ]; then
  if ! psql_db <<'SQL'
do $run10$
declare r record;
begin
  -- Views first, then functions, then tables (which own sequences, indexes,
  -- triggers and policies). Nothing outside public.geegle_* is named.
  for r in select c.relname, c.relkind from pg_class c
           join pg_namespace n on n.oid = c.relnamespace
           where n.nspname='public' and c.relname like 'geegle\_%'
             and c.relkind in ('v','m') loop
    execute format('drop %s if exists public.%I cascade',
      case r.relkind when 'v' then 'view' else 'materialized view' end, r.relname);
  end loop;
  for r in select p.proname, pg_get_function_identity_arguments(p.oid) as args, p.prokind
           from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname='public' and p.proname like 'geegle\_%' loop
    execute format('drop %s if exists public.%I(%s) cascade',
      case r.prokind when 'p' then 'procedure' when 'a' then 'aggregate' else 'function' end,
      r.proname, r.args);
  end loop;
  for r in select tablename from pg_tables
           where schemaname='public' and tablename like 'geegle\_%' loop
    execute format('drop table if exists public.%I cascade', r.tablename);
  end loop;
  for r in select sequencename from pg_sequences
           where schemaname='public' and sequencename like 'geegle\_%' loop
    execute format('drop sequence if exists public.%I cascade', r.sequencename);
  end loop;
end
$run10$;
SQL
  then
    echo "[restore] FAILED dropping the Geegle scope" >&2
    exit 1
  fi
else
  # Additive mode is only safe into a database with no Geegle objects left.
  remaining="$(psql_db -At -c "select count(*) from pg_tables where schemaname='public' and tablename like 'geegle\\_%'")"
  if [ "${remaining:-1}" != "0" ]; then
    echo "[restore] REFUSED: target still has $remaining Geegle tables; pass --replace" >&2
    exit 1
  fi
fi

# 4. Restore in dependency order. Functions come first because table
#    definitions carry triggers and policies that name them; body validation is
#    disabled only while creating them, since the tables they reference do not
#    exist yet. Tables and data follow, then validation is normal again.
{ echo 'set check_function_bodies = off;'; cat "$BACKUP/functions.sql"; } \
  | psql_db -f - || { echo "[restore] FAILED functions" >&2; exit 1; }
psql_db -f - <"$BACKUP/schema.sql" || { echo "[restore] FAILED schema" >&2; exit 1; }
# COPY runs with triggers suppressed for this session so foreign keys do not
# depend on dump order and audit triggers do not rewrite restored values. The
# role is restored to `origin` before the session ends.
{ echo 'set session_replication_role = replica;'; cat "$BACKUP/data.sql"; echo 'set session_replication_role = origin;'; } \
  | psql_db -f - || { echo "[restore] FAILED data" >&2; exit 1; }

# Migration ledger. The backup is authoritative for the Run 10 numbering range
# (0001-0099) only: a committed migration writes a ledger row, so rolling it
# back must remove that row as well or the fingerprint cannot match. Rows
# outside the range belong to the hosting platform or the unrelated application
# and are never touched.
if [ -s "$BACKUP/ledger.tsv" ]; then
  LEDGER_SQL="$(mktemp)"
  {
    echo 'create temp table run10_ledger_restore (version text primary key, name text);'
    awk -F'|' '$1 ~ /^00[0-9][0-9]$/ { gsub(/\047/, "\047\047", $2); printf "insert into run10_ledger_restore (version, name) values (\047%s\047, \047%s\047);\n", $1, $2 }' "$BACKUP/ledger.tsv"
    echo "delete from supabase_migrations.schema_migrations m where m.version ~ '^00[0-9]{2}\$' and not exists (select 1 from run10_ledger_restore r where r.version = m.version);"
    echo 'insert into supabase_migrations.schema_migrations (version, name) select version, name from run10_ledger_restore on conflict (version) do update set name = excluded.name;'
    echo 'drop table run10_ledger_restore;'
  } >"$LEDGER_SQL"
  if ! psql_db -f - <"$LEDGER_SQL"; then
    rm -f "$LEDGER_SQL"
    echo "[restore] FAILED migration ledger" >&2
    exit 1
  fi
  rm -f "$LEDGER_SQL"
fi

# Publication membership (global object, not part of the table dump).
if [ -s "$BACKUP/realtime.sql" ]; then
  psql_db -f - <"$BACKUP/realtime.sql" || { echo "[restore] FAILED realtime membership" >&2; exit 1; }
fi

# 5. Optional storage contents (only when the backup captured them).
if [ -d "$BACKUP/storage" ] && [ -n "${STORAGE_URL:-}" ] && [ -n "${SERVICE_KEY:-}" ]; then
  if ! node "$(dirname "$0")/storage-backup.mjs" restore \
      --url "$STORAGE_URL" --key "$SERVICE_KEY" --dir "$BACKUP" >>"$BACKUP/restore-storage.log" 2>&1; then
    echo "[restore] FAILED storage restore; see $BACKUP/restore-storage.log" >&2
    exit 1
  fi
fi

# 6. Prove the target matches the backup exactly.
if ! docker exec -i "$DB_CONTAINER" psql -U "$DB_USER" -d "$DB" -At \
  -f - <"$(dirname "$0")/fingerprint.sql" >"$BACKUP/fingerprint-after.txt" 2>"$BACKUP/fingerprint-after.err"; then
  echo "[restore] FAILED fingerprint after restore:" >&2
  cat "$BACKUP/fingerprint-after.err" >&2
  exit 1
fi

if ! diff -u "$BACKUP/fingerprint.txt" "$BACKUP/fingerprint-after.txt" >"$BACKUP/fingerprint.diff"; then
  echo "[restore] FAILED: restored fingerprint differs; see $BACKUP/fingerprint.diff" >&2
  head -40 "$BACKUP/fingerprint.diff" >&2
  exit 1
fi

echo "[restore] OK fingerprint matches the backup"
