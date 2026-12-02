# Run 8.2 — Geegle-scoped production rollout, backup and rollback

Project `oizdbkxnzwatytxcrvoo` is **shared** with an unrelated client-site
application (`client_sites`, `leads`, `billing_accounts`, `admin_users`, their
policies and 5 of its 35 auth accounts). A full-project restore is therefore not
an acceptable rollback. This plan touches Geegle objects only.

**Nothing in this document has been executed against production.** Production
migration and function deployment require explicit owner authorization.

## 0. Gate that must be cleared first (blocking)

The chain is replay-safe on the corrected production-shaped fixture (25/25), but
replaying `0001`–`0008` would replace **30 live function bodies** whose
production versions differ from the repository's. Twenty are superseded again by
`0009`–`0025`; ten are last defined in `0001`–`0008`:

```
geegle_verify_entry_password, geegle_search_users, geegle_send_friend_request,
geegle_respond_friend_request, geegle_remove_friend, geegle_block_user,
geegle_unblock_user, geegle_report_user, geegle_cancel_friend_request,
geegle_handle_new_user, geegle_touch_updated_at
```

For each, diff the production body against the repository definition:

```sql
-- read-only, one function at a time
select pg_get_functiondef(p.oid)
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname = '<name>';
```

Owner decision, one of:

- **(A) Replay 0001–0025** once every differing body is reviewed and confirmed
  equal-or-superseded. The rehearsal already proves this path applies cleanly.
- **(B) Baseline then upgrade:** after the same review, record `0001`–`0008` as
  applied in `supabase_migrations.schema_migrations` **with the review evidence
  attached**, then apply `0009`–`0025`. Do not record a version that was not
  reviewed; that is the "blind history insert" this run forbids.
- **(C) Stop** if any production body contains a hotfix absent from the
  repository; port it into the chain first.

## 1. Preflight (read-only)

```sql
select count(*) from public.geegle_messages;               -- expect 33
select count(*) from public.geegle_game_saves;             -- expect 28
select count(*) from public.geegle_profiles;               -- expect 30
select count(*) from public.geegle_conversations;          -- expect 5
select count(*) from auth.users
 where email like '%@users.geegle.internal';               -- expect 30
select version, name from supabase_migrations.schema_migrations order by version;
-- expect the 6 legacy rows, none matching 0001..0025
```

Also confirm: `geegle_messages.attachment_path` absent (no attachment cleanup
risk), no `geegle_attachment_releases` table, and no manager SELECT policy on
`storage.objects` (see `0025`'s assertion).

## 2. Backup (Geegle-scoped)

Run from a machine with `pg_dump` against a **direct/session** connection:

```bash
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
pg_dump "$PROD_DB_URL" --schema=public --no-owner --no-privileges \
  -t 'public.geegle_*' -f "geegle-prod-$STAMP.sql"
pg_dump "$PROD_DB_URL" --schema=public --no-owner --no-privileges --schema-only \
  -t 'public.geegle_*' -f "geegle-prod-$STAMP-schema.sql"

# Function bodies, policies and grants for the whole Geegle surface
psql "$PROD_DB_URL" -At -c "
  select pg_get_functiondef(p.oid) || ';'
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and (p.proname like 'geegle%' or p.proname in
    ('is_admin','owns_site','site_is_public','is_owner_admin_email','redeem_launch_code','set_updated_at','sync_owner_admin_user'))
  order by p.proname;" > "geegle-prod-$STAMP-functions.sql"
```

Storage: record the object list for `geegle-chat-backgrounds` and the (currently
absent) attachments bucket. Attachment objects are content-addressed by path and
are not part of a database dump; a restore must recreate bucket metadata and
re-upload only if objects are lost, which is a content-loss decision for the
owner. Authorization state that matters for rollback: role grants on Geegle
tables/functions and the storage policies (`pg_policies` for `storage.objects`).

Verify the backup by restoring it into an isolated database and comparing the
`run82-rehearsal.sh` snapshot rows for the Geegle tables.

## 3. Apply (per file, transactional, ledger in the same transaction)

`supabase db push` is not used: the remote ledger holds six versions with a
different numbering scheme, so the CLI's ordering rules need `--include-all` and
obscure the real steps. Apply each file explicitly instead, inserting its ledger
row **only after its statements succeeded in the same transaction**:

```bash
for f in supabase/migrations/00*.sql; do
  v=$(basename "$f" | cut -d_ -f1)
  n=$(basename "$f" .sql)
  { echo 'begin;'
    cat "$f"
    printf "insert into supabase_migrations.schema_migrations(version,name) values ('%s','%s') on conflict (version) do nothing;\n" "$v" "$n"
    echo 'commit;'
  } | psql "$PROD_DB_URL" -v ON_ERROR_STOP=1 -f - || { echo "STOP at $f"; break; }
done
```

Stop on the first failure; the failing file's transaction rolls back. Record the
applied prefix. Do not "fix forward" by editing a file mid-run.

## 4. Validate

```sql
select count(*) from public.geegle_messages;                 -- 33 (bodies per 0009 purge)
select count(*) from public.geegle_messages where forwarded_from is not null and body <> ''; -- 0
select count(*) from public.geegle_game_saves;               -- 28
select count(*) from public.geegle_profiles;                 -- 30
select count(*) from auth.users where email not like '%@users.geegle.internal'; -- 5
select count(*) from public.client_sites;                    -- unchanged
select count(*) from supabase_migrations.schema_migrations where version in
  ('0001','0002','0003','0004','0005','0006','0007','0008','0009','0010','0011',
   '0012','0013','0014','0015','0016','0017','0018','0019','0020','0021','0022',
   '0023','0024','0025');                                    -- 25
select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and proname in ('geegle_managers','geegle_attachment_releases');
```

Then deploy the function (`supabase functions deploy release-attachment`) and
verify: signed-out call 401, non-party call 403, and a moderator release of an
unsent picture removes the object (HEAD 404/400) while a *live* picture returns
409. Run `bun scripts/qa/run7c-attachments-db.mjs` against the production URL
only with disposable accounts and after explicit authorization.

## 5. Rollback

Order of preference:

1. **Forward fix** for a defect in Geegle functions or policies — re-apply a
   corrected migration; no data is moved.
2. **Geegle-scoped restore** if data was damaged: drop/recreate only
   `public.geegle_*` tables from the backup in §2 inside one transaction, then
   re-apply the chain. Unrelated tables are never dropped.
3. **Function-only restore** from `geegle-prod-$STAMP-functions.sql` to undo a
   body change without touching data.

Never run `supabase db reset`, a full-project `pg_restore`, or a role/database
drop: they would destroy the unrelated application and its accounts.

## 6. Known risks to state in the change record

- 0009 purges copied forwarded text by design (3 rows expected in production).
- 0009–0025 change the chat RPC signatures and add columns; old clients keep
  working through the legacy send fallback.
- 0025 requires `storage.objects`; if the attachments bucket is never created,
  attachment features stay unavailable but the migration still applies.
- The six legacy ledger rows are left untouched; they are not repository
  migrations and deleting them would be a destructive history edit.
