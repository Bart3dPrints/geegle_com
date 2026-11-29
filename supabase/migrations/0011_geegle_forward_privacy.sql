-- 0011: forwarded previews must not reveal the source's identity when the
-- reader is no longer entitled to it.
--
-- The reference itself is fine to keep: a forwarded row stores the root id so
-- an authorised reader can resolve it. What leaked was the *preview payload*:
-- `geegle_chat_messages` always returned the root's message id, conversation
-- id, author name and creation time, even when `available` was false because
-- the source had been unsent, moderated, hidden for this reader, or was in a
-- group this reader has since left. Those four fields identify a message that
-- the reader may no longer see, so they are now only emitted while the reader
-- actually has access to the source.
--
-- The column-level revoke closes the same leak on direct table reads: the
-- pointer is all a forward needs, and the client never reads the table itself
-- (all chat reads go through the security-definer RPCs).

-- A table-level SELECT grant implies every column, and a column revoke cannot
-- carve a hole in it, so the grant is replaced by an explicit column list that
-- omits the forward pointer. The client never reads this table directly: all
-- chat reads go through the security-definer RPCs below.
revoke select on public.geegle_messages from authenticated;
grant select (
  id, conversation_id, author_id, body, created_at, edited_at, unsent_at,
  moderated_at, moderated_by, moderation_reason
) on public.geegle_messages to authenticated;

create or replace function public.geegle_chat_messages(
  p_conversation uuid,
  p_before timestamptz default null,
  p_before_id uuid default null,
  p_limit integer default 30
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_limit int := least(greatest(coalesce(p_limit, 30), 1), 50);
begin
  if not public.geegle_can_read(p_conversation) then
    raise exception 'conversation_not_found' using errcode = 'P0001';
  end if;

  return coalesce((
    select jsonb_agg(entry order by created_at desc, id desc)
    from (
      select
        msg.created_at,
        msg.id,
        jsonb_build_object(
          'id', msg.id,
          'conversationId', msg.conversation_id,
          -- A forwarded row stores no text of its own: the words come from the
          -- root message, and only while this reader may still see them.
          'body', case
                    when msg.unsent_at is not null or msg.moderated_at is not null then null
                    when msg.forwarded_from is null then msg.body
                    when root.id is not null
                      and root.unsent_at is null
                      and root.moderated_at is null
                      and public.geegle_can_read(root.conversation_id)
                      and not exists (
                        select 1 from public.geegle_message_hidden h
                        where h.message_id = root.id and h.user_id = v_uid
                      )
                    then root.body
                    else null
                  end,
          'createdAt', msg.created_at,
          'editedAt', msg.edited_at,
          'unsent', msg.unsent_at is not null,
          'moderated', msg.moderated_at is not null,
          'authorId', msg.author_id,
          'authorName', coalesce(author.username, 'Deleted account'),
          'mine', msg.author_id is not distinct from v_uid,
          -- Only a readable source may contribute identifying metadata. An
          -- unavailable forward degrades to a bare placeholder so the reader
          -- cannot learn who wrote it, when, or where it came from.
          'forwarded', case
            when msg.forwarded_from is null then null
            when root.id is not null
              and root.unsent_at is null
              and root.moderated_at is null
              and public.geegle_can_read(root.conversation_id)
              and not exists (
                select 1 from public.geegle_message_hidden h
                where h.message_id = root.id and h.user_id = v_uid
              )
            then jsonb_build_object(
              'messageId', root.id,
              'conversationId', root.conversation_id,
              'authorName', coalesce(root_author.username, 'Deleted account'),
              'createdAt', root.created_at,
              'available', true
            )
            else jsonb_build_object('available', false)
          end
        ) as entry
      from public.geegle_messages msg
      left join public.geegle_profiles author on author.id = msg.author_id
      left join lateral (
        select r.id, r.conversation_id, r.created_at, r.unsent_at, r.moderated_at,
               r.author_id, r.body
        from public.geegle_messages r
        where r.id = msg.forwarded_from
      ) root on true
      left join public.geegle_profiles root_author on root_author.id = root.author_id
      where msg.conversation_id = p_conversation
        and not exists (
          select 1 from public.geegle_message_hidden h
          where h.message_id = msg.id and h.user_id = v_uid
        )
        and (
          p_before is null
          or (msg.created_at, msg.id) < (
            p_before,
            coalesce(p_before_id, '00000000-0000-0000-0000-000000000000'::uuid)
          )
        )
      order by msg.created_at desc, msg.id desc
      limit v_limit
    ) s
  ), '[]'::jsonb);
end;
$$;

revoke execute on function public.geegle_chat_messages(uuid, timestamptz, uuid, integer) from public, anon;
grant execute on function public.geegle_chat_messages(uuid, timestamptz, uuid, integer) to authenticated;
