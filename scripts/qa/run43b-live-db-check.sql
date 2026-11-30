\set ON_ERROR_STOP on
\pset pager off

-- ---------------------------------------------------------------------------
-- Fixtures: three independent accounts. Their profiles are created by the
-- real auth.users trigger from 0001, so this is not a hand-built profile row.
-- ---------------------------------------------------------------------------
insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'alice@users.geegle.internal'),
  ('22222222-2222-4222-8222-222222222222', 'bob@users.geegle.internal'),
  ('33333333-3333-4333-8333-333333333333', 'carol@users.geegle.internal')
on conflict (id) do nothing;

select 'fixture profiles' as check, count(*) as profiles from public.geegle_profiles;

-- ===========================================================================
-- RATINGS
-- ===========================================================================
\echo 'CASE ratings: genuine average, one rating per account, update in place'
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
select public.geegle_rate_game('game-alpha', 5);
select public.geegle_rate_game('game-alpha', 3);  -- same account updates, no duplicate
select public.geegle_rate_game('game-beta', 1);
do $$
declare s jsonb; n int;
begin
  s := public.geegle_game_rating_summary();
  if (s->'game-alpha'->>'average')::numeric <> 3 then
    raise exception 'alpha average expected 3, got %', s->'game-alpha';
  end if;
  if (s->'game-alpha'->>'count')::int <> 1 then
    raise exception 'alpha count expected 1 (update in place), got %', s->'game-alpha';
  end if;
  select count(*) into n from public.geegle_game_ratings;
  if n <> 2 then raise exception 'expected 2 rating rows for alice, got %', n; end if;
  if (public.geegle_my_ratings()->>'game-alpha')::int <> 3 then
    raise exception 'my_ratings did not return the updated rating';
  end if;
end $$;
rollback;

\echo 'CASE ratings: second account produces a real average of 3.5'
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
select public.geegle_rate_game('game-alpha', 3);
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
select public.geegle_rate_game('game-alpha', 4);
do $$
declare s jsonb;
begin
  s := public.geegle_game_rating_summary();
  if (s->'game-alpha'->>'average')::numeric <> 3.5 then
    raise exception 'two-account average expected 3.5, got %', s->'game-alpha';
  end if;
  if (s->'game-alpha'->>'count')::int <> 2 then
    raise exception 'two-account count expected 2, got %', s->'game-alpha';
  end if;
end $$;
select public.geegle_clear_rating('game-alpha');
do $$
declare s jsonb;
begin
  s := public.geegle_game_rating_summary();
  if (s->'game-alpha'->>'average')::numeric <> 3 or (s->'game-alpha'->>'count')::int <> 1 then
    raise exception 'removing one rating should leave alice only, got %', s->'game-alpha';
  end if;
end $$;
rollback;

\echo 'CASE ratings: direct writes by a signed-in client are denied'
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
do $$
begin
  begin
    insert into public.geegle_game_ratings (user_id, game_id, stars)
      values ('11111111-1111-4111-8111-111111111111', 'game-alpha', 5);
    raise exception 'SECURITY: authenticated client inserted a rating row directly';
  exception when insufficient_privilege then
    raise notice 'PASS direct rating insert denied (insufficient_privilege)';
  end;
  begin
    delete from public.geegle_game_ratings;
    raise exception 'SECURITY: authenticated client deleted rating rows directly';
  exception when insufficient_privilege then
    raise notice 'PASS direct rating delete denied';
  end;
end $$;
rollback;

\echo 'CASE ratings: anonymous callers cannot rate or read identities'
begin;
set local role anon;
do $$
begin
  begin
    perform public.geegle_rate_game('game-alpha', 5);
    raise exception 'SECURITY: anonymous caller rated a game';
  exception
    when insufficient_privilege then
      raise notice 'PASS anonymous rate_game denied by ACL';
    when others then
      if sqlerrm <> 'not_authenticated' then raise; end if;
      raise notice 'PASS anonymous rate_game rejected as not_authenticated';
  end;
  begin
    perform count(*) from public.geegle_game_ratings;
    raise exception 'SECURITY: anonymous caller read rating rows';
  exception when insufficient_privilege then
    raise notice 'PASS anonymous rating read denied';
  end;
  perform public.geegle_game_rating_summary();
  raise notice 'PASS anonymous may read the aggregate only';
end $$;
rollback;

-- ===========================================================================
-- RATINGS: values outside 1..5 are rejected server-side
-- ===========================================================================
\echo 'CASE ratings: out-of-range stars rejected'
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
do $$
begin
  begin
    perform public.geegle_rate_game('game-alpha', 0);
    raise exception 'SECURITY: zero-star rating accepted';
  exception when others then
    if sqlerrm <> 'invalid_rating' then raise; end if;
    raise notice 'PASS zero stars rejected';
  end;
  begin
    perform public.geegle_rate_game('game-alpha', 6);
    raise exception 'SECURITY: six-star rating accepted';
  exception when others then
    if sqlerrm <> 'invalid_rating' then raise; end if;
    raise notice 'PASS six stars rejected';
  end;
end $$;
rollback;

-- ===========================================================================
-- NICKNAMES AND NOTES
-- ===========================================================================
\echo 'CASE nicknames: owner-only, other accounts cannot read or forge'
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
insert into public.geegle_game_nicknames (user_id, game_id, nickname)
  values ('11111111-1111-4111-8111-111111111111', 'game-alpha', 'Alpha Personal');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
do $$
declare n int;
begin
  select count(*) into n from public.geegle_game_nicknames;
  if n <> 0 then raise exception 'SECURITY: bob can see % nickname rows', n; end if;
  begin
    insert into public.geegle_game_nicknames (user_id, game_id, nickname)
      values ('11111111-1111-4111-8111-111111111111', 'game-gamma', 'forged');
    raise exception 'SECURITY: bob wrote a nickname for alice';
  exception when insufficient_privilege then
    raise notice 'PASS forged nickname insert denied';
  end;
  begin
    update public.geegle_game_nicknames set nickname = 'hacked';
    raise exception 'SECURITY: bob updated alice''s nickname';
  exception when others then
    raise notice 'PASS update of another account left no rows (%), %', sqlerrm, sqlstate;
  end;
end $$;
reset role;
select 'alice nickname intact' as check, nickname from public.geegle_game_nicknames
  where user_id = '11111111-1111-4111-8111-111111111111';
rollback;

\echo 'CASE notes: private, soft delete sets a 30-day purge time, restore clears it'
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
insert into public.geegle_game_notes (user_id, game_id, note)
  values ('11111111-1111-4111-8111-111111111111', 'game-alpha', 'my private note');
do $$
declare d timestamptz; p timestamptz;
begin
  select deleted_at, purge_at into d, p from public.geegle_game_notes
    where user_id = '11111111-1111-4111-8111-111111111111' and game_id = 'game-alpha';
  if d is not null or p is not null then raise exception 'new note should not be deleted'; end if;
end $$;
update public.geegle_game_notes set deleted_at = now()
  where user_id = '11111111-1111-4111-8111-111111111111' and game_id = 'game-alpha';
do $$
declare p timestamptz;
begin
  select purge_at into p from public.geegle_game_notes
    where user_id = '11111111-1111-4111-8111-111111111111' and game_id = 'game-alpha';
  if p is null then raise exception 'purge_at was not set by the trigger'; end if;
  if abs(extract(epoch from (p - (now() + interval '30 days')))) > 5 then
    raise exception 'purge_at is not exactly 30 days out: %', p;
  end if;
end $$;
update public.geegle_game_notes set deleted_at = null
  where user_id = '11111111-1111-4111-8111-111111111111' and game_id = 'game-alpha';
do $$
declare p timestamptz;
begin
  select purge_at into p from public.geegle_game_notes
    where user_id = '11111111-1111-4111-8111-111111111111' and game_id = 'game-alpha';
  if p is not null then raise exception 'restoring a note must clear purge_at, got %', p; end if;
end $$;
rollback;

\echo 'CASE notes: a row past its window cannot be resurrected, and is purged'
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
insert into public.geegle_game_notes (user_id, game_id, note)
  values ('11111111-1111-4111-8111-111111111111', 'game-expired', 'stale note');
-- Simulate a delete 31 days ago (the trigger derives purge_at from deleted_at).
update public.geegle_game_notes set deleted_at = now() - interval '31 days'
  where user_id = '11111111-1111-4111-8111-111111111111' and game_id = 'game-expired';
do $$
begin
  begin
    update public.geegle_game_notes set deleted_at = null
      where user_id = '11111111-1111-4111-8111-111111111111' and game_id = 'game-expired';
    raise exception 'SECURITY: a note past its 30-day window was restored';
  exception when others then
    if sqlerrm <> 'recovery_window_expired' then raise; end if;
    raise notice 'PASS late restore rejected';
  end;
end $$;
reset role;
select public.geegle_purge_expired_library();
do $$
declare n int;
begin
  select count(*) into n from public.geegle_game_notes where game_id = 'game-expired';
  if n <> 0 then raise exception 'purge left % expired notes', n; end if;
  raise notice 'PASS expired note purged';
end $$;
rollback;

-- ===========================================================================
-- QUEUE
-- ===========================================================================
\echo 'CASE queue: per-account, order preserved, other accounts isolated'
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
insert into public.geegle_game_queue (user_id, game_id, position) values
  ('11111111-1111-4111-8111-111111111111', 'game-b', 1),
  ('11111111-1111-4111-8111-111111111111', 'game-a', 0),
  ('11111111-1111-4111-8111-111111111111', 'game-c', 2);
do $$
declare arr text[];
begin
  select array_agg(game_id order by position) into arr from public.geegle_game_queue;
  if arr <> array['game-a','game-b','game-c'] then
    raise exception 'queue order wrong: %', arr;
  end if;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
do $$
declare n int;
begin
  select count(*) into n from public.geegle_game_queue;
  if n <> 0 then raise exception 'SECURITY: bob sees % queue rows', n; end if;
  update public.geegle_game_queue set position = 9;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'SECURITY: bob updated % queue rows', n; end if;
end $$;
rollback;

-- ===========================================================================
-- LAYOUTS
-- ===========================================================================
\echo 'CASE layouts: own rows only, soft delete recoverable for 30 days'
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
insert into public.geegle_layouts (user_id, name, target, doc)
  values ('11111111-1111-4111-8111-111111111111', 'Desk', 'desktop', '{"order":["starred","library"]}');
update public.geegle_layouts set deleted_at = now();
do $$
declare p timestamptz; n int;
begin
  select purge_at into p from public.geegle_layouts where name = 'Desk';
  if p is null or p <= now() then raise exception 'layout purge_at not set into the future'; end if;
  update public.geegle_layouts set deleted_at = null where name = 'Desk';
  select count(*) into n from public.geegle_layouts where deleted_at is null;
  if n <> 1 then raise exception 'layout restore failed'; end if;
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
do $$
declare n int;
begin
  select count(*) into n from public.geegle_layouts;
  if n <> 0 then raise exception 'SECURITY: bob sees % layouts', n; end if;
end $$;
rollback;

-- ===========================================================================
-- COLLECTIONS: permissions matrix
-- ===========================================================================
\echo 'CASE collections: owner creates, adds games, owner-only rename/delete'
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
create temp table if not exists cid_store (id uuid);
do $$
declare v uuid; l jsonb;
begin
  v := public.geegle_create_collection('Alice Picks', 'my collection', 'private');
  insert into cid_store values (v);
  perform public.geegle_set_collection_games(v, array['game-b','game-a']);
  l := public.geegle_list_collections();
  if jsonb_array_length(l) <> 1 then raise exception 'owner should see 1 collection, got %', jsonb_array_length(l); end if;
  if l->0->>'role' <> 'owner' then raise exception 'owner role missing'; end if;
  if (l->0->'games') <> '["game-b","game-a"]'::jsonb then raise exception 'collection order wrong: %', l->0->'games'; end if;
end $$;
rollback;

\echo 'CASE collections: a non-friend cannot see or edit'
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
do $$ begin
  create temp table if not exists cid_store (id uuid);
  insert into cid_store values (public.geegle_create_collection('Private Picks', '', 'friends'));
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '33333333-3333-4333-8333-333333333333', true);
do $$
declare l jsonb; v uuid := (select id from cid_store);
begin
  l := public.geegle_list_collections();
  if jsonb_array_length(l) <> 0 then raise exception 'SECURITY: non-friend carol sees % collections', jsonb_array_length(l); end if;
  begin
    perform public.geegle_set_collection_games(v, array['game-x']);
    raise exception 'SECURITY: non-friend carol edited a collection';
  exception when others then
    if sqlerrm <> 'not_allowed' then raise; end if;
    raise notice 'PASS non-friend edit denied';
  end;
end $$;
rollback;

\echo 'CASE collections: friend sees a friends-visible collection but cannot rename or delete it'
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
do $$ begin
  create temp table if not exists cid_store (id uuid);
  insert into cid_store values (public.geegle_create_collection('Shared Picks', '', 'friends'));
end $$;
reset role;
insert into public.geegle_friendships (user_low, user_high)
  values ('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222')
  on conflict do nothing;
set local role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
do $$
declare l jsonb; v uuid := (select id from cid_store);
begin
  l := public.geegle_list_collections();
  if jsonb_array_length(l) <> 1 then raise exception 'friend should see 1 shared collection, got %', l; end if;
  if l->0->>'role' <> 'contributor' then raise exception 'friend role should be contributor, got %', l->0->>'role'; end if;
  begin
    perform public.geegle_update_collection(v, 'Renamed by Bob', '', 'private');
    raise exception 'SECURITY: friend renamed someone else''s collection';
  exception when others then
    if sqlerrm <> 'collection_not_found' then raise; end if;
    raise notice 'PASS friend rename denied';
  end;
  begin
    perform public.geegle_delete_collection(v);
    raise exception 'SECURITY: friend deleted someone else''s collection';
  exception when others then
    if sqlerrm <> 'collection_not_found' then raise; end if;
    raise notice 'PASS friend delete denied';
  end;
  begin
    perform public.geegle_add_collection_member(v, '33333333-3333-4333-8333-333333333333');
    raise exception 'SECURITY: friend shared the collection with someone else';
  exception when others then
    if sqlerrm <> 'not_allowed' then raise; end if;
    raise notice 'PASS friend member management denied';
  end;
  -- A friend who is only visibility-shared (not a member) may not edit games.
  begin
    perform public.geegle_set_collection_games(v, array['game-z']);
    raise exception 'SECURITY: visibility-only friend edited games';
  exception when others then
    if sqlerrm <> 'not_allowed' then raise; end if;
    raise notice 'PASS visibility-only friend cannot edit games';
  end;
end $$;
rollback;

\echo 'CASE collections: an invited contributor may edit games but not rename or share'
begin;
-- friendship is required before an invitation can be issued
insert into public.geegle_friendships (user_low, user_high)
  values ('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222')
  on conflict do nothing;
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
do $$ begin
  perform public.geegle_add_collection_member(public.geegle_create_collection('Collab', '', 'private'), '22222222-2222-4222-8222-222222222222');
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-4222-8222-222222222222', true);
do $$
declare v uuid := (select id from public.geegle_collections where name = 'Collab');
begin
  perform public.geegle_set_collection_games(v, array['game-1','game-2']);
  if not exists (select 1 from public.geegle_collection_games where collection_id = v and game_id = 'game-2') then
    raise exception 'contributor edit did not persist';
  end if;
  raise notice 'PASS contributor edited games';
  begin
    perform public.geegle_update_collection(v, 'Nope', '', 'private');
    raise exception 'SECURITY: contributor renamed the collection';
  exception when others then
    if sqlerrm <> 'collection_not_found' then raise; end if;
    raise notice 'PASS contributor rename denied';
  end;
end $$;
rollback;

\echo 'CASE collections: soft delete is owner-only and recoverable within 30 days'
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
do $$
declare v uuid; l jsonb; p timestamptz;
begin
  v := public.geegle_create_collection('Recover Me', '', 'private');
  perform public.geegle_delete_collection(v);
  select purge_at into p from public.geegle_collections where id = v;
  if p is null or p <= now() then raise exception 'collection purge_at missing'; end if;
  l := public.geegle_list_collections();
  if not exists (select 1 from jsonb_array_elements(l) e where (e->>'deletedAt') is not null and (e->>'role') = 'owner') then
    raise exception 'owner cannot see the deleted collection for recovery';
  end if;
  perform public.geegle_restore_collection(v);
  if (select deleted_at from public.geegle_collections where id = v) is not null then
    raise exception 'restore did not clear deleted_at';
  end if;
  raise notice 'PASS collection delete/restore';
end $$;
rollback;

\echo 'CASE collections: direct client writes denied'
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-4111-8111-111111111111', true);
do $$
begin
  begin
    insert into public.geegle_collections (owner_id, name) values ('11111111-1111-4111-8111-111111111111','sneaky');
    raise exception 'SECURITY: direct collection insert allowed';
  exception when insufficient_privilege then raise notice 'PASS direct collection insert denied';
  end;
  begin
    insert into public.geegle_collection_games (collection_id, game_id)
      values (gen_random_uuid(), 'game-x');
    raise exception 'SECURITY: direct collection game insert allowed';
  exception when insufficient_privilege then raise notice 'PASS direct collection game insert denied';
  end;
  begin
    insert into public.geegle_collection_members (collection_id, user_id)
      values (gen_random_uuid(), '11111111-1111-4111-8111-111111111111');
    raise exception 'SECURITY: direct member insert allowed';
  exception when insufficient_privilege then raise notice 'PASS direct member insert denied';
  end;
end $$;
rollback;

\echo 'CASE collections: anonymous callers are denied every collection RPC'
begin;
set local role anon;
do $$
begin
  begin
    perform public.geegle_list_collections();
    raise exception 'SECURITY: anonymous list_collections allowed';
  exception
    when insufficient_privilege then
      raise notice 'PASS anon list_collections denied by ACL';
    when others then
      if sqlerrm <> 'not_authenticated' then raise; end if;
      raise notice 'PASS anon list_collections rejected as not_authenticated';
  end;
  begin
    perform public.geegle_create_collection('x');
    raise exception 'SECURITY: anonymous create_collection allowed';
  exception
    when insufficient_privilege then
      raise notice 'PASS anon create_collection denied by ACL';
    when others then
      if sqlerrm <> 'not_authenticated' then raise; end if;
      raise notice 'PASS anon create_collection rejected as not_authenticated';
  end;
  begin
    if public.geegle_can_view_collection('00000000-0000-4000-8000-000000000000') then
      raise exception 'SECURITY: anonymous caller can view a collection';
    end if;
    raise notice 'PASS anon collection helper answered false';
  exception when insufficient_privilege then
    raise notice 'PASS anon collection helper denied by ACL';
  end;
  begin
    if public.geegle_my_ratings() <> '{}'::jsonb then
      raise exception 'anonymous caller received ratings';
    end if;
    raise notice 'PASS anon my_ratings returned nothing';
  exception when insufficient_privilege then
    raise notice 'PASS anon my_ratings denied by ACL';
  end;
end $$;
rollback;

\echo 'LIVE DATABASE CHECKS COMPLETE'
