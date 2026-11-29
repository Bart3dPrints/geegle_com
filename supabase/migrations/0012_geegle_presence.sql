-- 0012: authenticated presence is counted on the server.
--
-- The visitor counter used to read Supabase Realtime presence keys, which are
-- chosen by the client. Any authenticated client could therefore publish a key
-- belonging to another account (or a stream of invented keys) and change the
-- authenticated count without that account being present.
--
-- Authenticated visitors are now counted from a heartbeat table whose user id
-- comes from auth.uid() inside a security-definer function, so a client cannot
-- claim to be somebody else: the row identity is derived from the verified JWT,
-- never from a value in the request. Tabs, devices and reconnects collapse into
-- one row per account, and a row stops counting once its heartbeat is older
-- than the liveness window.
--
-- Guests keep using the anonymous Realtime channel. An anonymous session has no
-- verified identity, so that number remains an estimate and is documented as
-- such rather than presented as a count of people.

create table if not exists public.geegle_presence (
  user_id uuid primary key references public.geegle_profiles(id) on delete cascade,
  last_seen timestamptz not null default now()
);

alter table public.geegle_presence enable row level security;
revoke all on public.geegle_presence from anon, authenticated;

-- A visitor is live while its last heartbeat is inside this window. It is
-- comfortably longer than the client interval so one slow tick cannot make
-- everyone flicker offline, and short enough that a closed tab disappears.
create or replace function public.geegle_presence_window()
returns interval
language sql
immutable
as $$ select interval '100 seconds' $$;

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
    )
  );
end;
$$;

-- Read-only count for guests and for polling between heartbeats. It reports the
-- authenticated total only; the client adds anonymous sessions it can observe.
create or replace function public.geegle_visitor_count()
returns jsonb
language sql
security definer
set search_path = public
stable
as $$
  select jsonb_build_object(
    'authenticated', (
      select count(*)::int from public.geegle_presence
      where last_seen > now() - public.geegle_presence_window()
    )
  );
$$;

revoke execute on function public.geegle_presence_ping() from public, anon;
grant execute on function public.geegle_presence_ping() to authenticated;
revoke execute on function public.geegle_visitor_count() from public;
grant execute on function public.geegle_visitor_count() to anon, authenticated;
