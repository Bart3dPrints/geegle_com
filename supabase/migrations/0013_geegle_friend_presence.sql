-- 0013: individual friend presence comes from the server too.
--
-- 0012 made the authenticated *visitor count* trustworthy, but the Friends list
-- still decided who was online by hashing each friend id into a Realtime
-- presence key. Those keys are chosen by the client, so any signed-in client
-- could publish a key belonging to another account and make that account appear
-- online. It also published every connected account to every other visitor.
--
-- Presence is now read from `geegle_presence` (written only by the
-- security-definer heartbeat, keyed by auth.uid()) and disclosed only for
-- accounts that are currently accepted friends of the caller. The client never
-- supplies a friend id to this function and cannot write the table, so it
-- cannot mark another account online, cannot enumerate strangers' presence and
-- cannot inflate the result. Tabs and devices still collapse into one row per
-- account; a row expires with the shared liveness window.

create or replace function public.geegle_presence_ping()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
begin
  insert into public.geegle_presence (user_id, last_seen)
    values (v_uid, now())
    on conflict (user_id) do update set last_seen = now();

  return jsonb_build_object(
    'authenticated', (
      select count(*)::int from public.geegle_presence
      where last_seen > now() - public.geegle_presence_window()
    ),
    -- Only accepted friends, resolved from the caller's own friendship rows.
    -- A blocked account has its friendship removed by the block function, so
    -- it cannot appear here either.
    'friends', coalesce((
      select jsonb_agg(p.user_id order by p.user_id)
      from (
        select case
                 when f.user_low = v_uid then f.user_high
                 else f.user_low
               end as user_id
        from public.geegle_friendships f
        where (f.user_low = v_uid or f.user_high = v_uid)
          and f.removed_at is null
      ) p
      join public.geegle_presence pr on pr.user_id = p.user_id
      where pr.last_seen > now() - public.geegle_presence_window()
    ), '[]'::jsonb)
  );
end;
$$;

-- A read-only variant for a client that wants to refresh the friend list
-- between heartbeats without writing a heartbeat of its own.
create or replace function public.geegle_presence_online()
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_uid uuid := public.geegle_require_uid();
begin
  return jsonb_build_object(
    'authenticated', (
      select count(*)::int from public.geegle_presence
      where last_seen > now() - public.geegle_presence_window()
    ),
    'friends', coalesce((
      select jsonb_agg(p.user_id order by p.user_id)
      from (
        select case
                 when f.user_low = v_uid then f.user_high
                 else f.user_low
               end as user_id
        from public.geegle_friendships f
        where (f.user_low = v_uid or f.user_high = v_uid)
          and f.removed_at is null
      ) p
      join public.geegle_presence pr on pr.user_id = p.user_id
      where pr.last_seen > now() - public.geegle_presence_window()
    ), '[]'::jsonb)
  );
end;
$$;

revoke execute on function public.geegle_presence_ping() from public, anon;
grant execute on function public.geegle_presence_ping() to authenticated;
revoke execute on function public.geegle_presence_online() from public, anon;
grant execute on function public.geegle_presence_online() to authenticated;
