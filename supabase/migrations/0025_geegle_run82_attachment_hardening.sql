-- Run 8.2: attachment release hardening.
--
-- Run 8.1 recorded the release that `storage.protect_delete` refuses and added
-- a durable queue (0023/0024). Reviewing that work found four ways the queue
-- could lie or be abused; this migration closes them.
--
--   1. The authorization helper also allowed a manager to release a path that a
--      *live* message still points at, so a moderator could delete the picture
--      of a visible message and break it for everyone.
--   2. `geegle_complete_attachment_release(path, null)` marked a row
--      `released` on the client's word alone. Any account that passed the
--      helper could hide a still-existing object and stop the queue from ever
--      retrying it.
--   3. A failed attempt had no delay, so a broken client retried in a tight
--      loop, and no operator could reset or abandon a permanently failing row.
--   4. Nothing proved that the uploader-only storage policy had not been widened
--      to managers during an ad-hoc production repair.
--
-- The object is still only deleted through the Storage API. Direct SQL deletes
-- on `storage.objects` stay refused, no credential reaches the browser, and the
-- storage policy is deliberately NOT widened: Supabase Storage resolves an
-- object through `storage.objects`, so a manager DELETE policy is only usable
-- with a manager SELECT policy, which would expose every private picture.
-- Privileged deletion on another account's behalf stays in the
-- `release-attachment` edge function.
--
-- PRESERVED DATA
--   Existing messages, conversations, saves, releases and moderation rows are
--   untouched. Every column added here is nullable, every function keeps its
--   signature (so the client contract is unchanged), and every statement is
--   idempotent so the file can be replayed during production reconciliation.

begin;

alter table public.geegle_attachment_releases
  add column if not exists next_attempt_at timestamptz;

comment on column public.geegle_attachment_releases.next_attempt_at is
  'Earliest time a pending release may be retried. Null means it is due now. Set with bounded exponential backoff after a failure and cleared by an operator requeue.';

-- ---------------------------------------------------------------------------
-- 1. Authorization: a queued release of a message that is no longer visible
-- ---------------------------------------------------------------------------

-- A release may only happen when:
--   * a queue row exists for the path,
--   * no live message still references that path (never break a visible
--     message), and
--   * the caller queued it, authored the message it belongs to, or is a
--     manager.
--
-- The manager shortcut is inside the queue-row requirement: a manager without a
-- queue row has nothing to release.
create or replace function public.geegle_can_release_attachment(p_path text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.geegle_attachment_releases r
    left join public.geegle_messages m on m.id = r.message_id
    where r.path = p_path
      and (
        public.geegle_is_manager()
        or r.requested_by = (select auth.uid())
        or m.author_id = (select auth.uid())
      )
      and not exists (
        select 1
        from public.geegle_messages live
        where live.attachment_path = p_path
          and live.unsent_at is null
          and live.moderated_at is null
      )
  );
$$;

revoke all on function public.geegle_can_release_attachment(text) from public, anon;
grant execute on function public.geegle_can_release_attachment(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Queue: a stored path, never an arbitrary one, never a live picture
-- ---------------------------------------------------------------------------

-- The path must look like the object the client uploaded:
-- `<conversation uuid>/<file>.<ext>`. The uploader check is the same one 0021
-- already enforces on insert, repeated here because this RPC can also be called
-- directly.
create or replace function public.geegle_queue_attachment_release(p_path text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_path text := btrim(coalesce(p_path, ''));
  v_msg public.geegle_messages%rowtype;
  v_existing public.geegle_attachment_releases%rowtype;
begin
  if v_path !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[^/]+$'
     or char_length(v_path) > 300 then
    raise exception 'attachment_invalid' using errcode = 'P0001';
  end if;

  -- A live message still owns this object: queueing a delete here would let a
  -- client erase a visible picture through the release path.
  select * into v_msg
  from public.geegle_messages
  where attachment_path = v_path
    and unsent_at is null
    and moderated_at is null;

  if v_msg.id is not null then
    raise exception 'attachment_in_use' using errcode = 'P0001';
  end if;

  select * into v_existing from public.geegle_attachment_releases where path = v_path;

  if v_existing.path is null then
    -- No record that this object is owed a release. An ordinary account may
    -- only queue its own unsent picture through the trigger (which already
    -- wrote the row); anything else is unknown.
    raise exception 'attachment_unknown' using errcode = 'P0001';
  end if;

  if not public.geegle_can_release_attachment(v_path) and not public.geegle_is_manager() then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  update public.geegle_attachment_releases
    set requested_by = coalesce(requested_by, v_uid),
        next_attempt_at = null
    where path = v_path;

  return jsonb_build_object(
    'path', v_path,
    'status', (select status from public.geegle_attachment_releases where path = v_path)
  );
end;
$$;

revoke all on function public.geegle_queue_attachment_release(text) from public, anon;
grant execute on function public.geegle_queue_attachment_release(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Completion: verified against storage, never trusted on the client's word
-- ---------------------------------------------------------------------------

-- p_error is not null: a failed attempt. It is recorded with bounded
-- exponential backoff (30 s doubling to at most 6 h) and the row stays pending.
--
-- p_error is null: a claimed success. It is NOT taken on trust. The function
-- reads `storage.objects` and only marks the row released when the object is
-- actually gone. A manager (security definer, owner `postgres`) bypasses that
-- table's RLS, so no wider policy is needed and no credential is exposed.
--   * object still present          -> stay pending, record object_still_present
--   * storage table unavailable     -> stay pending, record verification_unavailable
--   * object absent                 -> released
--
-- A row already marked `released` is re-checked the same way: an assertion
-- that the object vanished is never trusted forever.
create or replace function public.geegle_complete_attachment_release(
  p_path text,
  p_error text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_path text := btrim(coalesce(p_path, ''));
  v_status text;
  v_attempts integer;
  v_backoff interval;
  v_present boolean;
begin
  if v_path = '' or char_length(v_path) > 300 then
    raise exception 'attachment_invalid' using errcode = 'P0001';
  end if;

  select status, attempts into v_status, v_attempts
  from public.geegle_attachment_releases
  where path = v_path
  for update;

  if not found then
    return jsonb_build_object('status', 'unknown', 'verified', false);
  end if;

  if not (public.geegle_can_release_attachment(v_path) or public.geegle_is_manager()) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  if p_error is not null then
    v_backoff := least(
      interval '6 hours',
      interval '30 seconds' * power(2, least(v_attempts, 10))
    );
    update public.geegle_attachment_releases
      set status = 'pending',
          attempts = attempts + 1,
          last_attempt_at = now(),
          last_error = left(coalesce(p_error, ''), 500),
          next_attempt_at = now() + v_backoff,
          released_at = null
      where path = v_path;

    return jsonb_build_object(
      'status', 'pending',
      'attempts', (select attempts from public.geegle_attachment_releases where path = v_path),
      'nextAttemptAt', (select next_attempt_at from public.geegle_attachment_releases where path = v_path),
      'verified', false
    );
  end if;

  -- A claim that the object is gone. Verify it against the object table.
  if to_regclass('storage.objects') is null then
    update public.geegle_attachment_releases
      set status = 'pending',
          released_at = null,
          last_error = 'verification_unavailable',
          last_attempt_at = now(),
          next_attempt_at = now() + interval '5 minutes'
      where path = v_path;
    return jsonb_build_object('status', 'pending', 'verified', false);
  end if;

  select exists (
    select 1 from storage.objects
    where bucket_id = 'geegle-chat-attachments' and name = v_path
  ) into v_present;

  if v_present then
    update public.geegle_attachment_releases
      set status = 'pending',
          released_at = null,
          last_error = 'object_still_present',
          last_attempt_at = now(),
          next_attempt_at = now() + interval '5 minutes'
      where path = v_path;
    return jsonb_build_object('status', 'pending', 'verified', true);
  end if;

  update public.geegle_attachment_releases
    set status = 'released',
        released_at = coalesce(released_at, now()),
        last_attempt_at = now(),
        last_error = null,
        next_attempt_at = null
    where path = v_path;

  return jsonb_build_object(
    'status', 'released',
    'attempts', (select attempts from public.geegle_attachment_releases where path = v_path),
    'verified', true
  );
end;
$$;

revoke all on function public.geegle_complete_attachment_release(text, text) from public, anon;
grant execute on function public.geegle_complete_attachment_release(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. What is due now, and operator recovery
-- ---------------------------------------------------------------------------

-- A pending row that is still in backoff is not returned to an ordinary
-- account, so a failing client cannot spin. A manager sees the whole queue,
-- including rows waiting for their next attempt.
create or replace function public.geegle_pending_attachment_releases()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_manager boolean := public.geegle_is_manager();
begin
  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'path', r.path,
        'messageId', r.message_id,
        'conversationId', r.conversation_id,
        'requestedAt', r.requested_at,
        'requestedReason', r.requested_reason,
        'attempts', r.attempts,
        'lastError', r.last_error,
        'nextAttemptAt', r.next_attempt_at
      ) order by r.requested_at
    )
    from public.geegle_attachment_releases r
    where r.status = 'pending'
      and (r.requested_by = v_uid or v_manager)
      and (v_manager or r.next_attempt_at is null or r.next_attempt_at <= now())
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.geegle_pending_attachment_releases() from public, anon;
grant execute on function public.geegle_pending_attachment_releases() to authenticated;

-- Operator recovery: clear the failure history of one path so the next visit
-- retries it immediately. Manager only; it never deletes an object itself.
create or replace function public.geegle_requeue_attachment_release(p_path text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_manager();
  v_path text := btrim(coalesce(p_path, ''));
begin
  if v_path = '' then
    raise exception 'attachment_invalid' using errcode = 'P0001';
  end if;
  update public.geegle_attachment_releases
    set attempts = 0,
        last_error = null,
        last_attempt_at = null,
        next_attempt_at = null
    where path = v_path and status = 'pending';
  if not found then
    return jsonb_build_object('status', 'unknown');
  end if;
  return jsonb_build_object('status', 'pending', 'requeued', true);
end;
$$;

revoke all on function public.geegle_requeue_attachment_release(text) from public, anon;
grant execute on function public.geegle_requeue_attachment_release(text) to authenticated;

-- Manager-only visibility of every release row, including permanently failing
-- ones, so an operator can see and requeue them instead of guessing.
create or replace function public.geegle_attachment_release_backlog()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_manager();
begin
  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'path', r.path,
        'messageId', r.message_id,
        'status', r.status,
        'attempts', r.attempts,
        'lastError', r.last_error,
        'lastAttemptAt', r.last_attempt_at,
        'nextAttemptAt', r.next_attempt_at,
        'releasedAt', r.released_at
      ) order by r.requested_at
    )
    from public.geegle_attachment_releases r
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.geegle_attachment_release_backlog() from public, anon;
grant execute on function public.geegle_attachment_release_backlog() to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Moderation is auditable
-- ---------------------------------------------------------------------------

-- 0024 added the authorized removal but wrote no audit row, so a moderator
-- action on a private message was invisible to the moderation history
-- (`geegle_mod_history`). Re-assert the same decision with the audit trail.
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
  v_reason text := left(coalesce(btrim(p_reason), 'removed by a moderator'), 500);
begin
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

-- ---------------------------------------------------------------------------
-- 6. Assertions: the storage policy was never widened
-- ---------------------------------------------------------------------------

do $$
declare
  v_widened boolean;
begin
  if to_regclass('storage.objects') is null then
    raise notice 'storage schema not present; attachment policy assertions skipped';
    return;
  end if;

  select exists (
    select 1 from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and cmd = 'SELECT'
      and coalesce(qual, '') ilike '%geegle_is_manager%'
      and (policyname ilike '%attach%' or coalesce(qual, '') ilike '%attach%')
  ) into v_widened;

  if v_widened then
    raise exception 'attachment manager SELECT policy must not exist: it would expose every private picture';
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname = 'geegle_chat_attach_delete'
  ) then
    raise notice 'attachment delete policy not found; attachment feature may not be deployed here';
  end if;
end
$$;

notify pgrst, 'reload schema';

commit;
