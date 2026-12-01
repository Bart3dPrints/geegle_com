-- Run 7G — restore the execute privilege on public.geegle_are_friends.

-- Migration 0016 created this helper and granted EXECUTE to `authenticated`
-- because row-level policies call it directly:
--
--   * 0016  storage.objects policy `geegle_avatars_select` — a friend may read
--           another account's avatar folder.
--
-- Migration 0017 then ran, in its "Privileges" block:
--
--   revoke execute on function public.geegle_are_friends(uuid, uuid)
--     from public, anon, authenticated;
--
-- and never granted it back. A function used inside a SECURITY DEFINER body is
-- still checked against the definer, so the collection RPCs kept working and the
-- regression stayed hidden. A policy expression, however, is evaluated as the
-- querying role, so from 0017 onward every avatar read by an authenticated
-- caller failed with `permission denied for function geegle_are_friends`. That
-- is the error Run 7C recorded on the storage read/sign path.
--
-- Restore exactly the privilege 0016 intended: `authenticated` only. Anonymous
-- and PUBLIC stay revoked, matching 0017's least-privilege decision.

grant execute on function public.geegle_are_friends(uuid, uuid) to authenticated;

-- Defence in depth: make the intended ACL explicit and idempotent so a future
-- re-run of 0017 cannot silently reintroduce the outage.
revoke execute on function public.geegle_are_friends(uuid, uuid) from public, anon;
grant execute on function public.geegle_are_friends(uuid, uuid) to authenticated;
