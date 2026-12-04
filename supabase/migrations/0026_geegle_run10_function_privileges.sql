-- Run 10: least-privilege function grants.
--
-- Migrations 0015-0025 create functions without an explicit REVOKE, so each one
-- inherits PostgreSQL's default PUBLIC EXECUTE. On the isolated stack that left
-- 21 Geegle functions executable by the `anon` role, including collection and
-- rating mutations and `geegle_require_moderator`. Those functions do check
-- `auth.uid()` internally, so they refused anonymous callers in practice, but a
-- privilege that is never needed should not be granted: it is one missing check
-- away from a real exposure, and it makes the permission model unreadable.
--
-- This migration makes the surface explicit without widening it:
--   * PUBLIC and anon lose EXECUTE on every public.geegle_* function;
--   * authenticated keeps EXECUTE exactly where it already had it — captured
--     before the REVOKE, so a maintenance function such as
--     `geegle_purge_expired_deleted` (revoked in 0019) is not silently
--     re-granted;
--   * service_role keeps EXECUTE everywhere, as it had through PUBLIC;
--   * three functions are deliberately anonymous:
--       geegle_verify_entry_password   the pre-sign-in entry gate
--       geegle_visitor_count           the public presence counter
--       geegle_confirm_synthetic_email the signup confirmation hook
--     They also keep an authenticated grant, because the browser client sends a
--     persisted session token when one exists. That is an intentionally wider
--     surface than 0006 left, not an accident; the gate is rate-limited.
--
-- Trigger functions keep whatever they had. PostgreSQL checks EXECUTE when the
-- trigger is created, but preserving the previous state means this migration
-- cannot change a trigger path in either direction.
--
-- Idempotent, so it can be replayed during production reconciliation. The
-- second run captures the state this migration produced: service-only
-- functions stay revoked, everything else stays granted.
-- No table, row, policy, trigger or unrelated object is touched.

begin;

create temp table run10_function_acl on commit drop as
select
  p.oid,
  p.oid::regprocedure::text as signature,
  p.proname,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_before
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname like 'geegle\_%';

do $run10$
declare
  r record;
begin
  for r in select oid, signature, authenticated_before from run10_function_acl loop
    execute format('revoke all on function %s from public', r.signature);
    execute format('revoke all on function %s from anon', r.signature);
    if r.authenticated_before then
      execute format('grant execute on function %s to authenticated', r.signature);
    end if;
    execute format('grant execute on function %s to service_role', r.signature);
  end loop;
end
$run10$;

-- The three intentionally anonymous entry points. `grant` is idempotent.
grant execute on function public.geegle_verify_entry_password(text, text) to anon, authenticated;
grant execute on function public.geegle_visitor_count() to anon, authenticated;
grant execute on function public.geegle_confirm_synthetic_email() to anon, authenticated;

-- Prove the result inside the transaction:
--   * no function is executable through PUBLIC;
--   * no function that lacked a direct authenticated grant gained one, except
--     the three documented entry points;
--   * no function that had a direct authenticated grant lost it;
--   * the anon set is exactly the three above.
do $run10_verify$
declare
  v_public int;
  v_widened int;
  v_lost int;
  v_anon_missing int;
  v_anon_extra int;
begin
  select count(*) into v_public
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'geegle\_%'
    and has_function_privilege('public', p.oid, 'EXECUTE');
  if v_public <> 0 then
    raise exception 'run10: % Geegle function(s) still executable by PUBLIC', v_public;
  end if;

  select count(*) into v_widened
  from run10_function_acl a
  join pg_proc p on p.oid = a.oid
  where not a.authenticated_before
    and a.proname not in ('geegle_verify_entry_password', 'geegle_visitor_count', 'geegle_confirm_synthetic_email')
    and has_function_privilege('authenticated', p.oid, 'EXECUTE');
  if v_widened <> 0 then
    raise exception 'run10: % service-only Geegle function(s) gained an authenticated grant', v_widened;
  end if;

  select count(*) into v_lost
  from run10_function_acl a
  join pg_proc p on p.oid = a.oid
  where a.authenticated_before
    and not has_function_privilege('authenticated', p.oid, 'EXECUTE');
  if v_lost <> 0 then
    raise exception 'run10: % Geegle function(s) lost their authenticated grant', v_lost;
  end if;

  select count(*) into v_anon_missing
  from run10_function_acl a
  join pg_proc p on p.oid = a.oid
  where a.proname in ('geegle_verify_entry_password', 'geegle_visitor_count', 'geegle_confirm_synthetic_email')
    and not has_function_privilege('anon', p.oid, 'EXECUTE');
  if v_anon_missing <> 0 then
    raise exception 'run10: % intended anonymous function(s) lost their grant', v_anon_missing;
  end if;

  select count(*) into v_anon_extra
  from run10_function_acl a
  join pg_proc p on p.oid = a.oid
  where has_function_privilege('anon', p.oid, 'EXECUTE')
    and a.proname not in ('geegle_verify_entry_password', 'geegle_visitor_count', 'geegle_confirm_synthetic_email');
  if v_anon_extra <> 0 then
    raise exception 'run10: % unexpected anonymous function grant(s)', v_anon_extra;
  end if;
end
$run10_verify$;

commit;
