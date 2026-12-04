# Run 9 — production rollout, backup and rollback

> **3 December 2026:** re-read production read-only. The Geegle-scoped counts are
> unchanged: 18 Geegle tables / 22 unrelated, 37 Geegle functions / 8 unrelated,
> 40 public tables, 45 public functions, six legacy migration rows, both buckets
> (`geegle-chat-backgrounds`, `site-assets`), 30 profiles, 30 saves, 33 messages.
> No migration, function deployment or site deployment was performed.

Project: `oizdbkxnzwatytxcrvoo` (shared with an unrelated client-site app).
Status: **prepared and rehearsed; not executed**. No production write was made.

## 1. Read-only state (2 December 2026)

| Object | Production | Repository after 0026 |
|---|---|---|
| Public tables | 40 (18 Geegle + 22 unrelated) | Geegle schema adds collections, notifications, snapshots, attachments, etc. |
| Public functions | 45 (37 Geegle + 8 unrelated) | 134+ after the full chain |
| Public policies | 68 (26 Geegle + 42 unrelated) | Modern Geegle policies added by 0009–0026 |
| Buckets | `geegle-chat-backgrounds`, `site-assets` | Attachments bucket is not provisioned |
| Migration ledger | 6 legacy rows (`20261125…`, `20261126…`) | No matching `0001`–`0026` rows |
| Geegle accounts / other accounts | 30 / 5 | 35 total, shared project |
| Messages / saves / profiles / conversations | 33 / 30 / 30 / 5 | preserved except 0009's documented forward purge |
| Favourites / friendships | 6 / 3 | preserved |
| Forwarded copied bodies | 1 row | 0009 sets forwarded bodies empty |

Geegle is pre-0009: no message `kind`, `moderated_at`, `reply_to` or attachment
columns; no managers, moderation or attachment-release tables.

### Function bodies

- 37 Geegle signatures: 7 identical to 0001–0008, 30 differ.
- 17 bodies differ from the chain outcome: 15 are replaced by 0009–0025, one differs only by comments, and one is the documented entry-gate hotfix (see `docs/run10/database-reconciliation.md`).
- 20 bodies are last defined in 0001–0008. All 20 were read against the
  repository definitions:
  - 19 are semantically identical (differences are whitespace, comments,
    explicit `public`/`extensions` qualification, or the harmless
    `search_path=public` on `geegle_touch_updated_at`);
  - `geegle_verify_entry_password` is production's equivalent hotfix:
    production qualifies `extensions.digest`/`extensions.crypt`, while the
    repository's `0003_entry_gate_pgcrypto.sql` instead pins the function's
    search path to `pg_catalog` plus the actual pgcrypto schema. The repository
    definition also adds the 24-hour attempt cleanup. There is no unpublished
    Geegle behavior to port.
- 8 production-only functions belong to the unrelated app and are out of scope:
  `disable_ineligible_custom_domains`, `is_admin`, `is_owner_admin_email`,
  `owns_site`, `redeem_launch_code`, `set_updated_at`, `site_is_public`,
  `sync_owner_admin_user`.

The previous Run 8.2 gate said "30 differing bodies, review required". That
review is now complete; replay is semantically safe for the Geegle surface.
Do not infer authorization from this review: the owner must still approve the
rollout and the unrelated app must remain untouched.

## 2. Rehearsal evidence

`bash scripts/qa/run82-rehearsal.sh` was rerun on 2 December 2026 against the
isolated Docker stack (`supabase_db_geegle-run8-qa`):

```
production-shaped chain: RESULT applied=26 failed_at=none
fresh chain:             RESULT applied=26 failed_at=none
unrelated objects unchanged
```

The production-shaped fixture reproduces the 18 pre-0009 tables, 45 function
signatures/owners/ACLs, policies, buckets, realtime membership and the six
legacy ledger rows. Its synthetic row counts were captured before the latest
production reads (saves 28 vs 30, favourites 5 vs 6); use the live counts in
§1 for acceptance, not the fixture comments.

## 3. Preconditions (blocking)

1. **Explicit owner authorization** for production schema changes and the
   `release-attachment` function deployment.
2. **Geegle-scoped backup** (§4) verified by restore into an isolated database.
3. **Maintenance window** and a rollback owner. The unrelated client-site app
   must not be modified.
4. **No blind `supabase db push`.** Production has a foreign six-row ledger;
   apply repository files explicitly so their history rows are controlled.
5. Confirm the production project is `oizdbkxnzwatytxcrvoo`; do not use the
   isolated project `wkdlsaydqyymynoipmhl` for acceptance.

## 4. Backup

Use a direct/session database URL with `pg_dump`; never a full-project restore.

```bash
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
pg_dump "$PROD_DB_URL" --schema=public --no-owner --no-privileges \
  -t 'public.geegle_*' -f "geegle-prod-$STAMP.sql"
pg_dump "$PROD_DB_URL" --schema=public --no-owner --no-privileges --schema-only \
  -t 'public.geegle_*' -f "geegle-prod-$STAMP-schema.sql"

psql "$PROD_DB_URL" -At -c "
  select pg_get_functiondef(p.oid) || ';'
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'geegle%'
  order by p.proname;" > "geegle-prod-$STAMP-functions.sql"

psql "$PROD_DB_URL" -At -c "
  select schemaname, tablename, policyname, cmd, qual, with_check
  from pg_policies where schemaname in ('public','storage')
    and (tablename like 'geegle%' or tablename = 'objects')
  order by 1,2,3;" > "geegle-prod-$STAMP-policies.tsv"
```

Record storage object paths for `geegle-chat-backgrounds`. Attachment objects
are not present yet. A backup is not accepted until it restores into an isolated
database and the row counts match §1.

## 5. Apply

Apply one file at a time; insert the ledger row in the same transaction only
after the migration succeeds. Stop on the first failure and keep the applied
prefix.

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

The six legacy rows are left in place; deleting them is a destructive history
edit and is out of scope.

## 6. Validate

```sql
select count(*) from public.geegle_messages;                 -- 33
select count(*) from public.geegle_messages
 where forwarded_from is not null and body <> '';             -- expect 0
select count(*) from public.geegle_game_saves;               -- 30
select count(*) from public.geegle_profiles;                 -- 30
select count(*) from public.geegle_conversations;            -- 5
select count(*) from public.geegle_favorites;                -- 6
select count(*) from public.geegle_friendships;              -- 3
select count(*) from auth.users
 where email not like '%@users.geegle.internal';             -- 5
select count(*) from public.client_sites;                    -- unchanged
select count(*) from supabase_migrations.schema_migrations
 where version in ('0001','0002','0003','0004','0005','0006','0007','0008',
                   '0009','0010','0011','0012','0013','0014','0015','0016',
                   '0017','0018','0019','0020','0021','0022','0023','0024','0025','0026',
                   '0027','0028'); -- 28
select to_regclass('public.geegle_managers'),
       to_regclass('public.geegle_attachment_releases'),
       to_regclass('public.geegle_moderation_actions');       -- all non-null
```

Then deploy the edge function:

```bash
supabase functions deploy release-attachment --project-ref oizdbkxnzwatytxcrvoo
```

Acceptance on the deployed origin:

- signed-out release call returns 401;
- a non-party call returns 403;
- a manager release of an unsent picture removes the object (Storage HEAD 404);
- a live picture returns 409 and remains present;
- public chat image upload is still rejected;
- representative guest launch, startup off/on, and a native game save/restore;
- two authenticated accounts: signup/login, friend request, DM, notification,
  unread count, mark-read, Realtime reconnect, and account isolation.

Do not mark the release complete based on HTTP 200 or an iframe appearing.

## 7. Rollback

1. **Forward fix** for a Geegle function/policy defect; re-apply only the
   corrected migration.
2. **Geegle-scoped data restore**: inside one transaction, restore only
   `public.geegle_*` tables from the backup, then re-apply the chain. Never drop
   unrelated tables.
3. **Function-only restore** from the saved `pg_get_functiondef` dump when only a
   body regressed.

Never run `supabase db reset`, a full-project `pg_restore`, or a role/database
drop: they would destroy the unrelated app and its accounts.

## 8. Known effects / risks

- 0009 deliberately purges copied forward text; production currently has one
  such row.
- 0009–0028 add columns, RPC signatures and the function privilege model; old clients should use the legacy
  send fallback.
- 0025 needs `storage.objects`; the attachments bucket can remain unprovisioned,
  but attachment features then stay unavailable while migrations still apply.
- The production site is currently V1.5.0; do not deploy the Run 9 frontend
  before the schema gate if the new UI depends on post-0009 RPCs.
- No production writes were made in Run 9; this document is a plan, not an
  execution record.


## 9. Production website and candidate deployment (3 December 2026)

The primary production website is now `https://bartisawesome.livops.app`. It
answers HTTP 200 and serves `assets/index-D-neWgvk.js` (1,097,347 bytes). That
bundle is **older than this branch**: it contains Xylora and none of the Run 9
player/background markers. The old Render URL is history, not production.

Deploying this branch is a separate owner action after the database gate:

1. Authorize and take the Geegle-scoped backup in section 4.
2. Apply migrations 0001–0028 in order and validate section 6. **0026 is the privilege migration; skipping it ships the anon/PUBLIC exposure. 0027 adds the service-only unattended attachment claim and closes stale service-only grants. 0028 closes the four remaining trigger grants and requires a moderation reason.**
3. Deploy the frontend build to the livops origin.
4. Re-run guest and two-account acceptance on the deployed origin, including the
   cloud-save journeys and the Xylora-absence check.
5. Confirm the new bundle hash differs from `index-D-neWgvk.js` and that the
   production Supabase project is `oizdbkxnzwatytxcrvoo`.

Until then, localhost evidence must not be described as production verification.

## 8. Continuation status (3 December 2026)

PR #43 is now **MERGEABLE**. It was CONFLICTING because a parallel PR #44 merged
into `main`; `4777493` merges `main` (`6e175ef`) into this branch. `origin/main`
is an ancestor of the candidate, so no conflict resolution remains outstanding.

Deployment checks at `acf7b9f` and the final head `d5ceed4` (3 December 2026):

| Check | Result | Reading |
|---|---|---|
| Vercel preview | **pass** | the application builds and deploys from this branch |
| Cloudflare Pages | **fail** at `acf7b9f` and on `main` `b136537`; **in progress** at `d5ceed4` | the repository build is green without secrets and `wrangler deploy --dry-run` passes with the new `wrangler.jsonc`. The failure is only diagnosable in the Cloudflare dashboard |
| Workers Builds: geeglecom | **fail** at `acf7b9f`, **success** on `main` `b136537`, **no run yet** at `d5ceed4` | a PR-branch build exists and fails while the production branch succeeds; read its log in the dashboard |
| Workers Builds: manhasset-instructure | **fail** at `acf7b9f`, absent from the final head rollup | a different application in the same Cloudflare account; unrelated to this branch |

`wrangler.jsonc` now exists (assets-only, `dist`, SPA fallback) and its dry-run
passes, so the earlier statement that the repository had no Worker config is
historical. That does **not** explain the Pages failure: `scripts/generate-changelog.mjs`
cannot fail a build, and the same build command succeeds locally.

Cloudflare Pages must be reported by its actual state, not "unverified": FAILED
where it completed, IN_PROGRESS while the final head runs. It is pre-existing on
`main`, so it does not block a database review, but it makes PR #43's merge
state `UNSTABLE` and it is an owner action: open
`Workers & Pages → geeglecom → builds` for the failing SHA and read the build log,
or retire the stale Pages project. Do not delete or disable the check.

Unchanged and still gated on explicit owner authorization:

- migrations `0001`–`0028` against production `oizdbkxnzwatytxcrvoo` (shared with
  an unrelated app; Geegle-scoped objects only);
- the Geegle-scoped backup with owners, ACLs, policies, triggers, sequences,
  constraints, realtime membership and storage objects;
- deployment of this frontend to `https://bartisawesome.livops.app`;
- origin isolation for bundled games, which needs a second origin.

No production write, migration, function deployment or site deployment was
performed in this continuation.
