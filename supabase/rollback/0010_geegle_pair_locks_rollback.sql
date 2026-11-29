-- Recovery guard for 0010_geegle_pair_locks.sql.
--
-- Forward fix, not a downgrade. 0010 replaces geegle_respond_friend_request and
-- geegle_block_user with bodies that take an advisory pair lock. Restoring the
-- unlocked bodies (the previous draft of this file did that) brings back a real
-- race: a block and an acceptance committing at the same time can leave a
-- friendship between accounts that should not be connected.
--
-- The lock is cheap and depends on nothing else, so recovery keeps it.

begin;

do $$
begin
  if to_regproc('public.geegle_pair_lock') is null then
    raise exception 'recovery_blocked_missing_function: geegle_pair_lock';
  end if;
  if to_regprocedure('public.geegle_respond_friend_request(uuid, boolean)') is null then
    raise exception 'recovery_blocked_missing_function: geegle_respond_friend_request';
  end if;
  if to_regprocedure('public.geegle_block_user(uuid)') is null then
    raise exception 'recovery_blocked_missing_function: geegle_block_user';
  end if;
  raise notice '0010 recovery guard: pair lock and locked bodies left in place';
end;
$$;

commit;
