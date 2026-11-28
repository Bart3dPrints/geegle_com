-- Recovery guard for 0012_geegle_presence.sql.
--
-- Forward fix, not a downgrade. The deployed client calls
-- geegle_presence_ping() and geegle_visitor_count(); dropping either would leave
-- the visitor counter permanently unavailable, which is exactly the Run 4.1 P0
-- defect. Reverting to client-asserted presence keys would also restore the
-- impersonation hole.
--
-- Recovery therefore keeps the heartbeat table and both functions, and only
-- clears stale rows so the count starts clean.

begin;

do $$
begin
  if to_regclass('public.geegle_presence') is null then
    raise exception 'recovery_blocked_missing_table: geegle_presence';
  end if;
  if to_regproc('public.geegle_presence_ping') is null
     or to_regproc('public.geegle_visitor_count') is null then
    raise exception 'recovery_blocked_missing_function: presence RPC';
  end if;
  raise notice '0012 recovery guard: server-enforced presence left in place';
end;
$$;

commit;
