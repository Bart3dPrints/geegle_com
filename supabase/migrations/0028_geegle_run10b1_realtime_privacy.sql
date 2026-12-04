-- 0028: private Geegle rows never travel through Realtime `postgres_changes`.
--
-- Measured on the isolated stack with Realtime 2.177.1 and three disposable
-- accounts: RLS is enforced per row. An uninvolved account subscribing to
-- `geegle_messages`, `geegle_conversations`, `geegle_conversation_members`,
-- `geegle_friend_requests`, `geegle_friendships`, `geegle_notifications`,
-- `geegle_message_receipts` or `geegle_typing` receives no record; the tables
-- without an authenticated SELECT grant return `record: {}` with
-- `errors: ["Error 401: Unauthorized"]`. Private broadcast channels refuse an
-- unauthorized join. So the server does not currently leak foreign rows.
--
-- The transport is still not an authorization boundary this project controls.
-- Every signed-in browser holds a permanent unfiltered subscription to every
-- chat and social table, so one future policy or grant regression on any of
-- them becomes a cross-account payload rather than a failed query. The
-- published column list for `geegle_messages` also sends every readable
-- message body (all conversations, not just the open one) to the browser.
-- Realtime returns `record: {}` for the redacted tables but still sends an
-- error frame, which is a refresh hint the client cannot use.
--
-- The interface now reconciles through the RLS-scoped RPCs it already reads:
-- `geegle_chat_overview`, `geegle_chat_messages`, `geegle_list_social`,
-- `geegle_notifications_list` and `geegle_notifications_unread`. Removing the
-- Geegle tables from the publication makes a transport payload impossible
-- regardless of the frontend, including for a malicious direct subscription.
--
-- Presence is unaffected: it uses a `realtime` channel, not table replication,
-- and publishes only a salted hash of the account id.
--
-- Notifications get one authenticated private broadcast instead of a row
-- stream. The topic is `geegle:notifications:<account id>`, and the SELECT
-- policy on `realtime.messages` lets an account read only the topic that names
-- its own `auth.uid()`. The trigger sends `{at}` (plus the message id Realtime
-- adds), so a browser learns that its own counter changed and nothing about
-- who caused it, which conversation, or what was said. The same probe shows an
-- uninvolved account and even the same account on another user's topic are
-- refused at join time. Polling remains the fallback when the function or the
-- `realtime.messages` relation is not available on a deployment.
--
-- The forward-refresh triggers from 0014 keep updating the destination
-- conversation's `updated_at`, so a forwarded origin that is edited, unsent or
-- moderated is observed by the ordinary reconciliation after 0014 as well.

do $$
declare
  v_table text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    return;
  end if;
  foreach v_table in array array[
    'geegle_messages',
    'geegle_conversations',
    'geegle_conversation_members',
    'geegle_conversation_pins',
    'geegle_message_reactions',
    'geegle_message_receipts',
    'geegle_typing',
    'geegle_notifications',
    'geegle_group_invitations',
    'geegle_friend_requests',
    'geegle_friendships'
  ]
  loop
    begin
      execute format('alter publication supabase_realtime drop table public.%I', v_table);
    exception
      when undefined_object then null;
    end;
  end loop;
end
$$;

-- Validation: no Geegle table may remain in the publication.
do $$
declare
  v_count int;
  v_names text;
begin
  select count(*), coalesce(string_agg(tablename, ', ' order by tablename), '')
    into v_count, v_names
  from pg_publication_tables
  where pubname = 'supabase_realtime'
    and schemaname = 'public'
    and tablename like 'geegle\_%';

  if v_count > 0 then
    raise exception 'post-check failed: still published: %', v_names;
  end if;

  raise notice 'post-check ok: no Geegle table is published to Realtime';
end
$$;

-- Private notification hints: an account may read only its own topic.
do $$
begin
  if to_regclass('realtime.messages') is null then
    raise notice 'realtime.messages is absent; notification hints stay on polling';
    return;
  end if;
  execute 'drop policy if exists geegle_realtime_notifications_read on realtime.messages';
  execute $policy$
    create policy geegle_realtime_notifications_read on realtime.messages
      for select to authenticated
      using (realtime.topic() = 'geegle:notifications:' || (select auth.uid())::text)
  $policy$;
end
$$;

-- The trigger body is created unconditionally: PL/pgSQL resolves
-- realtime.send at execution time, so a deployment without it simply never
-- gets the trigger below.
create or replace function public.geegle_tg_notification_hint()
returns trigger
language plpgsql
security definer
set search_path = public, realtime
as $$
begin
  perform realtime.send(
    jsonb_build_object('at', new.created_at),
    'geegle_notification',
    'geegle:notifications:' || new.user_id::text,
    true
  );
  return null;
end;
$$;

revoke all on function public.geegle_tg_notification_hint() from public, anon, authenticated;

do $$
begin
  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is null then
    raise notice 'realtime.send is absent; notification hints stay on polling';
    return;
  end if;
  drop trigger if exists geegle_notification_hint on public.geegle_notifications;
  create trigger geegle_notification_hint
    after insert on public.geegle_notifications
    for each row execute function public.geegle_tg_notification_hint();
  raise notice 'post-check ok: private notification hint trigger installed';
end
$$;

-- Private social hints: a friendship or request change pings both accounts'
-- own topics with `{at}` only. The Friends surface re-reads the RLS snapshot.
do $$
begin
  if to_regclass('realtime.messages') is null then
    return;
  end if;
  execute 'drop policy if exists geegle_realtime_social_read on realtime.messages';
  execute $policy$
    create policy geegle_realtime_social_read on realtime.messages
      for select to authenticated
      using (realtime.topic() = 'geegle:social:' || (select auth.uid())::text)
  $policy$;
end
$$;

create or replace function public.geegle_tg_social_hint()
returns trigger
language plpgsql
security definer
set search_path = public, realtime
as $$
declare
  v_a uuid;
  v_b uuid;
begin
  if tg_table_name = 'geegle_friend_requests' then
    v_a := coalesce(new.sender_id, old.sender_id);
    v_b := coalesce(new.recipient_id, old.recipient_id);
  else
    v_a := coalesce(new.user_low, old.user_low);
    v_b := coalesce(new.user_high, old.user_high);
  end if;

  if v_a is not null then
    perform realtime.send(
      jsonb_build_object('at', now()),
      'geegle_social',
      'geegle:social:' || v_a::text,
      true
    );
  end if;
  if v_b is not null and v_b <> v_a then
    perform realtime.send(
      jsonb_build_object('at', now()),
      'geegle_social',
      'geegle:social:' || v_b::text,
      true
    );
  end if;
  return null;
end;
$$;

revoke all on function public.geegle_tg_social_hint() from public, anon, authenticated;

do $$
begin
  if to_regprocedure('realtime.send(jsonb,text,text,boolean)') is null then
    raise notice 'realtime.send is absent; social updates stay on polling';
    return;
  end if;

  drop trigger if exists geegle_social_hint_request on public.geegle_friend_requests;
  create trigger geegle_social_hint_request
    after insert or update or delete on public.geegle_friend_requests
    for each row execute function public.geegle_tg_social_hint();

  drop trigger if exists geegle_social_hint_friendship on public.geegle_friendships;
  create trigger geegle_social_hint_friendship
    after insert or update or delete on public.geegle_friendships
    for each row execute function public.geegle_tg_social_hint();

  raise notice 'post-check ok: private social hint triggers installed';
end
$$;
