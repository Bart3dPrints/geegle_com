-- 0019: Scheduled cleanup and centralized recovery integration (Run 4.3A)
--
-- DEPENDENCIES
--   * 0016_geegle_run43a_social.sql: geegle_deleted_items, geegle_record_deletion.
--   * 0017 (Run 4.3B, library customization) and 0018 (Run 5, reset snapshots)
--     are optional here. The library branches are detected at runtime, so this
--     migration applies identically before or after they land. FINAL
--     ALLOCATION: 0017 belongs to Run 4.3B and 0018 to Run 5; this file is
--     0019 and sorts after both.
--
-- WHAT THIS ADDS
--   1. A server-side purge for expired Deleted rows, usable by a scheduler.
--   2. Deleted listings that also include Run 4.3B's soft-deleted notes,
--      layouts and collections, as its 0018 contract requires.
--   3. Restore and permanent-delete handling for those same rows.
--   4. pg_cron jobs for expired public messages and expired Deleted rows.
--      Run 4.3B schedules its own geegle-purge-expired-library job when
--      pg_cron is present; Run 5's snapshot purge stays callable per account.
--
-- SECURITY
--   * Every function is security definer with a fixed search_path and derives
--     the caller from geegle_require_uid(), never from a parameter.
--   * Purge functions are system operations and are not granted to clients.
--   * A row past purge_at cannot be restored; the owning trigger repeats that
--     check independently.
--
-- IDEMPOTENT: safe to re-run. Scheduling is create-or-replace per job name.

begin;

-- ---------------------------------------------------------------------------
-- System purge: expired recovery rows for every account
-- ---------------------------------------------------------------------------

create or replace function public.geegle_purge_expired_deleted()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted int := 0;
  v_rows int := 0;
begin
  delete from public.geegle_deleted_items
  where expires_at <= now();
  get diagnostics v_deleted = row_count;

  -- Run 4.3B rows expire on their own purge_at; this keeps one system job
  -- authoritative even if its branch scheduler is not installed.
  if to_regclass('public.geegle_layouts') is not null then
    execute $q$ delete from public.geegle_layouts where purge_at is not null and purge_at <= now() $q$;
    get diagnostics v_rows = row_count;
    v_deleted := v_deleted + v_rows;
  end if;
  if to_regclass('public.geegle_collections') is not null then
    execute $q$ delete from public.geegle_collections where purge_at is not null and purge_at <= now() $q$;
    get diagnostics v_rows = row_count;
    v_deleted := v_deleted + v_rows;
  end if;
  if to_regclass('public.geegle_game_notes') is not null then
    execute $q$ delete from public.geegle_game_notes where purge_at is not null and purge_at <= now() $q$;
    get diagnostics v_rows = row_count;
    v_deleted := v_deleted + v_rows;
  end if;

  return v_deleted;
end;
$$;

revoke all on function public.geegle_purge_expired_deleted() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Deleted listing: own recovery rows plus 4.3B soft-deleted library rows
-- ---------------------------------------------------------------------------

create or replace function public.geegle_deleted_items()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_library jsonb := '[]'::jsonb;
  v_part jsonb;
begin
  delete from public.geegle_deleted_items
  where user_id = v_uid and expires_at <= now();

  if to_regclass('public.geegle_layouts') is not null then
    execute $q$
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', l.id,
        'itemType', 'layout',
        'name', l.name,
        'payload', jsonb_build_object('target', l.target, 'doc', l.doc),
        'deletedAt', l.deleted_at,
        'expiresAt', l.purge_at
      )), '[]'::jsonb)
      from public.geegle_layouts l
      where l.user_id = $1
        and l.deleted_at is not null
        and (l.purge_at is null or l.purge_at > now())
    $q$ into v_part using v_uid;
    v_library := v_library || coalesce(v_part, '[]'::jsonb);
  end if;

  if to_regclass('public.geegle_collections') is not null then
    execute $q$
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', c.id,
        'itemType', 'collection',
        'name', c.name,
        'payload', jsonb_build_object('description', c.description, 'visibility', c.visibility),
        'deletedAt', c.deleted_at,
        'expiresAt', c.purge_at
      )), '[]'::jsonb)
      from public.geegle_collections c
      where c.owner_id = $1
        and c.deleted_at is not null
        and (c.purge_at is null or c.purge_at > now())
    $q$ into v_part using v_uid;
    v_library := v_library || coalesce(v_part, '[]'::jsonb);
  end if;

  -- Notes have no id column, so the listing derives a stable uuid from the
  -- owner and game id. Restore and permanent delete recompute the same value.
  if to_regclass('public.geegle_game_notes') is not null then
    execute $q$
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', (md5('note:' || n.user_id::text || ':' || n.game_id))::uuid,
        'itemType', 'note',
        'name', left('Note on ' || n.game_id, 120),
        'payload', jsonb_build_object('gameId', n.game_id, 'note', n.note),
        'deletedAt', n.deleted_at,
        'expiresAt', n.purge_at
      )), '[]'::jsonb)
      from public.geegle_game_notes n
      where n.user_id = $1
        and n.deleted_at is not null
        and (n.purge_at is null or n.purge_at > now())
    $q$ into v_part using v_uid;
    v_library := v_library || coalesce(v_part, '[]'::jsonb);
  end if;

  return coalesce((
    select jsonb_agg(entry order by entry->>'deletedAt' desc)
    from (
      select jsonb_build_object(
        'id', d.id,
        'itemType', d.item_type,
        'name', d.name,
        'payload', d.payload,
        'deletedAt', d.deleted_at,
        'expiresAt', d.expires_at
      ) as entry
      from public.geegle_deleted_items d
      where d.user_id = v_uid and d.expires_at > now()
      union all
      select value from jsonb_array_elements(v_library)
    ) listed
  ), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- Restore: own recovery row, or a library row identified by its listing id
-- ---------------------------------------------------------------------------

create or replace function public.geegle_restore_deleted(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_row public.geegle_deleted_items;
  v_out jsonb;
  v_game text;
  v_rows int := 0;
begin
  select * into v_row from public.geegle_deleted_items
  where id = p_id and user_id = v_uid;

  if found then
    if v_row.expires_at <= now() then
      delete from public.geegle_deleted_items where id = p_id and user_id = v_uid;
      raise exception 'item_expired' using errcode = 'P0001';
    end if;

    delete from public.geegle_deleted_items where id = p_id and user_id = v_uid;
    return jsonb_build_object(
      'itemType', v_row.item_type,
      'name', v_row.name,
      'payload', v_row.payload
    );
  end if;

  if to_regclass('public.geegle_layouts') is not null then
    execute $q$
      update public.geegle_layouts
         set deleted_at = null
       where id = $1 and user_id = $2
         and deleted_at is not null
         and (purge_at is null or purge_at > now())
      returning jsonb_build_object(
        'itemType', 'layout', 'name', name,
        'payload', jsonb_build_object('target', target, 'doc', doc))
    $q$ into v_out using p_id, v_uid;
    if v_out is not null then
      return v_out;
    end if;

    execute $q$
      select count(*) from public.geegle_layouts
       where id = $1 and user_id = $2
         and deleted_at is not null and purge_at is not null and purge_at <= now()
    $q$ into v_rows using p_id, v_uid;
    if v_rows > 0 then
      raise exception 'item_expired' using errcode = 'P0001';
    end if;
  end if;

  if to_regclass('public.geegle_collections') is not null then
    execute $q$
      update public.geegle_collections
         set deleted_at = null
       where id = $1 and owner_id = $2
         and deleted_at is not null
         and (purge_at is null or purge_at > now())
      returning jsonb_build_object(
        'itemType', 'collection', 'name', name,
        'payload', jsonb_build_object('description', description, 'visibility', visibility))
    $q$ into v_out using p_id, v_uid;
    if v_out is not null then
      return v_out;
    end if;

    execute $q$
      select count(*) from public.geegle_collections
       where id = $1 and owner_id = $2
         and deleted_at is not null and purge_at is not null and purge_at <= now()
    $q$ into v_rows using p_id, v_uid;
    if v_rows > 0 then
      raise exception 'item_expired' using errcode = 'P0001';
    end if;
  end if;

  if to_regclass('public.geegle_game_notes') is not null then
    execute $q$
      select game_id from public.geegle_game_notes
       where user_id = $1
         and (md5('note:' || user_id::text || ':' || game_id))::uuid = $2
    $q$ into v_game using v_uid, p_id;

    if v_game is not null then
      execute $q$
        update public.geegle_game_notes
           set deleted_at = null
         where user_id = $1 and game_id = $2
           and deleted_at is not null
           and (purge_at is null or purge_at > now())
        returning jsonb_build_object(
          'itemType', 'note', 'name', left('Note on ' || game_id, 120),
          'payload', jsonb_build_object('gameId', game_id, 'note', note))
      $q$ into v_out using v_uid, v_game;
      if v_out is not null then
        return v_out;
      end if;

      execute $q$
        select count(*) from public.geegle_game_notes
         where user_id = $1 and game_id = $2
           and deleted_at is not null and purge_at is not null and purge_at <= now()
      $q$ into v_rows using v_uid, v_game;
      if v_rows > 0 then
        raise exception 'item_expired' using errcode = 'P0001';
      end if;
    end if;
  end if;

  raise exception 'item_not_found' using errcode = 'P0001';
end;
$$;

-- ---------------------------------------------------------------------------
-- Permanent delete: own recovery row, or a library row
-- ---------------------------------------------------------------------------

create or replace function public.geegle_purge_deleted(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_found boolean := false;
  v_game text;
  v_rows int := 0;
begin
  delete from public.geegle_deleted_items where id = p_id and user_id = v_uid;
  v_found := found;

  if not v_found and to_regclass('public.geegle_layouts') is not null then
    execute $q$
      delete from public.geegle_layouts
       where id = $1 and user_id = $2 and deleted_at is not null
    $q$ using p_id, v_uid;
    get diagnostics v_rows = row_count;
    v_found := v_rows > 0;
  end if;

  if not v_found and to_regclass('public.geegle_collections') is not null then
    execute $q$
      delete from public.geegle_collections
       where id = $1 and owner_id = $2 and deleted_at is not null
    $q$ using p_id, v_uid;
    get diagnostics v_rows = row_count;
    v_found := v_rows > 0;
  end if;

  if not v_found and to_regclass('public.geegle_game_notes') is not null then
    execute $q$
      select game_id from public.geegle_game_notes
       where user_id = $1
         and (md5('note:' || user_id::text || ':' || game_id))::uuid = $2
    $q$ into v_game using v_uid, p_id;
    if v_game is not null then
      execute $q$
        delete from public.geegle_game_notes
         where user_id = $1 and game_id = $2 and deleted_at is not null
      $q$ using v_uid, v_game;
      get diagnostics v_rows = row_count;
      v_found := v_rows > 0;
    end if;
  end if;

  return jsonb_build_object('ok', v_found);
end;
$$;

revoke all on function public.geegle_deleted_items() from public, anon;
revoke all on function public.geegle_restore_deleted(uuid) from public, anon;
revoke all on function public.geegle_purge_deleted(uuid) from public, anon;
grant execute on function public.geegle_deleted_items() to authenticated;
grant execute on function public.geegle_restore_deleted(uuid) to authenticated;
grant execute on function public.geegle_purge_deleted(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Service-table hardening
--
-- Realtime's self-hosted migration creates public.tenants, which stores the
-- tenant signing secret, and on older images grants it to anon/authenticated
-- with RLS disabled. That made /rest/v1/tenants readable with only the public
-- key. The table is service infrastructure: it must never be exposed through
-- the data API. Realtime connects as the database owner, so enabling RLS and
-- revoking client grants does not affect the service.
-- ---------------------------------------------------------------------------

do $$
begin
  if to_regclass('public.tenants') is not null then
    execute 'alter table public.tenants enable row level security';
    execute 'revoke all on public.tenants from anon, authenticated';
    raise notice 'public.tenants hardened: RLS on, client grants revoked';
  end if;
  if to_regclass('public.schema_migrations') is not null then
    execute 'revoke all on public.schema_migrations from anon, authenticated';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Scheduled execution
--
-- pg_cron is preloaded by the Supabase image but enabled per database. When the
-- migration role cannot enable it, the notice below tells the operator to do it
-- from the dashboard; the purge functions stay callable either way.
-- ---------------------------------------------------------------------------

do $$
declare
  v_scheduled boolean := false;
begin
  begin
    if exists (select 1 from pg_available_extensions where name = 'pg_cron')
       and not exists (select 1 from pg_extension where extname = 'pg_cron') then
      create extension pg_cron;
    end if;
  exception when others then
    raise notice 'pg_cron not enabled here (%): schedule public + Deleted cleanup from the dashboard', sqlerrm;
  end;

  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'geegle-purge-expired-public') then
      perform cron.unschedule('geegle-purge-expired-public');
    end if;
    if exists (select 1 from cron.job where jobname = 'geegle-purge-expired-deleted') then
      perform cron.unschedule('geegle-purge-expired-deleted');
    end if;

    perform cron.schedule(
      'geegle-purge-expired-public',
      '17 * * * *',
      'select public.geegle_purge_expired_public()'
    );
    perform cron.schedule(
      'geegle-purge-expired-deleted',
      '47 3 * * *',
      'select public.geegle_purge_expired_deleted()'
    );
    v_scheduled := true;
    raise notice 'Geegle cleanup scheduled: expired public messages hourly, Deleted rows daily';
  else
    raise notice 'pg_cron absent: Geegle cleanup must be scheduled by the deployment';
  end if;

  if not v_scheduled then
    raise notice 'Cleanup is NOT running automatically until a scheduler exists';
  end if;
end;
$$;

commit;
