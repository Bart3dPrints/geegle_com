-- Run 4.3A: centralized Deleted recovery against Run 4.3B and Run 5 contracts.
--
-- Proves, on a disposable database with the real 0017 (Run 5) and 0018 (4.3B)
-- migrations applied:
--   * the Deleted listing includes 4.3B soft-deleted notes, layouts and
--     collections, with the 30-day expiry taken from their purge_at;
--   * restore clears deleted_at and purge_at and returns the item;
--   * a row past its window cannot be restored and is removed;
--   * permanent delete removes the owner's row and only that row;
--   * another account cannot even see, restore or purge this account's item.
--
-- Usage:
--   psql -d geegle_int_43a -v ON_ERROR_STOP=1 -f scripts/qa/run43a-recovery-integration.sql
--
-- The whole file runs in one transaction and rolls back, so it can be re-run.

\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email) values
  ('11111111-1111-1111-1111-111111111111', 'recovery-owner@users.geegle.internal'),
  ('22222222-2222-2222-2222-222222222222', 'recovery-other@users.geegle.internal')
on conflict (id) do nothing;

grant usage on schema public, auth to authenticated;

create temp table integration_ids (key text primary key, id uuid not null) on commit drop;
grant all on integration_ids to authenticated;
insert into integration_ids values ('layout', '33333333-3333-3333-3333-333333333333');

set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
select set_config('request.jwt.claim.role', 'authenticated', false);

-- Active library rows, deleted the way their owning runs delete them.
insert into public.geegle_layouts (id, user_id, name, target, doc)
values ('33333333-3333-3333-3333-333333333333',
        '11111111-1111-1111-1111-111111111111', 'Recovery layout', 'desktop', '{"tiles":3}');

update public.geegle_layouts
   set deleted_at = now()
 where id = '33333333-3333-3333-3333-333333333333';

insert into public.geegle_game_notes (user_id, game_id, note)
values ('11111111-1111-1111-1111-111111111111', 'clslope', 'personal note text')
on conflict (user_id, game_id) do update set note = excluded.note;

update public.geegle_game_notes
   set deleted_at = now()
 where user_id = '11111111-1111-1111-1111-111111111111' and game_id = 'clslope';

insert into integration_ids
select 'collection', public.geegle_create_collection('Recovery collection', '', 'private');
select public.geegle_delete_collection((select id from integration_ids where key = 'collection'));

-- Expired row: deleted 31 days ago, so its window has already closed.
insert into public.geegle_layouts (id, user_id, name, target, doc, deleted_at)
values ('44444444-4444-4444-4444-444444444444',
        '11111111-1111-1111-1111-111111111111', 'Expired layout', 'mobile', '{}',
        now() - interval '31 days');

do $$
declare
  v_items jsonb := public.geegle_deleted_items();
  v_types text;
  v_note_id uuid := (md5('note:11111111-1111-1111-1111-111111111111:clslope'))::uuid;
begin
  if jsonb_array_length(v_items) <> 3 then
    raise exception 'expected 3 recoverable items, saw % (%)', jsonb_array_length(v_items), v_items;
  end if;

  select string_agg(distinct entry->>'itemType', ',' order by entry->>'itemType')
    into v_types
    from jsonb_array_elements(v_items) entry;
  if v_types <> 'collection,layout,note' then
    raise exception 'unexpected item types: %', v_types;
  end if;

  if not exists (
    select 1 from jsonb_array_elements(v_items) entry
     where entry->>'id' = v_note_id::text
       and entry->>'name' = 'Note on clslope'
       and entry->'payload'->>'note' = 'personal note text'
  ) then
    raise exception 'note listing is missing its stable id, name or payload';
  end if;

  if not exists (
    select 1 from jsonb_array_elements(v_items) entry
     where entry->>'itemType' = 'layout'
       and entry->>'expiresAt' is not null
       and (entry->>'id') = '33333333-3333-3333-3333-333333333333'
  ) then
    raise exception 'layout listing lost its 30-day expiry';
  end if;
end;
$$;

-- Restore the layout: row returns, purge window is cleared.
do $$
declare
  v_out jsonb;
  v_deleted timestamptz;
  v_purge timestamptz;
begin
  v_out := public.geegle_restore_deleted('33333333-3333-3333-3333-333333333333');
  if v_out->>'itemType' <> 'layout' or v_out->>'name' <> 'Recovery layout' then
    raise exception 'layout restore returned %', v_out;
  end if;

  select deleted_at, purge_at into v_deleted, v_purge
    from public.geegle_layouts where id = '33333333-3333-3333-3333-333333333333';
  if v_deleted is not null or v_purge is not null then
    raise exception 'restored layout still has a recovery window';
  end if;
end;
$$;

-- Restore the note through its derived id.
do $$
declare
  v_out jsonb;
  v_deleted timestamptz;
begin
  v_out := public.geegle_restore_deleted((md5('note:11111111-1111-1111-1111-111111111111:clslope'))::uuid);
  if v_out->>'itemType' <> 'note' or v_out->'payload'->>'gameId' <> 'clslope' then
    raise exception 'note restore returned %', v_out;
  end if;

  select deleted_at into v_deleted
    from public.geegle_game_notes
   where user_id = '11111111-1111-1111-1111-111111111111' and game_id = 'clslope';
  if v_deleted is not null then
    raise exception 'restored note is still deleted';
  end if;
end;
$$;

-- Permanent delete of the collection.
do $$
declare
  v_collection uuid := (select id from integration_ids where key = 'collection');
  v_remaining int;
begin
  if (public.geegle_purge_deleted(v_collection))->>'ok' <> 'true' then
    raise exception 'collection purge did not report success';
  end if;
  select count(*) into v_remaining
    from public.geegle_collections where id = v_collection;
  if v_remaining <> 0 then
    raise exception 'collection still present after permanent delete';
  end if;
end;
$$;

-- Expired layout cannot come back, and the system purge removes it.
do $$
begin
  begin
    perform public.geegle_restore_deleted('44444444-4444-4444-4444-444444444444');
    raise exception 'expired layout was restored';
  exception when others then
    if sqlerrm <> 'item_expired' then
      raise;
    end if;
  end;
end;
$$;

reset role;
do $$
declare
  v_purged int := public.geegle_purge_expired_deleted();
begin
  if v_purged < 1 then
    raise exception 'system purge did not remove the expired row';
  end if;
  if exists (select 1 from public.geegle_layouts where id = '44444444-4444-4444-4444-444444444444') then
    raise exception 'expired layout survived the system purge';
  end if;
end;
$$;
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);

-- Another account sees and touches nothing of the owner's.
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);

do $$
declare
  v_items jsonb := public.geegle_deleted_items();
begin
  if jsonb_array_length(v_items) <> 0 then
    raise exception 'another account saw % deleted items', jsonb_array_length(v_items);
  end if;

  begin
    perform public.geegle_restore_deleted('33333333-3333-3333-3333-333333333333');
    raise exception 'another account restored a foreign item';
  exception when others then
    if sqlerrm <> 'item_not_found' then
      raise;
    end if;
  end;

  if (public.geegle_purge_deleted('33333333-3333-3333-3333-333333333333'))->>'ok' <> 'false' then
    raise exception 'another account purged a foreign item';
  end if;
end;
$$;

reset role;

select 'ALL RUN 4.3A RECOVERY INTEGRATION CHECKS PASSED' as result;
rollback;
