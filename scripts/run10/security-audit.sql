-- Run 10: security audit.
--
--   docker exec -i <db-container> psql -U postgres -d <db> -q -At -f - < security-audit.sql
--
-- Emits `PASS|check|detail` or `FAIL|check|detail` lines. Any FAIL line means
-- the database must not be released. Read-only except for the two-account
-- isolation block, which runs inside a transaction and rolls back.
--
-- The isolation block uses two fixture users and the rows the production-shaped
-- fixture already created; it never invents a "test passed" state by writing
-- data outside a transaction.

\set QUIET on
\pset tuples_only on
\pset format unaligned
\pset fieldsep '|'
\set ON_ERROR_STOP on

--------------------------------------------------------------------------------
-- 1. Function grants
--------------------------------------------------------------------------------

-- No Geegle function may be executable through PUBLIC.
select 'FAIL|public_execute|' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')'
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname like 'geegle\_%'
  and has_function_privilege('public', p.oid, 'EXECUTE');
select 'PASS|public_execute|no Geegle function is executable by PUBLIC'
where not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'geegle\_%'
    and has_function_privilege('public', p.oid, 'EXECUTE'));

-- The anonymous surface is exactly the three documented entry points.
select 'FAIL|anon_execute|' || p.proname
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname like 'geegle\_%'
  and has_function_privilege('anon', p.oid, 'EXECUTE')
  and p.proname not in ('geegle_verify_entry_password', 'geegle_visitor_count', 'geegle_confirm_synthetic_email');
select 'PASS|anon_execute|anonymous surface limited to entry gate, visitor count and signup confirmation'
where not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'geegle\_%'
    and has_function_privilege('anon', p.oid, 'EXECUTE')
    and p.proname not in ('geegle_verify_entry_password', 'geegle_visitor_count', 'geegle_confirm_synthetic_email'));

-- Catalog-derived trigger coverage. The fixed name list above can drift (it
-- missed four trigger functions until 0028); no trigger-only function may be
-- callable by a client, whatever its name.
select 'FAIL|trigger_functions_closed|' || p.oid::regprocedure::text
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname like 'geegle\_%'
  and p.prorettype = 'trigger'::regtype
  -- The signup confirmation hook is one of the three documented anon entries.
  and p.proname <> 'geegle_confirm_synthetic_email'
  and (has_function_privilege('anon', p.oid, 'EXECUTE')
       or has_function_privilege('authenticated', p.oid, 'EXECUTE'));
select 'PASS|trigger_functions_closed|no trigger-only function is executable by anon or authenticated'
where not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'geegle\_%'
    and p.prorettype = 'trigger'::regtype
    and p.proname <> 'geegle_confirm_synthetic_email'
    and (has_function_privilege('anon', p.oid, 'EXECUTE')
         or has_function_privilege('authenticated', p.oid, 'EXECUTE')));

-- Every authenticated client RPC the frontend calls must be executable.
select 'FAIL|client_rpc_grant|' || name
from unnest(array[
  'geegle_active_sessions','geegle_add_collection_member','geegle_change_username','geegle_chat_prefs',
  'geegle_chat_send','geegle_chat_send_image','geegle_chat_set_prefs','geegle_clear_rating',
  'geegle_create_collection','geegle_delete_collection','geegle_deleted_items','geegle_game_rating_summary',
  'geegle_is_manager','geegle_is_moderator','geegle_list_collections','geegle_list_social',
  'geegle_manager_account_search','geegle_manager_clear_restriction','geegle_manager_delete_account',
  'geegle_manager_remove_friendship','geegle_manager_reports','geegle_manager_resolve_server_report',
  'geegle_manager_restrict','geegle_my_ratings','geegle_my_server_reports','geegle_notification_mark',
  'geegle_notifications','geegle_notifications_mark_all','geegle_notifications_mark_conversation',
  'geegle_notifications_unread','geegle_presence_online','geegle_presence_ping','geegle_profile',
  'geegle_profile_card','geegle_purge_deleted','geegle_rate_game','geegle_record_deletion',
  'geegle_remove_collection_member','geegle_report_server','geegle_reset_game_save','geegle_restore_collection',
  'geegle_restore_deleted','geegle_set_avatar','geegle_set_collection_games','geegle_update_collection',
  'geegle_update_profile','geegle_verify_entry_password','geegle_visitor_count'
]) as name
where not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = name
    and has_function_privilege('authenticated', p.oid, 'EXECUTE'));
select 'PASS|client_rpc_grant|every frontend RPC is executable by authenticated where the function exists'
where not exists (
  select 1 from unnest(array[
    'geegle_active_sessions','geegle_add_collection_member','geegle_change_username','geegle_chat_prefs',
    'geegle_chat_send','geegle_chat_send_image','geegle_chat_set_prefs','geegle_clear_rating',
    'geegle_create_collection','geegle_delete_collection','geegle_deleted_items','geegle_game_rating_summary',
    'geegle_is_manager','geegle_is_moderator','geegle_list_collections','geegle_list_social',
    'geegle_manager_account_search','geegle_manager_clear_restriction','geegle_manager_delete_account',
    'geegle_manager_remove_friendship','geegle_manager_reports','geegle_manager_resolve_server_report',
    'geegle_manager_restrict','geegle_my_ratings','geegle_my_server_reports','geegle_notification_mark',
    'geegle_notifications','geegle_notifications_mark_all','geegle_notifications_mark_conversation',
    'geegle_notifications_unread','geegle_presence_online','geegle_presence_ping','geegle_profile',
    'geegle_profile_card','geegle_purge_deleted','geegle_rate_game','geegle_record_deletion',
    'geegle_remove_collection_member','geegle_report_server','geegle_reset_game_save','geegle_restore_collection',
    'geegle_restore_deleted','geegle_set_avatar','geegle_set_collection_games','geegle_update_collection',
    'geegle_update_profile','geegle_verify_entry_password','geegle_visitor_count'
  ]) as name
  where not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = name
      and has_function_privilege('authenticated', p.oid, 'EXECUTE')));

-- Maintenance, trigger and helper functions that were explicitly revoked from
-- authenticated must stay revoked. 0026 preserves each function's real
-- privilege; this check proves it did not blanket-grant them back.
select 'FAIL|service_only_execute|' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')'
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname like 'geegle\_%'
  and p.proname in (
    'geegle_touch_updated_at','geegle_require_uid','geegle_rate_limit','geegle_pair_lock',
    'geegle_tg_refresh_forwarded_from_message','geegle_tg_refresh_forwarded_from_hide',
    'geegle_enforce_recovery_window','geegle_purge_expired_library',
    'geegle_purge_expired_deleted','geegle_purge_expired_game_save_snapshots',
    'geegle_purge_chat_attachments','geegle_snapshot_set_window','geegle_release_attachment',
    'geegle_claim_attachment_releases','geegle_refuse_pending_attachment_reuse',
    'geegle_handle_new_user','geegle_is_blocked','geegle_notification_allowed',
    'geegle_notify_mentions','geegle_purge_expired_public','geegle_push_notification',
    'geegle_require_moderation_reader','geegle_tg_notify_friend_request',
    'geegle_tg_notify_login','geegle_tg_notify_message')
  and has_function_privilege('authenticated', p.oid, 'EXECUTE');
select 'PASS|service_only_execute|maintenance and trigger functions stay closed to authenticated'
where not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'geegle\_%'
    and p.proname in (
      'geegle_touch_updated_at','geegle_require_uid','geegle_rate_limit','geegle_pair_lock',
      'geegle_tg_refresh_forwarded_from_message','geegle_tg_refresh_forwarded_from_hide',
      'geegle_enforce_recovery_window','geegle_purge_expired_library',
      'geegle_purge_expired_deleted','geegle_purge_expired_game_save_snapshots',
      'geegle_purge_chat_attachments','geegle_snapshot_set_window','geegle_release_attachment',
      'geegle_claim_attachment_releases','geegle_refuse_pending_attachment_reuse',
      'geegle_handle_new_user','geegle_is_blocked','geegle_notification_allowed',
      'geegle_notify_mentions','geegle_purge_expired_public','geegle_push_notification',
      'geegle_require_moderation_reader','geegle_tg_notify_friend_request',
      'geegle_tg_notify_login','geegle_tg_notify_message')
    and has_function_privilege('authenticated', p.oid, 'EXECUTE'));

--------------------------------------------------------------------------------
-- 2. SECURITY DEFINER hygiene
--------------------------------------------------------------------------------

-- Every SECURITY DEFINER function must pin search_path. An empty search_path is
-- an explicit, safe pin; a missing one inherits the caller's path.
select 'FAIL|definer_search_path|' || p.proname
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname like 'geegle\_%'
  and p.prosecdef
  and (p.proconfig is null or not exists (
    select 1 from unnest(p.proconfig) c where c like 'search_path=%'));
select 'PASS|definer_search_path|every SECURITY DEFINER function pins search_path'
where not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'geegle\_%'
    and p.prosecdef
    and (p.proconfig is null or not exists (
      select 1 from unnest(p.proconfig) c where c like 'search_path=%')));

-- Owners must be trusted roles, never a client role.
select 'FAIL|function_owner|' || p.proname || ' owned by ' || pg_get_userbyid(p.proowner)
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname like 'geegle\_%'
  and pg_get_userbyid(p.proowner) not in ('postgres', 'supabase_admin');
select 'PASS|function_owner|every Geegle function is owned by a trusted role'
where not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'geegle\_%'
    and pg_get_userbyid(p.proowner) not in ('postgres', 'supabase_admin'));

--------------------------------------------------------------------------------
-- 3. Row-level security
--------------------------------------------------------------------------------

select 'FAIL|rls_disabled|' || c.relname
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'geegle\_%'
  and not c.relrowsecurity;
select 'PASS|rls_enabled|every Geegle table has row-level security enabled'
where not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'geegle\_%'
    and not c.relrowsecurity);

-- anon must hold no table privilege on Geegle tables.
select 'FAIL|anon_table_grant|' || c.relname
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'v') and c.relname like 'geegle\_%'
  and has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE');
select 'PASS|anon_table_grant|anon holds no privilege on Geegle tables'
where not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'v') and c.relname like 'geegle\_%'
    and has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE'));

--------------------------------------------------------------------------------
-- 4. Storage
--------------------------------------------------------------------------------

-- Geegle buckets stay private.
select 'FAIL|storage_bucket_public|' || name
from storage.buckets where name like 'geegle-%' and public;
select 'PASS|storage_bucket_private|every Geegle bucket is private'
where not exists (select 1 from storage.buckets where name like 'geegle-%' and public);

-- No policy may grant a manager or moderator broad SELECT on storage.objects:
-- that would expose every private picture. Only uploader-prefix and site-asset
-- policies exist.
select 'FAIL|storage_policy_manager|' || policyname
from pg_policies
where schemaname = 'storage' and tablename = 'objects'
  and (coalesce(qual, '') like '%manager%' or coalesce(qual, '') like '%moderator%');
select 'PASS|storage_policy_manager|no storage policy names a manager or moderator'
where not exists (
  select 1 from pg_policies
  where schemaname = 'storage' and tablename = 'objects'
    and (coalesce(qual, '') like '%manager%' or coalesce(qual, '') like '%moderator%'));

-- Every Geegle storage policy must be scoped to its bucket.
select 'FAIL|storage_policy_unscoped|' || policyname
from pg_policies
where schemaname = 'storage' and tablename = 'objects'
  and policyname like 'geegle%'
  and coalesce(qual, '') || coalesce(with_check, '') not like '%bucket_id%';
select 'PASS|storage_policy_scoped|every Geegle storage policy is bucket-scoped'
where not exists (
  select 1 from pg_policies
  where schemaname = 'storage' and tablename = 'objects'
    and policyname like 'geegle%'
    and coalesce(qual, '') || coalesce(with_check, '') not like '%bucket_id%');

--------------------------------------------------------------------------------
-- 5. Two-account isolation (transactional, rolled back)
--------------------------------------------------------------------------------

begin;

do $run10_rls$
declare
  v_a uuid;
  v_b uuid;
  v_own int;
  v_foreign int;
  v_anon int;
  v_manager_error boolean := false;
begin
  -- Any two real accounts; the assertions do not depend on their names, so the
  -- same audit runs on the production-shaped fixture and on the live QA stack.
  select id into v_a from auth.users order by created_at, id limit 1;
  select id into v_b from auth.users order by created_at, id offset 1 limit 1;

  if v_a is null or v_b is null then
    raise notice 'RUN10FAIL|rls_fixture|fewer than two fixture users';
    return;
  end if;

  -- Ensure each identity owns one save, inside the transaction only.
  insert into public.geegle_game_saves (user_id, game_id, save_key, save_data)
  values (v_a, 'run10-isolation-a', 'default', '{"v":1}'::jsonb)
  on conflict do nothing;
  insert into public.geegle_game_saves (user_id, game_id, save_key, save_data)
  values (v_b, 'run10-isolation-b', 'default', '{"v":2}'::jsonb)
  on conflict do nothing;

  perform set_config('request.jwt.claims', json_build_object('sub', v_a::text)::text, true);
  set local role authenticated;

  select count(*) into v_own from public.geegle_game_saves where game_id = 'run10-isolation-a';
  select count(*) into v_foreign from public.geegle_game_saves
    where game_id = 'run10-isolation-b' and user_id <> auth.uid();

  if v_own = 1 then
    raise notice 'RUN10PASS|rls_own_rows|account A reads its own save';
  else
    raise notice 'RUN10FAIL|rls_own_rows|account A read % of its own saves', v_own;
  end if;
  if v_foreign = 0 then
    raise notice 'RUN10PASS|rls_foreign_rows|account A cannot read account B''s save';
  else
    raise notice 'RUN10FAIL|rls_foreign_rows|account A read % foreign row(s)', v_foreign;
  end if;

  -- A non-manager must not obtain manager data through the manager RPC.
  begin
    perform * from public.geegle_manager_reports();
  exception when others then
    v_manager_error := true;
  end;
  if v_manager_error then
    raise notice 'RUN10PASS|manager_escalation|manager RPC refused a non-manager';
  else
    raise notice 'RUN10FAIL|manager_escalation|manager RPC did not refuse a non-manager';
  end if;

  reset role;
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
  begin
    select count(*) into v_anon from public.geegle_messages;
    raise notice 'RUN10FAIL|anon_table_access|anon read % message row(s)', v_anon;
  exception when insufficient_privilege then
    raise notice 'RUN10PASS|anon_table_access|anon cannot read Geegle tables';
  end;

  reset role;
end
$run10_rls$;

rollback;

-- The isolation notices are emitted as `NOTICE:  RUN10PASS|...`; the runner
-- greps them and maps anything that is not RUN10PASS to a failure.
