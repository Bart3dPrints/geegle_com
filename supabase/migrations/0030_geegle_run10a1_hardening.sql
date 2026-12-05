-- Run 10A.1 audit 1: close the remaining trigger grants and make the
-- moderation reason a server invariant.
--
-- The privilege review found four trigger-only functions that still granted
-- EXECUTE to `authenticated` (and therefore inherited the default PUBLIC
-- grant). PostgREST does not expose trigger-returning functions, so there was
-- no live request path, but the grant contradicted the service-only model and
-- made the security audit's PASS line inaccurate. Triggers do not need a
-- caller grant, so close them here.
--
-- The same review found that `geegle_manager_unsend_message` accepted a null,
-- empty or whitespace reason and stored an empty audit reason. The browser
-- dialog already requires one, but the RPC is directly callable, so the server
-- must enforce it too. A reason is required; there is no generic fallback.

revoke all on function public.geegle_revision_game_save() from public, anon, authenticated;
grant execute on function public.geegle_revision_game_save() to service_role;

revoke all on function public.geegle_guard_forwarded_attachment() from public, anon, authenticated;
grant execute on function public.geegle_guard_forwarded_attachment() to service_role;

revoke all on function public.geegle_tg_friendship_requires_no_block() from public, anon, authenticated;
grant execute on function public.geegle_tg_friendship_requires_no_block() to service_role;

revoke all on function public.geegle_tg_request_requires_no_block() from public, anon, authenticated;
grant execute on function public.geegle_tg_request_requires_no_block() to service_role;

create or replace function public.geegle_manager_unsend_message(
  p_message uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_manager();
  v_msg public.geegle_messages%rowtype;
  v_path text;
  v_reason text := left(nullif(btrim(coalesce(p_reason, '')), ''), 500);
begin
  if v_reason is null then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;

  select * into v_msg from public.geegle_messages where id = p_message for update;
  if not found then
    raise exception 'message_not_found' using errcode = 'P0001';
  end if;
  if v_msg.author_id = v_uid then
    -- Their own message: the ordinary unsend path applies, not moderation.
    raise exception 'own_message' using errcode = 'P0001';
  end if;
  if v_msg.moderated_at is not null then
    return jsonb_build_object('status', 'moderated', 'attachmentPath', null);
  end if;

  v_path := v_msg.attachment_path;

  update public.geegle_messages
    set body = '',
        moderated_at = now(),
        moderated_by = v_uid,
        moderation_reason = v_reason
    where id = p_message;

  insert into public.geegle_moderation_actions (moderator_id, action, target_user, target_message, reason)
  values (v_uid, 'remove_message', v_msg.author_id, p_message, v_reason);

  return jsonb_build_object('status', 'moderated', 'attachmentPath', v_path);
end;
$$;

revoke all on function public.geegle_manager_unsend_message(uuid, text) from public, anon;
grant execute on function public.geegle_manager_unsend_message(uuid, text) to authenticated;

-- Assert the model this migration claims to establish. A database that still
-- has a client-executable trigger function must fail the migration rather than
-- report a state the audit will contradict.
do $run10a1_assert$
declare
  v_open text;
begin
  select string_agg(p.oid::regprocedure::text, ', ')
    into v_open
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and p.proname like 'geegle\_%'
     and p.prorettype = 'trigger'::regtype
     -- The signup confirmation hook is a documented anonymous entry point.
     and p.proname <> 'geegle_confirm_synthetic_email'
     and (
       has_function_privilege('anon', p.oid, 'EXECUTE')
       or has_function_privilege('authenticated', p.oid, 'EXECUTE')
     );
  if v_open is not null then
    raise exception 'trigger functions remain client-executable: %', v_open;
  end if;
end
$run10a1_assert$;
