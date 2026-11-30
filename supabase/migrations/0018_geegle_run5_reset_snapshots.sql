-- 0018: Run 5 — resettable per-game saves and 30-day recovery copies.
--
-- NUMBERING
--   Migration 0015 belongs to Run 4.3A (`0015_geegle_profile_fields.sql`).
--   Run 4.3A owns 0016 (`0016_geegle_run43a_social.sql`), Run 4.3B must renumber
--   its library customization migration to 0017, and Run 5 uses 0018. See
--   docs/MIGRATION_SEQUENCE.md. Nothing here depends on 0015–0017.
--
-- WHAT THIS CHANGES
--   1. Every save row carries an `epoch`. A normal save keeps it; a reset
--      rotates it. Writes are matched on (revision, epoch), so a device that
--      still holds pre-reset progress cannot overwrite the tombstone.
--   2. A reset never deletes the row. It writes a tombstone marker, which keeps
--      the unique (user, game, save_key) identity and makes the reset visible to
--      every device instead of looking like "no save yet".
--   3. Recovery copies live in geegle_game_save_snapshots for exactly 30 days.
--   4. Reset + snapshot happen in one transaction (`geegle_reset_game_save`),
--      so a reset cannot half-apply or lose the recovery copy.
--   5. Expiry is enforced by the database: expired copies are invisible to
--      clients, cannot be extended, and are purged on a schedule.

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
  check (char_length(save_key) between 1 and 100),
  check (expires_at > created_at),
  -- No client, clock skew or bug can keep a copy longer than the policy.
  check (expires_at <= created_at + interval '30 days'),
  -- Base64 IndexedDB dumps are the largest legitimate payload; 8 MB is a hard
  -- ceiling well above the client's 4 MB validation limit.
  constraint geegle_game_save_snapshots_size check (pg_column_size(save_data) <= 8388608)
);

-- The window is database-authoritative: client-supplied timestamps are ignored,
-- so a crafted insert cannot backdate or extend a recovery copy.
create or replace function public.geegle_snapshot_set_window()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.created_at := now();
  new.expires_at := now() + interval '30 days';
  return new;
end;
$$;

revoke all on function public.geegle_snapshot_set_window() from public, anon, authenticated;

drop trigger if exists geegle_snapshot_window on public.geegle_game_save_snapshots;
create trigger geegle_snapshot_window
  before insert on public.geegle_game_save_snapshots
  for each row execute function public.geegle_snapshot_set_window();

create index if not exists geegle_game_save_snapshots_lookup
  on public.geegle_game_save_snapshots (user_id, game_id, created_at desc);

alter table public.geegle_game_save_snapshots enable row level security;

-- Expired rows are not merely hidden by the client; the database refuses them.
drop policy if exists "geegle_snapshots_select_own" on public.geegle_game_save_snapshots;
create policy "geegle_snapshots_select_own" on public.geegle_game_save_snapshots
  for select using ((select auth.uid()) = user_id and expires_at > now());

drop policy if exists "geegle_snapshots_insert_own" on public.geegle_game_save_snapshots;
create policy "geegle_snapshots_insert_own" on public.geegle_game_save_snapshots
  for insert with check ((select auth.uid()) = user_id);

-- There is deliberately no UPDATE policy: a copy can never be edited or its
-- expiry extended. Owners may delete their own copy permanently.
drop policy if exists "geegle_snapshots_delete_own" on public.geegle_game_save_snapshots;
create policy "geegle_snapshots_delete_own" on public.geegle_game_save_snapshots
  for delete using ((select auth.uid()) = user_id);

revoke all on public.geegle_game_save_snapshots from anon;
grant select, insert, delete on public.geegle_game_save_snapshots to authenticated;

-- Reset + recovery copy in one transaction. The caller's identity comes from
-- auth.uid(); no client-supplied user id is accepted. The expected revision
-- makes this a compare-and-set: a concurrent write loses cleanly instead of
-- being destroyed by a stale device.
create or replace function public.geegle_reset_game_save(
  p_game_id text,
  p_save_key text,
  p_expected_revision uuid
)
returns table (revision uuid, epoch uuid, snapshot_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.geegle_game_saves%rowtype;
  v_epoch uuid;
  v_revision uuid;
  v_snapshot uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_game_id is null or char_length(p_game_id) not between 1 and 200 then
    raise exception 'invalid_game' using errcode = 'P0001';
  end if;
  if p_save_key is null or char_length(p_save_key) not between 1 and 100 then
    raise exception 'invalid_save_key' using errcode = 'P0001';
  end if;
  if p_expected_revision is null then
    raise exception 'revision_required' using errcode = 'P0001';
  end if;

  select * into v_row
  from public.geegle_game_saves
  where user_id = v_uid and game_id = p_game_id and save_key = p_save_key
  for update;

  if not found then
    raise exception 'save_not_found' using errcode = 'P0002';
  end if;
  if v_row.revision <> p_expected_revision then
    raise exception 'revision_conflict' using errcode = '40001';
  end if;

  -- A tombstone is already empty: a second reset keeps the existing recovery
  -- copy instead of recording the tombstone as "progress".
  if not (
    v_row.save_data ? 'geegleReset'
    and (v_row.save_data ->> 'geegleReset') = 'true'
  ) then
    insert into public.geegle_game_save_snapshots
      (user_id, game_id, save_key, reason, save_data, source_revision)
    values (v_uid, p_game_id, p_save_key, 'reset', v_row.save_data, v_row.revision)
    returning id into v_snapshot;
  end if;

  v_epoch := gen_random_uuid();
  update public.geegle_game_saves
  set save_data = jsonb_build_object('geegleReset', true, 'at', now()),
      epoch = v_epoch,
      revision = gen_random_uuid()
  where user_id = v_uid and game_id = p_game_id and save_key = p_save_key
  returning public.geegle_game_saves.revision into v_revision;

  return query select v_revision, v_epoch, v_snapshot;
end;
$$;

revoke all on function public.geegle_reset_game_save(text, text, uuid) from public, anon;
grant execute on function public.geegle_reset_game_save(text, text, uuid) to authenticated;

-- Purge only expired rows, for every account, so retention does not depend on a
-- user opening the app. Restricted to the scheduler/service role: a signed-in
-- user must not be able to run a global maintenance job.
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

revoke all on function public.geegle_purge_expired_game_save_snapshots() from public, anon, authenticated;
grant execute on function public.geegle_purge_expired_game_save_snapshots() to service_role;

-- Supabase projects expose pg_cron. Schedule an hourly purge when the extension
-- is available; a project without it keeps the RPC for its own scheduler and
-- the database still hides expired rows in the meantime.
do $$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron unavailable; relying on the external scheduler';
  end;

  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if not exists (select 1 from cron.job where jobname = 'geegle_snapshot_purge') then
      perform cron.schedule(
        'geegle_snapshot_purge',
        '17 * * * *',
        'select public.geegle_purge_expired_game_save_snapshots()'
      );
    end if;
  end if;
exception when others then
  raise notice 'pg_cron schedule skipped: %', sqlerrm;
end;
$$;

-- Keep updated_at fresh on any save write, including reset tombstones.
drop trigger if exists geegle_game_saves_touch on public.geegle_game_saves;
create trigger geegle_game_saves_touch
  before update on public.geegle_game_saves
  for each row execute function public.geegle_touch_updated_at();
