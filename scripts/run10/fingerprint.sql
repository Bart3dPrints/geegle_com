-- Run 10: canonical Geegle-scoped fingerprint.
--
-- Every line is stable across a dump/restore and across a clean install, so two
-- databases can be compared with `diff`. Only public.geegle_* objects, their
-- grants, the Geegle realtime membership and the Geegle migration ledger rows
-- are included. Unrelated objects are represented only by their names, which
-- proves a rollout left them alone without copying their contents.
--
-- Usage (inside the database container):
--   psql -U postgres -d <db> -At -f fingerprint.sql
--
-- `\gexec` is used for per-table row digests, which cannot be expressed in one
-- static query. The generated queries are emitted in table-name order.

\set QUIET on
\pset tuples_only on
\pset format unaligned
\pset fieldsep '|'
\set ON_ERROR_STOP on

set search_path = public, storage;
set client_min_messages = warning;

select 'fingerprint_version|1';

-- Table data: row count and a digest of every row's text form. `order by x`
-- makes the digest independent of physical order.
select format(
  'select %L || ''|'' || count(*)::text || ''|'' || coalesce(md5(string_agg(x, E''\n'' order by x)), ''empty'') from (select t::text as x from public.%I t) s;',
  'table:' || tablename,
  tablename
)
from pg_tables
where schemaname = 'public' and tablename like 'geegle\_%'
order by tablename
\gexec

-- Sequences owned by Geegle tables: definition and current value.
select 'sequence|' || c.relname || '|' || s.seqstart || '|' || s.seqincrement
  || '|' || s.seqmin || '|' || s.seqmax || '|' || s.seqcache || '|' || s.seqcycle
from pg_sequence s
join pg_class c on c.oid = s.seqrelid
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname like 'geegle\_%'
order by 1;

select format(
  'select %L || ''|last_value|'' || coalesce(last_value::text, ''never'') from public.%I;',
  'sequence:' || sequencename, sequencename
)
from pg_sequences
where schemaname = 'public' and sequencename like 'geegle\_%'
order by sequencename
\gexec

-- Functions: identity, owner, security attributes, sorted ACL and body digest.
select 'function|' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')'
  || '|' || pg_get_userbyid(p.proowner)
  || '|' || p.prosecdef::text
  || '|' || coalesce(array_to_string(p.proconfig, ','), '-')
  -- A NULL proacl and an explicit ACL equal to the type default mean the same
  -- thing. The restore writes the explicit form, so both are reported as
  -- `default` and a real grant change still shows up.
  || '|' || case
       when p.proacl is null
         or (select string_agg(a::text, ',' order by a::text) from unnest(p.proacl) a)
          = (select string_agg(a::text, ',' order by a::text) from unnest(acldefault('f', p.proowner)) a)
       then 'default'
       else (select string_agg(a::text, ',' order by a::text) from unnest(p.proacl) a)
     end
  || '|' || md5(pg_get_functiondef(p.oid))
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname like 'geegle\_%'
order by 1;

-- Table, view and sequence grants (function grants are in the line above).
select 'relation_acl|' || c.relname || '|' || c.relkind::text
  || '|' || case
       when c.relacl is null
         or (select string_agg(a::text, ',' order by a::text) from unnest(c.relacl) a)
          = (select string_agg(a::text, ',' order by a::text) from unnest(acldefault(
              case c.relkind when 'S' then 's'::"char" when 'v' then 'v'::"char" else 'r'::"char" end,
              c.relowner)) a)
       then 'default'
       else (select string_agg(a::text, ',' order by a::text) from unnest(c.relacl) a)
     end
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname like 'geegle\_%'
  and c.relkind in ('r', 'v', 'm', 'S', 'p')
order by 1;

-- Row-level security: enabled/forced state and every policy.
select 'rls|' || c.relname || '|' || c.relrowsecurity || '|' || c.relforcerowsecurity
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname like 'geegle\_%' and c.relkind = 'r'
order by 1;

select 'policy|' || tablename || '|' || policyname || '|' || permissive || '|' || cmd
  || '|' || (select string_agg(r::text, ',' order by r::text) from unnest(roles) r)
  || '|' || coalesce(qual, '-') || '|' || coalesce(with_check, '-')
from pg_policies
where schemaname = 'public' and tablename like 'geegle\_%'
order by 1;

-- Triggers (user triggers only; internal FK triggers are implied by constraints).
select 'trigger|' || c.relname || '|' || t.tgname || '|' || pg_get_triggerdef(t.oid)
from pg_trigger t
join pg_class c on c.oid = t.tgrelid
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname like 'geegle\_%' and not t.tgisinternal
order by 1;

-- Constraints and indexes.
select 'constraint|' || conrelid::regclass::text || '|' || conname || '|' || pg_get_constraintdef(oid)
from pg_constraint
where connamespace = 'public'::regnamespace
  and conrelid::regclass::text like 'geegle\_%'
order by 1;

select 'index|' || tablename || '|' || indexname || '|' || indexdef
from pg_indexes
where schemaname = 'public' and tablename like 'geegle\_%'
order by 1;

-- Realtime membership for Geegle tables.
select 'realtime|' || pubname || '|' || tablename
  || '|' || coalesce(array_to_string(attnames, ','), '-')
from pg_publication_tables
where tablename like 'geegle\_%'
order by 1;

-- Migration ledger. All rows are included: an unrelated project may add rows,
-- and the rehearsal must be able to prove they were left untouched.
select 'ledger|' || version || '|' || coalesce(name, '-')
from supabase_migrations.schema_migrations
order by version;

-- Unrelated surface: names only, so a restore or rollout can prove it did not
-- touch another application that shares the schema.
select 'unrelated_table|' || tablename
from pg_tables
where schemaname = 'public' and tablename not like 'geegle\_%'
order by tablename;

select 'unrelated_function|' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')'
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname not like 'geegle\_%'
order by 1;

-- Storage metadata for Geegle buckets. Contents are backed up separately by
-- storage-backup.mjs; this records what must exist after a restore.
select 'storage_object|' || bucket_id || '|' || name
  || '|' || coalesce(metadata->>'size', '-')
  || '|' || coalesce(metadata->>'mimetype', '-')
from storage.objects
where bucket_id like 'geegle-%'
order by bucket_id, name;
