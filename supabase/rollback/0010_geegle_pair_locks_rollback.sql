-- Rollback for 0010_geegle_pair_locks.sql.
--
-- This removes the advisory pair lock and the two locked RPC bodies. Run it
-- BEFORE 0009's rollback, because those functions are defined in 0010 and
-- depend on geegle_pair_lock.
--
-- The unlocked versions of geegle_respond_friend_request and
-- geegle_block_user are re-created here from their pre-lock shape, so the
-- application keeps working after the rollback. The concurrency defect the
-- lock fixes returns with them: a block and an acceptance that run at the same
-- time can again leave a friendship between blocked accounts.

begin;

create or replace function public.geegle_respond_friend_request(p_request uuid, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_req public.geegle_friend_requests%rowtype;
begin
  select * into v_req
  from public.geegle_friend_requests
  where id = p_request and recipient_id = v_uid and status = 'pending'
  for update;

  if not found then
    raise exception 'request_not_found' using errcode = 'P0001';
  end if;

  if not p_accept then
    update public.geegle_friend_requests
      set status = 'declined', updated_at = now()
      where id = v_req.id;
    return jsonb_build_object('status', 'declined');
  end if;

  if exists (
    select 1 from public.geegle_blocks
    where (blocker_id = v_uid and blocked_id = v_req.sender_id)
       or (blocker_id = v_req.sender_id and blocked_id = v_uid)
  ) then
    raise exception 'blocked' using errcode = 'P0001';
  end if;

  update public.geegle_friend_requests
    set status = 'accepted', updated_at = now()
    where id = v_req.id;

  insert into public.geegle_friendships (user_low, user_high, removed_at)
    values (least(v_uid, v_req.sender_id), greatest(v_uid, v_req.sender_id), null)
    on conflict (user_low, user_high) do update set removed_at = null, created_at = now();

  return jsonb_build_object('status', 'accepted');
end;
$$;

create or replace function public.geegle_block_user(p_other uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
begin
  if p_other is null or p_other = v_uid then
    raise exception 'invalid_target' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.geegle_profiles where id = p_other) then
    raise exception 'recipient_not_found' using errcode = 'P0001';
  end if;

  insert into public.geegle_blocks (blocker_id, blocked_id)
    values (v_uid, p_other)
    on conflict do nothing;

  update public.geegle_friendships
    set removed_at = now()
    where user_low = least(v_uid, p_other)
      and user_high = greatest(v_uid, p_other)
      and removed_at is null;

  update public.geegle_friend_requests
    set status = 'cancelled', updated_at = now()
    where status = 'pending'
      and least(sender_id, recipient_id) = least(v_uid, p_other)
      and greatest(sender_id, recipient_id) = greatest(v_uid, p_other);

  return jsonb_build_object('status', 'blocked');
end;
$$;

revoke execute on function public.geegle_respond_friend_request(uuid, boolean) from public, anon;
revoke execute on function public.geegle_block_user(uuid) from public, anon;

drop function if exists public.geegle_pair_lock(uuid, uuid);

commit;
