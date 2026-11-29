# Production and isolated migration reconciliation

Rechecked: 2026-11-29, against the deployed projects. No production writes were
made. This is a runbook, not an applied change.

## Evidence method

PostgREST distinguishes a missing relation (`404 PGRST205`) from an existing one
whose row-level security denies anonymous access (`401`). RPCs return `404` when
the function is absent and `400`/`401` when it exists. Probes used the public
anon key only; no service-role key, password or JWT was printed or stored.

## Production — `oizdbkxnzwatytxcrvoo`

Applied (existing, anon denied by RLS):

`geegle_profiles`, `geegle_friendships`, `geegle_friend_requests`,
`geegle_blocks`, `geegle_message_reports`, `geegle_reports`,
`geegle_conversations`, `geegle_conversation_members`, `geegle_messages`,
`geegle_message_hidden`, `geegle_dm_backgrounds`, `geegle_user_settings`,
`geegle_game_saves`, `geegle_favorites`, `geegle_recently_played`,
`geegle_entry_config`.

RPC `geegle_chat_overview` exists.

Missing (404):

- Tables: `geegle_presence`, `geegle_chat_mutes`, `geegle_moderators`,
  `geegle_moderation_actions`.
- RPCs: `geegle_chat_edit`, `geegle_chat_unsend`, `geegle_chat_forward`,
  `geegle_presence_ping`, `geegle_pair_lock`, `geegle_report_user`,
  `geegle_mod_queue`.

Conclusion: production is at the 0008 schema level. **0009–0014 are genuinely
unapplied.** The earlier report was directionally right but overstated: the
social and base chat tables do exist; what is missing is the correction,
moderation, pair-lock, forwarding-privacy, presence and forwarding-publication
work.

## Isolated — `wkdlsaydqyymynoipmhl`

Exists: `geegle_profiles`, `geegle_user_settings`, `geegle_game_saves` (base
0001 only).

Missing: every social and chat relation and RPC probed, including
`geegle_messages`, `geegle_conversations`, `geegle_blocks`,
`geegle_presence`, `geegle_moderators` and `geegle_chat_overview`.

Conclusion: the isolated hosted project cannot exercise the Run 4 social/chat
surface. Local recovery (`supabase_db_geegle-recovery-dev`, Kong 55431, storage
55433, proxy 55434) remains the functional test environment.

## Required migration order (do not reorder)

1. `0009_geegle_chat_corrections.sql` — moderation columns, conversation pins,
   updated chat RPCs (`overview`, `messages`, `send`, `edit`, `unsend`,
   `mark_read`, `forward`), moderation tables and queue RPCs.
2. `0010_geegle_pair_locks.sql` — pair-lock function used by DM creation.
3. `0011_geegle_forward_privacy.sql` — forward metadata privacy and refresh
   triggers.
4. `0012_geegle_presence.sql` — presence window/ping.
5. `0013_geegle_friend_presence.sql` — server-authorized friend presence.
6. `0014_geegle_forward_realtime.sql` — column-filtered publication and forward
   refresh triggers.
7. Any new Run 4.3A migration (profiles/notifications/etc.) **after** the above.

Never edit or renumber an applied migration. Production history must not be
rewritten to match the repository.

## Backup procedure (before any approved push)

1. Owner approval recorded in the task thread.
2. Supabase Dashboard → Database → Backups: confirm a recent automatic backup,
   or take an on-demand backup if the plan allows.
3. `pg_dump --schema=public --no-owner --no-privileges` using the production
   connection string, stored outside the repository with restricted access.
4. Export `auth.users` counts and the `public` table list for a post-change
   comparison. Never copy production personal data into the test environment.

## Compatibility risks

- `0009` replaces RPC signatures; old clients still call compatible names, but a
  partial application would leave mixed behaviour. Apply each file atomically.
- `0009` adds checks on `geegle_messages`; existing rows must satisfy them.
  Validate with a read-only query before applying.
- `0011`/`0014` change the Realtime publication column list. Clients cache
  subscriptions; a reload is required after deployment.
- `0012`/`0013` introduce presence functions and tables; absence currently makes
  the app fall back gracefully, but a partially applied presence schema can
  produce persistent subscription errors.
- New columns/functions in Run 4.3A must be additive (`if not exists`) and must
  not assume 0009–0014 exist unless ordered after them.

## Post-migration verification (against production, after approval)

1. Re-run the table/RPC probes above; every expected relation returns `401`
   (not `404`) and every RPC returns `400`/`401` (not `404`).
2. Sign in with a disposable account on the production URL; open Chat; confirm
   overview loads, public room sends, DM send/edit/unsend/forward works, and a
   second account sees only permitted data.
3. Confirm Realtime: send in one browser, receive in another; then verify a
   forwarded message exposes no author, body, source id or timestamp.
4. Verify blocked pairs cannot request or DM, and presence shows only accepted
   friends.
5. Check server logs for `PGRST` errors, RLS violations and repeated reconnect
   loops; fail the rollout on unexpected errors.
6. Record deployed commit, time, environment and results. Production is not
   "verified" from local tests.

## Forward-fix recovery

- If a migration fails mid-file, do **not** re-run blindly. Read the failing
  statement, confirm whether it committed (each migration file runs in a
  transaction via the Supabase CLI), then apply a new forward migration that
  reconciles the actual state.
- If RPC signatures are wrong, ship a new migration that `create or replace`s
  them; never restore an old function by editing history.
- If Realtime publication changes misbehave, revert by publishing the previous
  column list in a new migration and reload clients.
- If data checks fail, stop, restore from the pre-change backup only with the
  owner's approval, and document exactly what was restored.

## Cloudflare Pages / Workers failures

Repository inspection: there is no `wrangler.toml`, `wrangler.jsonc`, Pages
configuration, `.github/workflows` deployment job or Cloudflare build script in
this repository. Deployment is defined by `Procfile` (Render: build, production
env check, `serve dist`). The reported Cloudflare deployments therefore have no
repository-side configuration to correct; they are external attempts against an
app that is not packaged for Workers (Vite SPA plus Supabase client, served
statically). They remain **BLOCKED** pending the actual deployment logs and an
owner decision to adopt Cloudflare, which would be a new deployment target, not
a bug fix.

## Run 4.3A addendum — migration 0016

`0016_geegle_run43a_social.sql` is additive and idempotent. It must be applied
after `0015_geegle_profile_fields.sql` and before any Run 4.3B/5 migration that
references its tables or RPCs.

Deployment order for the owner-approved window:

1. Verified production backup (`pg_dump`, restored once into an isolated
   database and checked).
2. Apply 0009 → 0010 → 0011 → 0012 → 0013 → 0014 → 0015 → 0016 in order.
   Each file runs transactionally through the Supabase CLI; never renumber an
   applied file.
3. Post-checks: `geegle_profiles` has alias/bio/avatar columns; `geegle_chat_*`
   RPCs exist with the expected signatures; `geegle_notifications`,
   `geegle_chat_prefs`, `geegle_message_receipts`, `geegle_group_invitations`,
   `geegle_deleted_items`, `geegle_managers` and `geegle_server_reports` exist;
   `geegle_purge_expired_public()` runs; RLS is enabled and direct client writes
   are revoked.
4. Smoke: sign in, DM send/receipt, notification, profile alias, blocked list,
   group invitation accept, Deleted tab, manager refusal for a non-manager.
5. Forward fix only: if a statement fails mid-file, inspect whether it committed,
   then ship a new migration that repairs it. Do not re-run 0016 blindly.

Compatibility risks: 0016 redefines `geegle_chat_messages`,
`geegle_chat_send`, `geegle_chat_set_background` and notification functions.
Clients from before the deploy tolerate the additive JSON fields. The Realtime
publication additions are idempotent. The receipts table grants author-only
SELECT so Realtime can deliver receipt changes; recipients still cannot read
another account's receipts.

Scheduling: `geegle_purge_expired_public()` must be scheduled by the owner's
database scheduler (pg_cron or an equivalent) after deployment. This repository
does not create production schedules.

## Cross-run version collision and resolved sequence (2026-11-29)

The four active branches did not share one numbering scheme:

| Branch | File |
|---|---|
| Run 4.3A | `0015_geegle_profile_fields.sql` |
| Run 5 | `0015_geegle_run5_reset_snapshots.sql` |
| Run 4.3A | `0016_geegle_run43a_social.sql` |
| Run 4.3B | `0016_geegle_library_customization.sql` |

Both 0015 files and both 0016 files claim the same version. Nothing has been
applied to production, so no history has to be rewritten; only the unapplied
branches need renumbering at integration time.

Resolved order (each file's own dependencies checked):

1. `0001`–`0014` unchanged, in order.
2. `0015_geegle_profile_fields.sql` — Run 4.3A (already applied locally).
3. `0016_geegle_run43a_social.sql` — Run 4.3A (already applied locally).
4. `0017_geegle_run5_reset_snapshots.sql` — **rename of Run 5's 0015**.
   Depends only on `0001` (`geegle_game_saves`), so the move is content-neutral.
5. `0018_geegle_library_customization.sql` — **rename of Run 4.3B's 0016**.
   Its header already names 0001/0007 as dependencies; it also states that
   later runs must use 0017+ and that Run 4.3A's Deleted surface owns its
   `deleted_at` rows.

Rename with `git mv` on the owning branch (Run 5 / Run 4.3B), never by editing
an applied file. Run 4.3A does not modify another session's migration.

### Isolated chain proof

A fresh `geegle_chain_verify` database was created in the recovery Postgres
container with the minimal `auth.users`, `auth.sessions`, `auth.uid()` and
`supabase_realtime` publication objects the migrations require. Results on
2026-11-29:

- `0001`–`0016` applied in order with `ON_ERROR_STOP=1`, every file `OK`.
- The renumbered `0017_geegle_run5_reset_snapshots.sql` and
  `0018_geegle_library_customization.sql` applied on top, both `OK`.
- Probe: 44 tables in `public`; `geegle_message_receipts`,
  `geegle_game_save_snapshots` and `geegle_collections` exist;
  `geegle_chat_acknowledge(p_conversation uuid, p_seen boolean)` exists.
- The first attempt failed at `0005` only because the shim lacked
  `auth.users.email_confirmed_at`; adding the real column fixed it. That is a
  test-harness gap, not a migration defect.

This proves ordering and dependency compatibility on an empty database. It is
not a production rehearsal: RLS behaviour, data volume and the real auth schema
are exercised by the local recovery database and its QA suites.
