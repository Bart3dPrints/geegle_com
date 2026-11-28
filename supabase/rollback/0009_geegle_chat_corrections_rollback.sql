-- Recovery guard for 0009_geegle_chat_corrections.sql.
--
-- This is a forward fix, not a downgrade. 0009 is not purely additive: it
-- emptied the stored copies of forwarded message bodies and replaced the chat
-- functions. Dropping what it added would leave those replacement bodies
-- pointing at missing tables, and re-applying the 0008 bodies would reintroduce
-- copied forwarding and the friendship guard defect.
--
-- So this script keeps the schema and the secure functions intact, verifies the
-- state the application depends on, and reports what a true downgrade would
-- cost. See ./README.md for the irreversibility notes and the backup
-- requirement.
--
-- Run 0010's, 0011's and 0012's guards first if they are present.

begin;

do $$
declare
  v_missing text;
begin
  -- Every object a live function reads must still exist. A database where one
  -- of these is absent cannot serve the chat tab, so recovery must not create
  -- that state.
  select string_agg(name, ', ')
    into v_missing
  from (values
    ('geegle_conversation_pins'),
    ('geegle_chat_mutes'),
    ('geegle_moderators'),
    ('geegle_moderation_actions'),
    ('geegle_messages'),
    ('geegle_message_reports')
  ) as required(name)
  where to_regclass('public.' || name) is null;

  if v_missing is not null then
    raise exception 'recovery_blocked_missing_objects: %', v_missing;
  end if;

  -- The reference-only forward rule must survive recovery.
  if exists (
    select 1 from public.geegle_messages
    where forwarded_from is not null and body <> ''
  ) then
    raise warning 'forward copies still hold text; 0011 masks reads but a later write may reintroduce a copy';
  end if;

  raise notice '0009 recovery guard: schema and secure functions left in place';
  raise notice '0009 recovery guard: emptied forward copies are not recoverable without a pre-0009 backup';
end;
$$;

commit;
