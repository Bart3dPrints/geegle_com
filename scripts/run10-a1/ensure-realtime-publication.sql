-- Run 10A.1 QA bootstrap: restore the chat/social Realtime publication.
--
-- The product migrations only add tables when the platform-created
-- `supabase_realtime` publication already exists. A self-hosted QA database can
-- have the publication created empty after the migrations ran, which silently
-- disables `postgres_changes` delivery. This script is for the isolated QA
-- database only; it is not a product migration and must not be applied to
-- production. `geegle_messages` is re-published with the 0014 column list so the
-- private `forwarded_from` pointer is never delivered.

do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
end
$$;

do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'geegle_conversations', 'geegle_conversation_members', 'geegle_conversation_pins',
    'geegle_friend_requests', 'geegle_friendships', 'geegle_message_reactions',
    'geegle_message_receipts', 'geegle_typing', 'geegle_notifications',
    'geegle_group_invitations'
  ]
  loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = v_table
    ) then
      execute format('alter publication supabase_realtime add table public.%I', v_table);
    end if;
  end loop;
end
$$;

do $$
begin
  begin
    alter publication supabase_realtime drop table public.geegle_messages;
  exception when undefined_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.geegle_messages (
      id, conversation_id, author_id, body, created_at, edited_at, unsent_at,
      moderated_at, moderated_by, moderation_reason
    );
  exception when duplicate_object then null;
  end;
end
$$;
