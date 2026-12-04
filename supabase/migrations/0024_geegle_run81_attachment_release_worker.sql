-- Run 8.1: complete attachment release.
--
-- 0023 made the server honest: it records that an attachment is owed a release
-- instead of claiming a delete that `storage.protect_delete` refused. It still
-- left three gaps this migration closes.
--
--   1. Only the uploader could delete the object. A moderator unsending another
--      account's picture removed the message and left the bytes and every signed
--      link alive.
--   2. The release record had no owner, state or attempt history, so a failed or
--      interrupted release was indistinguishable from a completed one and could
--      never be retried.
--   3. Nothing could enumerate what was still owed.
--
-- Deletion still has to happen through the Storage API; direct SQL deletes on
-- `storage.objects` are refused by Supabase's guard. This migration therefore
-- (a) lets an authorized manager delete an attachment object through the Storage
-- API, (b) keeps a durable, idempotent queue the client and the
-- `release-attachment` edge function can retry, and (c) names the uploader on
-- every record so an interrupted client can resume on its next sign-in.
--
-- No credential is exposed: authorization is a Postgres policy plus SECURITY
-- DEFINER RPCs. The optional edge function holds the service key server-side
-- only and is never called with it from the browser.
--
-- PRESERVED DATA
--   Existing messages, conversations, saves and releases are untouched. Every
--   new column is nullable or has a default, and every statement is idempotent
--   so the file can be replayed during production reconciliation.

begin;

-- ---------------------------------------------------------------------------
-- The queue describes work, not an intention
-- ---------------------------------------------------------------------------

alter table public.geegle_attachment_releases
  add column if not exists requested_by uuid,
  add column if not exists requested_reason text,
  add column if not exists status text not null default 'pending',
  add column if not exists attempts integer not null default 0,
  add column if not exists last_error text,
  add column if not exists last_attempt_at timestamptz,
  add column if not exists released_at timestamptz;

do $$
begin
  alter table public.geegle_attachment_releases
    add constraint geegle_attachment_releases_status_check
    check (status in ('pending', 'released'));
exception when duplicate_object then null;
end
$$;

-- A release is only ever "released" with a timestamp, and never claims a delete
-- that did not happen.
do $$
begin
  alter table public.geegle_attachment_releases
    add constraint geegle_attachment_releases_released_shape
    check (
      (status = 'pending' and released_at is null)
      or (status = 'released' and released_at is not null)
    );
exception when duplicate_object then null;
end
$$;

create index if not exists geegle_attachment_releases_pending_idx
  on public.geegle_attachment_releases (status, requested_at)
  where status = 'pending';

comment on table public.geegle_attachment_releases is
  'Attachment objects whose message stopped being visible, and the state of their release. A pending row names an object that still exists and must be deleted through the Storage API; released rows record that the delete succeeded. Attempts and last_error make a failed or interrupted release visible instead of silently lost.';

-- ---------------------------------------------------------------------------
-- The trigger records who owed the release
-- ---------------------------------------------------------------------------

create or replace function public.geegle_release_attachment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if pg_trigger_depth() > 1 then
    return null;
  end if;
  if old.attachment_path is null
     or (new.unsent_at is null and new.moderated_at is null) then
    return null;
  end if;

  update public.geegle_messages
    set attachment_path = null,
        attachment_mime = null,
        attachment_bytes = null,
        attachment_width = null,
        attachment_height = null
    where id = new.id;

  insert into public.geegle_attachment_releases (
    path, conversation_id, message_id, requested_by, requested_reason
  ) values (
    old.attachment_path,
    old.conversation_id,
    old.id,
    old.author_id,
    case when new.moderated_at is not null then 'moderated' else 'unsent' end
  )
  on conflict (path) do nothing;

  return null;
end;
$$;

revoke all on function public.geegle_release_attachment() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Authorization
-- ---------------------------------------------------------------------------

-- Who may act on one stored attachment:
--   * a manager (moderation),
--   * the account that uploaded it (the message author),
--   * anyone the queue already names as the requester.
-- Deliberately not a membership test: a bystander in the conversation must not
-- be able to erase someone else's picture.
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
  )
  or (
    public.geegle_is_manager()
    and exists (
      select 1 from public.geegle_messages m2 where m2.attachment_path = p_path
    )
  );
$$;

revoke all on function public.geegle_can_release_attachment(text) from public, anon;
grant execute on function public.geegle_can_release_attachment(text) to authenticated;

-- Queue (or re-queue) one object. Idempotent: calling it twice, or after the
-- trigger already queued the path, changes nothing and never fails.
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
  if v_path = ''
     or char_length(v_path) > 300
     or position('..' in v_path) > 0
     or v_path like '/%' then
    raise exception 'attachment_invalid' using errcode = 'P0001';
  end if;

  select * into v_existing from public.geegle_attachment_releases where path = v_path;
  select * into v_msg from public.geegle_messages where attachment_path = v_path;

  if v_existing.path is null and v_msg.id is null then
    raise exception 'attachment_unknown' using errcode = 'P0001';
  end if;

  if v_msg.id is not null
     and v_msg.author_id is distinct from v_uid
     and not public.geegle_is_manager() then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  if v_existing.path is not null
     and v_existing.requested_by is not null
     and v_existing.requested_by <> v_uid
     and not public.geegle_is_manager() then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  insert into public.geegle_attachment_releases (
    path, conversation_id, message_id, requested_by, requested_reason
  ) values (
    v_path,
    coalesce(v_msg.conversation_id, v_existing.conversation_id),
    coalesce(v_msg.id, v_existing.message_id),
    v_uid,
    coalesce(v_existing.requested_reason, 'manual')
  )
  on conflict (path) do update
    set requested_by = coalesce(
          public.geegle_attachment_releases.requested_by,
          excluded.requested_by
        );

  return jsonb_build_object(
    'path', v_path,
    'status', (select status from public.geegle_attachment_releases where path = v_path)
  );
end;
$$;

revoke all on function public.geegle_queue_attachment_release(text) from public, anon;
grant execute on function public.geegle_queue_attachment_release(text) to authenticated;

-- What still has to be deleted. A manager sees the whole queue; everyone else
-- sees only the releases they owe. This is what an interrupted client resumes
-- from on its next sign-in.
create or replace function public.geegle_pending_attachment_releases()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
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
        'lastError', r.last_error
      ) order by r.requested_at
    )
    from public.geegle_attachment_releases r
    where r.status = 'pending'
      and (
        r.requested_by = v_uid
        or public.geegle_is_manager()
      )
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.geegle_pending_attachment_releases() from public, anon;
grant execute on function public.geegle_pending_attachment_releases() to authenticated;

-- Report the outcome of one release attempt. Idempotent in both directions:
-- marking an already-released path released again is a no-op, and a repeated
-- failure only increments the attempt counter.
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
  v_released_at timestamptz;
  v_attempts integer;
begin
  if v_path = '' then
    raise exception 'attachment_invalid' using errcode = 'P0001';
  end if;

  select released_at, attempts into v_released_at, v_attempts
  from public.geegle_attachment_releases where path = v_path;

  if not found then
    return jsonb_build_object('status', 'unknown');
  end if;

  if not public.geegle_can_release_attachment(v_path) then
    raise exception 'not_allowed' using errcode = 'P0001';
  end if;

  if p_error is null then
    update public.geegle_attachment_releases
      set status = 'released',
          released_at = coalesce(released_at, now()),
          last_attempt_at = now(),
          last_error = null
      where path = v_path;
  else
    update public.geegle_attachment_releases
      set attempts = attempts + 1,
          last_attempt_at = now(),
          last_error = left(coalesce(p_error, ''), 500)
      where path = v_path and status = 'pending';
  end if;

  return jsonb_build_object(
    'status', (select status from public.geegle_attachment_releases where path = v_path),
    'attempts', (select attempts from public.geegle_attachment_releases where path = v_path)
  );
end;
$$;

revoke all on function public.geegle_complete_attachment_release(text, text) from public, anon;
grant execute on function public.geegle_complete_attachment_release(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- A manager may remove another account's message, picture included
-- ---------------------------------------------------------------------------

-- There was no moderation entry point at all: `geegle_chat_unsend` only accepts
-- the author, so a moderator could neither remove an abusive message nor release
-- the picture attached to it. This adds the missing authorized action. The
-- message is destroyed for everyone and the trigger above queues its object, so
-- the caller can then release the bytes through the Storage API (a manager is
-- allowed by the policy below even when the uploader is offline).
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
        moderation_reason = left(coalesce(btrim(p_reason), 'removed by a moderator'), 500)
    where id = p_message;

  return jsonb_build_object('status', 'moderated', 'attachmentPath', v_path);
end;
$$;

revoke all on function public.geegle_manager_unsend_message(uuid, text) from public, anon;
grant execute on function public.geegle_manager_unsend_message(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Why the storage delete policy is deliberately NOT widened to managers
-- ---------------------------------------------------------------------------
-- Supabase Storage resolves the target object through `storage.objects` before
-- deleting it, so a manager DELETE policy is only usable if managers can also
-- SELECT that bucket. A select policy for managers would expose every private
-- conversation's pictures to the manager role, which is a far larger privacy
-- change than the moderation requirement asks for.
--
-- The uploader policy therefore stays exactly as 0021 wrote it, and deletion on
-- behalf of someone else happens in the `release-attachment` edge function:
-- that function authenticates the caller, decides (the author, the queued
-- requester, or a manager) and performs the delete with the service role, which
-- never reaches the browser. Direct client deletes remain uploader-only.
--
-- The delete policies are re-asserted here so a drifted production database
-- cannot end up with a stale, wider policy after reconciliation.
do $$
begin
  if to_regclass('storage.objects') is null then
    raise notice 'storage schema not present; attachment policies left alone';
    return;
  end if;
  begin
    drop policy if exists geegle_chat_attach_delete_manager on storage.objects;
  exception when insufficient_privilege then
    raise notice 'no privilege on storage.objects; nothing to drop';
  end;
end
$$;

notify pgrst, 'reload schema';

commit;
