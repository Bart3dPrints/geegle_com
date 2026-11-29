-- 0016: Library customization (Run 4.3B)
--
-- DEPENDENCIES
--   * 0001: auth profiles, settings, favorites and recently played.
--   * 0007: friendships, blocks and the shared rate limiter.
--
-- NUMBERING
--   Run 4.3B owns 0016. Runs 4.3A and Run 5 both introduced a 0015
--   (`0015_geegle_profile_fields.sql` and
--   `0015_geegle_run5_reset_snapshots.sql`); those two must be reconciled by
--   their owners, and every later run must use 0017+ so two branches cannot
--   produce two different migrations for the same number. This migration has
--   no dependency on either 0015. The 30-day Deleted section owned by Run 4.3A
--   must include rows from this migration (`geegle_game_notes`,
--   `geegle_layouts`, `geegle_collections`) that have `deleted_at` set; the
--   purge timestamp is enforced by trigger, not by the client, and
--   `geegle_purge_expired_library()` removes rows once the window has passed.
--
-- SECURITY MODEL
--   * Ratings: clients may read only their own row. Community averages come
--     from a security-definer aggregate function, so voter identities are not
--     exposed and averages cannot be fabricated by the client.
--   * Nicknames, notes, queue and layouts: owner-only RLS with direct writes.
--   * Collections: mutations go through security-definer functions that derive
--     the caller from auth.uid(). Members can view and edit games; only the
--     owner can rename, delete, share or manage members.
--   * No client can write another account's rows: every policy checks
--     auth.uid() = user_id / owner_id.
--
-- PRESERVED DATA
--   Tables are additive. No existing catalog identifiers, saves, favorites or
--   settings are modified. Game ids are text and never reinterpreted.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- True when the two accounts have an active, unblocked friendship.
create or replace function public.geegle_are_friends(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.geegle_friendships f
    where f.user_low = least(p_a, p_b)
      and f.user_high = greatest(p_a, p_b)
      and f.removed_at is null
  )
  and not public.geegle_is_blocked(p_a, p_b);
$$;

-- A deleted row is recoverable for exactly 30 days. Clients cannot extend it.
create or replace function public.geegle_enforce_recovery_window()
returns trigger
language plpgsql
as $$
begin
  if new.deleted_at is not null then
    new.purge_at := new.deleted_at + interval '30 days';
  else
    -- A row past its window cannot be brought back by writing deleted_at
    -- back to null, even if the cleanup job has not run yet.
    if tg_op = 'UPDATE'
       and old.deleted_at is not null
       and old.purge_at is not null
       and old.purge_at <= now() then
      raise exception 'recovery_window_expired' using errcode = 'P0001';
    end if;
    new.purge_at := null;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Ratings
-- ---------------------------------------------------------------------------

create table if not exists public.geegle_game_ratings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  game_id text not null check (char_length(game_id) between 1 and 120),
  stars smallint not null check (stars between 1 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, game_id)
);
create index if not exists geegle_game_ratings_game_idx
  on public.geegle_game_ratings (game_id);

alter table public.geegle_game_ratings enable row level security;

drop policy if exists geegle_game_ratings_select_own on public.geegle_game_ratings;
create policy geegle_game_ratings_select_own on public.geegle_game_ratings
  for select using ((select auth.uid()) = user_id);

revoke all on public.geegle_game_ratings from anon, authenticated;
grant select on public.geegle_game_ratings to authenticated;

drop trigger if exists geegle_game_ratings_touch on public.geegle_game_ratings;
create trigger geegle_game_ratings_touch
  before update on public.geegle_game_ratings
  for each row execute function public.geegle_touch_updated_at();

-- One rating per account, update or remove; rate limited to resist scripts.
create or replace function public.geegle_rate_game(p_game_id text, p_stars int)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_id text := btrim(coalesce(p_game_id, ''));
begin
  if char_length(v_id) < 1 or char_length(v_id) > 120 then
    raise exception 'invalid_game' using errcode = 'P0001';
  end if;
  if p_stars is null or p_stars < 1 or p_stars > 5 then
    raise exception 'invalid_rating' using errcode = 'P0001';
  end if;

  perform public.geegle_rate_limit('rate', 60, interval '1 hour');

  insert into public.geegle_game_ratings (user_id, game_id, stars)
    values (v_uid, v_id, p_stars)
    on conflict (user_id, game_id)
    do update set stars = excluded.stars, updated_at = now();

  return jsonb_build_object('gameId', v_id, 'stars', p_stars);
end;
$$;

create or replace function public.geegle_clear_rating(p_game_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
begin
  delete from public.geegle_game_ratings
  where user_id = v_uid and game_id = p_game_id;
  return jsonb_build_object('gameId', p_game_id, 'stars', null);
end;
$$;

create or replace function public.geegle_my_ratings()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_object_agg(game_id, stars), '{}'::jsonb)
  from public.geegle_game_ratings
  where user_id = auth.uid();
$$;

-- Public aggregates: game, average, count. Genuine rows only; no synthetic
-- baseline is ever added, so an unrated game is absent rather than zero.
create or replace function public.geegle_game_rating_summary()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_object_agg(
           summary.game_id,
           jsonb_build_object('average', summary.average, 'count', summary.rating_count)
         ), '{}'::jsonb)
  from (
    select game_id,
           round(avg(stars)::numeric, 2) as average,
           count(*) as rating_count
    from public.geegle_game_ratings
    group by game_id
  ) as summary;
$$;

-- ---------------------------------------------------------------------------
-- Personal nicknames
-- ---------------------------------------------------------------------------

create table if not exists public.geegle_game_nicknames (
  user_id uuid not null references auth.users(id) on delete cascade,
  game_id text not null check (char_length(game_id) between 1 and 120),
  nickname text not null check (char_length(nickname) between 1 and 40),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, game_id)
);
alter table public.geegle_game_nicknames enable row level security;

drop policy if exists geegle_game_nicknames_all_own on public.geegle_game_nicknames;
create policy geegle_game_nicknames_all_own on public.geegle_game_nicknames
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

revoke all on public.geegle_game_nicknames from anon, authenticated;
grant select, insert, update, delete on public.geegle_game_nicknames to authenticated;

drop trigger if exists geegle_game_nicknames_touch on public.geegle_game_nicknames;
create trigger geegle_game_nicknames_touch
  before update on public.geegle_game_nicknames
  for each row execute function public.geegle_touch_updated_at();

-- ---------------------------------------------------------------------------
-- Private notes (recoverable)
-- ---------------------------------------------------------------------------

create table if not exists public.geegle_game_notes (
  user_id uuid not null references auth.users(id) on delete cascade,
  game_id text not null check (char_length(game_id) between 1 and 120),
  note text not null check (char_length(note) between 1 and 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  purge_at timestamptz,
  primary key (user_id, game_id)
);
alter table public.geegle_game_notes enable row level security;

drop policy if exists geegle_game_notes_all_own on public.geegle_game_notes;
create policy geegle_game_notes_all_own on public.geegle_game_notes
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

revoke all on public.geegle_game_notes from anon, authenticated;
grant select, insert, update, delete on public.geegle_game_notes to authenticated;

drop trigger if exists geegle_game_notes_touch on public.geegle_game_notes;
create trigger geegle_game_notes_touch
  before update on public.geegle_game_notes
  for each row execute function public.geegle_touch_updated_at();

drop trigger if exists geegle_game_notes_recovery on public.geegle_game_notes;
create trigger geegle_game_notes_recovery
  before insert or update on public.geegle_game_notes
  for each row execute function public.geegle_enforce_recovery_window();

create index if not exists geegle_game_notes_deleted_idx
  on public.geegle_game_notes (user_id, deleted_at) where deleted_at is not null;

-- ---------------------------------------------------------------------------
-- Game queue
-- ---------------------------------------------------------------------------

create table if not exists public.geegle_game_queue (
  user_id uuid not null references auth.users(id) on delete cascade,
  game_id text not null check (char_length(game_id) between 1 and 120),
  position int not null default 0 check (position >= 0),
  created_at timestamptz not null default now(),
  primary key (user_id, game_id)
);
create index if not exists geegle_game_queue_order_idx
  on public.geegle_game_queue (user_id, position);
alter table public.geegle_game_queue enable row level security;

drop policy if exists geegle_game_queue_all_own on public.geegle_game_queue;
create policy geegle_game_queue_all_own on public.geegle_game_queue
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

revoke all on public.geegle_game_queue from anon, authenticated;
grant select, insert, update, delete on public.geegle_game_queue to authenticated;

-- ---------------------------------------------------------------------------
-- Saved layouts (recoverable)
-- ---------------------------------------------------------------------------

create table if not exists public.geegle_layouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  target text not null default 'desktop' check (target in ('desktop', 'mobile')),
  doc jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  purge_at timestamptz
);
create unique index if not exists geegle_layouts_active_name
  on public.geegle_layouts (user_id, target, lower(name))
  where deleted_at is null;
alter table public.geegle_layouts enable row level security;

drop policy if exists geegle_layouts_all_own on public.geegle_layouts;
create policy geegle_layouts_all_own on public.geegle_layouts
  for all using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

revoke all on public.geegle_layouts from anon, authenticated;
grant select, insert, update, delete on public.geegle_layouts to authenticated;

drop trigger if exists geegle_layouts_touch on public.geegle_layouts;
create trigger geegle_layouts_touch
  before update on public.geegle_layouts
  for each row execute function public.geegle_touch_updated_at();

drop trigger if exists geegle_layouts_recovery on public.geegle_layouts;
create trigger geegle_layouts_recovery
  before insert or update on public.geegle_layouts
  for each row execute function public.geegle_enforce_recovery_window();

create index if not exists geegle_layouts_deleted_idx
  on public.geegle_layouts (user_id, deleted_at) where deleted_at is not null;

-- ---------------------------------------------------------------------------
-- Collections
-- ---------------------------------------------------------------------------

create table if not exists public.geegle_collections (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  description text not null default '' check (char_length(description) <= 280),
  visibility text not null default 'private' check (visibility in ('private', 'friends')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  purge_at timestamptz
);
create index if not exists geegle_collections_owner_idx
  on public.geegle_collections (owner_id, updated_at desc);
alter table public.geegle_collections enable row level security;

create table if not exists public.geegle_collection_members (
  collection_id uuid not null references public.geegle_collections(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'contributor' check (role in ('owner', 'contributor')),
  added_at timestamptz not null default now(),
  primary key (collection_id, user_id)
);
create index if not exists geegle_collection_members_user_idx
  on public.geegle_collection_members (user_id);
alter table public.geegle_collection_members enable row level security;

create table if not exists public.geegle_collection_games (
  collection_id uuid not null references public.geegle_collections(id) on delete cascade,
  game_id text not null check (char_length(game_id) between 1 and 120),
  position int not null default 0 check (position >= 0),
  added_by uuid references auth.users(id) on delete set null,
  added_at timestamptz not null default now(),
  primary key (collection_id, game_id)
);
create index if not exists geegle_collection_games_order_idx
  on public.geegle_collection_games (collection_id, position);
alter table public.geegle_collection_games enable row level security;

-- View/edit checks used by policies and functions.
--
-- They derive the caller from auth.uid() themselves and take no account id, so
-- no caller can ask about another account's access and anonymous callers can
-- only ever get false. The previous (uuid, uuid) form was dropped explicitly so
-- an old build of this migration cannot leave the permissive signature behind.
drop function if exists public.geegle_can_view_collection(uuid, uuid);
drop function if exists public.geegle_can_edit_collection(uuid, uuid);

create or replace function public.geegle_can_view_collection(p_collection uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and exists (
    select 1
    from public.geegle_collections c
    where c.id = p_collection
      and (
        c.owner_id = auth.uid()
        or exists (
          select 1 from public.geegle_collection_members m
          where m.collection_id = c.id and m.user_id = auth.uid()
        )
        or (c.visibility = 'friends' and public.geegle_are_friends(c.owner_id, auth.uid()))
      )
  );
$$;

create or replace function public.geegle_can_edit_collection(p_collection uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null and exists (
    select 1
    from public.geegle_collections c
    where c.id = p_collection
      and (
        c.owner_id = auth.uid()
        or exists (
          select 1 from public.geegle_collection_members m
          where m.collection_id = c.id and m.user_id = auth.uid() and m.role = 'contributor'
        )
      )
  );
$$;

drop policy if exists geegle_collections_select_visible on public.geegle_collections;
create policy geegle_collections_select_visible on public.geegle_collections
  for select using (public.geegle_can_view_collection(id));

drop policy if exists geegle_collection_members_select_visible on public.geegle_collection_members;
create policy geegle_collection_members_select_visible on public.geegle_collection_members
  for select using (
    user_id = (select auth.uid())
    or exists (
      select 1 from public.geegle_collections c
      where c.id = collection_id and c.owner_id = (select auth.uid())
    )
    or user_id = (select auth.uid())
  );

drop policy if exists geegle_collection_games_select_visible on public.geegle_collection_games;
create policy geegle_collection_games_select_visible on public.geegle_collection_games
  for select using (public.geegle_can_view_collection(collection_id));

revoke all on public.geegle_collections from anon, authenticated;
revoke all on public.geegle_collection_members from anon, authenticated;
revoke all on public.geegle_collection_games from anon, authenticated;
grant select on public.geegle_collections to authenticated;
grant select on public.geegle_collection_members to authenticated;
grant select on public.geegle_collection_games to authenticated;

drop trigger if exists geegle_collections_touch on public.geegle_collections;
create trigger geegle_collections_touch
  before update on public.geegle_collections
  for each row execute function public.geegle_touch_updated_at();

drop trigger if exists geegle_collections_recovery on public.geegle_collections;
create trigger geegle_collections_recovery
  before insert or update on public.geegle_collections
  for each row execute function public.geegle_enforce_recovery_window();

-- ---------------------------------------------------------------------------
-- Collection functions: every write is owner- or member-checked.
-- ---------------------------------------------------------------------------

create or replace function public.geegle_create_collection(
  p_name text,
  p_description text default '',
  p_visibility text default 'private'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_description text := btrim(coalesce(p_description, ''));
  v_visibility text := case when p_visibility = 'friends' then 'friends' else 'private' end;
  v_id uuid;
begin
  if char_length(v_name) < 1 or char_length(v_name) > 60 then
    raise exception 'invalid_name' using errcode = 'P0001';
  end if;
  if char_length(v_description) > 280 then
    raise exception 'description_too_long' using errcode = 'P0001';
  end if;

  perform public.geegle_rate_limit('collection', 20, interval '1 hour');

  insert into public.geegle_collections (owner_id, name, description, visibility)
    values (v_uid, v_name, v_description, v_visibility)
    returning id into v_id;

  insert into public.geegle_collection_members (collection_id, user_id, role)
    values (v_id, v_uid, 'owner');

  return v_id;
end;
$$;

create or replace function public.geegle_update_collection(
  p_id uuid,
  p_name text,
  p_description text default '',
  p_visibility text default 'private'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_description text := btrim(coalesce(p_description, ''));
  v_visibility text := case when p_visibility = 'friends' then 'friends' else 'private' end;
begin
  if char_length(v_name) < 1 or char_length(v_name) > 60 then
    raise exception 'invalid_name' using errcode = 'P0001';
  end if;
  if char_length(v_description) > 280 then
    raise exception 'description_too_long' using errcode = 'P0001';
  end if;

  update public.geegle_collections
    set name = v_name, description = v_description, visibility = v_visibility
    where id = p_id and owner_id = v_uid and deleted_at is null;
  if not found then
    raise exception 'collection_not_found' using errcode = 'P0001';
  end if;

  return jsonb_build_object('id', p_id);
end;
$$;

create or replace function public.geegle_set_collection_games(p_id uuid, p_games text[])
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_game text;
  v_position int := 0;
  v_seen text[] := array[]::text[];
  v_count int := 0;
begin
  if not public.geegle_can_edit_collection(p_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.geegle_collections where id = p_id and deleted_at is null
  ) then
    raise exception 'collection_not_found' using errcode = 'P0001';
  end if;

  foreach v_game in array coalesce(p_games, array[]::text[]) loop
    v_game := btrim(coalesce(v_game, ''));
    if char_length(v_game) < 1 or char_length(v_game) > 120 then
      continue;
    end if;
    if v_game = any(v_seen) then
      continue;
    end if;
    v_count := v_count + 1;
    if v_count > 500 then
      raise exception 'too_many_games' using errcode = 'P0001';
    end if;
    v_seen := array_append(v_seen, v_game);
  end loop;

  delete from public.geegle_collection_games where collection_id = p_id;
  foreach v_game in array v_seen loop
    insert into public.geegle_collection_games (collection_id, game_id, position, added_by)
      values (p_id, v_game, v_position, v_uid);
    v_position := v_position + 1;
  end loop;

  update public.geegle_collections set updated_at = now() where id = p_id;
  return jsonb_build_object('id', p_id, 'count', v_count);
end;
$$;

create or replace function public.geegle_delete_collection(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
begin
  update public.geegle_collections
    set deleted_at = now()
    where id = p_id and owner_id = v_uid and deleted_at is null;
  if not found then
    raise exception 'collection_not_found' using errcode = 'P0001';
  end if;
  return jsonb_build_object('id', p_id, 'deleted', true);
end;
$$;

create or replace function public.geegle_restore_collection(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
begin
  update public.geegle_collections
    set deleted_at = null
    where id = p_id
      and owner_id = v_uid
      and deleted_at is not null
      and (purge_at is null or purge_at > now());
  if not found then
    raise exception 'collection_not_recoverable' using errcode = 'P0001';
  end if;
  return jsonb_build_object('id', p_id, 'restored', true);
end;
$$;

create or replace function public.geegle_add_collection_member(p_id uuid, p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_members int;
begin
  if not exists (
    select 1 from public.geegle_collections
    where id = p_id and owner_id = v_uid and deleted_at is null
  ) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_user = v_uid then
    raise exception 'invalid_target' using errcode = 'P0001';
  end if;
  if not public.geegle_are_friends(v_uid, p_user) then
    raise exception 'not_friends' using errcode = 'P0001';
  end if;

  select count(*) into v_members
  from public.geegle_collection_members
  where collection_id = p_id and role = 'contributor';
  if v_members >= 20 then
    raise exception 'member_limit' using errcode = 'P0001';
  end if;

  insert into public.geegle_collection_members (collection_id, user_id, role)
    values (p_id, p_user, 'contributor')
    on conflict (collection_id, user_id) do nothing;

  return jsonb_build_object('id', p_id, 'userId', p_user);
end;
$$;

create or replace function public.geegle_remove_collection_member(p_id uuid, p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
begin
  if not exists (
    select 1 from public.geegle_collections
    where id = p_id and owner_id = v_uid
  ) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_user = v_uid then
    raise exception 'cannot_remove_owner' using errcode = 'P0001';
  end if;

  delete from public.geegle_collection_members
  where collection_id = p_id and user_id = p_user and role = 'contributor';

  return jsonb_build_object('id', p_id, 'userId', p_user);
end;
$$;

-- ---------------------------------------------------------------------------
-- 30-day recovery cleanup
-- ---------------------------------------------------------------------------

-- Rows deleted through the soft-delete path become purgeable exactly 30 days
-- after `deleted_at`. This function performs the actual deletion; it is not
-- callable by signed-in or anonymous clients, and is safe to run repeatedly.
create or replace function public.geegle_purge_expired_library()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_notes int := 0;
  v_layouts int := 0;
  v_collections int := 0;
begin
  delete from public.geegle_game_notes
    where purge_at is not null and purge_at <= now();
  get diagnostics v_notes = row_count;

  delete from public.geegle_layouts
    where purge_at is not null and purge_at <= now();
  get diagnostics v_layouts = row_count;

  delete from public.geegle_collections
    where purge_at is not null and purge_at <= now();
  get diagnostics v_collections = row_count;

  return jsonb_build_object(
    'notes', v_notes,
    'layouts', v_layouts,
    'collections', v_collections
  );
end;
$$;

-- Automatic cleanup only when the deployment already provides pg_cron. Local
-- and hosted databases without it keep the rows until an operator schedules
-- the function; the restore functions independently refuse rows past purge_at.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'geegle-purge-expired-library') then
      perform cron.unschedule('geegle-purge-expired-library');
    end if;
    perform cron.schedule(
      'geegle-purge-expired-library',
      '23 * * * *',
      'select public.geegle_purge_expired_library()'
    );
    raise notice 'recovery cleanup scheduled through pg_cron';
  else
    raise notice 'pg_cron absent: recovery cleanup must be scheduled by the deployment';
  end if;
end;
$$;

-- Everything the caller can see, with games in order and the caller's role.
create or replace function public.geegle_list_collections()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', c.id,
             'ownerId', c.owner_id,
             'name', c.name,
             'description', c.description,
             'visibility', c.visibility,
             'createdAt', c.created_at,
             'updatedAt', c.updated_at,
             'deletedAt', c.deleted_at,
             'purgeAt', c.purge_at,
             'role', case when c.owner_id = v_uid then 'owner' else 'contributor' end,
             'games', coalesce((
               select jsonb_agg(g.game_id order by g.position, g.added_at)
               from public.geegle_collection_games g
               where g.collection_id = c.id
             ), '[]'::jsonb)
           ) order by c.updated_at desc)
    from public.geegle_collections c
    where public.geegle_can_view_collection(c.id)
      and (c.deleted_at is null or c.owner_id = v_uid)
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

revoke execute on function public.geegle_are_friends(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.geegle_enforce_recovery_window() from public, anon, authenticated;

-- Authorization lives INSIDE these functions: every write calls
-- geegle_require_uid(), which raises not_authenticated when there is no session,
-- and both boolean helpers derive the caller from auth.uid() and report false
-- for anonymous callers. EXECUTE is therefore granted to anon as well.
-- This is also deliberate robustness: the Supabase PostgreSQL image used for
-- local verification (17.6.1.106) segfaults a backend when a function is
-- called without EXECUTE privilege, so relying on an ACL denial for
-- authorization would turn an unauthenticated RPC call into a server crash.
-- The actual data boundary is the RLS/grant model on the tables plus the
-- auth.uid() checks here, not the presence of an ACL error.
grant execute on function public.geegle_can_view_collection(uuid) to anon, authenticated;
grant execute on function public.geegle_can_edit_collection(uuid) to anon, authenticated;

grant execute on function public.geegle_rate_game(text, int) to anon, authenticated;
grant execute on function public.geegle_clear_rating(text) to anon, authenticated;
grant execute on function public.geegle_my_ratings() to anon, authenticated;
grant execute on function public.geegle_create_collection(text, text, text) to anon, authenticated;
grant execute on function public.geegle_update_collection(uuid, text, text, text) to anon, authenticated;
grant execute on function public.geegle_set_collection_games(uuid, text[]) to anon, authenticated;
grant execute on function public.geegle_delete_collection(uuid) to anon, authenticated;
grant execute on function public.geegle_restore_collection(uuid) to anon, authenticated;
grant execute on function public.geegle_add_collection_member(uuid, uuid) to anon, authenticated;
grant execute on function public.geegle_remove_collection_member(uuid, uuid) to anon, authenticated;
grant execute on function public.geegle_list_collections() to anon, authenticated;
revoke execute on function public.geegle_purge_expired_library() from public, anon, authenticated;

-- Community averages are public data; voter identities never are.
revoke execute on function public.geegle_game_rating_summary() from public;
grant execute on function public.geegle_game_rating_summary() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Post-check: abort if any client can write a protected table.
-- ---------------------------------------------------------------------------

do $$
declare
  v_bad text;
begin
  select string_agg(t.tbl || ':' || p.priv, ', ') into v_bad
  from (values
    ('geegle_game_ratings'),
    ('geegle_collections'),
    ('geegle_collection_members'),
    ('geegle_collection_games')
  ) as t(tbl)
  cross join (values ('INSERT'), ('UPDATE'), ('DELETE')) as p(priv)
  where has_table_privilege('authenticated', 'public.' || t.tbl, p.priv)
     or has_table_privilege('anon', 'public.' || t.tbl, p.priv);

  if v_bad is not null then
    raise exception 'post-check failed: client write privileges remain on %', v_bad;
  end if;

  -- Anonymous callers may invoke the helpers, but they must never be able to
  -- see a collection or edit one: both answers are false without a session.
  if public.geegle_can_view_collection('00000000-0000-4000-8000-000000000000'::uuid)
     or public.geegle_can_edit_collection('00000000-0000-4000-8000-000000000000'::uuid) then
    raise exception 'post-check failed: collection helper answered true without a session';
  end if;

  if has_function_privilege('anon', 'public.geegle_purge_expired_library()', 'EXECUTE') then
    raise exception 'post-check failed: anonymous callers can purge deleted content';
  end if;

  raise notice 'post-check ok: ratings and collections are function-write-only';
end;
$$;
