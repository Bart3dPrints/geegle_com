-- Rollback for 0009_geegle_chat_corrections.sql.
--
-- This removes what 0009 added and is safe to run on a database where 0010 has
-- not been applied. Run 0010's rollback first if it is present.
--
-- It intentionally does NOT restore the pre-0009 friendship guard. That guard
-- fired while a friendship was being removed, so blocking an account rolled
-- back its own block; restoring it would reintroduce the defect. It also keeps
-- the relaxed message-body constraint, because forwarded rows legitimately hold
-- no text after 0009 and the original constraint would reject them.
--
-- Replaced function bodies (rate limit, chat overview/messages/send/edit/
-- unsend/mark-read/forward) belong to 0008. Dropping them here would break the
-- chat tab, so they are left in place; re-apply 0008 if the older bodies are
-- required.

begin;

-- Moderation surfaces.
drop function if exists public.geegle_mod_history();
drop function if exists public.geegle_mod_resolve_report(uuid, text);
drop function if exists public.geegle_mod_mute(uuid, integer, text);
drop function if exists public.geegle_mod_remove_message(uuid, text, uuid);
drop function if exists public.geegle_mod_queue();
drop function if exists public.geegle_require_moderator();
drop function if exists public.geegle_is_moderator();

drop table if exists public.geegle_moderation_actions;
drop table if exists public.geegle_chat_mutes;
drop table if exists public.geegle_moderators;

alter table public.geegle_message_reports
  drop column if exists resolution,
  drop column if exists resolved_by,
  drop column if exists resolved_at;

drop index if exists public.geegle_message_reports_open_idx;

-- Pins.
drop function if exists public.geegle_chat_set_pinned(uuid, boolean);
drop table if exists public.geegle_conversation_pins;

-- Message moderation columns. Removing them discards any recorded removals.
alter table public.geegle_messages
  drop column if exists moderation_reason,
  drop column if exists moderated_by,
  drop column if exists moderated_at;

-- Block guards added by 0009. The pair operations in 0010 keep their own
-- checks, so they remain safe without these triggers.
drop trigger if exists geegle_friendship_no_block on public.geegle_friendships;
drop function if exists public.geegle_tg_friendship_requires_no_block();
drop trigger if exists geegle_request_no_block on public.geegle_friend_requests;
drop function if exists public.geegle_tg_request_requires_no_block();

commit;
