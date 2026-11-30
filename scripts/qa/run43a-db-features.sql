-- Run 4.3A database feature verification.
--
-- Run against the isolated recovery stack only:
--   docker exec -i supabase_db_geegle-recovery-dev psql -U postgres -d postgres \
--     -v ON_ERROR_STOP=1 -f - < scripts/qa/run43a-db-features.sql
--
-- Everything happens in one transaction that is rolled back, so the database is
-- unchanged afterwards. Assertions raise on failure; ON_ERROR_STOP then makes
-- psql exit non-zero.

\set QUIET on
\pset pager off
begin;

create function pg_temp.ok(cond boolean, msg text) returns void
language plpgsql as $f$
begin
  if not coalesce(cond, false) then
    raise exception 'assert failed: %', msg;
  end if;
end
$f$;

create function pg_temp.expect_error(stmt text, needle text) returns void
language plpgsql as $f$
begin
  begin
    execute stmt;
  exception when others then
    if sqlerrm not like '%' || needle || '%' then
      raise exception 'expected error containing % but got: %', needle, sqlerrm;
    end if;
    return;
  end;
  raise exception 'expected error containing % but the statement succeeded', needle;
end
$f$;

select id as a from public.geegle_profiles where username = 'chatpue1u5101' \gset
select id as b from public.geegle_profiles where username = 'chatpue1u5830' \gset
select json_build_object('sub', :'a', 'role', 'authenticated') as claims_a \gset
select json_build_object('sub', :'b', 'role', 'authenticated') as claims_b \gset

\echo '--- 1. direct message, reply, receipts, reactions, saved, pins, typing'

set local role authenticated;
set local request.jwt.claims to :'claims_a';

select (public.geegle_chat_open_dm(:'b'::uuid)->>'conversationId')::uuid as dm \gset
select (public.geegle_chat_send(:'dm'::uuid, 'receipt baseline')::jsonb->>'messageId')::uuid as first \gset
select (public.geegle_chat_send(:'dm'::uuid, 'reply body', :'first'::uuid)::jsonb->>'messageId')::uuid as reply \gset
select (public.geegle_chat_pin_message(:'reply'::uuid, true)->>'pinned')::boolean as pinned \gset

reset role;
select pg_temp.ok(:'pinned'::boolean, 'pin RPC did not report success');

set local role authenticated;
set local request.jwt.claims to :'claims_b';
select public.geegle_chat_acknowledge(:'dm'::uuid, true) as ack \gset
select public.geegle_chat_react(:'first'::uuid, '❤') as reacted \gset
select public.geegle_save_message(:'first'::uuid, true) as saved \gset
select public.geegle_chat_set_typing(:'dm'::uuid, true) as typing_set \gset
select public.geegle_saved_messages() as saved_list \gset

set local request.jwt.claims to :'claims_a';
select public.geegle_chat_typing(:'dm'::uuid) as typing_list \gset
select public.geegle_chat_messages(:'dm'::uuid) as thread_a \gset

select set_config('run43a.thread', :'thread_a', true) as ignored \gset
select set_config('run43a.first', :'first', true) as ignored \gset
select set_config('run43a.reply', :'reply', true) as ignored \gset
select set_config('run43a.saved', :'saved_list', true) as ignored \gset
select set_config('run43a.typing', :'typing_list', true) as ignored \gset
select set_config('run43a.ack', :'ack', true) as ignored \gset

reset role;
select pg_temp.ok(
  (current_setting('run43a.ack')::jsonb ->> 'acknowledged')::int >= 1,
  'acknowledge wrote no receipt'
);
select pg_temp.ok(jsonb_array_length(current_setting('run43a.saved')::jsonb) = 1, 'saved list wrong');
select pg_temp.ok(jsonb_array_length(current_setting('run43a.typing')::jsonb) = 1, 'typing list wrong');
select pg_temp.ok(
  (select value -> 'replyTo' ->> 'body'
   from jsonb_array_elements(current_setting('run43a.thread')::jsonb) value
   where value ->> 'id' = current_setting('run43a.reply')) = 'receipt baseline',
  'reply preview body wrong'
);
select pg_temp.ok(
  (select (value ->> 'pinned')::boolean
   from jsonb_array_elements(current_setting('run43a.thread')::jsonb) value
   where value ->> 'id' = current_setting('run43a.reply')),
  'pinned flag missing on message'
);
select pg_temp.ok(
  (select value -> 'receipts' ->> 'deliveredAt'
   from jsonb_array_elements(current_setting('run43a.thread')::jsonb) value
   where value ->> 'id' = current_setting('run43a.first')) is not null,
  'delivered timestamp missing'
);
select pg_temp.ok(
  (select value -> 'receipts' ->> 'seenAt'
   from jsonb_array_elements(current_setting('run43a.thread')::jsonb) value
   where value ->> 'id' = current_setting('run43a.first')) is not null,
  'seen timestamp missing'
);
select pg_temp.ok(
  (select (value -> 'reactions' -> 0 ->> 'count')::int = 1
          and not (value -> 'reactions' -> 0 ->> 'mine')::boolean
   from jsonb_array_elements(current_setting('run43a.thread')::jsonb) value
   where value ->> 'id' = current_setting('run43a.first')),
  'reaction aggregation wrong'
);
select pg_temp.ok(
  not (select (value ->> 'saved')::boolean
       from jsonb_array_elements(current_setting('run43a.thread')::jsonb) value
       where value ->> 'id' = current_setting('run43a.first')),
  'saved flag leaked to the other account'
);

\echo '--- 2. unsend removes the row and its dependent previews'

set local role authenticated;
set local request.jwt.claims to :'claims_a';
select public.geegle_chat_unsend(:'reply'::uuid) as unsent \gset
select public.geegle_chat_messages(:'dm'::uuid) as after_unsend \gset
reset role;

select pg_temp.ok(
  not exists (
    select 1 from jsonb_array_elements(:'after_unsend'::jsonb) e where e ->> 'id' = :'reply'
  ),
  'unsent message still returned by the thread RPC'
);
select pg_temp.ok(
  exists (
    select 1 from public.geegle_messages
    where id = :'reply' and unsent_at is not null and body = ''
  ),
  'unsend did not destroy the stored body'
);

\echo '--- 3. one-hour edit window is enforced server-side'

update public.geegle_messages set created_at = now() - interval '2 hours' where id = :'first';

set local role authenticated;
set local request.jwt.claims to :'claims_a';
select pg_temp.expect_error(
  format('select public.geegle_chat_edit(%L::uuid, %L)', :'first', 'too late'),
  'edit_window_expired'
);
reset role;

\echo '--- 4. notification centre and preferences'

set local role authenticated;
set local request.jwt.claims to :'claims_b';
select public.geegle_notifications(50) as a_notifications \gset
reset role;
select set_config('run43a.notifs', :'a_notifications', true) as ignored \gset
select pg_temp.ok(
  exists (
    select 1 from jsonb_array_elements(current_setting('run43a.notifs')::jsonb) n
    where n ->> 'category' in ('message', 'mention')
  ),
  'no message notification was recorded for the recipient'
);

set local role authenticated;
set local request.jwt.claims to :'claims_b';
select public.geegle_chat_set_prefs(null, null, true, null, null) as dnd_on \gset
set local request.jwt.claims to :'claims_a';
select (public.geegle_chat_send(:'dm'::uuid, 'message while recipient is quiet')->>'messageId')::uuid as quiet_id \gset
set local request.jwt.claims to :'claims_b';
select public.geegle_notifications(50) as dnd_notifications \gset
select public.geegle_chat_set_prefs(null, null, false, null, null) as dnd_off \gset
reset role;

select set_config('run43a.dnd', :'dnd_notifications', true) as ignored \gset
select pg_temp.ok((:'dnd_on'::jsonb ->> 'dnd')::boolean, 'DND preference did not persist');
select pg_temp.ok(
  not exists (
    select 1 from jsonb_array_elements(current_setting('run43a.dnd')::jsonb) n
    where n ->> 'messageId' = :'quiet_id'
  ),
  'DND did not suppress the notification'
);
select pg_temp.ok(
  exists (select 1 from public.geegle_messages where id = :'quiet_id'),
  'DND blocked the message itself'
);

\echo '--- 5. blocked-message display preferences'

set local role authenticated;
set local request.jwt.claims to :'claims_b';
select public.geegle_block_user(:'a'::uuid) as blocked \gset
reset role;

insert into public.geegle_messages (conversation_id, author_id, body)
select id, :'a'::uuid, 'blocked-author public message'
from public.geegle_conversations where kind = 'public'
returning id as public_msg \gset

set local role authenticated;
set local request.jwt.claims to :'claims_b';
select public.geegle_chat_messages((select id from public.geegle_conversations where kind = 'public')) as blocked_view \gset
select public.geegle_chat_set_prefs(true, null, null, null, null) as show_blocked \gset
select public.geegle_chat_messages((select id from public.geegle_conversations where kind = 'public')) as shown_view \gset
select public.geegle_unblock_user(:'a'::uuid) as unblocked \gset
reset role;

select pg_temp.ok(
  not exists (
    select 1 from jsonb_array_elements(:'blocked_view'::jsonb) m where m ->> 'id' = :'public_msg'
  ),
  'blocked author message was visible with the default preference'
);
select pg_temp.ok(
  exists (
    select 1 from jsonb_array_elements(:'shown_view'::jsonb) m where m ->> 'id' = :'public_msg'
  ),
  'show-blocked preference did not reveal the message'
);

\echo '--- 6. 72-hour public retention and cleanup'

insert into public.geegle_messages (conversation_id, author_id, body, created_at)
select id, :'a'::uuid, 'expired public message', now() - interval '73 hours'
from public.geegle_conversations where kind = 'public'
returning id as expired_msg \gset

set local role authenticated;
set local request.jwt.claims to :'claims_a';
select public.geegle_chat_messages((select id from public.geegle_conversations where kind = 'public')) as public_view \gset
select pg_temp.expect_error(
  format('select public.geegle_save_message(%L::uuid, true)', :'expired_msg'),
  'message_expired'
);
reset role;

select pg_temp.ok(
  not exists (
    select 1 from jsonb_array_elements(:'public_view'::jsonb) m where m ->> 'id' = :'expired_msg'
  ),
  'expired public message was returned'
);
select pg_temp.ok(
  exists (select 1 from public.geegle_messages where id = :'expired_msg'),
  'expired public message disappeared before cleanup ran'
);

select public.geegle_purge_expired_public() as purged \gset
select pg_temp.ok(
  not exists (select 1 from public.geegle_messages where id = :'expired_msg'),
  'cleanup did not delete the expired public message'
);

\echo '--- 7. group invitations are explicit and membership-gated'

-- Blocking removes the friendship, so re-establish it before inviting.
set local role authenticated;
set local request.jwt.claims to :'claims_a';
select public.geegle_send_friend_request(:'b'::uuid) as friend_req \gset
set local request.jwt.claims to :'claims_b';
select public.geegle_respond_friend_request((:'friend_req'::jsonb ->> 'requestId')::uuid, true) as friend_ok \gset
set local request.jwt.claims to :'claims_a';
select pg_temp.ok((:'friend_ok'::jsonb ->> 'status') = 'accepted', 'friendship was not restored');
select (public.geegle_chat_create_group('Run 4.3A invite group')->>'conversationId')::uuid as group_id \gset
select public.geegle_chat_invite(:'group_id'::uuid, :'b'::uuid) as invite_a \gset
select public.geegle_chat_invite(:'group_id'::uuid, :'b'::uuid) as invite_b \gset
reset role;

select pg_temp.ok((:'invite_a'::jsonb ->> 'status') = 'invited', 'invitation was not created');
select pg_temp.ok((:'invite_b'::jsonb ->> 'status') = 'duplicate', 'repeated invitation was not deduplicated');
select pg_temp.ok(
  not exists (
    select 1 from public.geegle_conversation_members
    where conversation_id = :'group_id' and user_id = :'b'
  ),
  'invitee was added to the group before accepting'
);

set local role authenticated;
set local request.jwt.claims to :'claims_b';
select pg_temp.expect_error(
  format('select public.geegle_chat_messages(%L::uuid)', :'group_id'),
  'conversation_not_found'
);
select public.geegle_group_invitations() as invitations \gset
select (:'invitations'::jsonb -> 0 ->> 'invitationId')::uuid as invitation_id \gset
select public.geegle_group_invitation_respond(:'invitation_id'::uuid, true) as accepted \gset
select public.geegle_chat_messages(:'group_id'::uuid) as group_thread \gset
reset role;

select pg_temp.ok(jsonb_array_length(:'invitations'::jsonb) = 1, 'pending invitation missing');
select pg_temp.ok((:'accepted'::jsonb ->> 'status') = 'accepted', 'acceptance failed');
select pg_temp.ok(
  exists (
    select 1 from public.geegle_conversation_members
    where conversation_id = :'group_id' and user_id = :'b'
  ),
  'acceptance did not create membership'
);

\echo '--- 8. server reports, recovery items, sessions'

set local role authenticated;
set local request.jwt.claims to :'claims_a';
select public.geegle_report_server('krillion', 1, 'Server does not load') as report \gset
select public.geegle_my_server_reports() as my_reports \gset
select public.geegle_record_deletion('appearance', 'Old theme', '{"preset":"mint"}'::jsonb) as deleted \gset
select public.geegle_deleted_items() as deleted_items \gset
select (:'deleted_items'::jsonb -> 0 ->> 'id')::uuid as deleted_id \gset
select public.geegle_restore_deleted(:'deleted_id'::uuid) as restored \gset
select public.geegle_active_sessions() as sessions \gset
reset role;

select pg_temp.ok((:'report'::jsonb ->> 'status') = 'reported', 'server report failed');
select pg_temp.ok(jsonb_array_length(:'my_reports'::jsonb) = 1, 'own server report missing');
select pg_temp.ok((:'restored'::jsonb ->> 'itemType') = 'appearance', 'recovery restore returned the wrong item');
select pg_temp.ok(jsonb_typeof(:'sessions'::jsonb) = 'array', 'sessions did not return an array');

\echo '--- 9. username change keeps the account UUID and is unique'

insert into auth.users (id, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values (
  '11111111-2222-4333-8444-555555555555',
  'run43a_temp@users.geegle.internal',
  crypt('Run43a-check-1', gen_salt('bf')),
  now(), now(), now()
);
select json_build_object('sub', '11111111-2222-4333-8444-555555555555', 'role', 'authenticated') as claims_temp \gset

set local role authenticated;
set local request.jwt.claims to :'claims_temp';
select public.geegle_change_username('run43a_temp_new') as renamed \gset
select pg_temp.expect_error(
  format('select public.geegle_change_username(%L)', 'chatpue1u5101'),
  'username_taken'
);
reset role;

select pg_temp.ok((:'renamed'::jsonb ->> 'username') = 'run43a_temp_new', 'rename response wrong');
select pg_temp.ok(
  exists (
    select 1 from public.geegle_profiles
    where id = '11111111-2222-4333-8444-555555555555' and username = 'run43a_temp_new'
  ),
  'profile handle did not change'
);
select pg_temp.ok(
  exists (
    select 1 from auth.users
    where id = '11111111-2222-4333-8444-555555555555'
      and email = 'run43a_temp_new@users.geegle.internal'
  ),
  'synthetic login address did not follow the new handle'
);

delete from auth.users where id = '11111111-2222-4333-8444-555555555555';

\echo '--- 10. management tools are gated and audited'

insert into auth.users (id, email, encrypted_password, email_confirmed_at, created_at, updated_at)
values (
  '22222222-3333-4444-8555-666666666666',
  'run43a_target@users.geegle.internal',
  crypt('Run43a-check-1', gen_salt('bf')),
  now(), now(), now()
);
insert into public.geegle_managers (user_id, granted_by) values (:'a', :'a') on conflict do nothing;

set local role authenticated;
set local request.jwt.claims to :'claims_a';
select public.geegle_manager_account_search('run43a_target') as managed \gset
select public.geegle_manager_restrict(
  '22222222-3333-4444-8555-666666666666', 'social', 60, 'Automated verification'
) as restricted \gset
select public.geegle_manager_reports() as manager_queue \gset
reset role;

select pg_temp.ok(jsonb_array_length(:'managed'::jsonb) = 1, 'manager search did not find the target');
select pg_temp.ok((:'restricted'::jsonb ->> 'status') = 'restricted', 'restriction failed');
select pg_temp.ok(
  exists (
    select 1 from public.geegle_account_restrictions
    where user_id = '22222222-3333-4444-8555-666666666666' and kind = 'social'
  ),
  'restriction was not stored'
);
select pg_temp.ok(
  exists (
    select 1 from public.geegle_moderation_actions
    where action = 'restrict_social'
      and target_user = '22222222-3333-4444-8555-666666666666'
  ),
  'restriction was not audited'
);
select pg_temp.ok(jsonb_typeof(:'manager_queue'::jsonb) = 'object', 'manager queue shape wrong');

-- The restricted account can still use its library and saves, but social writes
-- are refused server-side.
select json_build_object('sub', '22222222-3333-4444-8555-666666666666', 'role', 'authenticated') as claims_target \gset
set local role authenticated;
set local request.jwt.claims to :'claims_target';
select pg_temp.expect_error(
  format('select public.geegle_send_friend_request(%L::uuid)', :'a'),
  'social_restricted'
);
select public.geegle_social_allowed() as allowed_now \gset
reset role;
select pg_temp.ok(not :'allowed_now'::boolean, 'restriction was not enforced');

set local role authenticated;
set local request.jwt.claims to :'claims_a';
select public.geegle_manager_clear_restriction('22222222-3333-4444-8555-666666666666') as cleared \gset
reset role;
select pg_temp.ok((:'cleared'::jsonb ->> 'status') = 'cleared', 'restriction was not lifted');

delete from public.geegle_managers where user_id = :'a';

\echo '--- 11. management tools refuse ordinary accounts'

set local role authenticated;
set local request.jwt.claims to :'claims_a';
select pg_temp.expect_error('select public.geegle_manager_reports()', 'not_manager');
select pg_temp.expect_error(
  format('select public.geegle_manager_delete_account(%L::uuid, %L)', '22222222-3333-4444-8555-666666666666', 'run43a_target'),
  'not_manager'
);
select public.geegle_is_manager() as is_manager \gset
reset role;

select pg_temp.ok(not :'is_manager'::boolean, 'a non-manager was reported as a manager');

\echo '--- 12. group blocked display and personal public backgrounds'

set local role authenticated;
set local request.jwt.claims to :'claims_a';
select (public.geegle_chat_create_group('Run 4.3A blocked group')->>'conversationId')::uuid as blocked_group \gset
select public.geegle_chat_invite(:'blocked_group'::uuid, :'b'::uuid) as group_invite \gset

-- B accepts the group invitation, blocks A, then reads the group.
set local request.jwt.claims to :'claims_b';
select (entry ->> 'invitationId')::uuid as blocked_invite
from jsonb_array_elements(public.geegle_group_invitations()) entry
where entry ->> 'conversationId' = :'blocked_group'
limit 1 \gset
select public.geegle_group_invitation_respond(:'blocked_invite'::uuid, true) as group_joined \gset
select public.geegle_block_user(:'a'::uuid) as blocked_again \gset
reset role;

insert into public.geegle_messages (conversation_id, author_id, body)
values (:'blocked_group'::uuid, :'a'::uuid, 'blocked-author group message')
returning id as group_msg \gset

set local role authenticated;
set local request.jwt.claims to :'claims_b';
select public.geegle_chat_messages(:'blocked_group'::uuid) as group_hidden \gset
select public.geegle_chat_set_prefs(null, true, null, null, null) as group_pref \gset
select public.geegle_chat_messages(:'blocked_group'::uuid) as group_shown \gset
reset role;

select pg_temp.ok(
  not exists (
    select 1 from jsonb_array_elements(:'group_hidden'::jsonb) m where m ->> 'id' = :'group_msg'
  ),
  'blocked author group message was visible with the default preference'
);
select pg_temp.ok(
  exists (
    select 1 from jsonb_array_elements(:'group_shown'::jsonb) m where m ->> 'id' = :'group_msg'
  ),
  'show-blocked-group preference did not reveal the message'
);

set local role authenticated;
set local request.jwt.claims to :'claims_a';
select public.geegle_chat_set_background(
  (select id from public.geegle_conversations where kind = 'public'), 'solid', '#112233'
) as bg_a \gset
select public.geegle_chat_background((select id from public.geegle_conversations where kind = 'public')) as bg_a_read \gset
select pg_temp.expect_error(
  format('select public.geegle_chat_set_background(%L::uuid, %L, %L)', :'blocked_group', 'solid', '#112233'),
  'not_a_dm'
);
reset role;

set local role authenticated;
set local request.jwt.claims to :'claims_b';
select public.geegle_chat_set_background(
  (select id from public.geegle_conversations where kind = 'public'), 'solid', '#445566'
) as bg_b \gset
select public.geegle_chat_background((select id from public.geegle_conversations where kind = 'public')) as bg_b_read \gset
reset role;

select pg_temp.ok(
  (:'bg_a_read'::jsonb ->> 'color') = '#112233'
  and (:'bg_b_read'::jsonb ->> 'color') = '#445566',
  'public backgrounds are not isolated per account'
);
select pg_temp.ok(
  (:'group_pref'::jsonb ->> 'showBlockedGroup')::boolean,
  'group blocked preference did not persist'
);

rollback;
\echo 'ALL RUN 4.3A DATABASE CHECKS PASSED'
