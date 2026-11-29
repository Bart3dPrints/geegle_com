-- Run 5: resettable per-game saves.
--
-- 1. Every save row carries an `epoch`. A normal save keeps it; a reset rotates
--    it. Writes are matched on (revision, epoch), so a device that still holds
--    pre-reset progress cannot overwrite the tombstone or a newer save.
-- 2. A reset never deletes the row. It writes a tombstone marker, which keeps
--    the unique (user, game, save_key) identity and makes the reset visible to
--    every device instead of looking like "no save yet".
-- 3. Recovery copies live in geegle_game_save_snapshots for 30 days.

alter table public.geegle_game_saves
  add column if not exists epoch uuid not null default gen_random_uuid();

create table if not exists public.geegle_game_save_snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  game_id text not null,
  save_key text not null default 'default',
  reason text not null default 'reset' check (reason in ('reset')),
  save_data jsonb not null,
  source_revision uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days'),
  check (char_length(game_id) between 1 and 200),
  -- Base64 IndexedDB dumps are the largest legitimate payload; 8 MB is a hard
  -- ceiling well above the client's 4 MB validation limit.
  constraint geegle_game_save_snapshots_size check (pg_column_size(save_data) <= 8388608)
);

create index if not exists geegle_game_save_snapshots_lookup
  on public.geegle_game_save_snapshots (user_id, game_id, created_at desc);

alter table public.geegle_game_save_snapshots enable row level security;

drop policy if exists "geegle_snapshots_select_own" on public.geegle_game_save_snapshots;
create policy "geegle_snapshots_select_own" on public.geegle_game_save_snapshots
  for select using (auth.uid() = user_id);

drop policy if exists "geegle_snapshots_insert_own" on public.geegle_game_save_snapshots;
create policy "geegle_snapshots_insert_own" on public.geegle_game_save_snapshots
  for insert with check (auth.uid() = user_id);

drop policy if exists "geegle_snapshots_delete_own" on public.geegle_game_save_snapshots;
create policy "geegle_snapshots_delete_own" on public.geegle_game_save_snapshots
  for delete using (auth.uid() = user_id);

grant select, insert, delete on public.geegle_game_save_snapshots to authenticated;

-- Purge only expired rows, for every account, so retention does not depend on
-- a user opening the app. Still restricted to 30-day-old entries.
create or replace function public.geegle_purge_expired_game_save_snapshots()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  removed integer;
begin
  delete from public.geegle_game_save_snapshots
  where expires_at <= now();
  get diagnostics removed = row_count;
  return removed;
end;
$$;

revoke all on function public.geegle_purge_expired_game_save_snapshots() from public;
grant execute on function public.geegle_purge_expired_game_save_snapshots() to authenticated;

-- Keep updated_at fresh on any save write, including reset tombstones.
drop trigger if exists geegle_game_saves_touch on public.geegle_game_saves;
create trigger geegle_game_saves_touch
  before update on public.geegle_game_saves
  for each row execute function public.geegle_touch_updated_at();
