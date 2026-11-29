#!/usr/bin/env bash
# Run 4.3B live database verification.
#
# Creates a throwaway database inside a PostgreSQL container, applies every
# migration from supabase/migrations in order, then runs the assertions in
# run43b-live-db-check.sql as three independent accounts. Nothing is written to
# any existing database: the target database is dropped and recreated first.
#
# Usage:
#   CONTAINER=supabase_db_geegle ./scripts/qa/run43b-live-db-check.sh
#
# Requirements: a running PostgreSQL container whose image provides the auth
# schema helpers used by Supabase (auth.uid() reads request.jwt.claim.sub).
set -euo pipefail
CONTAINER="${CONTAINER:?set CONTAINER to the running postgres container name}"
DB="${DB:-geegle_run43b}"
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"

docker exec "$CONTAINER" psql -U postgres -c "drop database if exists $DB with (force);" >/dev/null
docker exec "$CONTAINER" psql -U postgres -c "create database $DB;" >/dev/null

docker exec -i "$CONTAINER" psql -U postgres -d "$DB" -v ON_ERROR_STOP=1 -q <<'SQL' >/dev/null
-- Minimal stand-in for the Supabase auth schema used by the migrations.
create schema if not exists auth;
create extension if not exists pgcrypto;
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique,
  encrypted_password text,
  created_at timestamptz not null default now(),
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  email_confirmed_at timestamptz
);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
create or replace function auth.role() returns text language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'anon')
$$;
SQL

for migration in "$ROOT"/supabase/migrations/*.sql; do
  echo "applying $(basename "$migration")"
  docker exec -i "$CONTAINER" psql -U postgres -d "$DB" -v ON_ERROR_STOP=1 -q < "$migration" >/dev/null
done

docker exec -i "$CONTAINER" psql -U postgres -d "$DB" -v ON_ERROR_STOP=1 -q \
  < "$HERE/run43b-live-db-check.sql"
echo "ALL LIVE DATABASE CHECKS PASSED"
