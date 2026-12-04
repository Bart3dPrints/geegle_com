-- Run 10: attachment release queue, tested against real rows.
--
--   docker exec -i <db-container> psql -U postgres -d <db> -q -At -f - < attachments-db.sql
--
-- Everything runs inside one transaction and is rolled back, so the database is
-- unchanged. Emits RUN10PASS|check|detail or RUN10FAIL|check|detail notices.
--
-- What is proven here:
--   * a live message's object cannot be queued for release;
--   * the author unsend RPC queues exactly one row, and the manager-removal
--     path also queues exactly one and does not duplicate the first; the two
--     paths are exercised sequentially, not as a two-session race;
--   * a client claim that the object is gone is refused while the storage row
--     exists, and accepted only when it is genuinely absent;
--   * a failure applies bounded exponential backoff and hides the row from an
--     ordinary account until it is due;
--   * retries are bounded in delay (never more than six hours);
--   * a manager sees the backlog and can requeue; an ordinary account cannot.
--
-- The edge function's storage *listing* failure path cannot be induced from SQL
-- and is not exercised by this file; it requires a running edge function and an
-- injected storage fault.

\set QUIET on
\pset tuples_only on
\pset format unaligned
\pset fieldsep '|'
\set ON_ERROR_STOP on

begin;

do $run10_attach$
declare
  v_a uuid;
  v_b uuid;
  v_conv uuid;
  v_msg uuid;
  v_path1 text := '10000000-0000-4000-8000-0000000000a1/probe.png';
  v_path2 text := '10000000-0000-4000-8000-0000000000a2/probe.png';
  v_result jsonb;
  v_count int;
  v_next interval;
  v_attempts int;
  v_i int;
  v_error boolean;
begin
  select id into v_a from auth.users order by created_at, id limit 1;
  select id into v_b from auth.users order by created_at, id offset 1 limit 1;
  select id into v_conv from public.geegle_conversations order by created_at limit 1;

  if v_a is null or v_b is null or v_conv is null then
    raise notice 'RUN10FAIL|fixture|two accounts and a conversation are required';
    return;
  end if;

  insert into public.geegle_managers (user_id) values (v_b) on conflict do nothing;

  -- A live image message owns object 1.
  insert into public.geegle_messages
    (conversation_id, author_id, body, kind, attachment_path, attachment_mime,
     attachment_bytes, attachment_width, attachment_height)
  values
    (v_conv, v_a, 'run10 attachment probe', 'image', v_path1, 'image/png', 68, 1, 1)
  returning id into v_msg;

  insert into storage.objects (bucket_id, name, owner, metadata)
  values ('geegle-chat-attachments', v_path1, v_a, '{"size":68,"mimetype":"image/png"}'::jsonb)
  on conflict do nothing;

  -- 1. A live message's object cannot be queued.
  perform set_config('request.jwt.claims', json_build_object('sub', v_a::text)::text, true);
  set local role authenticated;
  begin
    perform public.geegle_queue_attachment_release(v_path1);
    raise notice 'RUN10FAIL|live_message_refused|queue accepted a live message object';
  exception when others then
    if sqlerrm like '%attachment_in_use%' then
      raise notice 'RUN10PASS|live_message_refused|queue refused the live message object';
    else
      raise notice 'RUN10FAIL|live_message_refused|unexpected error %', sqlerrm;
    end if;
  end;

  -- 2. The real author unsend RPC queues exactly one row.
  perform set_config('request.jwt.claims', json_build_object('sub', v_a::text)::text, true);
  set local role authenticated;
  perform public.geegle_chat_unsend(v_msg);
  reset role;
  select count(*) into v_count from public.geegle_attachment_releases where path = v_path1;
  if v_count = 1 then
    raise notice 'RUN10PASS|unsend_queues_once|the author unsend RPC produced one release row';
  else
    raise notice 'RUN10FAIL|unsend_queues_once|found % release rows', v_count;
  end if;

  -- 3. The real manager-removal RPC is the other path to the same queue. It
  --    must also produce exactly one row, and it must not touch the row the
  --    author unsend already queued.
  insert into public.geegle_messages
    (conversation_id, author_id, body, kind, attachment_path, attachment_mime,
     attachment_bytes, attachment_width, attachment_height)
  values
    (v_conv, v_a, 'run10 manager probe', 'image',
     '10000000-0000-4000-8000-0000000000a4/probe.png', 'image/png', 68, 1, 1)
  returning id into v_msg;
  insert into storage.objects (bucket_id, name, owner, metadata)
  values ('geegle-chat-attachments', '10000000-0000-4000-8000-0000000000a4/probe.png', v_a,
          '{"size":68,"mimetype":"image/png"}'::jsonb)
  on conflict do nothing;

  perform set_config('request.jwt.claims', json_build_object('sub', v_b::text)::text, true);
  set local role authenticated;
  perform public.geegle_manager_unsend_message(v_msg, 'run10 probe');
  reset role;
  select count(*) into v_count from public.geegle_attachment_releases
   where path in (v_path1, '10000000-0000-4000-8000-0000000000a4/probe.png');
  if v_count = 2 then
    raise notice 'RUN10PASS|unsend_and_moderation|both real RPCs queued one row each without duplication';
  else
    raise notice 'RUN10FAIL|unsend_and_moderation|found % release rows for two removed messages', v_count;
  end if;

  -- 4. A false completion is refused while the object exists.
  perform set_config('request.jwt.claims', json_build_object('sub', v_a::text)::text, true);
  set local role authenticated;
  v_result := public.geegle_complete_attachment_release(v_path1, null);
  reset role;
  if v_result->>'status' = 'pending'
     and (select last_error from public.geegle_attachment_releases where path = v_path1) = 'object_still_present'
     and (select released_at from public.geegle_attachment_releases where path = v_path1) is null then
    raise notice 'RUN10PASS|false_completion_rejected|an existing object stayed pending';
  else
    raise notice 'RUN10FAIL|false_completion_rejected|result %', v_result;
  end if;

  -- 5. A completion is accepted only when the object is genuinely absent.
  insert into public.geegle_attachment_releases
    (path, conversation_id, message_id, requested_by, requested_reason, status, attempts)
  values (v_path2, v_conv, v_msg, v_a, 'run10 probe', 'pending', 0);
  perform set_config('request.jwt.claims', json_build_object('sub', v_a::text)::text, true);
  set local role authenticated;
  v_result := public.geegle_complete_attachment_release(v_path2, null);
  reset role;
  if v_result->>'status' = 'released' and (v_result->>'verified')::boolean then
    raise notice 'RUN10PASS|verified_release|an absent object was verified and released';
  else
    raise notice 'RUN10FAIL|verified_release|result %', v_result;
  end if;

  -- 6. A failure applies backoff and hides the row from an ordinary account.
  insert into public.geegle_attachment_releases
    (path, conversation_id, message_id, requested_by, requested_reason, status, attempts)
  values ('10000000-0000-4000-8000-0000000000a3/probe.png', v_conv, v_msg, v_a, 'run10 probe', 'pending', 0);
  perform set_config('request.jwt.claims', json_build_object('sub', v_a::text)::text, true);
  set local role authenticated;
  v_result := public.geegle_complete_attachment_release('10000000-0000-4000-8000-0000000000a3/probe.png', 'storage_unavailable');
  select count(*) into v_count
  from jsonb_array_elements(public.geegle_pending_attachment_releases()) entry
  where entry->>'path' = '10000000-0000-4000-8000-0000000000a3/probe.png';
  reset role;
  if v_result->>'status' = 'pending' and (v_result->>'nextAttemptAt') is not null and v_count = 0 then
    raise notice 'RUN10PASS|failure_backoff|failed release is delayed and not due yet';
  else
    raise notice 'RUN10FAIL|failure_backoff|result % visible=%', v_result, v_count;
  end if;

  -- 7. Retries are bounded: twelve more failures never exceed six hours.
  perform set_config('request.jwt.claims', json_build_object('sub', v_a::text)::text, true);
  set local role authenticated;
  for v_i in 1..12 loop
    perform public.geegle_complete_attachment_release(
      '10000000-0000-4000-8000-0000000000a3/probe.png', 'storage_unavailable');
  end loop;
  reset role;
  select attempts, next_attempt_at - now() into v_attempts, v_next
  from public.geegle_attachment_releases where path = '10000000-0000-4000-8000-0000000000a3/probe.png';
  if v_attempts = 13 and v_next <= interval '6 hours 1 minute' then
    raise notice 'RUN10PASS|bounded_retry|attempts=% delay=%', v_attempts, v_next;
  else
    raise notice 'RUN10FAIL|bounded_retry|attempts=% delay=%', v_attempts, v_next;
  end if;

  -- 8. An ordinary account cannot see the backlog or requeue; a manager can.
  perform set_config('request.jwt.claims', json_build_object('sub', v_a::text)::text, true);
  set local role authenticated;
  v_error := false;
  begin
    perform public.geegle_attachment_release_backlog();
  exception when others then v_error := true;
  end;
  reset role;
  if v_error then
    raise notice 'RUN10PASS|backlog_manager_only|ordinary account refused the backlog';
  else
    raise notice 'RUN10FAIL|backlog_manager_only|ordinary account read the backlog';
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_a::text)::text, true);
  set local role authenticated;
  v_error := false;
  begin
    perform public.geegle_requeue_attachment_release('10000000-0000-4000-8000-0000000000a3/probe.png');
  exception when others then v_error := true;
  end;
  reset role;
  if v_error then
    raise notice 'RUN10PASS|requeue_manager_only|ordinary account refused requeue';
  else
    raise notice 'RUN10FAIL|requeue_manager_only|ordinary account requeued a release';
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_b::text)::text, true);
  set local role authenticated;
  v_result := public.geegle_requeue_attachment_release('10000000-0000-4000-8000-0000000000a3/probe.png');
  v_count := jsonb_array_length(public.geegle_pending_attachment_releases());
  reset role;
  if (v_result->>'requeued')::boolean and v_count >= 1
     and (select attempts from public.geegle_attachment_releases
          where path = '10000000-0000-4000-8000-0000000000a3/probe.png') = 0 then
    raise notice 'RUN10PASS|manager_requeue|manager requeued and the row is due again';
  else
    raise notice 'RUN10FAIL|manager_requeue|result % visible=%', v_result, v_count;
  end if;
end
$run10_attach$;

rollback;
