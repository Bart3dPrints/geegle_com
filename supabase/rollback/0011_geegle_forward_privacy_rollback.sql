-- Recovery guard for 0011_geegle_forward_privacy.sql.
--
-- This rollback refuses to restore the leak. Before 0011 the message RPC
-- returned the source's id, conversation, author and creation time even when
-- the reader was no longer entitled to the source, and a table-level SELECT
-- let the client read the forward pointer directly.
--
-- A downgrade would therefore undo a security fix, so recovery re-asserts the
-- masking function and the column list instead. There is no supported path back
-- to the previous behaviour.

begin;

do $$
begin
  if to_regprocedure('public.geegle_chat_messages(uuid, timestamptz, uuid, integer)') is null then
    raise exception 'recovery_blocked_missing_function: geegle_chat_messages';
  end if;
  -- 0011 replaced the table grant with a column list, so check a column that
  -- must remain readable rather than a table-level grant that no longer exists.
  if not has_column_privilege('authenticated', 'public.geegle_messages', 'body', 'SELECT') then
    raise exception 'recovery_blocked_missing_grant: authenticated cannot read message bodies';
  end if;
  if has_column_privilege('authenticated', 'public.geegle_messages', 'forwarded_from', 'SELECT') then
    raise exception 'recovery_blocked_pointer_grant: the forward pointer is readable again';
  end if;
  raise notice '0011 recovery guard: forwarded metadata stays masked';
end;
$$;

commit;
