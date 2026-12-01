-- Run 7C - notifications delivery, unread accounting and duplicate suppression.
--
-- Depends on:
--   0007_geegle_social.sql          (geegle_profiles, friendships)
--   0008/0009_geegle_chat*.sql      (chat tables and RPCs)
--   0016_geegle_run43a_social.sql   (geegle_notifications, push RPC, triggers)
--
-- The chat notification RPCs in 0016 already respect DND, muted categories and
-- previews. This migration closes the delivery and accounting gaps:
--
--   * The table was published for Realtime by 0016 but had RLS with no policy
--     and no SELECT grant, so Realtime could never deliver a row. The policy
--     below exposes only the signed-in account's own rows; writes remain
--     RPC-only because INSERT/UPDATE/DELETE are still revoked.
--   * Read state had no aggregate, so a tab badge would have to download the
--     whole list. geegle_notifications_unread() counts exactly the rows the
--     list RPC would show.
--   * Reading a conversation in chat did not clear that conversation's
--     notifications, leaving a permanently stale badge.
--   * A mention inside a DM or group produced two notifications for the same
--     message (a "message" row and a "mention" row). Public rooms keep the
--     mention notification; private rooms already notify every other member,
--     so the mention pass is skipped there.
--
-- Idempotent: safe to re-run after a failed attempt.

-- Fast unread lookups and the partial index Realtime/RLS reads use.
create index if not exists geegle_notifications_unread_idx
  on public.geegle_notifications (user_id)
  where read_at is null;

alter table public.geegle_notifications enable row level security;

-- Own rows only. auth.uid() is wrapped in a subselect so the planner evaluates
-- it once per statement instead of once per row.
drop policy if exists geegle_notifications_self_read on public.geegle_notifications;
create policy geegle_notifications_self_read on public.geegle_notifications
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- Realtime evaluates the policy against the authenticated role, which also
-- needs table-level SELECT. Rows are still filtered by the policy above.
grant select on public.geegle_notifications to authenticated;

-- The badge must agree with the list: same visibility filters, unread only.
create or replace function public.geegle_notifications_unread()
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
begin
  return (
    select count(*)::int
    from public.geegle_notifications n
    where n.user_id = v_uid
      and n.read_at is null
      and (n.conversation_id is null or public.geegle_can_read(n.conversation_id))
      and (n.message_id is null or exists (
        select 1 from public.geegle_messages mm
        where mm.id = n.message_id
          and mm.unsent_at is null
          and mm.moderated_at is null
      ))
  );
end;
$$;

revoke all on function public.geegle_notifications_unread() from public, anon;
grant execute on function public.geegle_notifications_unread() to authenticated;

-- Reading a conversation clears the notifications that pointed at it, so the
-- badge cannot stay stale after the message has been seen in chat.
create or replace function public.geegle_notifications_mark_conversation(p_conversation uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_marked int := 0;
begin
  update public.geegle_notifications
  set read_at = now()
  where user_id = v_uid
    and conversation_id = p_conversation
    and read_at is null;
  get diagnostics v_marked = row_count;
  return jsonb_build_object('ok', true, 'marked', v_marked);
end;
$$;

revoke all on function public.geegle_notifications_mark_conversation(uuid) from public, anon;
grant execute on function public.geegle_notifications_mark_conversation(uuid) to authenticated;

-- Delivery must never break the conversation it reports on. An account
-- without a profile row (created in the dashboard, imported, or from before the
-- profile trigger) has no display name, and a notification with a null title
-- raised a NOT NULL violation that rolled the whole message send back. The
-- insert is re-created here with a title that cannot be null.
create or replace function public.geegle_push_notification(
  p_user uuid,
  p_category text,
  p_title text,
  p_body text default null,
  p_conversation uuid default null,
  p_message uuid default null,
  p_link jsonb default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_preview boolean;
begin
  if p_user is null or not public.geegle_notification_allowed(p_user, p_category) then
    return null;
  end if;

  select coalesce(prefs.previews, true) into v_preview
  from public.geegle_chat_prefs prefs where prefs.user_id = p_user;
  v_preview := coalesce(v_preview, true);

  insert into public.geegle_notifications
    (user_id, category, title, body, conversation_id, message_id, link)
  values (
    p_user, p_category,
    left(coalesce(nullif(btrim(p_title), ''), 'Notification'), 120),
    case when v_preview then left(p_body, 280) else null end,
    p_conversation, p_message, p_link
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.geegle_push_notification(uuid, text, text, text, uuid, uuid, jsonb) from public, anon;

-- Duplicate suppression: private/group messages already notify every other
-- member above, so only the public room needs a separate mention pass.
create or replace function public.geegle_tg_notify_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_kind text;
  v_title text;
  v_author text;
  v_member uuid;
begin
  select kind, case when kind = 'group' then title else null end
    into v_kind, v_title
  from public.geegle_conversations where id = new.conversation_id;
  if v_kind is null or new.kind <> 'text' or new.unsent_at is not null or new.moderated_at is not null then
    return new;
  end if;

  -- A scalar subquery keeps the fallback when no profile row exists; a plain
  -- select ... into would leave the name null and take the send down with it.
  v_author := coalesce(
    (select coalesce(alias, username) from public.geegle_profiles where id = new.author_id),
    'Someone'
  );

  if v_kind = 'public' then
    perform public.geegle_notify_mentions(new.id, new.conversation_id, new.author_id, new.body);
    return new;
  end if;

  for v_member in
    select m.user_id from public.geegle_conversation_members m
    where m.conversation_id = new.conversation_id
      and m.user_id <> new.author_id
      and not m.muted
  loop
    if public.geegle_is_blocked(new.author_id, v_member) then
      continue;
    end if;
    begin
      perform public.geegle_push_notification(
        v_member, 'message',
        v_author,
        new.body,
        new.conversation_id, new.id,
        jsonb_build_object('tab', 'chat', 'conversationId', new.conversation_id, 'messageId', new.id)
      );
    exception when others then
      -- An alert that cannot be written is a lost alert, not a lost message.
      raise warning 'geegle: notification for % failed: %', v_member, sqlerrm;
    end;
  end loop;

  -- No extra mention pass for private/group: each member without a blocked or
  -- muted relationship already received exactly one notification for this row.
  return new;
end;
$$;

revoke all on function public.geegle_tg_notify_message() from public, anon;
