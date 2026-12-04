# Run 10A.1 verification record

Date: **3–4 December 2026**. Environment: the owner's macOS host, isolated QA
Supabase `wkdlsaydqyymynoipmhl` in Docker (`supabase_db_geegle-run8-qa`, API
`http://127.0.0.1:58321`), app `http://127.0.0.1:5176`, disposable accounts.
Production `oizdbkxnzwatytxcrvoo` was **not** written to, migrated or redeployed.
Verified product/code head: `6e60494daaf40baf3a96d4740535f5dda0d60722`. The
final delivery commit adds only the hardened manager harness, the QA-only
publication helper and these records; it does not change application or
migration code.

Status vocabulary: **VERIFIED**, **IMPLEMENTED BUT UNVERIFIED**, **FAILED**,
**BLOCKED**. A count below is from the command output saved in the named log;
nothing is inferred from a previous run.

## Final head checks

| Check | Command | Result |
|---|---|---|
| Typecheck | `bun run typecheck` | **0 errors**, exit 0 |
| Lint | `bun run lint` | **0 errors, 3 pre-existing warnings**, exit 0 |
| Unit/integration tests | `bun test tests` | **481 pass, 0 fail**, 69 files, 8,106 assertions |
| Production build | `bun run build` | exit 0; entry `index-CuNLPYew.js`, **319.61 kB gzip** |
| Local build | `bun run build:local` | exit 0; classic-script rewrite applied |
| Offline build | `bun run build:offline` | exit 0; `Geegle-offline.html` written |
| EmulatorJS wrappers | `node scripts/apply-emulator-save-location.mjs --check` | **911 wrappers, 0 changed** |

Re-run on the final head; the product tree is `6e60494`, and the last commit
contains only the manager harness and documentation. Logs:
`/tmp/run10a1-final/typecheck.log`, `/tmp/run10a1-final/lint.log`,
`/tmp/run10a1-final/tests.log`, `/tmp/run10a1-final/build.log`,
`/tmp/run10a1-final/build-local.log`, `/tmp/run10a1-final/build-offline.log`,
`/tmp/run10a1-final/wrappers.log`.

## Presence and realtime browser checks

Command:

```bash
GEEGLE_BASE=http://127.0.0.1:5176 bun scripts/qa/run43a-realtime.mjs
```

Result: **16 PASS, 0 FAIL**, exit 0. This is a fresh run against the integrated
candidate with two disposable accounts, not the Run 9.2 result. The six required
presence behaviours are all covered:

- live socket reported (`presence reports a live socket`);
- visitor counter is a real number (`8`);
- accepted friend shown online;
- presence recovers after the network returns;
- the first tab writes its own presence row before a second opens (`1`);
- two tabs of one account collapse into one presence row (`1`);
- account switch establishes a new live subscription and removes the previous
  account's conversation (`0` leaked).

It also passes live message, typing, Seen, notification, reconnect message
delivery, and `no page errors were raised`.

**Harness defect found and fixed (not a product defect):** the harness fell back
to `postgres://…:55432`, a stale tunnel, whenever `GEEGLE_DB_URL` was not
exported. The app wrote to the QA database on 58322, so the zero-row assertion
read another database while the live socket and visitor count were genuinely
working. The unit suite's `delete from public.geegle_presence` also wipes rows
when another test process runs concurrently. The harness now requires the URL
from `.env.qa.local`, polls (bounded by the 40-second heartbeat) for the first
tab's row, and still asserts exactly one row with two tabs. The failing
sequence is in `/tmp/run10a1-presence-final*.log`; the pass is
`/tmp/run10a1-final/presence.log`.

## Attachment concurrency

Command:

```bash
RELEASE_URL=http://127.0.0.1:58330 bun scripts/run10-a1/attachment-races.mjs
```

Result: **42 PASS, 0 FAIL**, exit 0. Independent author, manager, friend and
outsider sessions; real uploads, real `geegle_chat_unsend`,
`geegle_manager_unsend_message`, `geegle_chat_send_image`, Storage HEAD and
service queue reads.

Covered: simultaneous author unsend + manager removal (one queue row, object
retained); concurrent author/manager release; duplicate cleanup; interrupted
request retry; two concurrent workers on distinct rows; worker-token rejection;
outsider release refusal; unrelated attachment preservation; pending and
released path reuse.

**Defect 1 reproduced and fixed:** the first run failed
`a path with a pending release cannot back a new message` with HTTP 200. A new
message could reuse the unsent picture's path while cleanup was queued, so the
queued delete could remove a live picture. Migration `0027` adds the
`geegle_messages_no_pending_attachment_reuse` trigger, and the edge function now
also refuses a path that any live message still references. The same suite then
passed. Logs: `/tmp/run10a1-races.log` (red), `/tmp/run10a1-races2.log` (green).

**Defect 2 reproduced and fixed:** after a completed release, the same path could
be re-uploaded and accepted by `geegle_chat_send_image` (HTTP 200). The existing
queue row stayed `released`, so no retry or worker would remove the new bytes.
The trigger now refuses any path with a release record, not only a pending one.
Logs: `/tmp/run10a1-races-red2.log` (red), `/tmp/run10a1-races-green2.log`
(40/40).

**Defect 3 reproduced and fixed:** a `released` queue row was not treated as
terminal. A second user-mode release listed and deleted bytes re-uploaded at the
retired path (the probe failed `a released queue row does not delete bytes
re-uploaded at the retired path`), and the failure updates ignored database
errors. The edge function now returns `{released: true, already: true}` before
any Storage call for a released row, and returns `500 record_update_failed` if a
queue update fails. Red: `/tmp/run10a1-released-guard-red.log` (40 PASS, 2 FAIL);
green: `/tmp/run10a1-final/races.log` (42/42; the earlier 42/42 is
`/tmp/run10a1-released-guard-green.log`).

## Genuine Storage-listing failure

Command:

```bash
bash scripts/run10-a1/storage-failure.sh
```

Result: **20 PASS across prepare/failure/recover phases, 0 failed checks**,
exit 0. The script stops the real `supabase_storage_geegle-run8-qa` container
(HTTP 503), not a database flag.

- Two concurrent workers answer 200; exactly **one** claims the due row.
- The row stays `pending`, `last_error=verification_unavailable`, `attempts=1`,
  `next_attempt_at` set, `released_at=null`.
- The manager backlog still lists it and names the error.
- Ordinary user and manager cannot execute the claim RPC (403).
- Manager requeue clears the delay and attempts while keeping it pending.
- After Storage restarts (HTTP 200), the worker releases the row; the object
  bytes are actually gone and the backlog says `released`.

Log: `/tmp/run10a1-final/outage.log` at the final code head (earlier runs are
`/tmp/run10a1-final-storage-failure3.log` and `-failure2.log`; the very first
attempt omitted `RELEASE_URL` and called the older Kong bundle, which answered
401, so it was not a product failure). The prepared row is an author unsend;
the manager-removal path is covered by the race suite and dialog, not by this
outage preparation.

## API and Storage isolation

Command:

```bash
SUPABASE_JWT_SECRET=... bun scripts/run10-a1/isolation-api.mjs
```

Result: **63 PASS, 0 FAIL**, exit 0. Three disposable accounts, real REST,
Storage and RPC calls:

- cross-account profile update is a no-op; B's username is unchanged;
- cross-account save insert is `403`; update/delete affect 0 rows; B's payload
  survives; A's own save works;
- private attachment read/sign/overwrite/delete by an outsider is refused; the
  other participant may read but not delete; the uploader may delete;
- private DM background read/sign/delete by another account is refused;
- anonymous table reads and chat RPC are denied; an anonymous private object
  read is denied;
- invalid JWT is `401` for REST/RPC; invalid Storage is denied;
- a locally signed **unexpired** token is accepted, proving the signature; the
  same claims with `exp` in the past are `401` for REST and RPC;
- ordinary account cannot moderate, read the release backlog, requeue, run the
  expiry purge or claim unattended work (`403`);
- an ordinary account cannot call `geegle_push_notification`,
  `geegle_notify_mentions`, `geegle_notification_allowed`,
  `geegle_purge_expired_public`, `geegle_is_blocked`,
  `geegle_require_moderation_reader`, `geegle_revision_game_save`,
  `geegle_guard_forwarded_attachment`,
  `geegle_tg_friendship_requires_no_block` or
  `geegle_tg_request_requires_no_block`; trigger-returning helpers are not
  exposed by PostgREST (`404`). A forged notification does not reach the
  victim, while the service backend still succeeds;
- a switched account's token cannot read the previous account's saves.

Log: `/tmp/run10a1-final/isolation.log` (the earlier 59-check log was pre-0028;
the 63-check log is authoritative).

## Manager removal dialog

Command:

```bash
GEEGLE_BASE=http://127.0.0.1:5176 bun scripts/run10-a1/manager-dialog.mjs
```

Result: **25 PASS, 0 FAIL**, exit 0, Chromium at 1440×900.

- An ordinary group member sees no `Remove as moderator` action.
- The manager sees the action on another account's picture.
- A whitespace-only reason and a null reason are both refused by the RPC
  (`400 reason_required`) and leave the message unmoderated, so the requirement
  is a server invariant, not only a dialog rule.
- Clearing the reason and confirming leaves the dialog open, shows the
  “Give a short reason” error and leaves `moderated_at` null.
- With a real reason, only the target message is moderated; text is cleared,
  moderator and reason are stored, attachment path is cleared, and one
  `geegle_moderation_actions` row is recorded.
- The author is at the latest message and sees this exact target before removal;
  after removal, that target (not any moderated message) shows
  `data-moderated="true"` and no longer contains the image, without a reload.
- The target object is released and gone; a second picture and a control text
  message remain untouched.
- The ordinary account is refused by the manager RPC and cannot delete the
  surviving picture.
- `no page errors were raised`.

**Root cause of the first final-head failure:** the isolated QA stack's
`supabase_realtime` publication existed but listed no Geegle tables, so chat
`postgres_changes` never fired. The database row, audit row, release queue and
Storage were already correct; the author's page simply never learned about the
update. The publication was restored to the migrations' intended membership
(messages with the 0014 column list, conversations, members, pins, reactions,
receipts, typing, notifications, invitations) with the QA-only, idempotent
`scripts/run10-a1/ensure-realtime-publication.sql`. The harness also had a false
positive: it counted *any* moderated element and used a menu-only signal. It now
asserts the author is at the latest message, sees this target first, and gets
this target's marker with the image gone. Pre-repair failure:
`/tmp/run10a1-manager-debug2.log`; post-repair green:
`/tmp/run10a1-final/manager.log` (25/25).

A reader deliberately scrolled up is allowed to keep their place and get a badge
instead of an in-place reload. The acceptance check covers the reader viewing the
latest message; this limitation is not hidden as a pass.

The success path is browser-exercised. The pending/failure copy is covered by a
unit test (`managerRemovalNotice(true, 'pending')` never says “released”); a
browser click-through with Storage stopped was **not** run.

## Database, migration and security gates

| Gate | Command | Result |
|---|---|---|
| Security audit | `psql ... -f - < scripts/run10/security-audit.sql` | **12 PASS lines + 4 RLS notices, 0 FAIL** (16 checks), exit 0 |
| Attachment DB | `psql ... -f - < scripts/run10/attachments-db.sql` | **10/10 RUN10PASS**, 0 RUN10FAIL |
| Migration rehearsal | `bash scripts/run10/rehearsal.sh` | **15/15 PASS**, 28 migrations, exit 0 |
| Storage round-trip | `bash scripts/run10/storage-rehearsal.sh` | **8/8 PASS**, exit 0 |
| Schema gate, production | `check-schema-compat.mjs --catalog production-catalog.json` | **FAIL as expected:** 45 missing functions + 1 signature mismatch |
| Schema gate, upgraded | `--catalog upgraded-catalog.json` | **PASS**, exit 0; 48 functions/45 tables available |
| 0027 ACL probes | `psql -f 0027...` | claim executable only by `service_role`; anon/authenticated refused |
| 0028 red/green | audit before/after `psql -f 0028...` | red: 5 open trigger functions and empty reason accepted; green: 12 PASS/0 FAIL, reason `400` |

Logs: `/tmp/run10a1-final/security.log`, `/tmp/run10a1-final/attdb.log`,
`/tmp/run10a1-final/rehearsal.log`, `/tmp/run10a1-final/storage-rehearsal.log`,
`/tmp/run10a1-final/schema-production.log`,
`/tmp/run10a1-final/schema-upgraded.log`, `/tmp/run10a1-0028-audit-red.log`,
`/tmp/run10a1-0028-manager-red.log`, `/tmp/run10a1-0028-manager-green2.log`
and `/tmp/run10a1-0028-audit-green.log` (the pre-0028 audit/migrator logs are
`/tmp/run10a1-0027-apply6.log` and `/tmp/run10a1-final-security.log`).

**Shared-QA contention:** worker B was active on the same isolated QA stack
(`.run10b`, port 4319) during this pass. At one point B's renumbered migrations
appeared in the shared QA ledger, re-granted
`geegle_require_moderation_reader()` to `authenticated`, and removed
`geegle_messages` from the Realtime publication. B's process ended; this
candidate's `0027`/`0028` were re-applied to the shared QA database (not to B's
branch) and the publication was restored with
`scripts/run10-a1/ensure-realtime-publication.sql` (idempotent, run twice). The
final manager **25/25**, security **12 PASS + 4 RLS notices**, and isolation
**63/63** runs above are against that restored state. B remains unintegrated;
its ledger names in the shared QA database are not this candidate's migration
record. The clean rehearsal is the authoritative 28-migration chain.

The 0026 review found no ownership, definer or search-path defect: 135 Geegle
functions are `SECURITY DEFINER`, **0** lack a pinned `search_path`, **0** are
owned outside `postgres`/`supabase_admin`, and **0** rely on a null/default ACL.
The QA database did carry stale authenticated grants on **23** service-only
functions from an earlier hand-patched state; `0027` explicitly revokes them and
grants only `service_role`. The first audit forged a notification through one of
them, which made the gap material. A later audit found four trigger-only
functions still open and an empty moderation reason accepted; `0028` closes the
grants, raises `reason_required` for null/blank reasons, and replaces the fixed
name-list assumption with a catalog-derived trigger check. Red evidence:
`/tmp/run10a1-0028-audit-red.log` and `/tmp/run10a1-0028-manager-red.log`; green:
`/tmp/run10a1-0028-audit-green.log` and `-manager-green2.log`. The QA
authenticated surface and the fresh chain remain identical: **114 functions, 0
extras, 0 missing**, and the forged/helper calls are refused. The clean
28-migration rehearsal confirms the chain does not need the repairs, while they
make a drifted upgrade safe.

## Not verified in this record

- Production migration, deployment, DNS, scheduler or production accounts:
  **BLOCKED** on owner authorization.
- Hosted Cloudflare/Firebase deployment: **BLOCKED**; available check summaries
  show build failures and the dashboard build logs were not accessible.
- Worker B/D features: both branches now exist but are deliberately unintegrated;
  B's competing `0026` and its `geegle_require_moderation_reader` grant conflict
  with this candidate. See `remaining-gates.md`.
- Full matrix at 1366×768 and 390×844 for the manager dialog: not run; the
  dialog was exercised at 1440×900 only.
- The Storage **remove**-failure branch (listing succeeds, delete fails) is not
  fault-injected; the genuine listing failure and the post-remove verification
  failure are. The outage preparation uses an author unsend, not a manager
  removal.
- The isolated QA publication was repaired by hand to match the migrations; the
  migrations only add tables when the platform-created publication already
  exists. The owner should confirm production's `supabase_realtime` still lists
  the five Geegle chat/social tables before rollout; no production query was run
  in this pass.
- A reader who has deliberately scrolled up does not reload the moderated
  message in place; the app preserves their position and offers a badge. This is
  a UI limitation, not covered by the manager acceptance check.
- The app's local edge endpoint still serves the earlier function bundle; the
  candidate edge source was verified separately on `127.0.0.1:58330`, as noted
  in `unattended-release.md`.
