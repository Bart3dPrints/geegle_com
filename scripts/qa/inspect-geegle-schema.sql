-- Geegle read-only schema inspection.
--
-- Run this against the production project with a role that can read catalogs but
-- cannot write (the Supabase read-only/postgres role is fine):
--
--   psql "$PRODUCTION_DATABASE_URL" -X -v ON_ERROR_STOP=1 \
--     -f scripts/qa/inspect-geegle-schema.sql > geegle-production-inventory.txt 2>&1
--
-- The session itself is READ ONLY: every statement below is a SELECT, and the
-- transaction is opened with BEGIN READ ONLY so a mistake cannot commit data.
-- It contains no credentials and can be attached to the handover unchanged.
\pset pager off
\pset format aligned
\pset border 2
\pset null '(null)'
\echo '== session =='
select current_database() as database, current_user as role, version() as server,
       current_setting('transaction_read_only') as read_only;
begin read only;

\echo '== migration history =='
select to_regclass('supabase_migrations.schema_migrations') is not null as history_exists;
select version, name
  from supabase_migrations.schema_migrations
 order by version;

\echo '== extension presence =='
select extname, extversion, n.nspname as schema
  from pg_extension e join pg_namespace n on n.oid = e.extnamespace
 order by extname;

\echo '== geegle tables: RLS, policies, direct grants =='
select c.relname as table_name,
       c.relrowsecurity as rls_enabled,
       c.relforcerowsecurity as rls_forced,
       (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as policies,
       has_table_privilege('anon', c.oid, 'select') as anon_select,
       has_table_privilege('authenticated', c.oid, 'select') as authenticated_select,
       has_table_privilege('authenticated', c.oid, 'insert,update,delete') as authenticated_write
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname like 'geegle\_%' and c.relkind = 'r'
 order by c.relname;

\echo '== geegle functions: definer, search_path, execute grants =='
select p.proname,
       pg_get_function_identity_arguments(p.oid) as arguments,
       p.prosecdef as security_definer,
       p.proconfig as settings,
       has_function_privilege('anon', p.oid, 'execute') as anon_execute,
       has_function_privilege('authenticated', p.oid, 'execute') as authenticated_execute
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname like 'geegle\_%'
 order by p.proname, arguments;

\echo '== policies on geegle tables =='
select tablename, policyname, cmd, roles, qual, with_check
  from pg_policies
 where schemaname = 'public' and tablename like 'geegle\_%'
 order by tablename, policyname;

\echo '== realtime publication membership =='
select schemaname, tablename
  from pg_publication_tables
 where pubname = 'supabase_realtime' and schemaname = 'public'
 order by tablename;

\echo '== triggers on geegle tables =='
select c.relname as table_name, t.tgname, pg_get_triggerdef(t.oid) as definition
  from pg_trigger t join pg_class c on c.oid = t.tgrelid
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname like 'geegle\_%' and not t.tgisinternal
 order by c.relname, t.tgname;

\echo '== chat and notification columns =='
select table_name, ordinal_position, column_name, data_type, is_nullable, column_default
  from information_schema.columns
 where table_schema = 'public'
   and table_name in ('geegle_messages','geegle_conversations','geegle_conversation_members',
                      'geegle_notifications','geegle_message_receipts','geegle_friend_requests')
 order by table_name, ordinal_position;

\echo '== constraints on geegle tables =='
select c.relname as table_name, con.conname, con.contype, pg_get_constraintdef(con.oid) as definition
  from pg_constraint con join pg_class c on c.oid = con.conrelid
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname like 'geegle\_%'
 order by c.relname, con.conname;

\echo '== indexes on geegle tables =='
select tablename, indexname, indexdef
  from pg_indexes
 where schemaname = 'public' and tablename like 'geegle\_%'
 order by tablename, indexname;

\echo '== storage buckets =='
select id, name, public, file_size_limit, allowed_mime_types from storage.buckets order by id;

\echo '== storage policies for geegle buckets =='
select policyname, cmd, roles, qual, with_check
  from pg_policies
 where schemaname = 'storage' and tablename = 'objects'
 order by policyname;

\echo '== cron jobs (if pg_cron is installed) =='
select case when to_regclass('cron.job') is null then 'pg_cron not installed'
            else (select string_agg(jobname || ' :: ' || schedule, E'\n' order by jobname) from cron.job) end as jobs;

rollback;
\echo '== inspection complete (transaction rolled back; nothing written) =='