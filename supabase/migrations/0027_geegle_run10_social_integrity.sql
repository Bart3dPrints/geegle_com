-- 0026 - Run 10B: one removal path for every derived row.
--
-- Author unsend already deleted the message's saved entries, pins and
-- reactions, but moderator removal did not: `geegle_manager_unsend_message`
-- only blanked `body` and set `moderated_at`. Two consequences were real:
--
--   * A pinned or saved row survived a moderator removal. The list RPCs filter
--     unsent/moderated messages, so the UI hid them, but the rows themselves
--     outlived the message and any future read path inherits the bug.
--   * A notification row survived with its original 280-character preview in
--     `body`. The notification RPCs filter by message state, but migration
--     0020 also grants the owner SELECT on that table for Realtime, so the
--     text stayed readable through the Data API after the message was
--     removed. "Unsend" and "remove" must destroy the text, not just hide it.
--
-- The purge is a trigger on the message row rather than another line in each
-- RPC, so every current and future removal path (author, manager, a repair
-- script) behaves the same way. It runs only on the transition to removed, so
-- repeated removal is free and unrelated messages are untouched.
--
-- Depends on: 0016 (saved messages, pins, reactions), 0020 (notifications),
--             0024 (manager removal). Idempotent: safe to re-run.

-- One lookup path for the purge and for any later audit.
create index if not exists geegle_notifications_message_idx
  on public.geegle_notifications (message_id)
  where message_id is not null;

create or replace function public.geegle_purge_message_derivatives(p_message uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_message is null then
    return;
  end if;
  delete from public.geegle_saved_messages where message_id = p_message;
  delete from public.geegle_message_pins where message_id = p_message;
  delete from public.geegle_message_reactions where message_id = p_message;
  -- The alert pointed at content that no longer exists; it is not a record of
  -- the removal, and its preview must not outlive the message.
  delete from public.geegle_notifications where message_id = p_message;
end;
$$;

-- Internal only: a client must never be able to purge another account's rows.
revoke all on function public.geegle_purge_message_derivatives(uuid) from public, anon, authenticated;

create or replace function public.geegle_tg_purge_message_derivatives()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (new.unsent_at is not null and old.unsent_at is null)
     or (new.moderated_at is not null and old.moderated_at is null) then
    perform public.geegle_purge_message_derivatives(new.id);
  end if;
  return new;
end;
$$;

revoke all on function public.geegle_tg_purge_message_derivatives() from public, anon, authenticated;

drop trigger if exists geegle_messages_derivative_purge on public.geegle_messages;
create trigger geegle_messages_derivative_purge
  after update of unsent_at, moderated_at on public.geegle_messages
  for each row
  execute function public.geegle_tg_purge_message_derivatives();

-- Backfill: rows removed before this migration still carry their preview.
delete from public.geegle_notifications n
using public.geegle_messages m
where n.message_id = m.id
  and (m.unsent_at is not null or m.moderated_at is not null);

delete from public.geegle_saved_messages s
using public.geegle_messages m
where s.message_id = m.id
  and (m.unsent_at is not null or m.moderated_at is not null);

delete from public.geegle_message_pins p
using public.geegle_messages m
where p.message_id = m.id
  and (m.unsent_at is not null or m.moderated_at is not null);

delete from public.geegle_message_reactions r
using public.geegle_messages m
where r.message_id = m.id
  and (m.unsent_at is not null or m.moderated_at is not null);

-- ---------------------------------------------------------------------------
-- Concurrent receipts from both members of a DM deadlocked: two
-- INSERT ... ON CONFLICT sets locked the same receipt rows in different orders
-- and Postgres aborted one with SQLSTATE 40P01. The client retried nothing, so
-- the run saw a 500. Serialize acknowledgements for one conversation; different
-- conversations still acknowledge in parallel.
-- ---------------------------------------------------------------------------

create or replace function public.geegle_chat_acknowledge(
  p_conversation uuid,
  p_seen boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_kind text;
  v_count int := 0;
begin
  if not public.geegle_can_read(p_conversation) then
    raise exception 'conversation_not_found' using errcode = 'P0001';
  end if;
  select kind into v_kind from public.geegle_conversations where id = p_conversation;
  -- Receipts exist for one-to-one private messages only.
  if v_kind is distinct from 'dm' then
    return jsonb_build_object('acknowledged', 0);
  end if;

  -- Transaction-scoped, so a failed request releases it. Both members ack the
  -- same rows after opening the thread; without this lock their upserts can
  -- deadlock.
  perform pg_advisory_xact_lock(hashtextextended(p_conversation::text, 0));

  insert into public.geegle_message_receipts (message_id, user_id, delivered_at, seen_at)
  select m.id, v_uid, now(), case when coalesce(p_seen, false) then now() else null end
  from public.geegle_messages m
  where m.conversation_id = p_conversation
    and m.author_id is distinct from v_uid
    and m.unsent_at is null
    and m.created_at > now() - interval '7 days'
  order by m.id
  on conflict (message_id, user_id) do update
    set delivered_at = coalesce(public.geegle_message_receipts.delivered_at, excluded.delivered_at),
        seen_at = case
          when coalesce(p_seen, false) then coalesce(public.geegle_message_receipts.seen_at, now())
          else public.geegle_message_receipts.seen_at
        end;
  get diagnostics v_count = row_count;

  return jsonb_build_object('acknowledged', v_count);
end;
$$;

revoke all on function public.geegle_chat_acknowledge(uuid, boolean) from public, anon;
grant execute on function public.geegle_chat_acknowledge(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- The moderation log must be readable by whoever writes to it.
--
-- Run 10 gives the manager role its own removal RPC
-- (`geegle_manager_unsend_message`), and that RPC records the required reason
-- in `geegle_moderation_actions`. The queue and history readers were written
-- for the older chat-moderator role only, so a manager could remove a message
-- but could not see the resulting audit entry. Reads are widened to
-- moderator-or-manager; the write RPCs stay moderator-only, because managers
-- already have their own removal path and must not inherit mute/dismiss.
-- ---------------------------------------------------------------------------

create or replace function public.geegle_require_moderation_reader()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if not (public.geegle_is_moderator() or public.geegle_is_manager()) then
    raise exception 'not_moderator' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

revoke all on function public.geegle_require_moderation_reader() from public, anon;
grant execute on function public.geegle_require_moderation_reader() to authenticated;

create or replace function public.geegle_mod_queue()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_moderation_reader();
begin
  return coalesce((
    select jsonb_agg(entry order by created_at asc)
    from (
      select
        r.created_at,
        jsonb_build_object(
          'reportId', r.id,
          'reason', r.reason,
          'createdAt', r.created_at,
          'reporter', coalesce(reporter.username, 'Deleted account'),
          'kind', c.kind,
          'conversationTitle', case
            when c.kind = 'public' then 'Public chat'
            when c.kind = 'group' then c.title
            else 'Direct message'
          end,
          'messageId', m.id,
          'authorName', coalesce(author.username, 'Deleted account'),
          'authorId', case when c.kind = 'public' then m.author_id end,
          'body', case when c.kind = 'public' and m.unsent_at is null and m.moderated_at is null
                       then left(m.body, 2000) end,
          'alreadyRemoved', m.moderated_at is not null or m.unsent_at is not null
        ) as entry
      from public.geegle_message_reports r
      join public.geegle_messages m on m.id = r.message_id
      join public.geegle_conversations c on c.id = m.conversation_id
      left join public.geegle_profiles reporter on reporter.id = r.reporter_id
      left join public.geegle_profiles author on author.id = m.author_id
      where r.resolved_at is null
      order by r.created_at asc
      limit 100
    ) s
  ), '[]'::jsonb);
end;
$$;

create or replace function public.geegle_mod_history()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_moderation_reader();
begin
  return coalesce((
    select jsonb_agg(entry order by created_at desc)
    from (
      select jsonb_build_object(
        'id', a.id,
        'action', a.action,
        'moderator', coalesce(mp.username, 'Deleted account'),
        'targetUser', tp.username,
        'targetMessage', a.target_message,
        'reportId', a.report_id,
        'reason', a.reason,
        'createdAt', a.created_at
      ) as entry, a.created_at
      from public.geegle_moderation_actions a
      left join public.geegle_profiles mp on mp.id = a.moderator_id
      left join public.geegle_profiles tp on tp.id = a.target_user
      order by a.created_at desc
      limit 50
    ) s
  ), '[]'::jsonb);
end;
$$;

revoke execute on function public.geegle_mod_queue() from public, anon;
revoke execute on function public.geegle_mod_history() from public, anon;
grant execute on function public.geegle_mod_queue() to authenticated;
grant execute on function public.geegle_mod_history() to authenticated;

-- ---------------------------------------------------------------------------
-- Run 10B.1: group membership removal.
--
-- The owner can remove another member. The removed account loses the
-- membership row immediately, so its next read raises `not_a_member` and the
-- open thread clears itself (the stale-selection guard). Leaving is still
-- self-service through `geegle_chat_leave_group`; an owner cannot remove
-- themselves this way, which keeps at least one owner in every group.
--
-- A removed member's message history stays readable to the remaining members
-- (their membership row is what changes, not the messages). Pins are personal,
-- so the removed account's pin is discarded with the membership.
-- ---------------------------------------------------------------------------

create or replace function public.geegle_chat_remove_member(p_conversation uuid, p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_owner boolean;
begin
  if not exists (
    select 1 from public.geegle_conversations
    where id = p_conversation and kind = 'group'
  ) then
    raise exception 'not_a_group' using errcode = 'P0001';
  end if;

  select role = 'owner' into v_owner
  from public.geegle_conversation_members
  where conversation_id = p_conversation and user_id = v_uid;

  if not coalesce(v_owner, false) then
    raise exception 'owner_only' using errcode = 'P0001';
  end if;

  if p_user = v_uid then
    raise exception 'invalid_target' using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.geegle_conversation_members
    where conversation_id = p_conversation and user_id = p_user
  ) then
    raise exception 'not_a_member' using errcode = 'P0001';
  end if;

  delete from public.geegle_conversation_members
  where conversation_id = p_conversation and user_id = p_user;

  delete from public.geegle_conversation_pins
  where conversation_id = p_conversation and user_id = p_user;

  update public.geegle_conversations
  set updated_at = now()
  where id = p_conversation;

  return jsonb_build_object('status', 'removed');
end;
$$;

revoke execute on function public.geegle_chat_remove_member(uuid, uuid) from public, anon;
grant execute on function public.geegle_chat_remove_member(uuid, uuid) to authenticated;

-- 0026 revokes every geegle_% function from anon and re-grants only an
-- explicit list. The public rating summary is aggregate, non-personal data the
-- signed-out library reads, so leaving it revoked makes the first library load
-- log a 401 before sign-in. Restore exactly that one public read.
grant execute on function public.geegle_game_rating_summary() to anon, authenticated;
