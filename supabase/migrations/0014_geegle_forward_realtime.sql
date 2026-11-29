-- 0014: forwarded previews must stay private in Realtime too.
--
-- 0011 fixed the read RPC, but `geegle_messages` was published to Realtime as a
-- whole row. A forwarded message stores only `forwarded_from`, and that column
-- is the source message id the destination reader may no longer be entitled to.
-- Every INSERT was therefore delivered with that pointer even though the read
-- RPC withheld it. The publication now lists the columns explicitly and omits
-- `forwarded_from`; Realtime delivers only those columns, verified against the
-- local stack with a real forward. The column-level SELECT grant from 0011 is
-- unchanged, so a direct table read still cannot obtain the pointer.
--
-- The other half of the problem is freshness: a root message belongs to a
-- conversation the destination reader cannot subscribe to, so an edit, unsend,
-- moderation or "delete for me" never reached an already-open destination
-- conversation. A small trigger touches the destination conversations that
-- contain a forward of the changed row. `geegle_conversations` is already
-- published and readable by its members, so their chat reloads and resolves the
-- preview again; no source identity is placed in that update.

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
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
  end if;
end;
$$;

-- A changed source message refreshes the conversations that forward it. The
-- update carries only the destination conversation's own id and timestamp.
create or replace function public.geegle_tg_refresh_forwarded_from_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.geegle_conversations c
  set updated_at = now()
  where c.id in (
    select m.conversation_id
    from public.geegle_messages m
    where m.forwarded_from = new.id
      and m.id <> new.id
  );
  return null;
end;
$$;

drop trigger if exists geegle_refresh_forwarded_message on public.geegle_messages;
create trigger geegle_refresh_forwarded_message
  after update of body, unsent_at, edited_at, moderated_at on public.geegle_messages
  for each row execute function public.geegle_tg_refresh_forwarded_from_message();

-- "Delete for me" is personal: only this reader's preview becomes unavailable,
-- but their open destination conversation still needs to re-resolve it.
create or replace function public.geegle_tg_refresh_forwarded_from_hide()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.geegle_conversations c
  set updated_at = now()
  where c.id in (
    select m.conversation_id
    from public.geegle_messages m
    where m.forwarded_from = new.message_id
      and m.id <> new.message_id
  );
  return null;
end;
$$;

drop trigger if exists geegle_refresh_forwarded_hide on public.geegle_message_hidden;
create trigger geegle_refresh_forwarded_hide
  after insert on public.geegle_message_hidden
  for each row execute function public.geegle_tg_refresh_forwarded_from_hide();

revoke execute on function public.geegle_tg_refresh_forwarded_from_message() from public, anon, authenticated;
revoke execute on function public.geegle_tg_refresh_forwarded_from_hide() from public, anon, authenticated;

-- Validation: the publication must not carry the pointer any more.
do $$
declare
  v_count int;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    return;
  end if;

  select count(*) into v_count
  from pg_publication_rel pr
  join pg_class c on c.oid = pr.prrelid
  join pg_namespace n on n.oid = c.relnamespace
  join unnest(pr.prattrs) as u(attnum) on true
  join pg_attribute a on a.attrelid = c.oid and a.attnum = u.attnum
  where pr.prpubid = (select oid from pg_publication where pubname = 'supabase_realtime')
    and n.nspname = 'public'
    and c.relname = 'geegle_messages'
    and a.attname = 'forwarded_from';

  if v_count > 0 then
    raise exception 'post-check failed: forwarded_from is still published';
  end if;

  raise notice 'post-check ok: forwarded pointer is not published';
end;
$$;
