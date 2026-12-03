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
-- This migration makes the surface explicit:
--   * PUBLIC and anon lose EXECUTE on every public.geegle_* function;
--   * authenticated and service_role keep EXECUTE, which is exactly what the
--     implicit default already gave them (no client loses an ability);
--   * three functions are deliberately anonymous:
--       geegle_verify_entry_password   the pre-sign-in entry gate
--       geegle_visitor_count           the public presence counter
--       geegle_confirm_synthetic_email the signup confirmation hook
--
-- Trigger functions stay executable by authenticated, as they were: PostgreSQL
-- checks EXECUTE when the trigger is created, but keeping the previous grant
-- means this migration cannot break a trigger path. They cannot be called
-- usefully outside a trigger.
--
-- Idempotent, so it can be replayed during production reconciliation.
-- No table, row, policy, trigger or unrelated object is touched.

begin;

do $run10$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as signature
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'geegle\_%'
  loop
    execute format('revoke all on function %s from public', r.signature);
    execute format('revoke all on function %s from anon', r.signature);
    execute format('grant execute on function %s to authenticated, service_role', r.signature);
  end loop;
end
$run10$;

-- The three intentionally anonymous entry points. `grant` is idempotent.
grant execute on function public.geegle_verify_entry_password(text, text) to anon;
grant execute on function public.geegle_visitor_count() to anon;
grant execute on function public.geegle_confirm_synthetic_email() to anon;

-- Prove the result inside the transaction: every Geegle function must be
-- executable by authenticated, no function may be executable by PUBLIC, and the
-- anon set must be exactly the three above.
do $run10_verify$
declare
  v_public int;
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

  select count(*) into v_anon_missing
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'geegle\_%'
    and p.proname in ('geegle_verify_entry_password', 'geegle_visitor_count', 'geegle_confirm_synthetic_email')
    and not has_function_privilege('anon', p.oid, 'EXECUTE');
  if v_anon_missing <> 0 then
    raise exception 'run10: % intended anonymous function(s) lost their grant', v_anon_missing;
  end if;

  select count(*) into v_anon_extra
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'geegle\_%'
    and has_function_privilege('anon', p.oid, 'EXECUTE')
    and p.proname not in ('geegle_verify_entry_password', 'geegle_visitor_count', 'geegle_confirm_synthetic_email');
  if v_anon_extra <> 0 then
    raise exception 'run10: % unexpected anonymous function grant(s)', v_anon_extra;
  end if;
end
$run10_verify$;

commit;
