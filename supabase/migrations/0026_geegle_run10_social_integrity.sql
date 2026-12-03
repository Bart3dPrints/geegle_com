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
