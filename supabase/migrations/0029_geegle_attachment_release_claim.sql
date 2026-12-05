-- Run 10A.1: unattended attachment release needs an atomic claim.
--
-- The browser-triggered path processes one path it already knows. A scheduled
-- worker has to discover due rows, and two workers must never process the same
-- row at the same time. This function leases due rows under `for update skip
-- locked` and pushes `next_attempt_at` five minutes ahead, so a crashed worker's
-- lease expires and the row becomes due again without a second status value or
-- schema change.
--
-- Only the backend may call it. The function is created after 0026, so it must
-- revoke the implicit PUBLIC default itself; otherwise the least-privilege work
-- of 0026 would be undone for this one function.
--
-- No schedule is created here. Production scheduling is an owner action; see
-- docs/run10/A1/unattended-release.md.

-- A path that has any release record is retired. While the row is pending its
-- live bytes would be deleted by the queued cleanup, erasing a new message's
-- picture. After it is released the queue will never process that path again,
-- so new bytes would be orphaned, and a stale worker could delete them. Paths
-- are random UUIDs, so refusing all historical paths costs nothing. A trigger
-- covers every insert path, including service-role fixtures, not just the chat
-- RPC.
create or replace function public.geegle_refuse_pending_attachment_reuse()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.attachment_path is not null and exists (
    select 1
    from public.geegle_attachment_releases r
    where r.path = new.attachment_path
  ) then
    raise exception 'attachment_pending_release' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function public.geegle_refuse_pending_attachment_reuse()
  from public, anon, authenticated;

drop trigger if exists geegle_messages_no_pending_attachment_reuse
  on public.geegle_messages;
create trigger geegle_messages_no_pending_attachment_reuse
  before insert or update of attachment_path on public.geegle_messages
  for each row execute function public.geegle_refuse_pending_attachment_reuse();

-- Repair an inherited grant explicitly. 0026 preserves each function's real
-- authenticated privilege, which is correct for client RPCs but would also
-- preserve a bad historical grant on a system purge or trigger function. These
-- have never had a legitimate client caller; close them here as well as in the
-- clean chain, so a database upgraded from a hand-patched state is safe too.
do $run10a1_repair$
declare
  v_signature text;
begin
  foreach v_signature in array array[
    'geegle_purge_expired_deleted()',
    'geegle_purge_expired_library()',
    'geegle_purge_expired_game_save_snapshots()',
    'geegle_purge_chat_attachments()',
    'geegle_release_attachment()',
    'geegle_touch_updated_at()',
    'geegle_require_uid()',
    'geegle_rate_limit(text, integer, interval)',
    'geegle_pair_lock(uuid, uuid)',
    'geegle_snapshot_set_window()',
    'geegle_enforce_recovery_window()',
    'geegle_tg_refresh_forwarded_from_message()',
    'geegle_tg_refresh_forwarded_from_hide()',
    'geegle_handle_new_user()',
    'geegle_is_blocked(uuid, uuid)',
    'geegle_notification_allowed(uuid, text)',
    'geegle_notify_mentions(uuid, uuid, uuid, text)',
    'geegle_purge_expired_public()',
    'geegle_push_notification(uuid, text, text, text, uuid, uuid, jsonb)',
    'geegle_require_moderation_reader()',
    'geegle_tg_notify_friend_request()',
    'geegle_tg_notify_login()',
    'geegle_tg_notify_message()'
  ] loop
    if to_regprocedure('public.' || v_signature) is not null then
      execute format(
        'revoke all on function public.%s from public, anon, authenticated',
        v_signature
      );
      execute format(
        'grant execute on function public.%s to service_role',
        v_signature
      );
    end if;
  end loop;
end
$run10a1_repair$;

create or replace function public.geegle_claim_attachment_releases(p_limit integer default 20)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 100);
  v_paths text[];
  v_result jsonb;
begin
  -- Hold row locks for the duration of this call. `skip locked` means a second
  -- worker claims different rows instead of waiting or double-processing.
  select coalesce(array_agg(d.path), '{}')
    into v_paths
    from (
      select r.path
      from public.geegle_attachment_releases r
      where r.status = 'pending'
        and (r.next_attempt_at is null or r.next_attempt_at <= now())
      order by r.requested_at
      limit v_limit
      for update skip locked
    ) d;

  if cardinality(v_paths) = 0 then
    return '[]'::jsonb;
  end if;

  with leased as (
    update public.geegle_attachment_releases r
      set next_attempt_at = now() + interval '5 minutes',
          last_attempt_at = now()
      where r.path = any(v_paths)
        and r.status = 'pending'
      returning r.path, r.message_id, r.conversation_id, r.attempts,
                r.requested_by, r.requested_at
  )
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'path', l.path,
      'messageId', l.message_id,
      'conversationId', l.conversation_id,
      'attempts', l.attempts,
      'requestedBy', l.requested_by
    ) order by l.requested_at
  ), '[]'::jsonb)
    into v_result
    from leased l;

  return v_result;
end;
$$;

revoke all on function public.geegle_claim_attachment_releases(integer)
  from public, anon, authenticated;
grant execute on function public.geegle_claim_attachment_releases(integer) to service_role;

-- Prove the grant inside the transaction: anon and authenticated must both be
-- refused, and service_role must be allowed.
do $run10a1$
begin
  if has_function_privilege('anon', 'public.geegle_claim_attachment_releases(integer)', 'EXECUTE') then
    raise exception 'run10a1: anon can execute the attachment claim';
  end if;
  if has_function_privilege('authenticated', 'public.geegle_claim_attachment_releases(integer)', 'EXECUTE') then
    raise exception 'run10a1: authenticated can execute the attachment claim';
  end if;
  if not has_function_privilege('service_role', 'public.geegle_claim_attachment_releases(integer)', 'EXECUTE') then
    raise exception 'run10a1: service_role cannot execute the attachment claim';
  end if;
end
$run10a1$;
