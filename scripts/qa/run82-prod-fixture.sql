-- Run 8.2: production-shaped fixture.
--
-- Run 8.1 rehearsed the migration chain against a fixture that started with only
-- two functions. Real production has 45 public functions, 18 Geegle tables, and
-- no ledger row for any repository migration: its objects were provisioned by a
-- different, hand-applied path. A chain that "passed" against two functions
-- therefore proved nothing about production.
--
-- This fixture is built from a read-only introspection of project
-- oizdbkxnzwatytxcrvoo (2026-12-02) and reproduces:
--   * the 18 Geegle tables with production column sets, constraints and indexes
--     (notably: geegle_messages has no kind/moderated_at/reply_to/attachment_*
--     columns, so the database is pre-0009 in chat shape);
--   * the 45 production function signatures, owners, SECURITY DEFINER flags,
--     search_path settings and grants, with stub bodies (`raise exception`)
--     because identity, not behaviour, is what a replay collides with. Bodies
--     are compared separately by digest in run82-rehearsal.sh;
--   * all production RLS policies, including the storage policies;
--   * the two private/public buckets and the realtime publication memberships;
--   * the six production migration-history rows (a different numbering scheme);
--   * synthetic data at production row counts (35 auth users, 30 profiles,
--     33 messages, 28 saves, 5 favorites, 3 friendships, 5 conversations,
--     30 settings) - no production content is copied;
--   * harmless synthetic objects for the unrelated client-site application
--     (client_sites, leads, billing_accounts, admin_users) so accidental
--     cross-application changes are detectable.
--
-- Run against an empty database whose auth and storage schemas come from the
-- Supabase image (the isolated stack), never against production.

begin;

-- ---------------------------------------------------------------------------
-- Extensions, options and history (production shape)
-- ---------------------------------------------------------------------------

create extension if not exists pgcrypto;

-- A database created inside the Supabase image does not inherit the CLI's
-- ledger table; production has one, so the fixture must too.
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (
  version text primary key,
  name text
);

insert into supabase_migrations.schema_migrations (version, name)
values
  ('20261125021037', 'geegle_activity_and_cleanup_preview'),
  ('20261125021048', 'geegle_activity_triggers_and_retention_preview'),
  ('20261125021327', 'geegle_retention_preview_only'),
  ('20261126180218', 'geegle_0005_signup_confirmation_hardened'),
  ('20261126180229', 'geegle_0002_game_save_revision'),
  ('20261126180239', 'geegle_0006_least_privilege_grants')
on conflict (version) do nothing;

-- ---------------------------------------------------------------------------
-- The 18 Geegle tables, exactly as production exposes them
-- ---------------------------------------------------------------------------

create table if not exists public.geegle_profiles (
  id uuid not null references auth.users(id) on delete cascade,
  username text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint geegle_profiles_pkey primary key (id),
  constraint geegle_profiles_username_key unique (username),
  constraint geegle_profiles_username_check check (char_length(username) between 3 and 32)
);

create table if not exists public.geegle_user_settings (
  id uuid not null references auth.users(id) on delete cascade,
  theme text not null default 'system',
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint geegle_user_settings_pkey primary key (id),
  constraint geegle_user_settings_theme_check check (theme in ('light', 'dark', 'system'))
);

create table if not exists public.geegle_favorites (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  game_id text not null,
  created_at timestamptz not null default now(),
  constraint geegle_favorites_pkey primary key (id),
  constraint geegle_favorites_user_id_game_id_key unique (user_id, game_id)
);

create table if not exists public.geegle_recently_played (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  game_id text not null,
  played_at timestamptz not null default now(),
  constraint geegle_recently_played_pkey primary key (id),
  constraint geegle_recently_played_user_id_game_id_key unique (user_id, game_id)
);

create table if not exists public.geegle_game_saves (
  id uuid not null default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  game_id text not null,
  save_key text not null default 'default',
  save_data jsonb not null,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  revision uuid not null default gen_random_uuid(),
  constraint geegle_game_saves_pkey primary key (id),
  constraint geegle_game_saves_user_id_game_id_save_key_key unique (user_id, game_id, save_key)
);

create table if not exists public.geegle_entry_config (
  id int4 not null,
  password_hash text not null,
  created_at timestamptz not null default now(),
  constraint geegle_entry_config_pkey primary key (id),
  constraint geegle_entry_config_id_check check (id = 1)
);

create table if not exists public.geegle_entry_attempts (
  id uuid not null default gen_random_uuid(),
  ip_hash text not null,
  attempted_at timestamptz not null default now(),
  success bool,
  constraint geegle_entry_attempts_pkey primary key (id)
);

create table if not exists public.geegle_friend_requests (
  id uuid not null default gen_random_uuid(),
  sender_id uuid not null references auth.users(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint geegle_friend_requests_pkey primary key (id),
  constraint geegle_friend_requests_status_check check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  constraint geegle_friend_requests_not_self check (sender_id <> recipient_id)
);

create table if not exists public.geegle_friendships (
  user_low uuid not null references auth.users(id) on delete cascade,
  user_high uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  constraint geegle_friendships_pkey primary key (user_low, user_high),
  constraint geegle_friendships_ordered check (user_low < user_high)
);

create table if not exists public.geegle_blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint geegle_blocks_pkey primary key (blocker_id, blocked_id),
  constraint geegle_blocks_not_self check (blocker_id <> blocked_id)
);

create table if not exists public.geegle_reports (
  id uuid not null default gen_random_uuid(),
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reported_id uuid not null references auth.users(id) on delete cascade,
  reason text not null,
  created_at timestamptz not null default now(),
  constraint geegle_reports_pkey primary key (id),
  constraint geegle_reports_reason_check check (char_length(reason) between 1 and 500),
  constraint geegle_reports_not_self check (reporter_id <> reported_id)
);

create table if not exists public.geegle_social_rate (
  user_id uuid not null,
  action text not null,
  at timestamptz not null default now()
);

create table if not exists public.geegle_conversations (
  id uuid not null default gen_random_uuid(),
  kind text not null,
  title text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  dm_low uuid references auth.users(id) on delete cascade,
  dm_high uuid references auth.users(id) on delete cascade,
  constraint geegle_conversations_pkey primary key (id),
  constraint geegle_conversations_kind_check check (kind in ('public', 'dm', 'group')),
  constraint geegle_conversations_dm_pair check (
    (kind = 'dm' and dm_low is not null and dm_high is not null and dm_low < dm_high)
    or (kind <> 'dm' and dm_low is null and dm_high is null)
  ),
  constraint geegle_conversations_title check (
    (kind = 'group' and title is not null and char_length(btrim(title)) between 1 and 60)
    or (kind <> 'group' and title is null)
  )
);

create table if not exists public.geegle_conversation_members (
  conversation_id uuid not null references public.geegle_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member',
  joined_at timestamptz not null default now(),
  last_read_at timestamptz not null default now(),
  constraint geegle_conversation_members_pkey primary key (conversation_id, user_id),
  constraint geegle_conversation_members_role_check check (role in ('owner', 'member'))
);

create table if not exists public.geegle_messages (
  id uuid not null default gen_random_uuid(),
  conversation_id uuid not null references public.geegle_conversations(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  body text not null default '',
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  unsent_at timestamptz,
  forwarded_from uuid references public.geegle_messages(id) on delete set null,
  constraint geegle_messages_pkey primary key (id),
  constraint geegle_messages_body check (
    (unsent_at is not null and body = '')
    or (unsent_at is null and char_length(btrim(body)) between 1 and 4000)
  )
);

create table if not exists public.geegle_message_hidden (
  message_id uuid not null references public.geegle_messages(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  hidden_at timestamptz not null default now(),
  constraint geegle_message_hidden_pkey primary key (message_id, user_id)
);

create table if not exists public.geegle_message_reports (
  id uuid not null default gen_random_uuid(),
  message_id uuid not null references public.geegle_messages(id) on delete cascade,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reason text not null,
  created_at timestamptz not null default now(),
  constraint geegle_message_reports_pkey primary key (id),
  constraint geegle_message_reports_reason_check check (char_length(reason) between 1 and 500)
);

create table if not exists public.geegle_dm_backgrounds (
  conversation_id uuid not null references public.geegle_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null default 'default',
  color text,
  image_path text,
  "overlay" int2 not null default 40,
  updated_at timestamptz not null default now(),
  constraint geegle_dm_backgrounds_pkey primary key (conversation_id, user_id),
  constraint geegle_dm_backgrounds_kind_check check (kind in ('default', 'solid', 'color', 'image')),
  constraint geegle_dm_backgrounds_color_check check (color is null or color ~ '^#[0-9a-fA-F]{6}$'),
  constraint geegle_dm_backgrounds_image_path_check check (image_path is null or char_length(image_path) between 1 and 200),
  constraint geegle_dm_backgrounds_overlay_check check ("overlay" between 0 and 90),
  constraint geegle_dm_backgrounds_shape check (
    (kind = 'default' and color is null and image_path is null)
    or (kind in ('solid', 'color') and color is not null and image_path is null)
    or (kind = 'image' and image_path is not null)
  )
);

-- Production indexes (constraint-backed ones are created with the tables above).
create unique index if not exists geegle_profiles_username_lower_key on public.geegle_profiles (lower(username));
create index if not exists geegle_friend_requests_pending_pair_idx on public.geegle_friend_requests (least(sender_id, recipient_id), greatest(sender_id, recipient_id)) where status = 'pending';
create index if not exists geegle_friend_requests_recipient_idx on public.geegle_friend_requests (recipient_id, status);
create index if not exists geegle_friend_requests_sender_idx on public.geegle_friend_requests (sender_id, status);
create index if not exists geegle_friendships_high_idx on public.geegle_friendships (user_high);
create index if not exists geegle_blocks_blocked_idx on public.geegle_blocks (blocked_id);
create index if not exists geegle_reports_reported_idx on public.geegle_reports (reported_id, created_at desc);
create index if not exists geegle_social_rate_idx on public.geegle_social_rate (user_id, action, at desc);
create index if not exists geegle_entry_attempts_idx on public.geegle_entry_attempts (ip_hash, attempted_at desc);
create unique index if not exists geegle_conversations_dm_pair_idx on public.geegle_conversations (dm_low, dm_high) where kind = 'dm';
create unique index if not exists geegle_conversations_public_idx on public.geegle_conversations (kind) where kind = 'public';
create index if not exists geegle_conversation_members_user_idx on public.geegle_conversation_members (user_id);
create index if not exists geegle_messages_conversation_idx on public.geegle_messages (conversation_id, created_at desc, id desc);
create index if not exists geegle_messages_forwarded_idx on public.geegle_messages (forwarded_from);
create index if not exists geegle_message_reports_message_idx on public.geegle_message_reports (message_id, created_at desc);

-- ---------------------------------------------------------------------------
-- The 45 production function signatures, owners, settings and grants
-- ---------------------------------------------------------------------------
-- Bodies are deliberately stubs: the rehearsal's question is whether the chain
-- can coexist with these identities (signature, return type, owner, SECURITY
-- DEFINER, search_path, grants). Behaviour drift is measured separately by
-- comparing pg_get_functiondef digests against production.

do $$
declare
  v_row record;
begin
  for v_row in
    select * from (values
      ('disable_ineligible_custom_domains', '', 'trigger', true, 'public', 'service'),
      ('geegle_block_user', 'p_other uuid', 'jsonb', true, 'public', 'auth'),
      ('geegle_can_read', 'p_conversation uuid', 'boolean', true, 'public', 'auth'),
      ('geegle_cancel_friend_request', 'p_request uuid', 'jsonb', true, 'public', 'auth'),
      ('geegle_chat_background', 'p_conversation uuid', 'jsonb', true, 'public', 'auth'),
      ('geegle_chat_create_group', 'p_title text', 'jsonb', true, 'public', 'auth'),
      ('geegle_chat_edit', 'p_message uuid, p_body text', 'jsonb', true, 'public', 'auth'),
      ('geegle_chat_forward', 'p_message uuid, p_conversation uuid', 'jsonb', true, 'public', 'auth'),
      ('geegle_chat_hide', 'p_message uuid', 'jsonb', true, 'public', 'auth'),
      ('geegle_chat_invite', 'p_conversation uuid, p_user uuid', 'jsonb', true, 'public', 'auth'),
      ('geegle_chat_leave_group', 'p_conversation uuid', 'jsonb', true, 'public', 'auth'),
      ('geegle_chat_mark_read', 'p_conversation uuid', 'jsonb', true, 'public', 'auth'),
      ('geegle_chat_members', 'p_conversation uuid', 'jsonb', true, 'public', 'auth'),
      ('geegle_chat_messages', 'p_conversation uuid, p_before timestamp with time zone, p_before_id uuid, p_limit integer', 'jsonb', true, 'public', 'auth'),
      ('geegle_chat_open_dm', 'p_other uuid', 'jsonb', true, 'public', 'auth'),
      ('geegle_chat_overview', '', 'jsonb', true, 'public', 'auth'),
      ('geegle_chat_rename_group', 'p_conversation uuid, p_title text', 'jsonb', true, 'public', 'auth'),
      ('geegle_chat_report', 'p_message uuid, p_reason text', 'jsonb', true, 'public', 'auth'),
      ('geegle_chat_send', 'p_conversation uuid, p_body text', 'jsonb', true, 'public', 'auth'),
      ('geegle_chat_set_background', 'p_conversation uuid, p_kind text, p_color text, p_image_path text, p_overlay integer', 'jsonb', true, 'public', 'auth'),
      ('geegle_chat_transfer_ownership', 'p_conversation uuid, p_user uuid', 'jsonb', true, 'public', 'auth'),
      ('geegle_chat_unsend', 'p_message uuid', 'jsonb', true, 'public', 'auth'),
      ('geegle_confirm_synthetic_email', '', 'trigger', true, '', 'public'),
      ('geegle_handle_new_user', '', 'trigger', true, '', 'service'),
      ('geegle_is_blocked', 'p_a uuid, p_b uuid', 'boolean', true, 'public', 'auth'),
      ('geegle_is_conversation_member', 'p_conversation uuid', 'boolean', true, 'public', 'auth'),
      ('geegle_list_social', '', 'jsonb', true, 'public', 'auth'),
      ('geegle_rate_limit', 'p_action text, p_max integer, p_window interval', 'void', true, 'public', 'service'),
      ('geegle_remove_friend', 'p_other uuid', 'jsonb', true, 'public', 'auth'),
      ('geegle_report_user', 'p_reported uuid, p_reason text', 'jsonb', true, 'public', 'auth'),
      ('geegle_require_uid', '', 'uuid', false, 'public', 'service'),
      ('geegle_respond_friend_request', 'p_request uuid, p_accept boolean', 'jsonb', true, 'public', 'auth'),
      ('geegle_revision_game_save', '', 'trigger', false, '', 'public'),
      ('geegle_search_users', 'p_query text', 'TABLE(user_id uuid, username text)', true, 'public', 'auth'),
      ('geegle_send_friend_request', 'p_recipient uuid', 'jsonb', true, 'public', 'auth'),
      ('geegle_touch_updated_at', '', 'trigger', false, 'public', 'service'),
      ('geegle_unblock_user', 'p_other uuid', 'jsonb', true, 'public', 'auth'),
      ('geegle_verify_entry_password', 'p_password text, p_ip text', 'jsonb', true, 'public', 'service'),
      ('is_admin', '', 'boolean', true, 'public', 'public'),
      ('is_owner_admin_email', 'email text', 'boolean', false, 'public', 'public'),
      ('owns_site', 'target_site_id uuid', 'boolean', true, 'public', 'public'),
      ('redeem_launch_code', 'target_code text', 'jsonb', true, '', 'auth'),
      ('set_updated_at', '', 'trigger', false, 'public', 'service'),
      ('site_is_public', 'target_site_id uuid', 'boolean', true, 'public', 'public'),
      ('sync_owner_admin_user', '', 'trigger', true, 'public', 'service')
    ) as t(name, args, result, secdef, search_path, acl)
  loop
    execute format(
      'create or replace function public.%I(%s) returns %s language plpgsql %s set search_path = %s as %L',
      v_row.name,
      v_row.args,
      v_row.result,
      case when v_row.secdef then 'security definer' else 'security invoker' end,
      case when v_row.search_path = '' then '''''' else v_row.search_path end,
      case when v_row.result = 'trigger' then 'begin return new; end'
           else 'begin raise exception ''fixture stub: ' || v_row.name || '''; end' end
    );

    if v_row.acl = 'service' then
      execute format('revoke all on function public.%I(%s) from public, anon, authenticated', v_row.name, v_row.args);
      execute format('grant execute on function public.%I(%s) to service_role', v_row.name, v_row.args);
    elsif v_row.acl = 'auth' then
      execute format('revoke all on function public.%I(%s) from public, anon', v_row.name, v_row.args);
      execute format('grant execute on function public.%I(%s) to authenticated, service_role', v_row.name, v_row.args);
    else
      execute format('grant execute on function public.%I(%s) to public', v_row.name, v_row.args);
    end if;
  end loop;
end
$$;

-- ---------------------------------------------------------------------------
-- Production RLS: enabled on every Geegle table, with the real policies
-- ---------------------------------------------------------------------------

alter table public.geegle_profiles enable row level security;
alter table public.geegle_user_settings enable row level security;
alter table public.geegle_favorites enable row level security;
alter table public.geegle_recently_played enable row level security;
alter table public.geegle_game_saves enable row level security;
alter table public.geegle_friend_requests enable row level security;
alter table public.geegle_friendships enable row level security;
alter table public.geegle_blocks enable row level security;
alter table public.geegle_reports enable row level security;
alter table public.geegle_conversations enable row level security;
alter table public.geegle_conversation_members enable row level security;
alter table public.geegle_messages enable row level security;
alter table public.geegle_message_hidden enable row level security;
alter table public.geegle_message_reports enable row level security;
alter table public.geegle_dm_backgrounds enable row level security;

drop policy if exists geegle_profiles_select_own on public.geegle_profiles;
create policy geegle_profiles_select_own on public.geegle_profiles for select using ((select auth.uid() as uid) = id);
drop policy if exists geegle_profiles_update_own on public.geegle_profiles;
create policy geegle_profiles_update_own on public.geegle_profiles for update using ((select auth.uid() as uid) = id);
drop policy if exists geegle_settings_select_own on public.geegle_user_settings;
create policy geegle_settings_select_own on public.geegle_user_settings for select using ((select auth.uid() as uid) = id);
drop policy if exists geegle_settings_insert_own on public.geegle_user_settings;
create policy geegle_settings_insert_own on public.geegle_user_settings for insert with check ((select auth.uid() as uid) = id);
drop policy if exists geegle_settings_update_own on public.geegle_user_settings;
create policy geegle_settings_update_own on public.geegle_user_settings for update using ((select auth.uid() as uid) = id);
drop policy if exists geegle_fav_select_own on public.geegle_favorites;
create policy geegle_fav_select_own on public.geegle_favorites for select using ((select auth.uid() as uid) = user_id);
drop policy if exists geegle_fav_insert_own on public.geegle_favorites;
create policy geegle_fav_insert_own on public.geegle_favorites for insert with check ((select auth.uid() as uid) = user_id);
drop policy if exists geegle_fav_delete_own on public.geegle_favorites;
create policy geegle_fav_delete_own on public.geegle_favorites for delete using ((select auth.uid() as uid) = user_id);
drop policy if exists geegle_recent_select_own on public.geegle_recently_played;
create policy geegle_recent_select_own on public.geegle_recently_played for select using ((select auth.uid() as uid) = user_id);
drop policy if exists geegle_recent_insert_own on public.geegle_recently_played;
create policy geegle_recent_insert_own on public.geegle_recently_played for insert with check ((select auth.uid() as uid) = user_id);
drop policy if exists geegle_recent_update_own on public.geegle_recently_played;
create policy geegle_recent_update_own on public.geegle_recently_played for update using ((select auth.uid() as uid) = user_id);
drop policy if exists geegle_recent_delete_own on public.geegle_recently_played;
create policy geegle_recent_delete_own on public.geegle_recently_played for delete using ((select auth.uid() as uid) = user_id);
drop policy if exists geegle_saves_select_own on public.geegle_game_saves;
create policy geegle_saves_select_own on public.geegle_game_saves for select using ((select auth.uid() as uid) = user_id);
drop policy if exists geegle_saves_insert_own on public.geegle_game_saves;
create policy geegle_saves_insert_own on public.geegle_game_saves for insert with check ((select auth.uid() as uid) = user_id);
drop policy if exists geegle_saves_update_own on public.geegle_game_saves;
create policy geegle_saves_update_own on public.geegle_game_saves for update using ((select auth.uid() as uid) = user_id);
drop policy if exists geegle_saves_delete_own on public.geegle_game_saves;
create policy geegle_saves_delete_own on public.geegle_game_saves for delete using ((select auth.uid() as uid) = user_id);
drop policy if exists geegle_friend_requests_select_involved on public.geegle_friend_requests;
create policy geegle_friend_requests_select_involved on public.geegle_friend_requests for select using ((select auth.uid() as uid) in (sender_id, recipient_id));
drop policy if exists geegle_friendships_select_involved on public.geegle_friendships;
create policy geegle_friendships_select_involved on public.geegle_friendships for select using ((select auth.uid() as uid) in (user_low, user_high));
drop policy if exists geegle_blocks_select_own on public.geegle_blocks;
create policy geegle_blocks_select_own on public.geegle_blocks for select using ((select auth.uid() as uid) = blocker_id);
drop policy if exists geegle_reports_select_own on public.geegle_reports;
create policy geegle_reports_select_own on public.geegle_reports for select using ((select auth.uid() as uid) = reporter_id);
drop policy if exists geegle_conversations_select_readable on public.geegle_conversations;
create policy geegle_conversations_select_readable on public.geegle_conversations for select using (kind = 'public' or public.geegle_can_read(id));
drop policy if exists geegle_members_select_own_rooms on public.geegle_conversation_members;
create policy geegle_members_select_own_rooms on public.geegle_conversation_members for select using (public.geegle_is_conversation_member(conversation_id));
drop policy if exists geegle_messages_select_readable on public.geegle_messages;
create policy geegle_messages_select_readable on public.geegle_messages for select using (public.geegle_can_read(conversation_id));
drop policy if exists geegle_message_hidden_select_own on public.geegle_message_hidden;
create policy geegle_message_hidden_select_own on public.geegle_message_hidden for select using ((select auth.uid() as uid) = user_id);
drop policy if exists geegle_message_reports_select_own on public.geegle_message_reports;
create policy geegle_message_reports_select_own on public.geegle_message_reports for select using ((select auth.uid() as uid) = reporter_id);
drop policy if exists geegle_dm_backgrounds_select_own on public.geegle_dm_backgrounds;
create policy geegle_dm_backgrounds_select_own on public.geegle_dm_backgrounds for select using ((select auth.uid() as uid) = user_id);

-- Storage: the two production buckets and their policies.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('geegle-chat-backgrounds', 'geegle-chat-backgrounds', false, 3145728, '{image/png,image/jpeg,image/webp}'),
  ('site-assets', 'site-assets', true, null, null)
on conflict (id) do nothing;

do $$
begin
  drop policy if exists "Owners can read own site assets" on storage.objects;
  create policy "Owners can read own site assets" on storage.objects for select
    using (bucket_id = 'site-assets' and split_part(name, '/', 1) = (select auth.uid())::text);
  drop policy if exists "Public can read site assets" on storage.objects;
  create policy "Public can read site assets" on storage.objects for select
    using (bucket_id = 'site-assets');
  drop policy if exists geegle_chat_bg_select on storage.objects;
  create policy geegle_chat_bg_select on storage.objects for select
    using (bucket_id = 'geegle-chat-backgrounds' and (storage.foldername(name))[1] = (select auth.uid())::text);
  drop policy if exists geegle_chat_bg_insert on storage.objects;
  create policy geegle_chat_bg_insert on storage.objects for insert
    with check (bucket_id = 'geegle-chat-backgrounds' and (storage.foldername(name))[1] = (select auth.uid())::text);
  drop policy if exists geegle_chat_bg_update on storage.objects;
  create policy geegle_chat_bg_update on storage.objects for update
    using (bucket_id = 'geegle-chat-backgrounds' and (storage.foldername(name))[1] = (select auth.uid())::text);
  drop policy if exists geegle_chat_bg_delete on storage.objects;
  create policy geegle_chat_bg_delete on storage.objects for delete
    using (bucket_id = 'geegle-chat-backgrounds' and (storage.foldername(name))[1] = (select auth.uid())::text);
end
$$;

-- Realtime membership, exactly the production set.
do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
end
$$;

do $$
declare
  v_table text;
begin
  foreach v_table in array array['geegle_conversation_members', 'geegle_conversations', 'geegle_friend_requests', 'geegle_friendships', 'geegle_messages']
  loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', v_table);
    exception when duplicate_object then null;
    end;
  end loop;
end
$$;

-- The two production triggers.
create or replace function public.geegle_revision_game_save()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.revision := pg_catalog.gen_random_uuid();
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists geegle_game_saves_revision on public.geegle_game_saves;
create trigger geegle_game_saves_revision before update on public.geegle_game_saves
  for each row execute function public.geegle_revision_game_save();

drop trigger if exists geegle_settings_touch on public.geegle_user_settings;
create trigger geegle_settings_touch before update on public.geegle_user_settings
  for each row execute function public.geegle_touch_updated_at();

drop trigger if exists geegle_on_auth_user_created on auth.users;
create trigger geegle_on_auth_user_created after insert on auth.users
  for each row execute function public.geegle_handle_new_user();

drop trigger if exists geegle_confirm_synthetic_email on auth.users;
create trigger geegle_confirm_synthetic_email before insert on auth.users
  for each row execute function public.geegle_confirm_synthetic_email();

-- Grants that production holds for the pre-0009 schema.
grant usage on schema public to anon, authenticated;
grant select, insert, update on public.geegle_profiles to authenticated;
grant select, insert, update on public.geegle_user_settings to authenticated;
grant select, insert, delete on public.geegle_favorites to authenticated;
grant select, insert, update, delete on public.geegle_recently_played to authenticated;
grant select, insert, update, delete on public.geegle_game_saves to authenticated;
grant select on public.geegle_friend_requests, public.geegle_friendships, public.geegle_blocks,
  public.geegle_reports, public.geegle_conversations, public.geegle_conversation_members,
  public.geegle_messages, public.geegle_message_hidden, public.geegle_message_reports,
  public.geegle_dm_backgrounds to authenticated;

-- ---------------------------------------------------------------------------
-- Synthetic data at production counts (no production content)
-- ---------------------------------------------------------------------------

-- Production holds 30 Geegle-namespace accounts and 5 accounts that belong to
-- the unrelated client-site application in the same project. Migration 0005's
-- backfill is namespace-scoped, so the rehearsal must prove it leaves those
-- five alone and creates no Geegle rows for them.
insert into auth.users (id, email, email_confirmed_at, created_at, updated_at)
select
  ('10000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
  'fixture-' || i || '@users.geegle.internal',
  now() - (i || ' days')::interval,
  now() - (i || ' days')::interval,
  now() - (i || ' days')::interval
from generate_series(1, 30) i
on conflict (id) do nothing;

insert into auth.users (id, email, email_confirmed_at, created_at, updated_at)
select
  ('10000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
  'client-' || i || '@client.example',
  now() - (i || ' days')::interval,
  now() - (i || ' days')::interval,
  now() - (i || ' days')::interval
from generate_series(31, 35) i
on conflict (id) do nothing;

insert into public.geegle_profiles (id, username)
select ('10000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'fixtureuser' || i
from generate_series(1, 30) i
on conflict (id) do nothing;

insert into public.geegle_user_settings (id, theme, settings)
select ('10000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
       case when i % 3 = 0 then 'dark' when i % 3 = 1 then 'light' else 'system' end,
       jsonb_build_object('startupAnimation', i % 2 = 0, 'sound', true, 'fixtureIndex', i)
from generate_series(1, 30) i
on conflict (id) do nothing;

insert into public.geegle_favorites (user_id, game_id)
select ('10000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'fixture-game-' || i
from generate_series(1, 5) i;

insert into public.geegle_game_saves (user_id, game_id, save_key, save_data)
select ('10000000-0000-4000-8000-' || lpad((i % 28 + 1)::text, 12, '0'))::uuid,
       'fixture-game-' || i,
       'default',
       jsonb_build_object('level', i, 'coins', i * 10, 'fixture', true)
from generate_series(1, 28) i;

insert into public.geegle_friendships (user_low, user_high)
values
  ('10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002'),
  ('10000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000004'),
  ('10000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000006');

insert into public.geegle_conversations (id, kind, title, created_by)
values ('20000000-0000-4000-8000-000000000001', 'public', null, null);

insert into public.geegle_conversations (id, kind, dm_low, dm_high)
values
  ('20000000-0000-4000-8000-000000000002', 'dm', '10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000002'),
  ('20000000-0000-4000-8000-000000000003', 'dm', '10000000-0000-4000-8000-000000000003', '10000000-0000-4000-8000-000000000004'),
  ('20000000-0000-4000-8000-000000000004', 'dm', '10000000-0000-4000-8000-000000000005', '10000000-0000-4000-8000-000000000006'),
  ('20000000-0000-4000-8000-000000000005', 'dm', '10000000-0000-4000-8000-000000000007', '10000000-0000-4000-8000-000000000008');

insert into public.geegle_conversation_members (conversation_id, user_id, role)
select '20000000-0000-4000-8000-000000000001'::uuid, ('10000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'member'
from generate_series(1, 10) i
union all
select '20000000-0000-4000-8000-000000000002'::uuid, x, 'member' from (values
  ('10000000-0000-4000-8000-000000000001'::uuid),
  ('10000000-0000-4000-8000-000000000002'::uuid)) as t(x)
union all
select '20000000-0000-4000-8000-000000000003'::uuid, x, 'member' from (values
  ('10000000-0000-4000-8000-000000000003'::uuid),
  ('10000000-0000-4000-8000-000000000004'::uuid)) as t(x);

-- 33 messages; three are forwards with copied text, which migration 0009
-- deliberately purges (documented forward-privacy change).
insert into public.geegle_messages (id, conversation_id, author_id, body, created_at, forwarded_from)
select
  ('30000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
  '20000000-0000-4000-8000-000000000001',
  ('10000000-0000-4000-8000-' || lpad(((i % 10) + 1)::text, 12, '0'))::uuid,
  'fixture public message ' || i,
  now() - ((40 - i) || ' hours')::interval,
  null
from generate_series(1, 27) i;

insert into public.geegle_messages (id, conversation_id, author_id, body, created_at, forwarded_from)
select
  ('30000000-0000-4000-8000-' || lpad((27 + i)::text, 12, '0'))::uuid,
  '20000000-0000-4000-8000-000000000002',
  ('10000000-0000-4000-8000-' || lpad(((i % 2) + 1)::text, 12, '0'))::uuid,
  'fixture dm message ' || i,
  now() - ((10 - i) || ' hours')::interval,
  null
from generate_series(1, 3) i;

insert into public.geegle_messages (id, conversation_id, author_id, body, created_at, forwarded_from)
select
  ('30000000-0000-4000-8000-' || lpad((30 + i)::text, 12, '0'))::uuid,
  '20000000-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000000001',
  'forwarded fixture text ' || i,
  now() - ((5 - i) || ' hours')::interval,
  ('30000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid
from generate_series(1, 3) i;

insert into public.geegle_dm_backgrounds (conversation_id, user_id, kind, color)
values ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000001', 'solid', '#1f2937')
on conflict do nothing;

insert into public.geegle_entry_config (id, password_hash)
values (1, crypt('fixture-only', gen_salt('bf')))
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Unrelated application: harmless synthetic objects only
-- ---------------------------------------------------------------------------

create table if not exists public.client_sites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  status text not null default 'draft',
  is_unlocked boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.client_sites enable row level security;
drop policy if exists "Owners can read own sites" on public.client_sites;
create policy "Owners can read own sites" on public.client_sites for select
  using (user_id = (select auth.uid()) or (status = 'published' and is_unlocked));

create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  site_id uuid references public.client_sites(id) on delete cascade,
  status text not null default 'new',
  notes text,
  created_at timestamptz not null default now()
);
alter table public.leads enable row level security;
drop policy if exists "Public can submit leads" on public.leads;
create policy "Public can submit leads" on public.leads for insert
  with check (status = 'new' and notes is null and site_id is not null and public.site_is_public(site_id));

create table if not exists public.billing_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  plan text not null default 'free',
  created_at timestamptz not null default now()
);
alter table public.billing_accounts enable row level security;
drop policy if exists "Owners can read own billing" on public.billing_accounts;
create policy "Owners can read own billing" on public.billing_accounts for select
  using (user_id = (select auth.uid()));

create table if not exists public.admin_users (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'admin'
);
alter table public.admin_users enable row level security;
drop policy if exists "Admins can read own admin user" on public.admin_users;
create policy "Admins can read own admin user" on public.admin_users for select
  using (id = (select auth.uid()) or public.is_admin());

insert into public.client_sites (user_id, name, status)
values ('10000000-0000-4000-8000-000000000031', 'fixture client site', 'published');
insert into public.leads (site_id, status)
select id, 'new' from public.client_sites limit 1;
insert into public.billing_accounts (user_id, plan)
values ('10000000-0000-4000-8000-000000000032', 'fixture-plan');

commit;
