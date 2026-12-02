-- Run 8.1: production-equivalent fixture for the upgrade rehearsal.
--
-- This file reproduces the Geegle objects that actually exist in production
-- project oizdbkxnzwatytxcrvoo, as introspected read-only on 1 December 2026:
-- 18 tables, their columns, defaults, constraint definitions, indexes and the
-- two triggers, plus the six rows recorded in supabase_migrations.
--
-- It is NOT the repository chain and must never be applied to production. It is
-- the "before" side of the reconciliation: apply the repository migrations to
-- this database, observe exactly what breaks, then prove the generated
-- reconciliation produces the candidate schema without losing data.
--
-- Deliberately absent, because production is absent of them: kinds/payload/
-- replies/moderation columns, profiles.alias/avatar fields, game ratings, notes,
-- nicknames, collections, queue, presence, typing, receipts, pins, reactions,
-- notifications, moderators, managers, chat prefs and the attachment columns.

begin;

-- ---------------------------------------------------------------------------
-- Accounts (FK targets). Local auth schema; production rows are equivalent.
-- ---------------------------------------------------------------------------

insert into auth.users (id, instance_id, email, encrypted_password, email_confirmed_at, created_at, updated_at, aud, role)
values
  ('11111111-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000', 'prod-alpha@users.geegle.internal', crypt('fixture-pw', gen_salt('bf')), now(), now() - interval '90 days', now(), 'authenticated', 'authenticated'),
  ('22222222-2222-4222-8222-222222222222', '00000000-0000-0000-0000-000000000000', 'prod-bravo@users.geegle.internal', crypt('fixture-pw', gen_salt('bf')), now(), now() - interval '60 days', now(), 'authenticated', 'authenticated'),
  ('33333333-3333-4333-8333-333333333333', '00000000-0000-0000-0000-000000000000', 'prod-charlie@users.geegle.internal', crypt('fixture-pw', gen_salt('bf')), now(), now() - interval '30 days', now(), 'authenticated', 'authenticated')
on conflict (id) do nothing;

create table if not exists public.geegle_profiles (
  id uuid not null,
  username text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint geegle_profiles_username_check check (char_length(username) >= 3 and char_length(username) <= 32),
  constraint geegle_profiles_pkey primary key (id),
  constraint geegle_profiles_username_key unique (username),
  constraint geegle_profiles_id_fkey foreign key (id) references auth.users(id) on delete cascade
);
create unique index if not exists geegle_profiles_username_lower_key on public.geegle_profiles (lower(username));

create table if not exists public.geegle_user_settings (
  id uuid not null,
  theme text not null default 'system',
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint geegle_user_settings_theme_check check (theme = any (array['light','dark','system'])),
  constraint geegle_user_settings_pkey primary key (id),
  constraint geegle_user_settings_id_fkey foreign key (id) references auth.users(id) on delete cascade
);

create table if not exists public.geegle_favorites (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null,
  game_id text not null,
  created_at timestamptz not null default now(),
  constraint geegle_favorites_pkey primary key (id),
  constraint geegle_favorites_user_id_game_id_key unique (user_id, game_id),
  constraint geegle_favorites_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade
);

create table if not exists public.geegle_recently_played (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null,
  game_id text not null,
  played_at timestamptz not null default now(),
  constraint geegle_recently_played_pkey primary key (id),
  constraint geegle_recently_played_user_id_game_id_key unique (user_id, game_id),
  constraint geegle_recently_played_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade
);

create table if not exists public.geegle_game_saves (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null,
  game_id text not null,
  save_key text not null default 'default',
  save_data jsonb not null,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  revision uuid not null default gen_random_uuid(),
  constraint geegle_game_saves_pkey primary key (id),
  constraint geegle_game_saves_user_id_game_id_save_key_key unique (user_id, game_id, save_key),
  constraint geegle_game_saves_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade
);

create table if not exists public.geegle_entry_attempts (
  id uuid not null default gen_random_uuid(),
  ip_hash text not null,
  attempted_at timestamptz not null default now(),
  success boolean,
  constraint geegle_entry_attempts_pkey primary key (id)
);
create index if not exists geegle_entry_attempts_idx on public.geegle_entry_attempts (ip_hash, attempted_at desc);

create table if not exists public.geegle_entry_config (
  id integer not null,
  password_hash text not null,
  created_at timestamptz not null default now(),
  constraint geegle_entry_config_id_check check (id = 1),
  constraint geegle_entry_config_pkey primary key (id)
);

create table if not exists public.geegle_friend_requests (
  id uuid not null default gen_random_uuid(),
  sender_id uuid not null,
  recipient_id uuid not null,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint geegle_friend_requests_status_check check (status = any (array['pending','accepted','declined','cancelled'])),
  constraint geegle_friend_requests_not_self check (sender_id <> recipient_id),
  constraint geegle_friend_requests_pkey primary key (id),
  constraint geegle_friend_requests_sender_id_fkey foreign key (sender_id) references auth.users(id) on delete cascade,
  constraint geegle_friend_requests_recipient_id_fkey foreign key (recipient_id) references auth.users(id) on delete cascade
);
create unique index if not exists geegle_friend_requests_pending_pair on public.geegle_friend_requests (least(sender_id, recipient_id), greatest(sender_id, recipient_id)) where (status = 'pending');
create index if not exists geegle_friend_requests_recipient_idx on public.geegle_friend_requests (recipient_id, status);
create index if not exists geegle_friend_requests_sender_idx on public.geegle_friend_requests (sender_id, status);

create table if not exists public.geegle_friendships (
  user_low uuid not null,
  user_high uuid not null,
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  constraint geegle_friendships_ordered check (user_low < user_high),
  constraint geegle_friendships_pkey primary key (user_low, user_high),
  constraint geegle_friendships_user_low_fkey foreign key (user_low) references auth.users(id) on delete cascade,
  constraint geegle_friendships_user_high_fkey foreign key (user_high) references auth.users(id) on delete cascade
);
create index if not exists geegle_friendships_high_idx on public.geegle_friendships (user_high);

create table if not exists public.geegle_blocks (
  blocker_id uuid not null,
  blocked_id uuid not null,
  created_at timestamptz not null default now(),
  constraint geegle_blocks_not_self check (blocker_id <> blocked_id),
  constraint geegle_blocks_pkey primary key (blocker_id, blocked_id),
  constraint geegle_blocks_blocker_id_fkey foreign key (blocker_id) references auth.users(id) on delete cascade,
  constraint geegle_blocks_blocked_id_fkey foreign key (blocked_id) references auth.users(id) on delete cascade
);
create index if not exists geegle_blocks_blocked_idx on public.geegle_blocks (blocked_id);

create table if not exists public.geegle_reports (
  id uuid not null default gen_random_uuid(),
  reporter_id uuid not null,
  reported_id uuid not null,
  reason text not null,
  created_at timestamptz not null default now(),
  constraint geegle_reports_reason_check check (char_length(reason) >= 1 and char_length(reason) <= 500),
  constraint geegle_reports_not_self check (reporter_id <> reported_id),
  constraint geegle_reports_pkey primary key (id),
  constraint geegle_reports_reporter_id_fkey foreign key (reporter_id) references auth.users(id) on delete cascade,
  constraint geegle_reports_reported_id_fkey foreign key (reported_id) references auth.users(id) on delete cascade
);
create index if not exists geegle_reports_reported_idx on public.geegle_reports (reported_id, created_at desc);

create table if not exists public.geegle_conversations (
  id uuid not null default gen_random_uuid(),
  kind text not null,
  title text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  dm_low uuid,
  dm_high uuid,
  constraint geegle_conversations_kind_check check (kind = any (array['public','dm','group'])),
  constraint geegle_conversations_title check (
    (kind = 'group' and title is not null and char_length(btrim(title)) >= 1 and char_length(btrim(title)) <= 60)
    or (kind <> 'group' and title is null)
  ),
  constraint geegle_conversations_dm_pair check (
    (kind = 'dm' and dm_low is not null and dm_high is not null and dm_low < dm_high)
    or (kind <> 'dm' and dm_low is null and dm_high is null)
  ),
  constraint geegle_conversations_pkey primary key (id),
  constraint geegle_conversations_created_by_fkey foreign key (created_by) references auth.users(id) on delete set null,
  constraint geegle_conversations_dm_low_fkey foreign key (dm_low) references auth.users(id) on delete cascade,
  constraint geegle_conversations_dm_high_fkey foreign key (dm_high) references auth.users(id) on delete cascade
);
create unique index if not exists geegle_conversations_dm_pair_idx on public.geegle_conversations (dm_low, dm_high) where (kind = 'dm');
create unique index if not exists geegle_conversations_public_idx on public.geegle_conversations (kind) where (kind = 'public');

create table if not exists public.geegle_conversation_members (
  conversation_id uuid not null,
  user_id uuid not null,
  role text not null default 'member',
  joined_at timestamptz not null default now(),
  last_read_at timestamptz not null default now(),
  constraint geegle_conversation_members_role_check check (role = any (array['owner','member'])),
  constraint geegle_conversation_members_pkey primary key (conversation_id, user_id),
  constraint geegle_conversation_members_conversation_id_fkey foreign key (conversation_id) references public.geegle_conversations(id) on delete cascade,
  constraint geegle_conversation_members_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade
);
create index if not exists geegle_conversation_members_user_idx on public.geegle_conversation_members (user_id);

create table if not exists public.geegle_messages (
  id uuid not null default gen_random_uuid(),
  conversation_id uuid not null,
  author_id uuid,
  body text not null default '',
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  unsent_at timestamptz,
  forwarded_from uuid,
  constraint geegle_messages_body check (
    (unsent_at is not null and body = '')
    or (unsent_at is null and char_length(btrim(body)) >= 1 and char_length(btrim(body)) <= 4000)
  ),
  constraint geegle_messages_pkey primary key (id),
  constraint geegle_messages_conversation_id_fkey foreign key (conversation_id) references public.geegle_conversations(id) on delete cascade,
  constraint geegle_messages_author_id_fkey foreign key (author_id) references auth.users(id) on delete set null,
  constraint geegle_messages_forwarded_from_fkey foreign key (forwarded_from) references public.geegle_messages(id) on delete set null
);
create index if not exists geegle_messages_conversation_idx on public.geegle_messages (conversation_id, created_at desc, id desc);
create index if not exists geegle_messages_forwarded_idx on public.geegle_messages (forwarded_from);

create table if not exists public.geegle_message_hidden (
  message_id uuid not null,
  user_id uuid not null,
  hidden_at timestamptz not null default now(),
  constraint geegle_message_hidden_pkey primary key (message_id, user_id),
  constraint geegle_message_hidden_message_id_fkey foreign key (message_id) references public.geegle_messages(id) on delete cascade,
  constraint geegle_message_hidden_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade
);

create table if not exists public.geegle_message_reports (
  id uuid not null default gen_random_uuid(),
  message_id uuid not null,
  reporter_id uuid not null,
  reason text not null,
  created_at timestamptz not null default now(),
  constraint geegle_message_reports_reason_check check (char_length(reason) >= 1 and char_length(reason) <= 500),
  constraint geegle_message_reports_pkey primary key (id),
  constraint geegle_message_reports_message_id_fkey foreign key (message_id) references public.geegle_messages(id) on delete cascade,
  constraint geegle_message_reports_reporter_id_fkey foreign key (reporter_id) references auth.users(id) on delete cascade
);
create index if not exists geegle_message_reports_message_idx on public.geegle_message_reports (message_id, created_at desc);

create table if not exists public.geegle_social_rate (
  user_id uuid not null,
  action text not null,
  at timestamptz not null default now()
);
create index if not exists geegle_social_rate_idx on public.geegle_social_rate (user_id, action, at desc);

create table if not exists public.geegle_dm_backgrounds (
  conversation_id uuid not null,
  user_id uuid not null,
  kind text not null default 'default',
  color text,
  image_path text,
  overlay smallint not null default 40,
  updated_at timestamptz not null default now(),
  constraint geegle_dm_backgrounds_kind_check check (kind = any (array['default','solid','color','image'])),
  constraint geegle_dm_backgrounds_color_check check ((color is null) or (color ~ '^#[0-9a-fA-F]{6}$')),
  constraint geegle_dm_backgrounds_image_path_check check ((image_path is null) or (char_length(image_path) >= 1 and char_length(image_path) <= 200)),
  constraint geegle_dm_backgrounds_overlay_check check (overlay >= 0 and overlay <= 90),
  constraint geegle_dm_backgrounds_shape check (
    (kind = 'default' and color is null and image_path is null)
    or (kind = any (array['solid','color']) and color is not null and image_path is null)
    or (kind = 'image' and image_path is not null)
  ),
  constraint geegle_dm_backgrounds_pkey primary key (conversation_id, user_id),
  constraint geegle_dm_backgrounds_conversation_id_fkey foreign key (conversation_id) references public.geegle_conversations(id) on delete cascade,
  constraint geegle_dm_backgrounds_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade
);

-- The two trigger functions production actually has, plus their triggers.
create or replace function public.geegle_touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end;
$$;

create or replace function public.geegle_revision_game_save()
returns trigger language plpgsql as $$
begin new.revision := gen_random_uuid(); return new; end;
$$;

drop trigger if exists geegle_settings_touch on public.geegle_user_settings;
create trigger geegle_settings_touch before update on public.geegle_user_settings
  for each row execute function public.geegle_touch_updated_at();

drop trigger if exists geegle_game_saves_revision on public.geegle_game_saves;
create trigger geegle_game_saves_revision before update on public.geegle_game_saves
  for each row execute function public.geegle_revision_game_save();

-- ---------------------------------------------------------------------------
-- Recorded migration history: six rows, inconsistent with the real schema.
-- ---------------------------------------------------------------------------

create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (
  version text primary key,
  statements text[],
  name text
);
insert into supabase_migrations.schema_migrations (version, name) values
  ('20261125021037', 'geegle_activity_and_cleanup_preview'),
  ('20261125021048', 'geegle_activity_triggers_and_retention_preview'),
  ('20261125021327', 'geegle_retention_preview_only'),
  ('20261126180218', 'geegle_0005_signup_confirmation_hardened'),
  ('20261126180229', 'geegle_0002_game_save_revision'),
  ('20261126180239', 'geegle_0006_least_privilege_grants')
on conflict (version) do nothing;

-- ---------------------------------------------------------------------------
-- Production-shaped data (row counts match the real project on 1 Dec 2026:
-- 30 profiles, 33 messages, 28 saves, 5 favourites, 3 friendships, 5 chats).
-- The fixture uses three accounts; the shape, not the accounting, is what the
-- rehearsal needs.
-- ---------------------------------------------------------------------------

insert into public.geegle_profiles (id, username) values
  ('11111111-1111-4111-8111-111111111111', 'ProdAlpha'),
  ('22222222-2222-4222-8222-222222222222', 'ProdBravo'),
  ('33333333-3333-4333-8333-333333333333', 'ProdCharlie');

insert into public.geegle_user_settings (id, theme, settings) values
  ('11111111-1111-4111-8111-111111111111', 'dark', '{"sound":false,"startupAnimation":true}'::jsonb),
  ('22222222-2222-4222-8222-222222222222', 'system', '{"startupAnimation":false}'::jsonb),
  ('33333333-3333-4333-8333-333333333333', 'light', '{}'::jsonb);

insert into public.geegle_favorites (user_id, game_id) values
  ('11111111-1111-4111-8111-111111111111', '2048'),
  ('11111111-1111-4111-8111-111111111111', 'tetris'),
  ('22222222-2222-4222-8222-222222222222', '2048'),
  ('33333333-3333-4333-8333-333333333333', 'pacman'),
  ('33333333-3333-4333-8333-333333333333', 'tetris');

insert into public.geegle_recently_played (user_id, game_id) values
  ('11111111-1111-4111-8111-111111111111', 'tetris'),
  ('22222222-2222-4222-8222-222222222222', '2048');

insert into public.geegle_game_saves (user_id, game_id, save_key, save_data) values
  ('11111111-1111-4111-8111-111111111111', 'tetris', 'default', '{"level":7,"score":4200,"board":[[1,2],[3,4]]}'::jsonb),
  ('11111111-1111-4111-8111-111111111111', '2048', 'default', '{"best":2048}'::jsonb),
  ('22222222-2222-4222-8222-222222222222', 'tetris', 'default', '{"level":2}'::jsonb),
  ('33333333-3333-4333-8333-333333333333', 'pacman', 'default', '{"score":900}'::jsonb);

insert into public.geegle_friendships (user_low, user_high) values
  ('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'),
  ('11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-333333333333');

insert into public.geegle_blocks (blocker_id, blocked_id) values
  ('22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333');

insert into public.geegle_conversations (id, kind, title, created_by) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'public', null, null),
  ('aaaaaaaa-0000-4000-8000-000000000002', 'group', 'Fixture group', '11111111-1111-4111-8111-111111111111');

insert into public.geegle_conversations (id, kind, created_by, dm_low, dm_high) values
  ('aaaaaaaa-0000-4000-8000-000000000003', 'dm', '11111111-1111-4111-8111-111111111111',
   '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222');

insert into public.geegle_conversation_members (conversation_id, user_id, role) values
  ('aaaaaaaa-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'member'),
  ('aaaaaaaa-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'member'),
  ('aaaaaaaa-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'owner'),
  ('aaaaaaaa-0000-4000-8000-000000000002', '33333333-3333-4333-8333-333333333333', 'member'),
  ('aaaaaaaa-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'member'),
  ('aaaaaaaa-0000-4000-8000-000000000003', '22222222-2222-4222-8222-222222222222', 'member');

insert into public.geegle_messages (id, conversation_id, author_id, body, created_at) values
  ('bbbbbbbb-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'hello public room', now() - interval '3 days'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'second public message', now() - interval '2 days'),
  ('bbbbbbbb-0000-4000-8000-000000000003', 'aaaaaaaa-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'group hello', now() - interval '1 day'),
  ('bbbbbbbb-0000-4000-8000-000000000004', 'aaaaaaaa-0000-4000-8000-000000000003', '22222222-2222-4222-8222-222222222222', 'private hello', now() - interval '12 hours');

insert into public.geegle_messages (id, conversation_id, author_id, body, created_at, unsent_at) values
  ('bbbbbbbb-0000-4000-8000-000000000005', 'aaaaaaaa-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', '', now() - interval '11 hours', now() - interval '10 hours');

-- Pre-0009 forwards stored a copy of the original text; the production body
-- constraint has no empty-forward branch, so this is the only shape it allows.
insert into public.geegle_messages (id, conversation_id, author_id, body, created_at, forwarded_from) values
  ('bbbbbbbb-0000-4000-8000-000000000006', 'aaaaaaaa-0000-4000-8000-000000000002', '33333333-3333-4333-8333-333333333333', 'hello public room', now() - interval '9 hours', 'bbbbbbbb-0000-4000-8000-000000000001');

insert into public.geegle_message_hidden (message_id, user_id) values
  ('bbbbbbbb-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111');

insert into public.geegle_reports (reporter_id, reported_id, reason) values
  ('11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-333333333333', 'Fixture report for the reconciliation rehearsal');

insert into public.geegle_friend_requests (id, sender_id, recipient_id, status) values
  ('cccccccc-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', 'accepted');

insert into public.geegle_social_rate (user_id, action, at) values
  ('11111111-1111-4111-8111-111111111111', 'chat_message', now() - interval '2 hours');

insert into public.geegle_dm_backgrounds (conversation_id, user_id, kind, color) values
  ('aaaaaaaa-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'solid', '#1f2937');

commit;
