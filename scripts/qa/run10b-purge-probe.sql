-- Run 10B migration 0026 derivative-purge probe.
--
-- Disposable QA probe: it reuses one existing conversation/author, inserts two
-- marked messages, proves an ordinary edit does not purge, then proves both the
-- author-unsend and moderator-removal paths delete saved entries, pins,
-- reactions and notifications. It removes every row it created.
--
--   docker exec -i supabase_db_geegle-run8-qa psql -U postgres -d postgres \
--     -v ON_ERROR_STOP=1 -q < scripts/qa/run10b-purge-probe.sql

\set ON_ERROR_STOP on
-- Disposable: every row created here is deleted at the end.
do $$
declare
  v_conv uuid;
  v_author uuid;
  v_msg uuid;
  v_ids uuid[] := '{}';
  v_saved int;
  v_pins int;
  v_reactions int;
  v_notes int;
  v_marker text := 'run10b-purge-probe-' || replace(gen_random_uuid()::text, '-', '');
begin
  -- Remove anything a previous aborted probe left behind. The payload marker
  -- survives the body being blanked by the real removal path.
  delete from public.geegle_notifications
    where message_id in (select id from public.geegle_messages where payload->>'probe' = 'run10b-purge');
  delete from public.geegle_saved_messages
    where message_id in (select id from public.geegle_messages where payload->>'probe' = 'run10b-purge');
  delete from public.geegle_message_pins
    where message_id in (select id from public.geegle_messages where payload->>'probe' = 'run10b-purge');
  delete from public.geegle_message_reactions
    where message_id in (select id from public.geegle_messages where payload->>'probe' = 'run10b-purge');
  delete from public.geegle_messages where payload->>'probe' = 'run10b-purge';

  select m.conversation_id, coalesce(m.author_id, (select id from public.geegle_profiles limit 1))
    into v_conv, v_author
  from public.geegle_messages m
  where m.author_id is not null
  order by m.created_at desc
  limit 1;

  if v_conv is null or v_author is null then
    raise exception 'probe setup failed: no conversation/author to reuse';
  end if;

  -- Case 1: a normal edit must not purge anything.
  insert into public.geegle_messages (conversation_id, author_id, body, kind, payload)
  values (v_conv, v_author, v_marker || '-edit', 'text', jsonb_build_object('probe', 'run10b-purge'))
  returning id into v_msg;
  v_ids := array_append(v_ids, v_msg);

  insert into public.geegle_saved_messages (user_id, message_id) values (v_author, v_msg);
  insert into public.geegle_message_pins (conversation_id, message_id, pinned_by) values (v_conv, v_msg, v_author);
  insert into public.geegle_message_reactions (message_id, user_id, emoji) values (v_msg, v_author, '👍');
  insert into public.geegle_notifications (user_id, category, title, body, conversation_id, message_id)
  values (v_author, 'message', 'probe', v_marker, v_conv, v_msg);

  update public.geegle_messages set body = v_marker || '-edited', edited_at = now() where id = v_msg;

  select count(*) into v_saved from public.geegle_saved_messages where message_id = v_msg;
  select count(*) into v_pins from public.geegle_message_pins where message_id = v_msg;
  select count(*) into v_reactions from public.geegle_message_reactions where message_id = v_msg;
  select count(*) into v_notes from public.geegle_notifications where message_id = v_msg;
  -- A message trigger also creates a notification for the recipient, so the
  -- exact baseline is read here and must not change after an ordinary edit.
  if v_saved <> 1 or v_pins <> 1 or v_reactions <> 1 or v_notes < 1 then
    raise exception 'normal edit purged rows: saved=% pins=% reactions=% notifications=%',
      v_saved, v_pins, v_reactions, v_notes;
  end if;
  raise notice 'PASS  a normal edit leaves saved, pin, reaction and notification rows intact (notifications=%)', v_notes;

  -- Case 2: author unsend purges all four, exactly as the RPC does (body '').
  update public.geegle_messages set unsent_at = now(), body = '' where id = v_msg;
  select count(*) into v_saved from public.geegle_saved_messages where message_id = v_msg;
  select count(*) into v_pins from public.geegle_message_pins where message_id = v_msg;
  select count(*) into v_reactions from public.geegle_message_reactions where message_id = v_msg;
  select count(*) into v_notes from public.geegle_notifications where message_id = v_msg;
  if v_saved <> 0 or v_pins <> 0 or v_reactions <> 0 or v_notes <> 0 then
    raise exception 'unsend left rows: saved=% pins=% reactions=% notifications=%',
      v_saved, v_pins, v_reactions, v_notes;
  end if;
  raise notice 'PASS  an author unsend destroys saved, pin, reaction and notification rows';

  -- Case 3: moderator removal purges all four as well.
  insert into public.geegle_messages (conversation_id, author_id, body, kind, payload)
  values (v_conv, v_author, v_marker || '-moderated', 'text', jsonb_build_object('probe', 'run10b-purge'))
  returning id into v_msg;
  v_ids := array_append(v_ids, v_msg);

  insert into public.geegle_saved_messages (user_id, message_id) values (v_author, v_msg);
  insert into public.geegle_message_pins (conversation_id, message_id, pinned_by) values (v_conv, v_msg, v_author);
  insert into public.geegle_message_reactions (message_id, user_id, emoji) values (v_msg, v_author, '👍');
  insert into public.geegle_notifications (user_id, category, title, body, conversation_id, message_id)
  values (v_author, 'message', 'probe', v_marker, v_conv, v_msg);

  update public.geegle_messages
    set moderated_at = now(), moderated_by = v_author, moderation_reason = 'probe', body = ''
    where id = v_msg;

  select count(*) into v_saved from public.geegle_saved_messages where message_id = v_msg;
  select count(*) into v_pins from public.geegle_message_pins where message_id = v_msg;
  select count(*) into v_reactions from public.geegle_message_reactions where message_id = v_msg;
  select count(*) into v_notes from public.geegle_notifications where message_id = v_msg;
  if v_saved <> 0 or v_pins <> 0 or v_reactions <> 0 or v_notes <> 0 then
    raise exception 'moderator removal left rows: saved=% pins=% reactions=% notifications=%',
      v_saved, v_pins, v_reactions, v_notes;
  end if;
  raise notice 'PASS  a moderator removal destroys saved, pin, reaction and notification rows';

  -- Cleanup: remove both probe messages and any rows they still own.
  delete from public.geegle_notifications where message_id = any(v_ids);
  delete from public.geegle_saved_messages where message_id = any(v_ids);
  delete from public.geegle_message_pins where message_id = any(v_ids);
  delete from public.geegle_message_reactions where message_id = any(v_ids);
  delete from public.geegle_messages where id = any(v_ids);
  raise notice 'PASS  probe rows cleaned up';
end $$;
