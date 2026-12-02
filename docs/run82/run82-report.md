# Run 8.2 — implementation and release-verification report

Branch `fix/run8-production-repair`, PR #40 (draft). Run 8.1 checkpoint `90721b7`.
This session continued that work; nothing was restarted. Production was touched
read-only only.

## 1. What changed

| File | Change |
|---|---|
| `supabase/migrations/0025_geegle_run82_attachment_hardening.sql` | New. Queue-backed authorization, server-verified completion, bounded backoff, operator recovery, moderation audit row, storage-policy assertions. |
| `supabase/functions/release-attachment/index.ts` | Hardened. Requires a queued release, checks the conversation prefix and live-message state, verifies storage instead of trusting a `released` row, fails closed on listing errors, records backoff. |
| `src/lib/chat.ts` | Completion now returns the **verified** status; a server `pending` answer ends the client retry instead of falling through; `amManager()`; backoff field parsed. |
| `src/components/Chat.tsx` | Manager-only "Remove as moderator" action with confirmation, required reason, accurate feedback, thread/list refresh and server-side attachment release. |
| `supabase/migrations/0001_init.sql` | Each `create policy` now has a matching `drop policy if exists`. Without it a replay on the already-provisioned production schema fails on the first policy. |
| `scripts/qa/run7c-attachments-db.mjs` | 21 new checks (98 total). |
| `scripts/qa/run82-prod-fixture.sql`, `run82-rehearsal.sh` | Production-shaped fixture and full-chain rehearsal. |
| `scripts/qa/migration-manifest.json` | `0025` registered (owner `Run 8`). |
| `docs/run82/*`, `RELEASE_BACKLOG.md` | This report, manifest, rollout plan, audit handoff. |

## 2. Attachment security review — the six questions

**Can the release function delete an attachment still referenced by an active
message?** It could. `geegle_can_release_attachment` returned true for a manager
on any path referenced by *any* message, including a visible one, so a manager
(or an author calling completion) could erase a live picture. Now a queue row is
required **and** no live message may still reference the path; the queue refuses
with `attachment_in_use`; the edge function returns 409 before touching storage.
Verified: queue refused, completion not `released`, no ledger row, object still
present, `/storage` HEAD 200.

**Can an authenticated client falsely mark a pending release completed?** Yes.
`geegle_complete_attachment_release(path, null)` wrote `released` on the
client's word. That is exactly the metadata-only false proof this release must
not repeat: the queue stopped retrying while the object stayed live. Completion
now reads `storage.objects` (SECURITY DEFINER, owner `postgres`, so no wider
policy) and only marks released when the object is absent; otherwise it records
`object_still_present` and stays pending. Verified both directions.

**Can a failed object-listing verification return success?** In 8.1 it could: an
empty `removed` array is truthy in JavaScript, so `(listError && !removed)` never
fired, and a listing error with any remove response was reported as a release.
Now a listing error is `verification_unavailable` + pending + backoff, and a
successful-looking remove is re-checked unless the Storage API named the path as
removed. Note: the function's listing-failure branch is verified by inspection
and by the fail-closed structure; the DB harness cannot force a Storage listing
error, so that one branch is **not** executed in a test.

**Are already-released rows trusted without verification?** They were. Both the
function and the RPC now re-check storage, so a row whose object is present
again is reopened to `pending` instead of returning `already:true`.

**Are queued paths validated against their actual message and authorization
state?** Partly. The queue accepted any non-empty string with a row. Now it
requires `<conversation uuid>/<file>`, rejects traversal and unknown paths, and
the edge function refuses a path whose first segment is not the queued
conversation.

**Retries, backoff, monitoring, operator recovery.** A failure now increments
`attempts` and sets `next_attempt_at` (30 s doubling, capped at 6 h); the
account-facing pending list hides rows still in backoff; a manager sees them in
`geegle_attachment_release_backlog()` and can reset one with
`geegle_requeue_attachment_release()`. Missing objects are still success;
transient Storage errors are pending, never released.

**Races.** Manager unsend locks the message row; completion locks the ledger
row; the `geegle_messages_body` CHECK constraint refuses a non-empty body on a
moderated or unsent row, so a stale author update cannot overwrite moderation.
No concurrent load test was executed — this is reasoned from the constraints and
locks, and is recorded as unverified at load.

**Private images and public uploads.** The manager Storage delete policy stays
closed (Storage resolves objects through `storage.objects`, so a manager DELETE
policy needs a manager SELECT policy, which would expose every private picture).
`0025` raises if such a policy ever exists. Privileged deletion lives in the edge
function with a key the browser never sees. Public chat remains text-only. The
manager could not delete directly through Storage (harness).

## 3. Moderator UI

The message menu offers "Remove as moderator" only when the signed-in account's
`geegle_is_manager()` answer is true and the message is not the moderator's own
and not already moderated. The dialog states the effect, requires a reason of at
least 3 characters, and the server re-checks the grant (hiding the control is
ergonomics, not security). On success the message reloads as "Removed by a
moderator", the conversation list refreshes, the attachment is released through
the server, and the reason is written to `geegle_moderation_actions`.

Not verified: the rendered dialog and the menu on a mobile viewport. Typecheck
and lint pass; no browser click-through was performed.

## 4. Production rehearsal — the 8.1 result was not representative

Run 8.1 reported 24/24 against a fixture with **two** functions. Read-only
introspection of `oizdbkxnzwatytxcrvoo` (2026-12-02) shows:

- 18 Geegle tables, **45 public functions**, 77 policies, 2 buckets,
  6 migration-history rows with a **legacy numbering scheme** (`20261125…`,
  `20261126…`) and **no row for any repository migration**.
- Chat is still pre-0009 in shape: `geegle_messages` has no `kind`,
  `moderated_at`, `reply_to` or `attachment_*` columns; `geegle_chat_send` takes
  two arguments; there is no `geegle_managers`, no moderation table, no
  `geegle_attachment_releases`, no attachments bucket.
- The project is shared: 30 Geegle-namespace accounts and **5 accounts that
  belong to the unrelated client-site application**, with `client_sites`,
  `leads`, `billing_accounts`, `admin_users` and their own policies.

The corrected fixture reproduces that shape (real tables, constraints, indexes,
policies, buckets, realtime membership, 45 function signatures/owners/ACLs,
synthetic data at the production counts, synthetic unrelated objects) and was
replayed with **25/25 migrations, exit 0**, on both the production-shaped
database and an empty one. Differences against a clean install are only the
unrelated app objects and two production-only functions. Unrelated objects and
their rows are unchanged; the 5 unrelated accounts receive no Geegle rows. Data
is preserved: 33 messages, 28 saves, 30 profiles/settings, 5 conversations,
5 favourites, 3 friendships, 35 users — only the **3 forwarded bodies** that
0009 deliberately purges changed; all 30 ordinary bodies remain.

### The remaining release blocker

Comparing function **bodies by digest** between production and the repository's
0001–0008 definitions: **37 shared signatures, 7 identical bodies, 30 differ**,
plus 8 production-only signatures. The chain's 0009–0025 replaces 20 of those
chat functions anyway, but ten are last defined in 0001–0008
(`geegle_verify_entry_password`, `geegle_search_users`, `geegle_send_friend_request`,
`geegle_respond_friend_request`, `geegle_remove_friend`, `geegle_block_user`,
`geegle_unblock_user`, `geegle_report_user`, `geegle_cancel_friend_request`,
`geegle_handle_new_user`, `geegle_touch_updated_at`). Replaying 0001–0008 would
silently replace those live bodies. Digests cannot tell whether production runs
an older copy or carries an unpublished hotfix. A blind replay is therefore
**not** safe, and this run does not authorize one. The rollout document defines
the per-function review gate and the alternative (verify 0001–0008, record them,
then apply 0009–0025).

## 5. Verification actually run in this session

| Check | Command | Result |
|---|---|---|
| Typecheck | `bun run typecheck` | exit 0 |
| Lint | `bun run lint` | 0 errors, 3 pre-existing warnings |
| Unit/integration suite | `bun test tests` | 444 tests, 438 pass, 6 skip, **0 fail** |
| Attachments + moderation | `bun scripts/qa/run7c-attachments-db.mjs` | **98 passed, 0 failed, 0 skipped** |
| Notifications | `bun scripts/qa/run7c-notifications-db.mjs` | 37 passed, 0 failed |
| Build | `bun run build` | exit 0; entry 1,099.08 kB / **306.32 kB gzip** |
| Rehearsal | `bash scripts/qa/run82-rehearsal.sh` | 25/25 both databases; unrelated unchanged; counts preserved |
| Migration apply (isolated) | `0025` via psql | exit 0 |
| Release function | isolated edge runtime | 401 unauthenticated; 403 stranger; releases without uploader |

Two prior attachment checks were changed rather than deleted, because the safer
contract changed their expected shape: the pending row is now read with the
service role (the account-facing queue hides rows in backoff), and "a visible
picture cannot be marked released" now asserts no `released` status and no ledger
row instead of an HTTP error (an unknown path returns `unknown` before the
authorization check and writes nothing).

## 6. Not verified in this session

No game was launched (cloud-save restoration and cross-device behaviour), no
second browser context (Realtime, presence, unread 3-vs-2, the six skipped
presence suites), no browser click-through of the moderator dialog, no mobile or
1440/1366/390 layout review, no ratings/information-menu/library pass, no
theme/animation/tutorial pass, no catalog recount, no GUST gameplay, and **no
performance measurement**. The 7A reference figures remain reference only; this
report makes no speed claim.

Production remains unmodified: no migration, no function deployment, no merge.
