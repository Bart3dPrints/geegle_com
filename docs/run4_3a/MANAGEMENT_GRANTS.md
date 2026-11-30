# Management grants for Bart and Bart1 — owner procedure

Status: **PREPARED, NOT APPLIED.** No account has management authority in any
environment as a result of this branch. Only the account owner runs this, and
only after confirming the two account UUIDs.

## Why UUIDs and not names

`public.geegle_managers` is the only source of management authority. Every
manager RPC calls `geegle_is_moderator()`, which reads this table by
`user_id`. There is no name-based lookup anywhere in the server, so a grant is
safe only when the UUID is confirmed to be the intended person. Usernames can be
changed by their owner; UUIDs cannot.

Confirmation is two independent signals: the UUID read from the signed-in
account's own profile (`/rest/v1/rpc/geegle_my_profile` under that user's
session) and the owner recognising the account's email/alias. Do not infer a UUID
from a display name, a chat author name, or a previous export.

## Step 1 — collect the two UUIDs (owner, read-only)

Signed in as each account, in the browser console on the Geegle origin:

```js
const { data } = await window.__geegleSupabase.auth.getSession();
console.log(data.session.user.id);
```

If that helper is unavailable, read it from the API with that user's own token:

```bash
curl -s "$SUPABASE_URL/rest/v1/rpc/geegle_my_profile" \
  -H "apikey: $ANON_KEY" -H "Authorization: Bearer $USER_TOKEN" \
  -H 'content-type: application/json' -d '{}' | jq -r '.id'
```

Cross-check each value against the account's email before continuing.

## Step 2 — prepare (no writes)

```sql
-- Read-only preflight. Both rows must exist and neither may already be a manager.
select id, username, coalesce(alias, username) as display
  from public.geegle_profiles
 where id in ('<BART_UUID>', '<BART1_UUID>');

select user_id from public.geegle_managers order by granted_at;
```

If a UUID is missing from `geegle_profiles`, stop: the account does not exist in
this environment.

## Step 3 — apply (owner, with backup)

Take a verified backup first. Then, in one transaction:

```sql
begin;

insert into public.geegle_managers (user_id, granted_by, note)
values
  ('<BART_UUID>',  '<BART_UUID>', 'Owner grant: Bart'),
  ('<BART1_UUID>', '<BART_UUID>', 'Owner grant: Bart1')
on conflict (user_id) do nothing;

-- Every grant must be attributable.
insert into public.geegle_moderation_actions (actor_id, action, target_user, reason)
values
  ('<BART_UUID>', 'grant_manager', '<BART_UUID>',  'Owner grant'),
  ('<BART_UUID>', 'grant_manager', '<BART1_UUID>', 'Owner grant');

commit;
```

`grant_manager` is accepted by the audit table's action check in `0016`.

## Step 4 — verify

```sql
select m.user_id, p.username, m.granted_at
  from public.geegle_managers m
  join public.geegle_profiles p on p.id = m.user_id;

select actor_id, action, target_user, created_at
  from public.geegle_moderation_actions
 where action = 'grant_manager'
 order by created_at desc;
```

Then, signed in as each account, `geegle_my_capabilities()` must report manager
authority, and a normal account must still receive `not_moderator`. The manager
surface shows no "Admin"/"Moderator" word in ordinary UI.

## Revocation

```sql
delete from public.geegle_managers where user_id = '<UUID>';
insert into public.geegle_moderation_actions (actor_id, action, target_user, reason)
values ('<OWNER_UUID>', 'revoke_manager', '<UUID>', 'Owner decision');
```

## Never

- Grant by username, email pattern or a client-supplied id.
- Add a manager from a migration: a migration would grant authority in every
  environment that applies it.
- Store these UUIDs in client code or public assets.
