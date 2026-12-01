-- 0021: Chat image attachments (Run 7C addendum)
--
-- DEPENDENCIES
--   * 0008: geegle_messages, conversations, membership helper and the private
--     background bucket pattern.
--   * 0009 / 0016: message kinds, replies and the current chat RPCs.
--   * 0020: notification fan-out for the new image kind.
--
-- NUMBERING
--   Run 7C owns 0020 and 0021. 0021 is additive; it replaces
--   `geegle_chat_messages`, `geegle_chat_overview` and the notification
--   trigger, and adds `geegle_chat_send_image`.
--
-- SECURITY MODEL
--   * The bucket is private. No object has a public URL; the client asks for a
--     short-lived signed link and only receives one when the storage policy
--     allows it.
--   * Object paths are `<conversation id>/<random>.jpg`. Read access requires
--     membership of that conversation, so a signed link can never expose a
--     private picture to an account outside the conversation.
--   * Only the uploader can delete an object, so one member cannot erase
--     another member's picture.
--   * `geegle_chat_send_image` re-checks membership, mute state, rate limit,
--     reply target, MIME type, byte size and dimensions. A client cannot attach
--     an arbitrary path: it must live under the conversation's own folder, be
--     an allowed image type and be 8 MB or smaller.
--   * Images are not accepted in the public room: the public surface remains
--     text-only, so a picture can never bypass public moderation.
--   * Forwarding an image message is refused. A forwarded message copies text
--     only; a picture must be re-sent deliberately by someone who can see it.
--   * Unsending or moderating a message removes its storage object and clears
--     the column, so a previously issued signed link stops resolving.
--
-- PRESERVED DATA
--   Existing text messages, group invitations, backgrounds, group icons,
--   reactions, pins and receipts are untouched. Every new column is nullable.

begin;

-- ---------------------------------------------------------------------------
-- One attachment per message
-- ---------------------------------------------------------------------------

alter table public.geegle_messages
  add column if not exists attachment_path text,
  add column if not exists attachment_mime text,
  add column if not exists attachment_bytes integer,
  add column if not exists attachment_width integer,
  add column if not exists attachment_height integer;

-- A stored path is unique: two messages can never share one object, so
-- unsending one picture cannot break another message.
create unique index if not exists geegle_messages_attachment_path_idx
  on public.geegle_messages (attachment_path)
  where attachment_path is not null;

alter table public.geegle_messages drop constraint if exists geegle_messages_kind_check;
alter table public.geegle_messages
  add constraint geegle_messages_kind_check
  check (kind in ('text', 'group_invite', 'image'));

alter table public.geegle_messages drop constraint if exists geegle_messages_body;
alter table public.geegle_messages
  add constraint geegle_messages_body check (
    (unsent_at is not null and body = '')
    or (moderated_at is not null and body = '')
    -- An image message carries an optional caption of at most 1,000 chars.
    or (kind = 'image'
        and unsent_at is null
        and moderated_at is null
        and char_length(btrim(body)) <= 1000
        and attachment_path is not null
        and attachment_mime in ('image/jpeg', 'image/png', 'image/webp')
        and attachment_bytes between 1 and 8388608
        and attachment_width between 1 and 6000
        and attachment_height between 1 and 6000)
    or (forwarded_from is not null and body = '')
    or (kind = 'group_invite' and body = '')
    or (unsent_at is null
        and moderated_at is null
        and forwarded_from is null
        and kind = 'text'
        and char_length(btrim(body)) between 1 and 4000)
  );

-- The attachment columns and the kind must agree in both directions.
alter table public.geegle_messages drop constraint if exists geegle_messages_attachment_kind;
alter table public.geegle_messages
  add constraint geegle_messages_attachment_kind check (
    (kind = 'image' and attachment_path is not null)
    or (kind = 'image' and unsent_at is not null)
    or (kind = 'image' and moderated_at is not null)
    or (kind <> 'image'
        and attachment_path is null
        and attachment_mime is null
        and attachment_bytes is null
        and attachment_width is null
        and attachment_height is null)
  );

-- ---------------------------------------------------------------------------
-- Private bucket and membership-scoped access
-- ---------------------------------------------------------------------------

do $$
declare
  v_owner_column text;
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'storage schema not present; attachment bucket skipped';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values (
      'geegle-chat-attachments',
      'geegle-chat-attachments',
      false,
      8388608,
      array['image/png', 'image/jpeg', 'image/webp']
    )
    on conflict (id) do update
      set public = false,
          file_size_limit = excluded.file_size_limit,
          allowed_mime_types = excluded.allowed_mime_types;

  -- Storage releases disagree on the uploader column (`owner` vs `owner_id`).
  select column_name into v_owner_column
  from information_schema.columns
  where table_schema = 'storage'
    and table_name = 'objects'
    and column_name in ('owner', 'owner_id')
  order by case column_name when 'owner' then 0 else 1 end
  limit 1;

  begin
    drop policy if exists geegle_chat_attach_select on storage.objects;
    create policy geegle_chat_attach_select on storage.objects
      for select to authenticated
      using (
        bucket_id = 'geegle-chat-attachments'
        and public.geegle_is_conversation_member(((storage.foldername(name))[1])::uuid)
      );

    drop policy if exists geegle_chat_attach_insert on storage.objects;
    create policy geegle_chat_attach_insert on storage.objects
      for insert to authenticated
      with check (
        bucket_id = 'geegle-chat-attachments'
        and public.geegle_is_conversation_member(((storage.foldername(name))[1])::uuid)
      );

    drop policy if exists geegle_chat_attach_delete on storage.objects;
    if v_owner_column is not null then
      execute format($f$
        create policy geegle_chat_attach_delete on storage.objects
          for delete to authenticated
          using (
            bucket_id = 'geegle-chat-attachments'
            and public.geegle_is_conversation_member(((storage.foldername(name))[1])::uuid)
            and %I::text = (select auth.uid())::text
          )
      $f$, v_owner_column);
    else
      -- Cannot prove the uploader: keep deletion closed rather than let any
      -- member remove another member's picture.
      create policy geegle_chat_attach_delete on storage.objects
        for delete to authenticated
        using (false);
    end if;
  exception when insufficient_privilege then
    raise notice 'no privilege on storage.objects; attachment policies skipped';
  end;
end
$$;

-- ---------------------------------------------------------------------------
-- Sending pictures
-- ---------------------------------------------------------------------------

create or replace function public.geegle_chat_send_image(
  p_conversation uuid,
  p_path text,
  p_mime text,
  p_bytes integer,
  p_width integer,
  p_height integer,
  p_caption text default null,
  p_reply_to uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_caption text := btrim(coalesce(p_caption, ''));
  v_path text := btrim(coalesce(p_path, ''));
  v_kind text;
  v_muted timestamptz;
  v_parent public.geegle_messages%rowtype;
  v_id uuid;
begin
  select kind into v_kind from public.geegle_conversations where id = p_conversation;
  if v_kind is null or not public.geegle_can_read(p_conversation) then
    raise exception 'conversation_not_found' using errcode = 'P0001';
  end if;
  -- The public room stays text-only so every posted file has a private owner
  -- and an explicit audience.
  if v_kind = 'public' then
    raise exception 'images_not_allowed' using errcode = 'P0001';
  end if;
  if not public.geegle_social_allowed(v_uid) then
    raise exception 'social_restricted' using errcode = 'P0001';
  end if;

  if p_mime not in ('image/jpeg', 'image/png', 'image/webp') then
    raise exception 'attachment_type_not_allowed' using errcode = 'P0001';
  end if;
  if p_bytes is null or p_bytes < 1 or p_bytes > 8388608 then
    raise exception 'attachment_too_large' using errcode = 'P0001';
  end if;
  if p_width is null or p_height is null
     or p_width < 1 or p_width > 6000
     or p_height < 1 or p_height > 6000 then
    raise exception 'attachment_invalid' using errcode = 'P0001';
  end if;
  if char_length(v_caption) > 1000 then
    raise exception 'message_too_long' using errcode = 'P0001';
  end if;

  -- The object must live in this conversation's folder. The leading uuid is
  -- the folder the storage policy reads, so anything else is unreachable and
  -- rejected here instead of producing a broken bubble.
  if v_path not like p_conversation::text || '/%'
     or position('..' in v_path) > 0
     or char_length(v_path) > 300 then
    raise exception 'attachment_invalid' using errcode = 'P0001';
  end if;

  if to_regclass('storage.objects') is not null
     and not exists (
       select 1 from storage.objects o
       where o.bucket_id = 'geegle-chat-attachments' and o.name = v_path
     ) then
    raise exception 'attachment_missing' using errcode = 'P0001';
  end if;

  if v_kind = 'public' then
    select until into v_muted from public.geegle_chat_mutes where user_id = v_uid;
    if v_muted is not null and v_muted > now() then
      raise exception 'muted' using errcode = 'P0001';
    end if;
  end if;

  if p_reply_to is not null then
    select * into v_parent from public.geegle_messages where id = p_reply_to;
    if not found
       or v_parent.conversation_id <> p_conversation
       or v_parent.unsent_at is not null
       or v_parent.moderated_at is not null then
      raise exception 'reply_unavailable' using errcode = 'P0001';
    end if;
  end if;

  perform public.geegle_rate_limit('chat_message', 40, interval '1 minute');

  perform 1 from public.geegle_conversations where id = p_conversation for update;

  insert into public.geegle_messages (
    conversation_id, author_id, body, reply_to, kind,
    attachment_path, attachment_mime, attachment_bytes,
    attachment_width, attachment_height
  ) values (
    p_conversation, v_uid, v_caption, p_reply_to, 'image',
    v_path, p_mime, p_bytes, p_width, p_height
  )
  returning id into v_id;

  update public.geegle_conversations set updated_at = now() where id = p_conversation;
  insert into public.geegle_conversation_members (conversation_id, user_id, last_read_at)
    values (p_conversation, v_uid, now())
    on conflict (conversation_id, user_id) do update set last_read_at = now();

  return jsonb_build_object('messageId', v_id);
end;
$$;

revoke all on function public.geegle_chat_send_image(
  uuid, text, text, integer, integer, integer, text, uuid
) from public, anon;
grant execute on function public.geegle_chat_send_image(
  uuid, text, text, integer, integer, integer, text, uuid
) to authenticated;

-- Images are never forwarded: the storage policy scopes a picture to one
-- conversation, so a copied reference would either leak or render nowhere.
create or replace function public.geegle_guard_forwarded_attachment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_kind text;
begin
  if new.forwarded_from is null then
    return new;
  end if;
  select kind into v_kind from public.geegle_messages where id = new.forwarded_from;
  if v_kind = 'image' then
    raise exception 'forward_not_allowed' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists geegle_messages_no_attachment_forward on public.geegle_messages;
create trigger geegle_messages_no_attachment_forward
  before insert on public.geegle_messages
  for each row execute function public.geegle_guard_forwarded_attachment();

-- ---------------------------------------------------------------------------
-- Releasing a picture when its message stops being visible
-- ---------------------------------------------------------------------------

-- Unsending or moderating a message clears its attachment and removes the
-- storage row, so a signed link handed out earlier stops working. If the
-- storage role cannot delete the row the message still disappears; the orphan
-- is then removed by `geegle_purge_chat_attachments()`.
create or replace function public.geegle_release_attachment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if pg_trigger_depth() > 1 then
    return null;
  end if;
  if old.attachment_path is null
     or (new.unsent_at is null and new.moderated_at is null) then
    return null;
  end if;

  update public.geegle_messages
    set attachment_path = null,
        attachment_mime = null,
        attachment_bytes = null,
        attachment_width = null,
        attachment_height = null
    where id = new.id;

  if to_regclass('storage.objects') is not null then
    begin
      delete from storage.objects
      where bucket_id = 'geegle-chat-attachments' and name = old.attachment_path;
    exception when others then
      raise warning 'geegle: attachment % release failed: %', old.attachment_path, sqlerrm;
    end;
  end if;

  return null;
end;
$$;

drop trigger if exists geegle_messages_release_attachment on public.geegle_messages;
create trigger geegle_messages_release_attachment
  after update of unsent_at, moderated_at on public.geegle_messages
  for each row execute function public.geegle_release_attachment();

-- Operator-only cleanup: removes attachment objects that no visible message
-- references (a failed upload, or a release the storage role refused).
-- Deliberately not callable by an authenticated client.
create or replace function public.geegle_purge_chat_attachments()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_removed integer := 0;
begin
  if to_regclass('storage.objects') is null then
    return 0;
  end if;
  delete from storage.objects o
  where o.bucket_id = 'geegle-chat-attachments'
    and not exists (
      select 1 from public.geegle_messages m
      where m.attachment_path = o.name
        and m.unsent_at is null
        and m.moderated_at is null
    );
  get diagnostics v_removed = row_count;
  return v_removed;
end;
$$;

revoke all on function public.geegle_purge_chat_attachments() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Message shape: an image message returns its attachment metadata
-- ---------------------------------------------------------------------------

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
  v_kind text;
  v_show_blocked boolean := false;
  v_public_cutoff timestamptz;
begin
  if not public.geegle_can_read(p_conversation) then
    raise exception 'conversation_not_found' using errcode = 'P0001';
  end if;
  select kind into v_kind from public.geegle_conversations where id = p_conversation;
  v_public_cutoff := case when v_kind = 'public' then now() - interval '72 hours' else null end;

  select case
    when v_kind = 'public' then prefs.show_blocked_public
    when v_kind = 'group' then prefs.show_blocked_group
    else true
  end into v_show_blocked
  from (select 1) base
  left join public.geegle_chat_prefs prefs on prefs.user_id = v_uid;
  v_show_blocked := coalesce(v_show_blocked, v_kind = 'dm');

  return coalesce((
    select jsonb_agg(entry order by created_at desc, id desc)
    from (
      select
        msg.created_at,
        msg.id,
        jsonb_build_object(
          'id', msg.id,
          'conversationId', msg.conversation_id,
          'kind', msg.kind,
          'payload', msg.payload,
          'attachment', case
            when msg.unsent_at is not null or msg.moderated_at is not null then null
            when msg.attachment_path is null then null
            else jsonb_build_object(
              'path', msg.attachment_path,
              'mime', msg.attachment_mime,
              'bytes', msg.attachment_bytes,
              'width', msg.attachment_width,
              'height', msg.attachment_height
            )
          end,
          'body', case
                    when msg.unsent_at is not null or msg.moderated_at is not null then null
                    when msg.kind = 'group_invite' then null
                    when msg.forwarded_from is null then msg.body
                    when root.id is not null
                      and root.unsent_at is null
                      and root.moderated_at is null
                      and public.geegle_can_read(root.conversation_id)
                      and (root.conversation_id is distinct from p_conversation or v_public_cutoff is null or root.created_at > v_public_cutoff)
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
          'authorName', coalesce(author.alias, author.username, 'Deleted account'),
          'authorUsername', author.username,
          'authorAlias', author.alias,
          'authorAvatarPath', author.avatar_path,
          'mine', msg.author_id is not distinct from v_uid,
          'replyTo', case
            when msg.reply_to is null then null
            when parent.id is not null
              and parent.unsent_at is null
              and parent.moderated_at is null
              and public.geegle_can_read(parent.conversation_id)
              and (v_public_cutoff is null or parent.created_at > v_public_cutoff)
              and not exists (
                select 1 from public.geegle_message_hidden h
                where h.message_id = parent.id and h.user_id = v_uid
              )
            then jsonb_build_object(
              'messageId', parent.id,
              'authorName', coalesce(parent_author.alias, parent_author.username, 'Deleted account'),
              'body', case
                when parent.kind = 'image'
                  then coalesce(nullif(btrim(parent.body), ''), 'Photo')
                else left(case when parent.forwarded_from is not null then coalesce(parent_root.body, '') else parent.body end, 140)
              end,
              'createdAt', parent.created_at,
              'available', true
            )
            else jsonb_build_object('available', false)
          end,
          'forwarded', case
            when msg.forwarded_from is null then null
            when root.id is not null
              and root.unsent_at is null
              and root.moderated_at is null
              and public.geegle_can_read(root.conversation_id)
              and (v_public_cutoff is null or root.created_at > v_public_cutoff)
              and not exists (
                select 1 from public.geegle_message_hidden h
                where h.message_id = root.id and h.user_id = v_uid
              )
            then jsonb_build_object(
              'messageId', root.id,
              'conversationId', root.conversation_id,
              'authorName', coalesce(root_author.alias, root_author.username, 'Deleted account'),
              'createdAt', root.created_at,
              'available', true
            )
            else jsonb_build_object('available', false)
          end,
          'reactions', coalesce((
            select jsonb_agg(jsonb_build_object(
              'emoji', grouped.emoji,
              'count', grouped.count,
              'mine', grouped.mine
            ) order by grouped.count desc, grouped.emoji)
            from (
              select r.emoji, count(*) as count, bool_or(r.user_id = v_uid) as mine
              from public.geegle_message_reactions r
              where r.message_id = msg.id
              group by r.emoji
            ) grouped
          ), '[]'::jsonb),
          'pinned', exists (
            select 1 from public.geegle_message_pins mp where mp.message_id = msg.id
          ),
          'saved', exists (
            select 1 from public.geegle_saved_messages sm
            where sm.message_id = msg.id and sm.user_id = v_uid
          ),
          'receipts', case
            when v_kind = 'dm' and msg.author_id = v_uid then jsonb_build_object(
              'deliveredAt', (
                select max(rc.delivered_at) from public.geegle_message_receipts rc
                where rc.message_id = msg.id and rc.user_id <> v_uid
              ),
              'seenAt', (
                select max(rc.seen_at) from public.geegle_message_receipts rc
                where rc.message_id = msg.id and rc.user_id <> v_uid
              )
            )
            else null
          end
        ) as entry
      from public.geegle_messages msg
      left join public.geegle_profiles author on author.id = msg.author_id
      left join lateral (
        select r.id, r.conversation_id, r.created_at, r.unsent_at, r.moderated_at,
               r.author_id, r.body, r.forwarded_from
        from public.geegle_messages r
        where r.id = msg.forwarded_from
      ) root on true
      left join public.geegle_profiles root_author on root_author.id = root.author_id
      left join lateral (
        select r.id, r.conversation_id, r.created_at, r.unsent_at, r.moderated_at,
               r.author_id, r.body, r.forwarded_from, r.kind
        from public.geegle_messages r
        where r.id = msg.reply_to
      ) parent on true
      left join public.geegle_profiles parent_author on parent_author.id = parent.author_id
      left join public.geegle_messages parent_root on parent_root.id = parent.forwarded_from
      where msg.conversation_id = p_conversation
        -- An unsent message leaves the conversation entirely.
        and msg.unsent_at is null
        and not exists (
          select 1 from public.geegle_message_hidden h
          where h.message_id = msg.id and h.user_id = v_uid
        )
        and (
          v_public_cutoff is null
          or msg.created_at > v_public_cutoff
        )
        and (
          v_show_blocked
          or v_kind = 'dm'
          or not exists (
            select 1 from public.geegle_blocks b
            where b.blocker_id = v_uid and b.blocked_id = msg.author_id
          )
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

-- ---------------------------------------------------------------------------
-- Conversation list: pictures preview a readable label
-- ---------------------------------------------------------------------------

create or replace function public.geegle_chat_overview()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := public.geegle_require_uid();
  v_public uuid;
begin
  select id into v_public from public.geegle_conversations where kind = 'public' limit 1;
  if v_public is not null then
    insert into public.geegle_conversation_members (conversation_id, user_id)
      values (v_public, v_uid)
      on conflict (conversation_id, user_id) do nothing;
  end if;

  return coalesce((
    select jsonb_agg(entry order by is_public desc, is_pinned desc, activity desc, title_sort asc)
    from (
      select
        jsonb_build_object(
          'id', c.id,
          'kind', c.kind,
          'title', case
                     when c.kind = 'group' then c.title
                     when c.kind = 'dm' then coalesce(other.alias, other.username, 'Direct message')
                     else 'Public chat'
                   end,
          'iconPath', c.icon_path,
          'otherUserId', case when c.kind = 'dm' then other.id end,
          'otherAvatarPath', case when c.kind = 'dm' then other.avatar_path end,
          'role', m.role,
          'pinned', pin.user_id is not null,
          'muted', m.muted,
          'memberCount', (
            select count(*) from public.geegle_conversation_members mm
            where mm.conversation_id = c.id
          ),
          'lastActivityAt', coalesce(last.created_at, c.created_at),
          'lastMessage', case when last.id is null then null else jsonb_build_object(
            'id', last.id,
            'authorName', coalesce(last_author.alias, last_author.username, 'Deleted account'),
            'body', case
                      when last.moderated_at is not null then null
                      when last.forwarded_from is not null then null
                      when last.kind = 'image'
                        then coalesce(nullif(btrim(last.body), ''), 'Photo')
                      else left(last.body, 140)
                    end,
            'forwarded', last.forwarded_from is not null,
            'unsent', false,
            'createdAt', last.created_at,
            'mine', last.author_id is not distinct from v_uid
          ) end,
          'unread', (
            select count(*) from public.geegle_messages um
            where um.conversation_id = c.id
              and um.created_at > coalesce(m.last_read_at, m.joined_at)
              and um.author_id is distinct from v_uid
              and um.unsent_at is null
              and um.moderated_at is null
              and not (c.kind = 'public' and um.created_at < now() - interval '72 hours')
              and not exists (
                select 1 from public.geegle_message_hidden h
                where h.message_id = um.id and h.user_id = v_uid
              )
          )
        ) as entry,
        (c.kind = 'public') as is_public,
        (pin.user_id is not null) as is_pinned,
        coalesce(last.created_at, c.created_at) as activity,
        lower(coalesce(c.title, other.username, 'public chat')) as title_sort
      from public.geegle_conversations c
      join public.geegle_conversation_members m
        on m.conversation_id = c.id and m.user_id = v_uid
      left join public.geegle_conversation_pins pin
        on pin.conversation_id = c.id and pin.user_id = v_uid
      left join lateral (
        select p.id, p.username, p.alias, p.avatar_path
        from public.geegle_conversation_members om
        join public.geegle_profiles p on p.id = om.user_id
        where om.conversation_id = c.id and om.user_id <> v_uid
        order by om.joined_at
        limit 1
      ) other on c.kind = 'dm'
      left join lateral (
        select msg.id, msg.author_id, msg.body, msg.created_at, msg.unsent_at,
               msg.moderated_at, msg.forwarded_from, msg.kind
        from public.geegle_messages msg
        where msg.conversation_id = c.id
          and msg.unsent_at is null
          and not exists (
            select 1 from public.geegle_message_hidden h
            where h.message_id = msg.id and h.user_id = v_uid
          )
        order by msg.created_at desc, msg.id desc
        limit 1
      ) last on true
      left join public.geegle_profiles last_author on last_author.id = last.author_id
    ) s
  ), '[]'::jsonb);
end;
$$;

revoke execute on function public.geegle_chat_overview() from public, anon;
grant execute on function public.geegle_chat_overview() to authenticated;

-- ---------------------------------------------------------------------------
-- Notifications: an image alerts with its caption or "Photo"
-- ---------------------------------------------------------------------------

create or replace function public.geegle_tg_notify_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_kind text;
  v_title text;
  v_author text;
  v_member uuid;
begin
  select kind, case when kind = 'group' then title else null end
    into v_kind, v_title
  from public.geegle_conversations where id = new.conversation_id;
  if v_kind is null or new.kind not in ('text', 'image')
     or new.unsent_at is not null or new.moderated_at is not null then
    return new;
  end if;

  -- A scalar subquery keeps the fallback when no profile row exists; a plain
  -- select ... into would leave the name null and take the send down with it.
  v_author := coalesce(
    (select coalesce(alias, username) from public.geegle_profiles where id = new.author_id),
    'Someone'
  );

  if v_kind = 'public' then
    perform public.geegle_notify_mentions(new.id, new.conversation_id, new.author_id, new.body);
    return new;
  end if;

  for v_member in
    select m.user_id from public.geegle_conversation_members m
    where m.conversation_id = new.conversation_id
      and m.user_id <> new.author_id
      and not m.muted
  loop
    if public.geegle_is_blocked(new.author_id, v_member) then
      continue;
    end if;
    begin
      perform public.geegle_push_notification(
        v_member, 'message',
        v_author,
        case when new.kind = 'image'
          then coalesce(nullif(btrim(new.body), ''), 'Photo')
          else new.body
        end,
        new.conversation_id, new.id,
        jsonb_build_object('tab', 'chat', 'conversationId', new.conversation_id, 'messageId', new.id)
      );
    exception when others then
      -- An alert that cannot be written is a lost alert, not a lost message.
      raise warning 'geegle: notification for % failed: %', v_member, sqlerrm;
    end;
  end loop;

  -- No extra mention pass for private/group: each member without a blocked or
  -- muted relationship already received exactly one notification for this row.
  return new;
end;
$$;

commit;
