-- 0016: Run 4.3A — profiles, messaging completion, notifications, groups,
-- server reports, recovery and scoped management.
--
-- Additive and idempotent. Every function derives the caller from auth.uid();
-- no client-supplied actor is trusted. Public chat content is retention-bound
-- (72 hours), while direct and group messages are kept.
--
-- Production application of 0009-0016 remains gated on owner approval and a
-- verified backup. This migration is exercised on the isolated recovery stack.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.geegle_are_friends(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_a is not null and p_b is not null and p_a <> p_b and exists (
    select 1 from public.geegle_friendships f
    where f.user_low = least(p_a, p_b)
      and f.user_high = greatest(p_a, p_b)
      and f.removed_at is null
  );
$$;

revoke all on function public.geegle_are_friends(uuid, uuid) from public, anon;
grant execute on function public.geegle_are_friends(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Account restrictions (social actions only unless the whole account is held)
-- ---------------------------------------------------------------------------

create table if not exists public.geegle_account_restrictions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  kind text not null check (kind in ('social', 'full')),
  reason text not null check (char_length(btrim(reason)) between 1 and 500),
  until timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.geegle_account_restrictions enable row level security;
drop policy if exists geegle_restrictions_select_own on public.geegle_account_restrictions;
create policy geegle_restrictions_select_own on public.geegle_account_restrictions
  for select using ((select auth.uid()) = user_id);

revoke all on public.geegle_account_restrictions from anon, authenticated;
grant select on public.geegle_account_restrictions to authenticated;

create or replace function public.geegle_social_allowed(p_user uuid default null)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not exists (
    select 1 from public.geegle_account_restrictions r
    where r.user_id = coalesce(p_user, (select auth.uid()))
      and r.kind in ('social', 'full')
      and (r.until is null or r.until > now())
  );
$$;

revoke all on function public.geegle_social_allowed(uuid) from public, anon;
grant execute on function public.geegle_social_allowed(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Managers: an explicit table, never a mutable username. Empty by default;
-- the owner inserts the confirmed account UUIDs when production grants are
-- approved. Test accounts may be granted locally.
-- ---------------------------------------------------------------------------

create table if not exists public.geegle_managers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  granted_by uuid references auth.users(id) on delete set null,
  granted_at timestamptz not null default now()
);
alter table public.geegle_managers enable row level security;
revoke all on public.geegle_managers from anon, authenticated;

create or replace function public.geegle_is_manager()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.geegle_managers m where m.user_id = (select auth.uid())
  );
$$;

create or replace function public.geegle_require_manager()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
begin
  if not public.geegle_is_manager() then
    raise exception 'not_manager' using errcode = 'P0001';
  end if;
  return v_uid;
end;
$$;

revoke all on function public.geegle_is_manager() from public, anon;
revoke all on function public.geegle_require_manager() from public, anon;
grant execute on function public.geegle_is_manager() to authenticated;
grant execute on function public.geegle_require_manager() to authenticated;

-- ---------------------------------------------------------------------------
-- Profiles: any signed-in account may see the public presentation card, which
-- also states the relationship so the UI can offer the right controls. The
-- synthetic email is never returned.
-- ---------------------------------------------------------------------------

create or replace function public.geegle_profile_card(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_row public.geegle_profiles;
  v_relation text;
  v_request public.geegle_friend_requests;
begin
  if p_user is null then
    return null;
  end if;

  select * into v_row from public.geegle_profiles where id = p_user;
  if v_row.id is null then
    return null;
  end if;

  if p_user = v_uid then
    v_relation := 'self';
  elsif public.geegle_is_blocked(v_uid, p_user) then
    v_relation := 'blocked';
  elsif public.geegle_are_friends(v_uid, p_user) then
    v_relation := 'friend';
  else
    select * into v_request
    from public.geegle_friend_requests r
    where r.status = 'pending'
      and ((r.sender_id = v_uid and r.recipient_id = p_user)
        or (r.sender_id = p_user and r.recipient_id = v_uid))
    order by r.created_at desc
    limit 1;
    if v_request.id is null then
      v_relation := 'none';
    elsif v_request.sender_id = v_uid then
      v_relation := 'request_sent';
    else
      v_relation := 'request_received';
    end if;
  end if;

  return jsonb_build_object(
    'userId', v_row.id,
    'username', v_row.username,
    'alias', v_row.alias,
    'bio', v_row.bio,
    'avatarPath', v_row.avatar_path,
    'relation', v_relation,
    'requestId', v_request.id,
    'canMessage', v_relation = 'friend' and not public.geegle_is_blocked(v_uid, p_user),
    'mine', p_user = v_uid,
    'restricted', not public.geegle_social_allowed(p_user)
  );
end;
$$;

revoke all on function public.geegle_profile_card(uuid) from public, anon;
grant execute on function public.geegle_profile_card(uuid) to authenticated;

-- A username change keeps the permanent account UUID: only the synthetic auth
-- address and the canonical handle move together, in one transaction.
create or replace function public.geegle_change_username(p_username text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_name text := lower(btrim(coalesce(p_username, '')));
  v_current text;
begin
  perform public.geegle_rate_limit('username_change', 5, interval '1 hour');

  if v_name !~ '^[a-z0-9_]{3,20}$' then
    raise exception 'username_invalid' using errcode = 'P0001';
  end if;

  select username into v_current from public.geegle_profiles where id = v_uid;
  if v_current is null then
    raise exception 'not_authenticated' using errcode = 'P0001';
  end if;
  if v_current = v_name then
    return jsonb_build_object('username', v_name, 'unchanged', true);
  end if;

  if exists (
    select 1 from public.geegle_profiles p
    where p.id <> v_uid and lower(p.username) = v_name
  ) then
    raise exception 'username_taken' using errcode = 'P0001';
  end if;

  -- The address is unique in auth.users; this guard turns a race into a clear
  -- conflict instead of a raw constraint error.
  if exists (
    select 1 from auth.users u
    where u.id <> v_uid
      and lower(u.email) = v_name || '@users.geegle.internal'
  ) then
    raise exception 'username_taken' using errcode = 'P0001';
  end if;

  update auth.users
  set email = v_name || '@users.geegle.internal',
      email_confirmed_at = coalesce(email_confirmed_at, now()),
      raw_user_meta_data = jsonb_set(
        coalesce(raw_user_meta_data, '{}'::jsonb),
        '{username}',
        to_jsonb(v_name),
        true
      ),
      updated_at = now()
  where id = v_uid;

  update public.geegle_profiles
  set username = v_name, updated_at = now()
  where id = v_uid;

  return jsonb_build_object('username', v_name, 'unchanged', false);
exception
  when unique_violation then
    raise exception 'username_taken' using errcode = 'P0001';
end;
$$;

revoke all on function public.geegle_change_username(text) from public, anon;
grant execute on function public.geegle_change_username(text) to authenticated;

-- Social listings carry the alias and avatar so friend search and the Friends
-- surface can show "Alias (@username)" instead of a bare handle.
create or replace function public.geegle_list_social()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
begin
  return jsonb_build_object(
    'friends', coalesce((
      select jsonb_agg(jsonb_build_object(
               'userId', p.id,
               'username', p.username,
               'alias', p.alias,
               'avatarPath', p.avatar_path,
               'since', f.created_at
             ) order by lower(p.username))
      from public.geegle_friendships f
      join public.geegle_profiles p
        on p.id = case when f.user_low = v_uid then f.user_high else f.user_low end
      where (f.user_low = v_uid or f.user_high = v_uid)
        and f.removed_at is null
    ), '[]'::jsonb),
    'incoming', coalesce((
      select jsonb_agg(jsonb_build_object(
               'requestId', r.id,
               'userId', p.id,
               'username', p.username,
               'alias', p.alias,
               'avatarPath', p.avatar_path,
               'createdAt', r.created_at
             ) order by r.created_at)
      from public.geegle_friend_requests r
      join public.geegle_profiles p on p.id = r.sender_id
      where r.recipient_id = v_uid and r.status = 'pending'
    ), '[]'::jsonb),
    'outgoing', coalesce((
      select jsonb_agg(jsonb_build_object(
               'requestId', r.id,
               'userId', p.id,
               'username', p.username,
               'alias', p.alias,
               'avatarPath', p.avatar_path,
               'createdAt', r.created_at
             ) order by r.created_at)
      from public.geegle_friend_requests r
      join public.geegle_profiles p on p.id = r.recipient_id
      where r.sender_id = v_uid and r.status = 'pending'
    ), '[]'::jsonb),
    'blocked', coalesce((
      select jsonb_agg(jsonb_build_object(
               'userId', p.id,
               'username', p.username,
               'alias', p.alias
             ) order by lower(p.username))
      from public.geegle_blocks b
      join public.geegle_profiles p on p.id = b.blocked_id
      where b.blocker_id = v_uid
    ), '[]'::jsonb)
  );
end;
$$;

revoke all on function public.geegle_list_social() from public, anon;
grant execute on function public.geegle_list_social() to authenticated;

-- ---------------------------------------------------------------------------
-- Conversation and message shape
-- ---------------------------------------------------------------------------

alter table public.geegle_conversations
  add column if not exists icon_path text;

alter table public.geegle_messages
  add column if not exists reply_to uuid references public.geegle_messages(id) on delete set null,
  add column if not exists kind text not null default 'text',
  add column if not exists payload jsonb;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.geegle_messages'::regclass
      and conname = 'geegle_messages_kind_check'
  ) then
    alter table public.geegle_messages
      add constraint geegle_messages_kind_check
      check (kind in ('text', 'group_invite'));
  end if;
end
$$;

alter table public.geegle_messages drop constraint if exists geegle_messages_body;
alter table public.geegle_messages add constraint geegle_messages_body check (
  (unsent_at is not null and body = '')
  or (moderated_at is not null and body = '')
  or (forwarded_from is not null and body = '')
  or (kind <> 'text' and body = '')
  or (unsent_at is null
      and moderated_at is null
      and forwarded_from is null
      and kind = 'text'
      and char_length(btrim(body)) between 1 and 4000)
);

create index if not exists geegle_messages_reply_idx
  on public.geegle_messages (reply_to);

-- ---------------------------------------------------------------------------
-- Reactions
-- ---------------------------------------------------------------------------

create table if not exists public.geegle_message_reactions (
  message_id uuid not null references public.geegle_messages(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);
create index if not exists geegle_message_reactions_message_idx
  on public.geegle_message_reactions (message_id);

alter table public.geegle_message_reactions enable row level security;
revoke all on public.geegle_message_reactions from anon, authenticated;

create or replace function public.geegle_chat_react(p_message uuid, p_emoji text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_msg public.geegle_messages%rowtype;
  v_kind text;
  v_emoji text := btrim(coalesce(p_emoji, ''));
  v_added boolean;
begin
  select * into v_msg from public.geegle_messages where id = p_message;
  if not found or not public.geegle_can_read(v_msg.conversation_id) then
    raise exception 'message_not_found' using errcode = 'P0001';
  end if;
  if v_msg.unsent_at is not null or v_msg.moderated_at is not null then
    raise exception 'message_not_found' using errcode = 'P0001';
  end if;
  select kind into v_kind from public.geegle_conversations where id = v_msg.conversation_id;
  if v_kind = 'public' and v_msg.created_at < now() - interval '72 hours' then
    raise exception 'message_expired' using errcode = 'P0001';
  end if;
  if char_length(v_emoji) < 1 or char_length(v_emoji) > 16 then
    raise exception 'invalid_emoji' using errcode = 'P0001';
  end if;

  perform public.geegle_rate_limit('chat_reaction', 120, interval '1 minute');

  delete from public.geegle_message_reactions
    where message_id = p_message and user_id = v_uid and emoji = v_emoji;
  if found then
    v_added := false;
  else
    insert into public.geegle_message_reactions (message_id, user_id, emoji)
      values (p_message, v_uid, v_emoji);
    v_added := true;
  end if;

  return jsonb_build_object('added', v_added, 'emoji', v_emoji);
end;
$$;

revoke all on function public.geegle_chat_react(uuid, text) from public, anon;
grant execute on function public.geegle_chat_react(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Private saved messages
-- ---------------------------------------------------------------------------

create table if not exists public.geegle_saved_messages (
  user_id uuid not null references auth.users(id) on delete cascade,
  message_id uuid not null references public.geegle_messages(id) on delete cascade,
  saved_at timestamptz not null default now(),
  primary key (user_id, message_id)
);

alter table public.geegle_saved_messages enable row level security;
revoke all on public.geegle_saved_messages from anon, authenticated;

create or replace function public.geegle_save_message(p_message uuid, p_saved boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_msg public.geegle_messages%rowtype;
  v_kind text;
begin
  select * into v_msg from public.geegle_messages where id = p_message;
  if not found or not public.geegle_can_read(v_msg.conversation_id) then
    raise exception 'message_not_found' using errcode = 'P0001';
  end if;
  if v_msg.unsent_at is not null or v_msg.moderated_at is not null then
    raise exception 'message_not_found' using errcode = 'P0001';
  end if;
  select kind into v_kind from public.geegle_conversations where id = v_msg.conversation_id;
  if v_kind = 'public' and v_msg.created_at < now() - interval '72 hours' then
    raise exception 'message_expired' using errcode = 'P0001';
  end if;

  if coalesce(p_saved, true) then
    insert into public.geegle_saved_messages (user_id, message_id)
      values (v_uid, p_message)
      on conflict (user_id, message_id) do nothing;
  else
    delete from public.geegle_saved_messages
      where user_id = v_uid and message_id = p_message;
  end if;

  return jsonb_build_object('saved', coalesce(p_saved, true));
end;
$$;

create or replace function public.geegle_saved_messages()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
begin
  return coalesce((
    select jsonb_agg(entry order by created_at desc)
    from (
      select m.created_at, jsonb_build_object(
        'messageId', m.id,
        'conversationId', m.conversation_id,
        'conversationKind', c.kind,
        'conversationTitle', case
          when c.kind = 'group' then c.title
          when c.kind = 'dm' then coalesce(other.username, 'Direct message')
          else 'Public chat'
        end,
        'authorName', coalesce(p.alias, p.username, 'Deleted account'),
        'body', left(
          case when m.forwarded_from is not null then coalesce(root.body, 'Forwarded message') else m.body end,
          280
        ),
        'createdAt', m.created_at
      ) as entry
      from public.geegle_saved_messages s
      join public.geegle_messages m on m.id = s.message_id
      join public.geegle_conversations c on c.id = m.conversation_id
      left join public.geegle_profiles p on p.id = m.author_id
      left join public.geegle_messages root on root.id = m.forwarded_from
      left join lateral (
        select pr.username from public.geegle_conversation_members om
        join public.geegle_profiles pr on pr.id = om.user_id
        where om.conversation_id = c.id and om.user_id <> v_uid
        order by om.joined_at limit 1
      ) other on c.kind = 'dm'
      where s.user_id = v_uid
        and m.unsent_at is null
        and m.moderated_at is null
        and public.geegle_can_read(m.conversation_id)
        and not (c.kind = 'public' and m.created_at < now() - interval '72 hours')
        and not (m.forwarded_from is not null and (
          root.id is null or root.unsent_at is not null or root.moderated_at is not null
          or not public.geegle_can_read(root.conversation_id)
        ))
    ) rows
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.geegle_save_message(uuid, boolean) from public, anon;
revoke all on function public.geegle_saved_messages() from public, anon;
grant execute on function public.geegle_save_message(uuid, boolean) to authenticated;
grant execute on function public.geegle_saved_messages() to authenticated;

-- ---------------------------------------------------------------------------
-- Message pins (distinct from conversation pins)
-- ---------------------------------------------------------------------------

create table if not exists public.geegle_message_pins (
  conversation_id uuid not null references public.geegle_conversations(id) on delete cascade,
  message_id uuid not null references public.geegle_messages(id) on delete cascade,
  pinned_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (conversation_id, message_id)
);
create index if not exists geegle_message_pins_conversation_idx
  on public.geegle_message_pins (conversation_id, created_at desc);

alter table public.geegle_message_pins enable row level security;
revoke all on public.geegle_message_pins from anon, authenticated;

create or replace function public.geegle_chat_pin_message(p_message uuid, p_pinned boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_msg public.geegle_messages%rowtype;
  v_kind text;
begin
  select * into v_msg from public.geegle_messages where id = p_message;
  if not found or not public.geegle_can_read(v_msg.conversation_id) then
    raise exception 'message_not_found' using errcode = 'P0001';
  end if;
  if v_msg.unsent_at is not null or v_msg.moderated_at is not null then
    raise exception 'message_not_found' using errcode = 'P0001';
  end if;
  select kind into v_kind from public.geegle_conversations where id = v_msg.conversation_id;
  if v_kind = 'public' and v_msg.created_at < now() - interval '72 hours' then
    raise exception 'message_expired' using errcode = 'P0001';
  end if;

  if coalesce(p_pinned, true) then
    insert into public.geegle_message_pins (conversation_id, message_id, pinned_by)
      values (v_msg.conversation_id, p_message, v_uid)
      on conflict (conversation_id, message_id) do nothing;
  else
    delete from public.geegle_message_pins
      where conversation_id = v_msg.conversation_id and message_id = p_message;
  end if;

  return jsonb_build_object('pinned', coalesce(p_pinned, true));
end;
$$;

create or replace function public.geegle_chat_pinned_messages(p_conversation uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_kind text;
begin
  if not public.geegle_can_read(p_conversation) then
    raise exception 'conversation_not_found' using errcode = 'P0001';
  end if;
  select kind into v_kind from public.geegle_conversations where id = p_conversation;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'messageId', m.id,
      'authorName', coalesce(p.alias, p.username, 'Deleted account'),
      'body', left(case when m.forwarded_from is not null then coalesce(r.body, 'Forwarded message') else m.body end, 280),
      'createdAt', m.created_at
    ) order by pin.created_at desc)
    from public.geegle_message_pins pin
    join public.geegle_messages m on m.id = pin.message_id
    left join public.geegle_profiles p on p.id = m.author_id
    left join public.geegle_messages r on r.id = m.forwarded_from
    where pin.conversation_id = p_conversation
      and m.unsent_at is null
      and m.moderated_at is null
      and not (v_kind = 'public' and m.created_at < now() - interval '72 hours')
      and not (m.forwarded_from is not null and (
        r.id is null or r.unsent_at is not null or r.moderated_at is not null
        or not public.geegle_can_read(r.conversation_id)
      ))
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.geegle_chat_pin_message(uuid, boolean) from public, anon;
revoke all on function public.geegle_chat_pinned_messages(uuid) from public, anon;
grant execute on function public.geegle_chat_pin_message(uuid, boolean) to authenticated;
grant execute on function public.geegle_chat_pinned_messages(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Receipts: one row per recipient acknowledgement, never a timer.
-- ---------------------------------------------------------------------------

create table if not exists public.geegle_message_receipts (
  message_id uuid not null references public.geegle_messages(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  delivered_at timestamptz,
  seen_at timestamptz,
  primary key (message_id, user_id)
);

alter table public.geegle_message_receipts enable row level security;
revoke all on public.geegle_message_receipts from anon, authenticated;
-- Authors may read receipts for their own messages only. This also lets
-- Realtime deliver receipt changes so Sent → Delivered → Seen is live.
grant select on public.geegle_message_receipts to authenticated;
drop policy if exists geegle_receipts_author_read on public.geegle_message_receipts;
create policy geegle_receipts_author_read on public.geegle_message_receipts
  for select to authenticated
  using (
    exists (
      select 1 from public.geegle_messages m
      where m.id = message_id and m.author_id = (select auth.uid())
    )
  );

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

  insert into public.geegle_message_receipts (message_id, user_id, delivered_at, seen_at)
  select m.id, v_uid, now(), case when coalesce(p_seen, false) then now() else null end
  from public.geegle_messages m
  where m.conversation_id = p_conversation
    and m.author_id is distinct from v_uid
    and m.unsent_at is null
    and m.created_at > now() - interval '7 days'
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
-- Typing indicators (ephemeral; stale rows are ignored on read)
-- ---------------------------------------------------------------------------

create table if not exists public.geegle_typing (
  conversation_id uuid not null references public.geegle_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  updated_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

alter table public.geegle_typing enable row level security;
revoke all on public.geegle_typing from anon, authenticated;

create or replace function public.geegle_chat_set_typing(p_conversation uuid, p_typing boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
begin
  if not public.geegle_can_read(p_conversation) then
    raise exception 'conversation_not_found' using errcode = 'P0001';
  end if;

  if coalesce(p_typing, true) then
    insert into public.geegle_typing (conversation_id, user_id, updated_at)
      values (p_conversation, v_uid, now())
      on conflict (conversation_id, user_id) do update set updated_at = now();
  else
    delete from public.geegle_typing
      where conversation_id = p_conversation and user_id = v_uid;
  end if;

  return jsonb_build_object('typing', coalesce(p_typing, true));
end;
$$;

create or replace function public.geegle_chat_typing(p_conversation uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
begin
  if not public.geegle_can_read(p_conversation) then
    raise exception 'conversation_not_found' using errcode = 'P0001';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'userId', t.user_id,
      'name', coalesce(p.alias, p.username, 'Someone')
    ))
    from public.geegle_typing t
    left join public.geegle_profiles p on p.id = t.user_id
    where t.conversation_id = p_conversation
      and t.user_id <> v_uid
      and t.updated_at > now() - interval '10 seconds'
      and public.geegle_are_friends(v_uid, t.user_id) is not false
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.geegle_chat_set_typing(uuid, boolean) from public, anon;
revoke all on function public.geegle_chat_typing(uuid) from public, anon;
grant execute on function public.geegle_chat_set_typing(uuid, boolean) to authenticated;
grant execute on function public.geegle_chat_typing(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------

create table if not exists public.geegle_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null check (category in (
    'message', 'friend_request', 'group_invite', 'mention', 'login',
    'update', 'feedback', 'report'
  )),
  title text not null,
  body text,
  conversation_id uuid references public.geegle_conversations(id) on delete cascade,
  message_id uuid references public.geegle_messages(id) on delete cascade,
  link jsonb,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists geegle_notifications_user_idx
  on public.geegle_notifications (user_id, created_at desc);

alter table public.geegle_notifications enable row level security;
revoke all on public.geegle_notifications from anon, authenticated;

create table if not exists public.geegle_chat_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  show_blocked_public boolean not null default false,
  show_blocked_group boolean not null default false,
  dnd boolean not null default false,
  previews boolean not null default true,
  muted_categories text[] not null default '{}'::text[],
  updated_at timestamptz not null default now()
);

alter table public.geegle_chat_prefs enable row level security;
revoke all on public.geegle_chat_prefs from anon, authenticated;

create or replace function public.geegle_chat_prefs()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_row public.geegle_chat_prefs;
begin
  select * into v_row from public.geegle_chat_prefs where user_id = v_uid;
  return jsonb_build_object(
    'showBlockedPublic', coalesce(v_row.show_blocked_public, false),
    'showBlockedGroup', coalesce(v_row.show_blocked_group, false),
    'dnd', coalesce(v_row.dnd, false),
    'previews', coalesce(v_row.previews, true),
    'mutedCategories', coalesce(to_jsonb(v_row.muted_categories), '[]'::jsonb)
  );
end;
$$;

create or replace function public.geegle_chat_set_prefs(
  p_show_blocked_public boolean default null,
  p_show_blocked_group boolean default null,
  p_dnd boolean default null,
  p_previews boolean default null,
  p_muted_categories text[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
begin
  insert into public.geegle_chat_prefs (user_id)
    values (v_uid)
    on conflict (user_id) do nothing;

  update public.geegle_chat_prefs
  set show_blocked_public = coalesce(p_show_blocked_public, show_blocked_public),
      show_blocked_group = coalesce(p_show_blocked_group, show_blocked_group),
      dnd = coalesce(p_dnd, dnd),
      previews = coalesce(p_previews, previews),
      muted_categories = coalesce(p_muted_categories, muted_categories),
      updated_at = now()
  where user_id = v_uid;

  return public.geegle_chat_prefs();
end;
$$;

revoke all on function public.geegle_chat_prefs() from public, anon;
revoke all on function public.geegle_chat_set_prefs(boolean, boolean, boolean, boolean, text[]) from public, anon;
grant execute on function public.geegle_chat_prefs() to authenticated;
grant execute on function public.geegle_chat_set_prefs(boolean, boolean, boolean, boolean, text[]) to authenticated;

create or replace function public.geegle_notification_allowed(p_user uuid, p_category text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not coalesce((
    select prefs.dnd or p_category = any(prefs.muted_categories)
    from public.geegle_chat_prefs prefs
    where prefs.user_id = p_user
  ), false);
$$;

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
    p_user, p_category, left(p_title, 120),
    case when v_preview then left(p_body, 280) else null end,
    p_conversation, p_message, p_link
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.geegle_notification_allowed(uuid, text) from public, anon;
revoke all on function public.geegle_push_notification(uuid, text, text, text, uuid, uuid, jsonb) from public, anon;

create or replace function public.geegle_notifications(p_limit integer default 50)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100);
begin
  return coalesce((
    select jsonb_agg(entry order by created_at desc)
    from (
      select n.created_at, jsonb_build_object(
        'id', n.id,
        'category', n.category,
        'title', n.title,
        'body', n.body,
        'conversationId', n.conversation_id,
        'messageId', n.message_id,
        'link', n.link,
        'createdAt', n.created_at,
        'read', n.read_at is not null
      ) as entry
      from public.geegle_notifications n
      where n.user_id = v_uid
        and (n.conversation_id is null or public.geegle_can_read(n.conversation_id))
        and (n.message_id is null or exists (
          select 1 from public.geegle_messages mm
          where mm.id = n.message_id and mm.unsent_at is null and mm.moderated_at is null
        ))
      order by n.created_at desc
      limit v_limit
    ) rows
  ), '[]'::jsonb);
end;
$$;

create or replace function public.geegle_notification_mark(p_id uuid, p_read boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
begin
  update public.geegle_notifications
  set read_at = case when coalesce(p_read, true) then now() else null end
  where id = p_id and user_id = v_uid;
  return jsonb_build_object('ok', found);
end;
$$;

create or replace function public.geegle_notifications_mark_all()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
begin
  update public.geegle_notifications
  set read_at = now()
  where user_id = v_uid and read_at is null;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.geegle_notifications(integer) from public, anon;
revoke all on function public.geegle_notification_mark(uuid, boolean) from public, anon;
revoke all on function public.geegle_notifications_mark_all() from public, anon;
grant execute on function public.geegle_notifications(integer) to authenticated;
grant execute on function public.geegle_notification_mark(uuid, boolean) to authenticated;
grant execute on function public.geegle_notifications_mark_all() to authenticated;

-- Mention extraction happens in the database so the client cannot forge one.
create or replace function public.geegle_notify_mentions(
  p_message uuid,
  p_conversation uuid,
  p_author uuid,
  p_body text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_user uuid;
  v_kind text;
  v_title text;
begin
  select kind, coalesce(title, 'Public chat') into v_kind, v_title
  from public.geegle_conversations where id = p_conversation;

  for v_name in
    select distinct lower(match[1])
    from regexp_matches(coalesce(p_body, ''), '@([A-Za-z0-9_]{2,20})', 'g') as match
  loop
    select p.id into v_user
    from public.geegle_profiles p
    where lower(p.username) = v_name
      and p.id <> p_author
    limit 1;
    continue when v_user is null;

    -- Only a reader who can already see the conversation is notified.
    if v_kind <> 'public' and not exists (
      select 1 from public.geegle_conversation_members m
      where m.conversation_id = p_conversation and m.user_id = v_user
    ) then
      continue;
    end if;
    if public.geegle_is_blocked(p_author, v_user) then
      continue;
    end if;

    perform public.geegle_push_notification(
      v_user, 'mention',
      coalesce((select coalesce(alias, username) from public.geegle_profiles where id = p_author), 'Someone')
        || ' mentioned you',
      p_body, p_conversation, p_message,
      jsonb_build_object('tab', 'chat', 'conversationId', p_conversation, 'messageId', p_message)
    );
  end loop;
end;
$$;

revoke all on function public.geegle_notify_mentions(uuid, uuid, uuid, text) from public, anon;

-- Message notifications: private and group conversations notify every other
-- member; the public room notifies mentions only.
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

  select coalesce(alias, username, 'Someone') into v_author
  from public.geegle_profiles where id = new.author_id;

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
    perform public.geegle_push_notification(
      v_member, 'message',
      v_author,
      new.body,
      new.conversation_id, new.id,
      jsonb_build_object('tab', 'chat', 'conversationId', new.conversation_id, 'messageId', new.id)
    );
  end loop;

  perform public.geegle_notify_mentions(new.id, new.conversation_id, new.author_id, new.body);
  return new;
end;
$$;

revoke all on function public.geegle_tg_notify_message() from public, anon;
drop trigger if exists geegle_notify_message on public.geegle_messages;
create trigger geegle_notify_message
  after insert on public.geegle_messages
  for each row execute function public.geegle_tg_notify_message();

create or replace function public.geegle_tg_notify_friend_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
begin
  if new.status <> 'pending' then
    return new;
  end if;
  select coalesce(alias, username, 'Someone') into v_name
  from public.geegle_profiles where id = new.sender_id;
  perform public.geegle_push_notification(
    new.recipient_id, 'friend_request', v_name || ' sent a friend request',
    null, null, null, jsonb_build_object('tab', 'friends')
  );
  return new;
end;
$$;

revoke all on function public.geegle_tg_notify_friend_request() from public, anon;
drop trigger if exists geegle_notify_friend_request on public.geegle_friend_requests;
create trigger geegle_notify_friend_request
  after insert on public.geegle_friend_requests
  for each row execute function public.geegle_tg_notify_friend_request();

-- A new auth session is a login notification. Account creation also produces
-- one, which is accurate: the new account has just signed in.
create or replace function public.geegle_tg_notify_login()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.geegle_push_notification(
    new.user_id, 'login', 'New sign-in',
    nullif(new.user_agent, ''), null, null,
    jsonb_build_object('tab', 'settings', 'settingsTab', 'preferences')
  );
  return new;
end;
$$;

revoke all on function public.geegle_tg_notify_login() from public, anon;

do $$
begin
  if to_regclass('auth.sessions') is not null then
    drop trigger if exists geegle_notify_login on auth.sessions;
    create trigger geegle_notify_login
      after insert on auth.sessions
      for each row execute function public.geegle_tg_notify_login();
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- Active sessions for the requesting account only
-- ---------------------------------------------------------------------------

create or replace function public.geegle_active_sessions()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', s.id,
      'createdAt', s.created_at,
      'lastSeenAt', greatest(s.created_at, coalesce(s.refreshed_at, s.updated_at)),
      'notAfter', s.not_after,
      'userAgent', s.user_agent,
      'ip', host(s.ip)
    ) order by greatest(s.created_at, coalesce(s.refreshed_at, s.updated_at)) desc)
    from auth.sessions s
    where s.user_id = v_uid
    limit 20
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.geegle_active_sessions() from public, anon;
grant execute on function public.geegle_active_sessions() to authenticated;

-- ---------------------------------------------------------------------------
-- Group icons
-- ---------------------------------------------------------------------------

create or replace function public.geegle_chat_set_icon(p_conversation uuid, p_path text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_path text := nullif(btrim(coalesce(p_path, '')), '');
  v_owner uuid;
begin
  select created_by into v_owner from public.geegle_conversations
  where id = p_conversation and kind = 'group';
  if v_owner is null then
    raise exception 'not_a_group' using errcode = 'P0001';
  end if;
  if not public.geegle_is_conversation_member(p_conversation) then
    raise exception 'not_a_member' using errcode = 'P0001';
  end if;

  if v_path is not null and (
    v_path not like p_conversation::text || '/%' or v_path ~ '\.\.'
  ) then
    raise exception 'invalid_path' using errcode = 'P0001';
  end if;

  update public.geegle_conversations
  set icon_path = v_path, updated_at = now()
  where id = p_conversation;

  return jsonb_build_object('iconPath', v_path);
end;
$$;

revoke all on function public.geegle_chat_set_icon(uuid, text) from public, anon;
grant execute on function public.geegle_chat_set_icon(uuid, text) to authenticated;

do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'storage schema not present; group icon bucket skipped';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values (
      'geegle-group-icons', 'geegle-group-icons', false, 1048576,
      array['image/png', 'image/jpeg', 'image/webp']
    )
    on conflict (id) do update
      set public = false,
          file_size_limit = excluded.file_size_limit,
          allowed_mime_types = excluded.allowed_mime_types;

  begin
    drop policy if exists geegle_group_icons_select on storage.objects;
    create policy geegle_group_icons_select on storage.objects
      for select to authenticated
      using (
        bucket_id = 'geegle-group-icons'
        and public.geegle_is_conversation_member(((storage.foldername(name))[1])::uuid)
      );

    drop policy if exists geegle_group_icons_insert on storage.objects;
    create policy geegle_group_icons_insert on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'geegle-group-icons'
        and public.geegle_is_conversation_member(((storage.foldername(name))[1])::uuid)
      );

    drop policy if exists geegle_group_icons_update on storage.objects;
    create policy geegle_group_icons_update on storage.objects
      for update to authenticated
      using (
        bucket_id = 'geegle-group-icons'
        and public.geegle_is_conversation_member(((storage.foldername(name))[1])::uuid)
      );

    drop policy if exists geegle_group_icons_delete on storage.objects;
    create policy geegle_group_icons_delete on storage.objects
      for delete to authenticated
      using (
        bucket_id = 'geegle-group-icons'
        and public.geegle_is_conversation_member(((storage.foldername(name))[1])::uuid)
      );
  exception when insufficient_privilege then
    raise notice 'no privilege on storage.objects; group icon policies skipped';
  end;
end
$$;

-- Avatars must be readable by the owner and by accepted friends, otherwise a
-- profile picture could never appear in chat or on a profile screen.
do $$
begin
  if to_regclass('storage.objects') is null then
    return;
  end if;
  begin
    drop policy if exists geegle_avatars_select on storage.objects;
    create policy geegle_avatars_select on storage.objects
      for select to authenticated
      using (
        bucket_id = 'geegle-avatars'
        and (
          (storage.foldername(name))[1] = (select auth.uid())::text
          or public.geegle_are_friends(
            (select auth.uid()),
            ((storage.foldername(name))[1])::uuid
          )
        )
      );
  exception when insufficient_privilege then
    raise notice 'no privilege on storage.objects; avatar read policy skipped';
  end;
end
$$;

-- ---------------------------------------------------------------------------
-- Group invitations: an invitation is never a membership.
-- ---------------------------------------------------------------------------

create table if not exists public.geegle_group_invitations (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.geegle_conversations(id) on delete cascade,
  inviter_id uuid not null references auth.users(id) on delete cascade,
  invitee_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'declined', 'revoked', 'expired')),
  message_id uuid references public.geegle_messages(id) on delete set null,
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  expires_at timestamptz not null default now() + interval '7 days',
  constraint geegle_group_invitations_not_self check (inviter_id <> invitee_id)
);
create unique index if not exists geegle_group_invitations_pending
  on public.geegle_group_invitations (conversation_id, invitee_id)
  where status = 'pending';
create index if not exists geegle_group_invitations_invitee_idx
  on public.geegle_group_invitations (invitee_id, created_at desc);

alter table public.geegle_group_invitations enable row level security;
revoke all on public.geegle_group_invitations from anon, authenticated;

create or replace function public.geegle_chat_invite(p_conversation uuid, p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_title text;
  v_dm uuid;
  v_invite uuid;
  v_message uuid;
  v_name text;
begin
  if p_user is null or p_user = v_uid then
    raise exception 'invalid_target' using errcode = 'P0001';
  end if;
  select coalesce(title, 'Group') into v_title
  from public.geegle_conversations
  where id = p_conversation and kind = 'group';
  if v_title is null then
    raise exception 'not_a_group' using errcode = 'P0001';
  end if;
  if not public.geegle_is_conversation_member(p_conversation) then
    raise exception 'not_a_member' using errcode = 'P0001';
  end if;
  if not public.geegle_social_allowed(v_uid) then
    raise exception 'social_restricted' using errcode = 'P0001';
  end if;
  if not public.geegle_are_friends(v_uid, p_user) then
    raise exception 'not_friends' using errcode = 'P0001';
  end if;
  if public.geegle_is_blocked(v_uid, p_user) then
    raise exception 'blocked' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.geegle_conversation_members
    where conversation_id = p_conversation and user_id = p_user
  ) then
    return jsonb_build_object('status', 'already_member');
  end if;
  if (
    select count(*) from public.geegle_conversation_members
    where conversation_id = p_conversation
  ) >= 25 then
    raise exception 'group_full' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from public.geegle_group_invitations
    where conversation_id = p_conversation and invitee_id = p_user and status = 'pending'
  ) then
    return jsonb_build_object('status', 'duplicate');
  end if;

  perform public.geegle_rate_limit('group_invite', 40, interval '1 hour');

  insert into public.geegle_group_invitations (conversation_id, inviter_id, invitee_id)
    values (p_conversation, v_uid, p_user)
    returning id into v_invite;

  -- The invitation card is delivered to the pair's private conversation, so it
  -- arrives where the invitee already reads messages.
  select (public.geegle_chat_open_dm(p_user)->>'conversationId')::uuid into v_dm;

  select coalesce(alias, username, 'Someone') into v_name
  from public.geegle_profiles where id = v_uid;

  insert into public.geegle_messages (conversation_id, author_id, body, kind, payload)
    values (
      v_dm, v_uid, '', 'group_invite',
      jsonb_build_object(
        'invitationId', v_invite,
        'conversationId', p_conversation,
        'title', v_title,
        'inviterName', v_name
      )
    )
    returning id into v_message;

  update public.geegle_group_invitations set message_id = v_message where id = v_invite;
  update public.geegle_conversations set updated_at = now() where id in (v_dm, p_conversation);

  perform public.geegle_push_notification(
    p_user, 'group_invite',
    v_name || ' invited you to ' || v_title,
    null, v_dm, v_message,
    jsonb_build_object('tab', 'chat', 'conversationId', v_dm, 'messageId', v_message)
  );

  return jsonb_build_object('status', 'invited', 'invitationId', v_invite, 'messageId', v_message);
end;
$$;

create or replace function public.geegle_group_invitations()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
begin
  update public.geegle_group_invitations
  set status = 'expired', responded_at = now()
  where invitee_id = v_uid and status = 'pending' and expires_at <= now();

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'invitationId', i.id,
      'conversationId', i.conversation_id,
      'title', c.title,
      'inviterName', coalesce(p.alias, p.username, 'Someone'),
      'messageId', i.message_id,
      'createdAt', i.created_at,
      'expiresAt', i.expires_at
    ) order by i.created_at desc)
    from public.geegle_group_invitations i
    join public.geegle_conversations c on c.id = i.conversation_id
    left join public.geegle_profiles p on p.id = i.inviter_id
    where i.invitee_id = v_uid and i.status = 'pending' and i.expires_at > now()
  ), '[]'::jsonb);
end;
$$;

create or replace function public.geegle_group_invitation_respond(
  p_invitation uuid,
  p_accept boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_row public.geegle_group_invitations;
  v_title text;
  v_count int;
begin
  select * into v_row from public.geegle_group_invitations
  where id = p_invitation for update;
  if not found or v_row.invitee_id <> v_uid then
    raise exception 'invitation_not_found' using errcode = 'P0001';
  end if;
  if v_row.status <> 'pending' then
    return jsonb_build_object('status', v_row.status);
  end if;
  if v_row.expires_at <= now() then
    update public.geegle_group_invitations
    set status = 'expired', responded_at = now() where id = p_invitation;
    return jsonb_build_object('status', 'expired');
  end if;

  if not coalesce(p_accept, false) then
    update public.geegle_group_invitations
    set status = 'declined', responded_at = now() where id = p_invitation;
    return jsonb_build_object('status', 'declined');
  end if;

  if not public.geegle_are_friends(v_row.inviter_id, v_uid)
     or public.geegle_is_blocked(v_row.inviter_id, v_uid) then
    update public.geegle_group_invitations
    set status = 'revoked', responded_at = now() where id = p_invitation;
    raise exception 'invitation_revoked' using errcode = 'P0001';
  end if;

  select title into v_title from public.geegle_conversations
  where id = v_row.conversation_id and kind = 'group';
  if v_title is null then
    update public.geegle_group_invitations
    set status = 'revoked', responded_at = now() where id = p_invitation;
    raise exception 'invitation_revoked' using errcode = 'P0001';
  end if;

  select count(*) into v_count from public.geegle_conversation_members
  where conversation_id = v_row.conversation_id;
  if v_count >= 25 then
    raise exception 'group_full' using errcode = 'P0001';
  end if;

  insert into public.geegle_conversation_members (conversation_id, user_id)
    values (v_row.conversation_id, v_uid)
    on conflict (conversation_id, user_id) do nothing;

  update public.geegle_group_invitations
  set status = 'accepted', responded_at = now() where id = p_invitation;
  update public.geegle_conversations set updated_at = now() where id = v_row.conversation_id;

  perform public.geegle_push_notification(
    v_row.inviter_id, 'group_invite',
    coalesce((select coalesce(alias, username) from public.geegle_profiles where id = v_uid), 'Someone')
      || ' accepted your invitation to ' || v_title,
    null, v_row.conversation_id, null,
    jsonb_build_object('tab', 'chat', 'conversationId', v_row.conversation_id)
  );

  return jsonb_build_object('status', 'accepted', 'conversationId', v_row.conversation_id);
end;
$$;

create or replace function public.geegle_group_invitation_revoke(p_invitation uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_row public.geegle_group_invitations;
begin
  select * into v_row from public.geegle_group_invitations
  where id = p_invitation for update;
  if not found then
    raise exception 'invitation_not_found' using errcode = 'P0001';
  end if;
  if v_row.inviter_id <> v_uid then
    raise exception 'not_author' using errcode = 'P0001';
  end if;
  if v_row.status = 'pending' then
    update public.geegle_group_invitations
    set status = 'revoked', responded_at = now() where id = p_invitation;
  end if;
  return jsonb_build_object('status', 'revoked');
end;
$$;

revoke all on function public.geegle_chat_invite(uuid, uuid) from public, anon;
revoke all on function public.geegle_group_invitations() from public, anon;
revoke all on function public.geegle_group_invitation_respond(uuid, boolean) from public, anon;
revoke all on function public.geegle_group_invitation_revoke(uuid) from public, anon;
grant execute on function public.geegle_chat_invite(uuid, uuid) to authenticated;
grant execute on function public.geegle_group_invitations() to authenticated;
grant execute on function public.geegle_group_invitation_respond(uuid, boolean) to authenticated;
grant execute on function public.geegle_group_invitation_revoke(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Server reports
-- ---------------------------------------------------------------------------

create table if not exists public.geegle_server_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users(id) on delete cascade,
  service_id text not null check (char_length(service_id) between 1 and 80),
  server_index integer not null default 0 check (server_index >= 0),
  reason text not null check (char_length(btrim(reason)) between 1 and 500),
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  created_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  resolution text
);
create index if not exists geegle_server_reports_open_idx
  on public.geegle_server_reports (status, created_at desc);

alter table public.geegle_server_reports enable row level security;
revoke all on public.geegle_server_reports from anon, authenticated;

create or replace function public.geegle_report_server(
  p_service text,
  p_server integer,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_service text := btrim(coalesce(p_service, ''));
  v_id uuid;
begin
  if char_length(v_service) < 1 or char_length(v_service) > 80 then
    raise exception 'invalid_service' using errcode = 'P0001';
  end if;
  if char_length(v_reason) < 1 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;

  perform public.geegle_rate_limit('server_report', 5, interval '1 hour');
  if exists (
    select 1 from public.geegle_server_reports r
    where r.reporter_id = v_uid
      and r.service_id = v_service
      and r.server_index = greatest(coalesce(p_server, 0), 0)
      and r.status = 'open'
      and r.created_at > now() - interval '1 hour'
  ) then
    raise exception 'duplicate' using errcode = 'P0001';
  end if;

  insert into public.geegle_server_reports (reporter_id, service_id, server_index, reason)
    values (v_uid, v_service, greatest(coalesce(p_server, 0), 0), left(v_reason, 500))
    returning id into v_id;

  return jsonb_build_object('status', 'reported', 'reportId', v_id);
end;
$$;

create or replace function public.geegle_my_server_reports()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'serviceId', r.service_id, 'server', r.server_index,
      'reason', r.reason, 'status', r.status, 'createdAt', r.created_at,
      'resolution', r.resolution
    ) order by r.created_at desc)
    from public.geegle_server_reports r
    where r.reporter_id = v_uid
    limit 50
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.geegle_report_server(text, integer, text) from public, anon;
revoke all on function public.geegle_my_server_reports() from public, anon;
grant execute on function public.geegle_report_server(text, integer, text) to authenticated;
grant execute on function public.geegle_my_server_reports() to authenticated;

-- ---------------------------------------------------------------------------
-- Recovery: soft-deleted user-owned items with a 30-day window
-- ---------------------------------------------------------------------------

create table if not exists public.geegle_deleted_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  item_type text not null check (item_type in (
    'layout', 'collection', 'note', 'asset', 'game_save', 'appearance'
  )),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  payload jsonb not null default '{}'::jsonb,
  deleted_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days'
);
create index if not exists geegle_deleted_items_user_idx
  on public.geegle_deleted_items (user_id, deleted_at desc);

alter table public.geegle_deleted_items enable row level security;
revoke all on public.geegle_deleted_items from anon, authenticated;

create or replace function public.geegle_deleted_items()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
begin
  delete from public.geegle_deleted_items
  where user_id = v_uid and expires_at <= now();

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', d.id, 'itemType', d.item_type, 'name', d.name,
      'payload', d.payload, 'deletedAt', d.deleted_at, 'expiresAt', d.expires_at
    ) order by d.deleted_at desc)
    from public.geegle_deleted_items d
    where d.user_id = v_uid and d.expires_at > now()
  ), '[]'::jsonb);
end;
$$;

create or replace function public.geegle_record_deletion(
  p_type text,
  p_name text,
  p_payload jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_id uuid;
begin
  if p_type not in ('layout', 'collection', 'note', 'asset', 'game_save', 'appearance') then
    raise exception 'invalid_type' using errcode = 'P0001';
  end if;
  perform public.geegle_rate_limit('recovery_record', 60, interval '1 hour');

  insert into public.geegle_deleted_items (user_id, item_type, name, payload)
    values (v_uid, p_type, left(btrim(coalesce(p_name, 'Untitled')), 120), coalesce(p_payload, '{}'::jsonb))
    returning id into v_id;

  return jsonb_build_object('id', v_id);
end;
$$;

create or replace function public.geegle_restore_deleted(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_row public.geegle_deleted_items;
begin
  select * into v_row from public.geegle_deleted_items
  where id = p_id and user_id = v_uid;
  if not found then
    raise exception 'item_not_found' using errcode = 'P0001';
  end if;
  if v_row.expires_at <= now() then
    delete from public.geegle_deleted_items where id = p_id;
    raise exception 'item_expired' using errcode = 'P0001';
  end if;

  delete from public.geegle_deleted_items where id = p_id;
  return jsonb_build_object('itemType', v_row.item_type, 'name', v_row.name, 'payload', v_row.payload);
end;
$$;

create or replace function public.geegle_purge_deleted(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
begin
  delete from public.geegle_deleted_items where id = p_id and user_id = v_uid;
  return jsonb_build_object('ok', found);
end;
$$;

revoke all on function public.geegle_deleted_items() from public, anon;
revoke all on function public.geegle_record_deletion(text, text, jsonb) from public, anon;
revoke all on function public.geegle_restore_deleted(uuid) from public, anon;
revoke all on function public.geegle_purge_deleted(uuid) from public, anon;
grant execute on function public.geegle_deleted_items() to authenticated;
grant execute on function public.geegle_record_deletion(text, text, jsonb) to authenticated;
grant execute on function public.geegle_restore_deleted(uuid) to authenticated;
grant execute on function public.geegle_purge_deleted(uuid) to authenticated;

-- The audit trail is shared with 0009's moderation actions, so its action
-- vocabulary must admit the manager operations added below.
alter table public.geegle_moderation_actions
  drop constraint if exists geegle_moderation_actions_action_check;
alter table public.geegle_moderation_actions
  add constraint geegle_moderation_actions_action_check check (action in (
    'remove_message', 'mute', 'resolve_report', 'dismiss_report',
    'restrict_social', 'restrict_full', 'clear_restriction',
    'remove_friendship', 'delete_account',
    'server_report_resolved', 'server_report_dismissed'
  ));

-- ---------------------------------------------------------------------------
-- Management tools (authorization is the managers table, checked server-side)
-- ---------------------------------------------------------------------------

create or replace function public.geegle_manager_account_search(p_query text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_manager();
  v_term text := lower(btrim(coalesce(p_query, '')));
begin
  if char_length(v_term) < 2 then
    return '[]'::jsonb;
  end if;
  v_term := replace(replace(replace(v_term, '\', '\\'), '%', '\%'), '_', '\_');

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'userId', p.id,
      'username', p.username,
      'alias', p.alias,
      'restriction', r.kind,
      'restrictedUntil', r.until,
      'restrictionReason', r.reason
    ) order by lower(p.username))
    from public.geegle_profiles p
    left join public.geegle_account_restrictions r on r.user_id = p.id
    where lower(p.username) like v_term || '%' or lower(coalesce(p.alias, '')) like v_term || '%'
    limit 25
  ), '[]'::jsonb);
end;
$$;

create or replace function public.geegle_manager_restrict(
  p_user uuid,
  p_kind text,
  p_minutes integer,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_manager();
  v_reason text := btrim(coalesce(p_reason, ''));
begin
  if p_user is null or p_user = v_uid then
    raise exception 'invalid_target' using errcode = 'P0001';
  end if;
  if p_kind not in ('social', 'full') then
    raise exception 'invalid_restriction' using errcode = 'P0001';
  end if;
  if char_length(v_reason) < 3 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;

  insert into public.geegle_account_restrictions (user_id, kind, reason, until, created_by)
    values (
      p_user, p_kind, left(v_reason, 500),
      case when p_minutes is null or p_minutes <= 0 then null else now() + make_interval(mins => p_minutes) end,
      v_uid
    )
    on conflict (user_id) do update
      set kind = excluded.kind,
          reason = excluded.reason,
          until = excluded.until,
          created_by = excluded.created_by,
          created_at = now();

  insert into public.geegle_moderation_actions (moderator_id, action, target_user, reason)
    values (v_uid, 'restrict_' || p_kind, p_user, left(v_reason, 500));

  return jsonb_build_object('status', 'restricted');
end;
$$;

create or replace function public.geegle_manager_clear_restriction(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_manager();
begin
  delete from public.geegle_account_restrictions where user_id = p_user;
  insert into public.geegle_moderation_actions (moderator_id, action, target_user, reason)
    values (v_uid, 'clear_restriction', p_user, 'Restriction lifted');
  return jsonb_build_object('status', 'cleared');
end;
$$;

create or replace function public.geegle_manager_remove_friendship(p_a uuid, p_b uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_manager();
begin
  update public.geegle_friendships
  set removed_at = now()
  where user_low = least(p_a, p_b)
    and user_high = greatest(p_a, p_b)
    and removed_at is null;

  insert into public.geegle_moderation_actions (moderator_id, action, target_user, reason)
    values (v_uid, 'remove_friendship', p_a, 'Friendship with ' || p_b::text || ' removed');

  return jsonb_build_object('status', 'removed');
end;
$$;

create or replace function public.geegle_manager_delete_account(p_user uuid, p_confirm text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_manager();
  v_name text;
begin
  if p_user = v_uid then
    raise exception 'invalid_target' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.geegle_managers where user_id = p_user) then
    raise exception 'invalid_target' using errcode = 'P0001';
  end if;
  select username into v_name from public.geegle_profiles where id = p_user;
  if v_name is null then
    raise exception 'account_not_found' using errcode = 'P0001';
  end if;
  if lower(btrim(coalesce(p_confirm, ''))) <> lower(v_name) then
    raise exception 'confirmation_mismatch' using errcode = 'P0001';
  end if;

  insert into public.geegle_moderation_actions (moderator_id, action, target_user, reason)
    values (v_uid, 'delete_account', p_user, 'Deleted @' || v_name);

  delete from auth.users where id = p_user;
  return jsonb_build_object('status', 'deleted');
end;
$$;

create or replace function public.geegle_manager_reports()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_manager();
begin
  return jsonb_build_object(
    'servers', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'serviceId', r.service_id, 'server', r.server_index,
        'reason', r.reason, 'status', r.status, 'createdAt', r.created_at,
        'reporter', coalesce(p.username, 'Unknown'),
        'resolution', r.resolution
      ) order by r.created_at desc)
      from public.geegle_server_reports r
      left join public.geegle_profiles p on p.id = r.reporter_id
      where r.status = 'open'
      limit 50
    ), '[]'::jsonb),
    'users', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'reportedId', r.reported_id,
        'reportedName', coalesce(p.username, 'Unknown'),
        'reason', r.reason, 'createdAt', r.created_at
      ) order by r.created_at desc)
      from public.geegle_reports r
      left join public.geegle_profiles p on p.id = r.reported_id
      limit 50
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.geegle_manager_resolve_server_report(
  p_report uuid,
  p_resolution text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_manager();
  v_row public.geegle_server_reports;
begin
  if p_resolution not in ('resolved', 'dismissed') then
    raise exception 'invalid_resolution' using errcode = 'P0001';
  end if;
  select * into v_row from public.geegle_server_reports where id = p_report for update;
  if not found or v_row.status <> 'open' then
    raise exception 'report_not_found' using errcode = 'P0001';
  end if;

  update public.geegle_server_reports
  set status = p_resolution, reviewed_by = v_uid, reviewed_at = now(), resolution = p_resolution
  where id = p_report;

  insert into public.geegle_moderation_actions (moderator_id, action, report_id, reason)
    values (v_uid, 'server_report_' || p_resolution, p_report, v_row.reason);

  perform public.geegle_push_notification(
    v_row.reporter_id, 'report', 'Your server report was reviewed',
    'Report for ' || v_row.service_id || ' was ' || p_resolution || '.',
    null, null, jsonb_build_object('tab', 'settings', 'settingsTab', 'preferences')
  );

  return jsonb_build_object('status', p_resolution);
end;
$$;

revoke all on function public.geegle_manager_account_search(text) from public, anon;
revoke all on function public.geegle_manager_restrict(uuid, text, integer, text) from public, anon;
revoke all on function public.geegle_manager_clear_restriction(uuid) from public, anon;
revoke all on function public.geegle_manager_remove_friendship(uuid, uuid) from public, anon;
revoke all on function public.geegle_manager_delete_account(uuid, text) from public, anon;
revoke all on function public.geegle_manager_reports() from public, anon;
revoke all on function public.geegle_manager_resolve_server_report(uuid, text) from public, anon;
grant execute on function public.geegle_manager_account_search(text) to authenticated;
grant execute on function public.geegle_manager_restrict(uuid, text, integer, text) to authenticated;
grant execute on function public.geegle_manager_clear_restriction(uuid) to authenticated;
grant execute on function public.geegle_manager_remove_friendship(uuid, uuid) to authenticated;
grant execute on function public.geegle_manager_delete_account(uuid, text) to authenticated;
grant execute on function public.geegle_manager_reports() to authenticated;
grant execute on function public.geegle_manager_resolve_server_report(uuid, text) to authenticated;

alter table public.geegle_conversation_members
  add column if not exists muted boolean not null default false;

create or replace function public.geegle_chat_set_muted(p_conversation uuid, p_muted boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
begin
  if not public.geegle_can_read(p_conversation) then
    raise exception 'conversation_not_found' using errcode = 'P0001';
  end if;
  update public.geegle_conversation_members
  set muted = coalesce(p_muted, false)
  where conversation_id = p_conversation and user_id = v_uid;
  return jsonb_build_object('muted', coalesce(p_muted, false));
end;
$$;

revoke all on function public.geegle_chat_set_muted(uuid, boolean) from public, anon;
grant execute on function public.geegle_chat_set_muted(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Conversation list: aliases, avatars, icons, hidden unsent last messages and
-- retention-aware unread counts.
-- ---------------------------------------------------------------------------

create or replace function public.geegle_chat_overview()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_public uuid;
begin
  select id into v_public from public.geegle_conversations where kind = 'public' limit 1;
  if v_public is not null then
    insert into public.geegle_conversation_members (conversation_id, user_id)
      values (v_public, v_uid)
      on conflict (conversation_id, user_id) do nothing;
  end if;

  return coalesce((
    select jsonb_agg(entry order by is_public desc, is_pinned desc, activity desc, title_sort asc)
    from (
      select
        jsonb_build_object(
          'id', c.id,
          'kind', c.kind,
          'title', case
                     when c.kind = 'group' then c.title
                     when c.kind = 'dm' then coalesce(other.alias, other.username, 'Direct message')
                     else 'Public chat'
                   end,
          'iconPath', c.icon_path,
          'otherUserId', case when c.kind = 'dm' then other.id end,
          'otherAvatarPath', case when c.kind = 'dm' then other.avatar_path end,
          'role', m.role,
          'pinned', pin.user_id is not null,
          'muted', m.muted,
          'memberCount', (
            select count(*) from public.geegle_conversation_members mm
            where mm.conversation_id = c.id
          ),
          'lastActivityAt', coalesce(last.created_at, c.created_at),
          'lastMessage', case when last.id is null then null else jsonb_build_object(
            'id', last.id,
            'authorName', coalesce(last_author.alias, last_author.username, 'Deleted account'),
            'body', case
                      when last.moderated_at is not null then null
                      when last.forwarded_from is not null then null
                      else left(last.body, 140)
                    end,
            'forwarded', last.forwarded_from is not null,
            'unsent', false,
            'createdAt', last.created_at,
            'mine', last.author_id is not distinct from v_uid
          ) end,
          'unread', (
            select count(*) from public.geegle_messages um
            where um.conversation_id = c.id
              and um.created_at > coalesce(m.last_read_at, m.joined_at)
              and um.author_id is distinct from v_uid
              and um.unsent_at is null
              and um.moderated_at is null
              and not (c.kind = 'public' and um.created_at < now() - interval '72 hours')
              and not exists (
                select 1 from public.geegle_message_hidden h
                where h.message_id = um.id and h.user_id = v_uid
              )
          )
        ) as entry,
        (c.kind = 'public') as is_public,
        (pin.user_id is not null) as is_pinned,
        coalesce(last.created_at, c.created_at) as activity,
        lower(coalesce(c.title, other.username, 'public chat')) as title_sort
      from public.geegle_conversations c
      join public.geegle_conversation_members m
        on m.conversation_id = c.id and m.user_id = v_uid
      left join public.geegle_conversation_pins pin
        on pin.conversation_id = c.id and pin.user_id = v_uid
      left join lateral (
        select p.id, p.username, p.alias, p.avatar_path
        from public.geegle_conversation_members om
        join public.geegle_profiles p on p.id = om.user_id
        where om.conversation_id = c.id and om.user_id <> v_uid
        order by om.joined_at
        limit 1
      ) other on c.kind = 'dm'
      left join lateral (
        select msg.id, msg.author_id, msg.body, msg.created_at, msg.unsent_at,
               msg.moderated_at, msg.forwarded_from
        from public.geegle_messages msg
        where msg.conversation_id = c.id
          and msg.unsent_at is null
          and not exists (
            select 1 from public.geegle_message_hidden h
            where h.message_id = msg.id and h.user_id = v_uid
          )
        order by msg.created_at desc, msg.id desc
        limit 1
      ) last on true
      left join public.geegle_profiles last_author on last_author.id = last.author_id
    ) s
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- Messages: replies, reactions, pins, saved state, receipts, aliases/avatars,
-- hidden unsent rows, blocked-message preferences and public retention.
-- ---------------------------------------------------------------------------

create or replace function public.geegle_chat_messages(
  p_conversation uuid,
  p_before timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 30
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_limit int := least(greatest(coalesce(p_limit, 30), 1), 50);
  v_kind text;
  v_show_blocked boolean := false;
  v_public_cutoff timestamptz;
begin
  if not public.geegle_can_read(p_conversation) then
    raise exception 'conversation_not_found' using errcode = 'P0001';
  end if;
  select kind into v_kind from public.geegle_conversations where id = p_conversation;
  v_public_cutoff := case when v_kind = 'public' then now() - interval '72 hours' else null end;

  select case
    when v_kind = 'public' then prefs.show_blocked_public
    when v_kind = 'group' then prefs.show_blocked_group
    else true
  end into v_show_blocked
  from (select 1) base
  left join public.geegle_chat_prefs prefs on prefs.user_id = v_uid;
  v_show_blocked := coalesce(v_show_blocked, v_kind = 'dm');

  return coalesce((
    select jsonb_agg(entry order by created_at desc, id desc)
    from (
      select
        msg.created_at,
        msg.id,
        jsonb_build_object(
          'id', msg.id,
          'conversationId', msg.conversation_id,
          'kind', msg.kind,
          'payload', msg.payload,
          'body', case
                    when msg.unsent_at is not null or msg.moderated_at is not null then null
                    when msg.kind <> 'text' then null
                    when msg.forwarded_from is null then msg.body
                    when root.id is not null
                      and root.unsent_at is null
                      and root.moderated_at is null
                      and public.geegle_can_read(root.conversation_id)
                      and (root.conversation_id is distinct from p_conversation or v_public_cutoff is null or root.created_at > v_public_cutoff)
                      and not exists (
                        select 1 from public.geegle_message_hidden h
                        where h.message_id = root.id and h.user_id = v_uid
                      )
                    then root.body
                    else null
                  end,
          'createdAt', msg.created_at,
          'editedAt', msg.edited_at,
          'unsent', msg.unsent_at is not null,
          'moderated', msg.moderated_at is not null,
          'authorId', msg.author_id,
          'authorName', coalesce(author.alias, author.username, 'Deleted account'),
          'authorUsername', author.username,
          'authorAlias', author.alias,
          'authorAvatarPath', author.avatar_path,
          'mine', msg.author_id is not distinct from v_uid,
          'replyTo', case
            when msg.reply_to is null then null
            when parent.id is not null
              and parent.unsent_at is null
              and parent.moderated_at is null
              and public.geegle_can_read(parent.conversation_id)
              and (v_public_cutoff is null or parent.created_at > v_public_cutoff)
              and not exists (
                select 1 from public.geegle_message_hidden h
                where h.message_id = parent.id and h.user_id = v_uid
              )
            then jsonb_build_object(
              'messageId', parent.id,
              'authorName', coalesce(parent_author.alias, parent_author.username, 'Deleted account'),
              'body', left(case when parent.forwarded_from is not null then coalesce(parent_root.body, '') else parent.body end, 140),
              'createdAt', parent.created_at,
              'available', true
            )
            else jsonb_build_object('available', false)
          end,
          'forwarded', case
            when msg.forwarded_from is null then null
            when root.id is not null
              and root.unsent_at is null
              and root.moderated_at is null
              and public.geegle_can_read(root.conversation_id)
              and (v_public_cutoff is null or root.created_at > v_public_cutoff)
              and not exists (
                select 1 from public.geegle_message_hidden h
                where h.message_id = root.id and h.user_id = v_uid
              )
            then jsonb_build_object(
              'messageId', root.id,
              'conversationId', root.conversation_id,
              'authorName', coalesce(root_author.alias, root_author.username, 'Deleted account'),
              'createdAt', root.created_at,
              'available', true
            )
            else jsonb_build_object('available', false)
          end,
          'reactions', coalesce((
            select jsonb_agg(jsonb_build_object(
              'emoji', grouped.emoji,
              'count', grouped.count,
              'mine', grouped.mine
            ) order by grouped.count desc, grouped.emoji)
            from (
              select r.emoji, count(*) as count, bool_or(r.user_id = v_uid) as mine
              from public.geegle_message_reactions r
              where r.message_id = msg.id
              group by r.emoji
            ) grouped
          ), '[]'::jsonb),
          'pinned', exists (
            select 1 from public.geegle_message_pins mp where mp.message_id = msg.id
          ),
          'saved', exists (
            select 1 from public.geegle_saved_messages sm
            where sm.message_id = msg.id and sm.user_id = v_uid
          ),
          'receipts', case
            when v_kind = 'dm' and msg.author_id = v_uid then jsonb_build_object(
              'deliveredAt', (
                select max(rc.delivered_at) from public.geegle_message_receipts rc
                where rc.message_id = msg.id and rc.user_id <> v_uid
              ),
              'seenAt', (
                select max(rc.seen_at) from public.geegle_message_receipts rc
                where rc.message_id = msg.id and rc.user_id <> v_uid
              )
            )
            else null
          end
        ) as entry
      from public.geegle_messages msg
      left join public.geegle_profiles author on author.id = msg.author_id
      left join lateral (
        select r.id, r.conversation_id, r.created_at, r.unsent_at, r.moderated_at,
               r.author_id, r.body, r.forwarded_from
        from public.geegle_messages r
        where r.id = msg.forwarded_from
      ) root on true
      left join public.geegle_profiles root_author on root_author.id = root.author_id
      left join lateral (
        select r.id, r.conversation_id, r.created_at, r.unsent_at, r.moderated_at,
               r.author_id, r.body, r.forwarded_from
        from public.geegle_messages r
        where r.id = msg.reply_to
      ) parent on true
      left join public.geegle_profiles parent_author on parent_author.id = parent.author_id
      left join public.geegle_messages parent_root on parent_root.id = parent.forwarded_from
      where msg.conversation_id = p_conversation
        -- An unsent message leaves the conversation entirely.
        and msg.unsent_at is null
        and not exists (
          select 1 from public.geegle_message_hidden h
          where h.message_id = msg.id and h.user_id = v_uid
        )
        and (
          v_public_cutoff is null
          or msg.created_at > v_public_cutoff
        )
        and (
          v_show_blocked
          or v_kind = 'dm'
          or not exists (
            select 1 from public.geegle_blocks b
            where b.blocker_id = v_uid and b.blocked_id = msg.author_id
          )
        )
        and (
          p_before is null
          or (msg.created_at, msg.id) < (
            p_before,
            coalesce(p_before_id, '00000000-0000-0000-0000-000000000000'::uuid)
          )
        )
      order by msg.created_at desc, msg.id desc
      limit v_limit
    ) s
  ), '[]'::jsonb);
end;
$$;

revoke execute on function public.geegle_chat_messages(uuid, timestamptz, uuid, integer) from public, anon;
grant execute on function public.geegle_chat_messages(uuid, timestamptz, uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Sending and editing
-- ---------------------------------------------------------------------------

drop function if exists public.geegle_chat_send(uuid, text);
drop function if exists public.geegle_chat_send(uuid, text, uuid);
create function public.geegle_chat_send(
  p_conversation uuid,
  p_body text,
  p_reply_to uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_body text := btrim(coalesce(p_body, ''));
  v_kind text;
  v_id uuid;
  v_muted timestamptz;
  v_parent public.geegle_messages%rowtype;
begin
  select kind into v_kind from public.geegle_conversations where id = p_conversation;
  if v_kind is null or not public.geegle_can_read(p_conversation) then
    raise exception 'conversation_not_found' using errcode = 'P0001';
  end if;
  if not public.geegle_social_allowed(v_uid) then
    raise exception 'social_restricted' using errcode = 'P0001';
  end if;
  if char_length(v_body) < 1 then
    raise exception 'message_empty' using errcode = 'P0001';
  end if;
  if char_length(v_body) > 4000 then
    raise exception 'message_too_long' using errcode = 'P0001';
  end if;

  if v_kind = 'public' then
    select until into v_muted from public.geegle_chat_mutes where user_id = v_uid;
    if v_muted is not null and v_muted > now() then
      raise exception 'muted' using errcode = 'P0001';
    end if;
  end if;

  if p_reply_to is not null then
    select * into v_parent from public.geegle_messages where id = p_reply_to;
    if not found
       or v_parent.conversation_id <> p_conversation
       or v_parent.unsent_at is not null
       or v_parent.moderated_at is not null
       or (v_kind = 'public' and v_parent.created_at < now() - interval '72 hours') then
      raise exception 'reply_unavailable' using errcode = 'P0001';
    end if;
  end if;

  perform public.geegle_rate_limit('chat_message', 40, interval '1 minute');

  perform 1 from public.geegle_conversations where id = p_conversation for update;

  insert into public.geegle_messages (conversation_id, author_id, body, reply_to)
    values (p_conversation, v_uid, v_body, p_reply_to)
    returning id into v_id;

  update public.geegle_conversations set updated_at = now() where id = p_conversation;
  insert into public.geegle_conversation_members (conversation_id, user_id, last_read_at)
    values (p_conversation, v_uid, now())
    on conflict (conversation_id, user_id) do update set last_read_at = now();

  return jsonb_build_object('messageId', v_id);
end;
$$;

revoke all on function public.geegle_chat_send(uuid, text, uuid) from public, anon;
grant execute on function public.geegle_chat_send(uuid, text, uuid) to authenticated;

create or replace function public.geegle_chat_edit(p_message uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_body text := btrim(coalesce(p_body, ''));
  v_msg public.geegle_messages%rowtype;
begin
  select * into v_msg from public.geegle_messages where id = p_message for update;
  if not found then
    raise exception 'message_not_found' using errcode = 'P0001';
  end if;
  if v_msg.author_id is distinct from v_uid then
    raise exception 'not_author' using errcode = 'P0001';
  end if;
  if v_msg.unsent_at is not null then
    raise exception 'message_unsent' using errcode = 'P0001';
  end if;
  if v_msg.forwarded_from is not null then
    raise exception 'forward_not_editable' using errcode = 'P0001';
  end if;
  -- The one-hour window is enforced here, not by hiding the button.
  if v_msg.created_at < now() - interval '1 hour' then
    raise exception 'edit_window_expired' using errcode = 'P0001';
  end if;
  if not public.geegle_can_read(v_msg.conversation_id) then
    raise exception 'conversation_not_found' using errcode = 'P0001';
  end if;
  if char_length(v_body) < 1 then
    raise exception 'message_empty' using errcode = 'P0001';
  end if;
  if char_length(v_body) > 4000 then
    raise exception 'message_too_long' using errcode = 'P0001';
  end if;

  perform public.geegle_rate_limit('chat_edit', 30, interval '10 minutes');

  update public.geegle_messages
    set body = v_body, edited_at = now()
    where id = p_message;

  return jsonb_build_object('status', 'edited');
end;
$$;

-- Unsend now hides the row from every read path; the text remains destroyed.
create or replace function public.geegle_chat_unsend(p_message uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_msg public.geegle_messages%rowtype;
begin
  select * into v_msg from public.geegle_messages where id = p_message for update;
  if not found then
    raise exception 'message_not_found' using errcode = 'P0001';
  end if;
  if v_msg.author_id is distinct from v_uid then
    raise exception 'not_author' using errcode = 'P0001';
  end if;
  if v_msg.unsent_at is not null then
    return jsonb_build_object('status', 'unsent');
  end if;

  update public.geegle_messages
    set body = '', unsent_at = now(), edited_at = null
    where id = p_message;

  delete from public.geegle_saved_messages where message_id = p_message;
  delete from public.geegle_message_pins where message_id = p_message;
  delete from public.geegle_message_reactions where message_id = p_message;

  return jsonb_build_object('status', 'unsent');
end;
$$;

-- Mark one conversation unread: the newest incoming message stays unread.
create or replace function public.geegle_chat_mark_unread(p_conversation uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_latest timestamptz;
begin
  if not public.geegle_can_read(p_conversation) then
    raise exception 'conversation_not_found' using errcode = 'P0001';
  end if;

  select max(m.created_at) into v_latest
  from public.geegle_messages m
  where m.conversation_id = p_conversation
    and m.author_id is distinct from v_uid
    and m.unsent_at is null;

  update public.geegle_conversation_members
  set last_read_at = coalesce(v_latest - interval '1 microsecond', joined_at)
  where conversation_id = p_conversation and user_id = v_uid;

  return jsonb_build_object('status', 'unread');
end;
$$;

revoke all on function public.geegle_chat_mark_unread(uuid) from public, anon;
grant execute on function public.geegle_chat_mark_unread(uuid) to authenticated;

-- Enforce social restrictions on friend requests and direct messages.
create or replace function public.geegle_send_friend_request(p_recipient uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_existing public.geegle_friend_requests;
  v_reverse public.geegle_friend_requests;
  v_id uuid;
begin
  if p_recipient is null or p_recipient = v_uid then
    raise exception 'invalid_target' using errcode = 'P0001';
  end if;
  if not public.geegle_social_allowed(v_uid) then
    raise exception 'social_restricted' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.geegle_profiles where id = p_recipient) then
    raise exception 'invalid_target' using errcode = 'P0001';
  end if;
  if public.geegle_is_blocked(v_uid, p_recipient) then
    raise exception 'blocked' using errcode = 'P0001';
  end if;
  if public.geegle_are_friends(v_uid, p_recipient) then
    return jsonb_build_object('status', 'already_friends');
  end if;

  select * into v_existing from public.geegle_friend_requests
  where sender_id = v_uid and recipient_id = p_recipient and status = 'pending';
  if v_existing.id is not null then
    return jsonb_build_object('status', 'pending', 'requestId', v_existing.id);
  end if;

  select * into v_reverse from public.geegle_friend_requests
  where sender_id = p_recipient and recipient_id = v_uid and status = 'pending';
  if v_reverse.id is not null then
    perform public.geegle_respond_friend_request(v_reverse.id, true);
    return jsonb_build_object('status', 'accepted');
  end if;

  perform public.geegle_rate_limit('friend_request', 15, interval '1 hour');
  insert into public.geegle_friend_requests (sender_id, recipient_id)
    values (v_uid, p_recipient)
    returning id into v_id;

  return jsonb_build_object('status', 'requested', 'requestId', v_id);
end;
$$;

revoke all on function public.geegle_send_friend_request(uuid) from public, anon;
grant execute on function public.geegle_send_friend_request(uuid) to authenticated;

create or replace function public.geegle_chat_open_dm(p_other uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_low uuid;
  v_high uuid;
  v_id uuid;
begin
  if p_other is null or p_other = v_uid then
    raise exception 'invalid_target' using errcode = 'P0001';
  end if;
  if not public.geegle_are_friends(v_uid, p_other) then
    raise exception 'not_friends' using errcode = 'P0001';
  end if;
  if public.geegle_is_blocked(v_uid, p_other) then
    raise exception 'blocked' using errcode = 'P0001';
  end if;

  v_low := least(v_uid, p_other);
  v_high := greatest(v_uid, p_other);

  select id into v_id from public.geegle_conversations
  where kind = 'dm' and dm_low = v_low and dm_high = v_high;
  if v_id is null then
    insert into public.geegle_conversations (kind, created_by, dm_low, dm_high)
      values ('dm', v_uid, v_low, v_high)
      returning id into v_id;
    insert into public.geegle_conversation_members (conversation_id, user_id)
      values (v_id, v_low), (v_id, v_high)
      on conflict (conversation_id, user_id) do nothing;
  end if;

  insert into public.geegle_conversation_members (conversation_id, user_id)
    values (v_id, v_uid)
    on conflict (conversation_id, user_id) do nothing;

  return jsonb_build_object('conversationId', v_id);
end;
$$;

revoke all on function public.geegle_chat_open_dm(uuid) from public, anon;
grant execute on function public.geegle_chat_open_dm(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 72-hour public retention: read filtering above, destructive cleanup here.
-- Scheduled by the deployment (pg_cron or an external scheduler); never run
-- against production data during development.
-- ---------------------------------------------------------------------------

create or replace function public.geegle_purge_expired_public()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_public uuid;
  v_deleted int := 0;
begin
  select id into v_public from public.geegle_conversations where kind = 'public' limit 1;
  if v_public is null then
    return 0;
  end if;

  -- Hide anything that forwarded expired content first: the forward's text is
  -- resolved from the root, and the root is about to disappear.
  update public.geegle_messages f
  set unsent_at = now(), forwarded_from = null
  where f.forwarded_from in (
    select m.id from public.geegle_messages m
    where m.conversation_id = v_public
      and m.created_at < now() - interval '72 hours'
  );

  delete from public.geegle_messages m
  where m.conversation_id = v_public
    and m.created_at < now() - interval '72 hours';
  get diagnostics v_deleted = row_count;

  delete from public.geegle_typing t
  where t.updated_at < now() - interval '10 minutes';

  return v_deleted;
end;
$$;

revoke all on function public.geegle_purge_expired_public() from public, anon;

-- Realtime for the new live surfaces.
do $$
declare
  v_table text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    return;
  end if;
  foreach v_table in array array[
    'geegle_message_reactions', 'geegle_message_receipts', 'geegle_typing',
    'geegle_notifications', 'geegle_group_invitations'
  ]
  loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = v_table
    ) then
      execute format('alter publication supabase_realtime add table public.%I', v_table);
    end if;
  end loop;
end
$$;

-- ---------------------------------------------------------------------------
-- Public chat appearance is personal to the requesting account. The existing
-- background transport already keys each row by (conversation, user); widen it
-- from DMs to public rooms so nobody can repaint another account's view.
-- ---------------------------------------------------------------------------

create or replace function public.geegle_chat_set_background(
  p_conversation uuid,
  p_kind text,
  p_color text default null,
  p_image_path text default null,
  p_overlay integer default 40
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_kind text := lower(btrim(coalesce(p_kind, 'default')));
  v_color text := nullif(btrim(coalesce(p_color, '')), '');
  v_path text := nullif(btrim(coalesce(p_image_path, '')), '');
  v_overlay int := least(greatest(coalesce(p_overlay, 40), 0), 90);
  v_conversation_kind text;
begin
  select kind into v_conversation_kind
  from public.geegle_conversations
  where id = p_conversation;
  if v_conversation_kind not in ('dm', 'public') then
    raise exception 'not_a_dm' using errcode = 'P0001';
  end if;
  if not public.geegle_is_conversation_member(p_conversation) then
    raise exception 'conversation_not_found' using errcode = 'P0001';
  end if;
  if v_kind not in ('default', 'solid', 'color', 'image') then
    raise exception 'invalid_background' using errcode = 'P0001';
  end if;

  if v_kind in ('solid', 'color') then
    if v_color is null or v_color !~ '^#[0-9a-fA-F]{6}$' then
      raise exception 'invalid_color' using errcode = 'P0001';
    end if;
    v_path := null;
  elsif v_kind = 'image' then
    if v_path is null
      or v_path !~ ('^' || v_uid::text || '/' || p_conversation::text
        || '/[A-Za-z0-9._-]{1,120}$')
    then
      raise exception 'invalid_image' using errcode = 'P0001';
    end if;
    v_color := null;
  else
    v_color := null;
    v_path := null;
  end if;

  insert into public.geegle_dm_backgrounds
      (conversation_id, user_id, kind, color, image_path, overlay)
    values (p_conversation, v_uid, v_kind, v_color, v_path, v_overlay)
    on conflict (conversation_id, user_id) do update
      set kind = excluded.kind,
          color = excluded.color,
          image_path = excluded.image_path,
          overlay = excluded.overlay,
          updated_at = now();

  return jsonb_build_object(
    'kind', v_kind,
    'color', v_color,
    'imagePath', v_path,
    'overlay', v_overlay
  );
end;
$$;

revoke all on function public.geegle_chat_set_background(uuid, text, text, text, integer) from public, anon;
grant execute on function public.geegle_chat_set_background(uuid, text, text, text, integer) to authenticated;
