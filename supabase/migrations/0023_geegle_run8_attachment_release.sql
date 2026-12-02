-- Run 8: honest attachment release.
--
-- Supabase installs `storage.protect_delete` on storage.objects, which refuses
-- every direct SQL delete ("Direct deletion from storage tables is not allowed.
-- Use the Storage API instead."). Migration 0021's release trigger therefore
-- always raised inside its own exception handler, so it cleared the message's
-- attachment columns while the object stayed live: a signed link handed out
-- before the unsend kept resolving. That is exactly the metadata-only false
-- proof Run 8 must not repeat.
--
-- The object can only be deleted through the Storage API. The uploader's client
-- now does that (`discardAttachment`) right after a successful unsend, which the
-- storage delete policy already restricts to the uploader. This migration makes
-- the server side honest: the trigger records the release that is still owed
-- instead of pretending it happened.

create table if not exists public.geegle_attachment_releases (
  path text primary key,
  conversation_id uuid,
  message_id uuid,
  requested_at timestamptz not null default now()
);

comment on table public.geegle_attachment_releases is
  'Attachment objects whose message stopped being visible. The row is a pending release: the object must be deleted through the Storage API, and this table is the operator''s list of what still needs it.';

alter table public.geegle_attachment_releases enable row level security;
revoke all on public.geegle_attachment_releases from public, anon, authenticated;

create index if not exists geegle_attachment_releases_requested_at_idx
  on public.geegle_attachment_releases (requested_at);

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

  -- Record the object that still has to be deleted. No direct SQL delete: the
  -- storage guard refuses it and swallowing that refusal is what hid the orphan.
  insert into public.geegle_attachment_releases (path, conversation_id, message_id)
  values (old.attachment_path, old.conversation_id, old.id)
  on conflict (path) do nothing;

  return null;
end;
$$;

revoke all on function public.geegle_release_attachment() from public, anon, authenticated;
