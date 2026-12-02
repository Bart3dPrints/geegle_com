-- Normalized schema fingerprint for the Run 8.1 reconciliation rehearsal.
-- Emits one line per Geegle object so two databases can be compared with a
-- plain `diff` instead of eyeballing counts.

select line from (
  select 'T ' || t.table_name as line
  from information_schema.tables t
  where t.table_schema = 'public' and t.table_name like 'geegle\_%'

  union all
  select 'C ' || c.table_name || '.' || c.column_name || ' ' || c.data_type
         || ' ' || c.is_nullable
         || ' ' || coalesce(c.column_default, '')
  from information_schema.columns c
  where c.table_schema = 'public' and c.table_name like 'geegle\_%'

  union all
  select 'K ' || con.conrelid::regclass::text || ' ' || con.conname || ' ' || pg_get_constraintdef(con.oid)
  from pg_constraint con
  where con.connamespace = 'public'::regnamespace
    and con.conrelid::regclass::text like 'geegle\_%'

  union all
  select 'I ' || i.tablename || ' ' || i.indexname || ' ' || i.indexdef
  from pg_indexes i
  where i.schemaname = 'public' and i.tablename like 'geegle\_%'

  union all
  select 'G ' || c.relname || ' ' || t.tgname || ' ' || pg_get_triggerdef(t.oid)
  from pg_trigger t
  join pg_class c on c.oid = t.tgrelid
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname like 'geegle\_%' and not t.tgisinternal

  union all
  select 'F ' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')'
         || ' secdef=' || p.prosecdef
         || ' ret=' || pg_get_function_result(p.oid)
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'

  union all
  select 'P ' || c.relname || ' ' || pol.polname || ' ' || pol.polcmd::text
         || ' ' || coalesce(pg_get_expr(pol.polqual, pol.polrelid), '')
         || ' ' || coalesce(pg_get_expr(pol.polwithcheck, pol.polrelid), '')
  from pg_policy pol
  join pg_class c on c.oid = pol.polrelid
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname like 'geegle\_%'
) s
order by line;
