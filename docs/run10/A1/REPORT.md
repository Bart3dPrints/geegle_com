# Run 10A.1 — complete unfinished Run 10A work

Repository: `https://github.com/Bart3dPrints/geegle_com`
Branch: `run9/complete` · PR: **#43**
Production: `https://bartisawesome.livops.app` · Production Supabase:
`oizdbkxnzwatytxcrvoo` (read-only, untouched)
Isolated QA: `wkdlsaydqyymynoipmhl`

Date: **3–4 December 2026**. Verified code head:
`6e60494daaf40baf3a96d4740535f5dda0d60722` (the Run 10C.1 handoff merge plus
the 0028 hardening and the released-row fix). The final PR head adds only the
hardened manager harness, the QA-only realtime publication helper and this
delivery record; the product code is unchanged from that SHA. No production schema, data, DNS, deployment or schedule
was changed. No PR was merged or closed.

## 1. Scope and preservation

Continued Run 10A only. Fetched `origin` and inspected the latest worker state;
preserved the existing database, security, backup, rollback and integration work.
Worker B (`run10/social-completion`, moved to `1c64368` from `6b83196`) and
worker D (`run10/library-appearance-performance`, observed at `66e8926`, still
active) were published after the earlier A1 pass. They were deliberately **not**
merged here: B adds a competing migration `0026` and a grant that conflicts with
`0027`/`0028`; D is frontend-only. Their handoff and the exact collision are in
§12 and `remaining-gates.md`. Worker C's verified handoff was integrated at
`dceaacc` (then head `2630fdf`, including `e332eb5` and `2307924`); C has since
advanced to `a252385` with documentation/evidence-only commits after that
handoff, so there is no new code to integrate. Worker E was not otherwise active
in this pass. The previous candidate
`65ce54e2e7469e8af3040d2ef72ed9730acc47c8` remains in history.

The completed migrations `0023`–`0025`, the corrected per-function ACL model,
the ledger-aware restore/rollback and the production compatibility gate are
preserved. Migration `0026` was reviewed independently (see §8); `0027` and
`0028` are new.

## 2. Presence — VERIFIED (local QA, real browser)

`GEEGLE_BASE=http://127.0.0.1:5176 bun scripts/qa/run43a-realtime.mjs`
→ **16 PASS, 0 FAIL**. Fresh run on this candidate, two disposable accounts,
not the Run 9.2 result.

All six required behaviours pass: online/offline live socket, multiple tabs
collapse to one presence row, network disconnect/reconnect, account switching
with subscription cleanup, real visitor count, and stale presence recovery.
The same run covers live message, typing, Seen, notification, reconnect delivery
and zero page errors. An explicit first-tab heartbeat assertion runs before the
second tab opens, so the multi-tab result does not depend on a fixed delay.
Detail: `verification.md`.

An earlier failing sequence was traced to the harness, not the product: without
`GEEGLE_DB_URL` exported it read a stale port-55432 tunnel while the app wrote to
the QA database on 58322, and the unit suite's global presence cleanup could
remove the row mid-run. The harness now requires the QA URL and waits, bounded,
for the tab's own heartbeat. No product presence code was changed.

## 3. Attachment race safety — VERIFIED, with three fixed defects

`bun scripts/run10-a1/attachment-races.mjs` → **42 PASS, 0 FAIL** after all three
fixes. Independent author/manager/friend/outsider sessions and real RPC/Storage
calls.

Covered: simultaneous author unsend and manager removal; concurrent removal
requests; duplicate cleanup; dropped response retry; concurrent workers on
distinct rows; pending-path reuse; released-path reuse; unrelated attachment
preservation; author, manager, ordinary and anonymous authorization.

**Defect 1, pending-path reuse (red, then green):** a message could claim a path
whose release was still pending (`HTTP 200` where the suite expects refusal).
Queued cleanup could then delete a picture that had just become live again.
Fixed with the `geegle_messages_no_pending_attachment_reuse` trigger in `0027`
and a second live-use check in the edge function. Logs:
`/tmp/run10a1-races.log` (red), `/tmp/run10a1-races2.log` (green).

**Defect 2, released-path reuse (red, then green):** after a successful release,
the same path could be re-uploaded and accepted as a new message. The queue row
stayed `released`, so no worker would ever remove the new bytes. The trigger now
refuses **any** path with a release record, pending or historical; the name is
retained for migration stability. Logs: `/tmp/run10a1-races-red2.log` (HTTP 200)
and `/tmp/run10a1-races-green2.log` (40/40).

**Defect 3, released-row reprocessing (red, then green):** a queue row already
marked `released` was not terminal. Releasing it again listed and deleted bytes
that had been re-uploaded at the retired path, contradicting the queue policy,
and the failure-record updates ignored their own database errors. The edge
function now returns an idempotent `already: true` success for a released row
before touching Storage, and fails closed with `record_update_failed` if a queue
update cannot be recorded. Logs: `/tmp/run10a1-released-guard-red.log` (40 PASS,
2 FAIL) and `/tmp/run10a1-released-guard-green.log` (42/42).

## 4. Storage-listing failure — VERIFIED (genuine outage)

`bash scripts/run10-a1/storage-failure.sh` → **20 checks across prepare/failure/
recover, 0 failed**, exit 0, re-run at the final code head. The script stops the
real QA Storage container (HTTP 503); it does not change a database flag. The
prepared row is an author unsend; the manager-removal path is proven separately
by the race suite and the dialog, but the outage preparation itself was not
re-run through a manager removal.

It proves: fail-closed listing, no false `released`, retained path/message/
conversation/recovery fields, bounded retry time, attempt increment, accurate
manager backlog, ordinary/manager denial on the claim RPC, manager requeue, and
successful recovery with the bytes actually gone after Storage returns.

## 5. Unattended cleanup — VERIFIED locally; production schedule BLOCKED

The previous path required a client. `release-attachment` now has a
service-key-only worker mode backed by the atomic
`geegle_claim_attachment_releases(integer)` RPC in `0027`:

- no browser or manager session is needed;
- only `service_role` can claim; `PUBLIC`/`anon`/`authenticated` are refused;
- `FOR UPDATE SKIP LOCKED` plus a five-minute lease prevents duplicate work and
  recovers crashed workers;
- failures stay `pending` with bounded backoff and remain requeueable;
- two concurrent workers process distinct rows, and a signed-in manager cannot
  invoke worker mode.

Tested in isolation with real Storage bytes and a real outage. Production
scheduling is **BLOCKED**: the owner must deploy the function and create the
Cron/Vault configuration described in `unattended-release.md`. No schedule was
silently enabled.

## 6. Storage and account isolation — VERIFIED

`bun scripts/run10-a1/isolation-api.mjs` with `SUPABASE_JWT_SECRET` →
**63 PASS, 0 FAIL**, exit 0. Real PostgREST, Storage and RPC requests with three
disposable accounts:

- cross-account profile update is a no-op and B's profile is unchanged;
- cross-account save insert `403`, update/delete 0 rows, B's payload intact,
  A's own save still works;
- private attachment read/sign/overwrite/delete refused to an outsider; a
  participant may read but not delete; uploader may delete;
- private DM background read/sign/delete refused;
- anonymous table/RPC/object access denied;
- invalid JWT `401`; a genuinely expired signed JWT `401` for REST and RPC,
  while the same claims with a future `exp` are accepted;
- ordinary users refused moderation, backlog, requeue, expiry purge and claim;
- a switched account's token cannot read the previous account's saves.

`account switching clears private session state` is additionally proved in the
browser presence run (old conversation gone, new subscription established).
Legitimate authorized access is preserved in every case.

## 7. Manager dialog — VERIFIED (Chromium)

`bun scripts/run10-a1/manager-dialog.mjs` → **25 PASS, 0 FAIL**, 1440×900,
re-run at `6e60494` after a real root-cause investigation.

The real message menu and dialog show: ordinary member has no moderation action;
manager action visible on another account's picture; empty reason blocks removal
and leaves the message intact; a real reason removes **only** that message,
stores moderator/reason, writes one `geegle_moderation_actions` row, clears the
attachment path, updates the author's open session without reload, releases the
target bytes, and preserves an unrelated picture and control text. The ordinary
account is refused by the manager RPC.

The dialog also proves the server invariant: a whitespace-only or null reason is
refused by the RPC (`400 reason_required`) and leaves the message unmoderated.

**The first final-head runs failed 24/25, and the failure was real.** The QA
stack's `supabase_realtime` publication existed but contained **no Geegle
tables**, so `postgres_changes` never delivered the moderation update to the
author's open page even though the database, audit row and Storage release were
correct. The harness also counted *any* `[data-moderated]` element and treated
the absence of a menu-only button as proof, so an earlier run could pass without
proving this update. The QA publication was repaired to the migrations' intended
membership (messages with 0014's privacy column list, conversations, members,
pins, reactions, receipts, typing, notifications, invitations), and the harness
now asserts the author is at the latest message, sees this specific target before
removal, and gets this target's marker with the image gone. Green log:
`/tmp/run10a1-final/manager.log`; the root-cause diagnostics are
`/tmp/run10a1-manager-debug3.log` and the pre-repair failure
`/tmp/run10a1-manager-debug2.log`.

No application frontend defect was found. A reader deliberately scrolled up is
still allowed to keep their place and receive a badge instead of an in-place
reload; that is a UI design limitation recorded in `verification.md`, not
something this backend pass changed.

## 8. Migration 0026 review — VERIFIED, with repairs in 0027 and 0028

Independent catalog review: 135 Geegle functions are `SECURITY DEFINER`; 0 lack a
pinned `search_path`; 0 are owned outside `postgres`/`supabase_admin`; no
function relies on a null/default ACL. Overloads are handled per OID by
`regprocedure`; defaults and trigger functions are untouched; the corrected
per-function authenticated capture is preserved.

The QA database carried stale authenticated grants on **23** service-only
functions (purges, triggers, notification helpers and internal checks) from an
earlier hand-patched state. The API suite exposed the expiry purge returning
`200`; the first audit then **forged a notification for another account** through
`geegle_push_notification`. `0027` explicitly revokes the complete set from
`PUBLIC`/`anon`/`authenticated` and grants only `service_role`, while leaving
every client RPC alone. Ordinary calls now return `403` (or `404` for
trigger-returning functions PostgREST does not expose), and the service backend
still succeeds.

A later audit found **four trigger-only functions** still executable by
`authenticated` (`geegle_revision_game_save`,
`geegle_guard_forwarded_attachment`,
`geegle_tg_friendship_requires_no_block`,
`geegle_tg_request_requires_no_block`) and that
`geegle_manager_unsend_message` stored an empty reason. Migration `0028` closes
those grants, requires a non-empty moderation reason (`reason_required`), and
adds a catalog-derived audit check, because the fixed service-only name list is
exactly how the four functions escaped the first repair. Red/green evidence:
`/tmp/run10a1-0028-audit-red.log` (five trigger failures) versus
`/tmp/run10a1-0028-audit-green.log` (**12 PASS lines + 4 RLS notices, 0 FAIL**);
the RPC regression is red in `/tmp/run10a1-0028-manager-red.log` and green in
`/tmp/run10a1-0028-manager-green2.log` (25/25).

The QA authenticated surface still equals the fresh chain exactly: **114
functions, zero extras**. The fresh **28-migration** rehearsal proves the chain
itself does not depend on the repairs; they make a drifted upgrade safe.

## 9. Old PR review — VERIFIED (review only)

- **PR #25** (`feature/geegle-run4-3a`, draft, conflicting): its only unique
  commits are Run 4.3A verification and a Run 6 conflict record. Its migration
  `0019` is byte-identical to this branch, and the unique files are evidence
  screenshots, harnesses and docs. No missing backend, migration or security
  change. Do not merge the outdated branch; do not close without the owner.
- **PR #27** (`feature/geegle-run4-3b-library-customization`, draft,
  conflicting): unique commits carry older startup/tutorial/settings wiring.
  The branch is behind the current library/appearance work; useful UI deltas are
  a worker-D handoff, not a Run 10A backend change. Do not merge or close.
- **PR #40** (`fix/run8-production-repair`, draft, conflicting): **zero** unique
  commits against this candidate. Its required Run 8 backend changes (migration
  `0023`, manager removal, attachment release, guest manager refusal) are already
  represented. It can remain a draft for the owner to close.

No PR was merged or closed.

## 10. Cloudflare and Firebase gates — BLOCKED / IMPLEMENTED BUT UNVERIFIED

At `65ce54e` the GitHub check runs are: Cloudflare Pages **failure**, Workers
Builds `geeglecom` **failure**, unrelated `manhasset-instructure` **failure**,
Vercel **success**. The check summaries expose only “Build failed” and dashboard
links; the dashboard build logs were not accessible from this environment.
No check was disabled and no deployment was claimed.

Repository facts verified: `wrangler.jsonc` targets `./dist` with SPA fallback
and compatibility date `2026-12-03`; `deploy:local` is not a Cloudflare build
command; the Firebase workflow installs with `npm ci`, builds, runs the
production-env gate (`dist/assets` must contain the intended project and no
service-role key), then deploys to project `claink-a736f`. Firebase hosted
deployment was not run. Exact owner actions are in `remaining-gates.md`.

## 11. Backup and rollback — VERIFIED (preserved)

- `bash scripts/run10/rehearsal.sh`: **15/15 PASS**, clean chain **28/28**,
  production-shaped chain **28/28**, 30 users/33 messages preserved, six legacy
  ledger rows, 28 new ledger rows, schema equivalence apart from the documented
  production-only index, fingerprint restore, controlled failure changes
  nothing, committed-defect rollback restores the ledger and original state,
  unrelated objects unchanged.
- `bash scripts/run10/storage-rehearsal.sh`: **8/8 PASS**, byte-for-byte
  upload/backup/delete/restore/cleanup.

No production migration was executed.

## 12. Integration — VERIFIED for worker C; B and D handed off

`run10/player-cloud-saves` advanced to `2630fdf` (`7d08b2e`, `645fb4b`,
`d549b12`, `2630fdf` on top of the already-merged `e332eb5`/`2307924`). Its
handoff (`docs/run10c1/HANDOFF.md`) adds two authenticated gameplay-save fixes
(Spacebar Clicker's duplicate init/particle crash and Pokemon Gold's battery
core), ten red-green tests and two-account evidence, with no migration or
configuration change. It was merged normally at `dceaacc`; no commit was
rewritten. The merged tree passes typecheck, lint, **481 tests**, build and the
wrapper check (911 wrappers, 0 changed). One stale changelog assertion from C's
older base was corrected to accept the real hosting merges #45/#46; those
entries are now committed.

B was **not** integrated. It has advanced to `1c64368` (new commits `7553da2`,
`1c64368` since the reviewed `6b83196`) and still adds social/chat fixes plus
migration `0026_geegle_run10_social_integrity.sql`. That version collides with
this candidate's `0026_geegle_run10_function_privileges.sql`; worse, B grants
`geegle_require_moderation_reader()` to `authenticated`, which `0027` now closes.
Merging it as-is would skip its schema on an upgraded ledger and reopen the
helper. D moved from `62364ce` to `66e8926` and remains active; its commits are
frontend appearance/library/tutorial work with no migration. C advanced from
`2630fdf` to `a252385` with docs/evidence only. All three branches are for a
separate integration pass; no B/D change and no post-handoff C code is claimed
here.

## 13. Independent audits

Three focused independent reviews were run this pass, each alone, against a
frozen SHA, in addition to the earlier Run 10A reviews:

1. **Database/authorization** at `f028ace`: confirmed four trigger-only
   functions remained executable by `authenticated` and that the manager RPC
   accepted an empty reason. Fixed in `0028` (`d2e5998`) with a catalog-derived
   audit check and a direct RPC regression; red/green logs
   `/tmp/run10a1-0028-audit-red.log` and `-audit-green.log`.
2. **Attachment concurrency/retry** at `d2e5998`: confirmed that a queue row
   already marked `released` could be processed again and delete bytes
   re-uploaded at the retired path, and that queue-update failures were ignored.
   Fixed in `6e60494` with the idempotent released-row guard and
   `record_update_failed`; red/green logs
   `/tmp/run10a1-released-guard-red.log` (40 PASS, 2 FAIL) and
   `-green.log` (42/42).
3. **Migration/backup/integration** at `6e60494`: no migration, backup,
   restore, rollback, manifest or ledger defect; 28-migration rehearsal 15/15
   independently reproduced. It found the real manager update failure and the
   harness false positive (fixed above), stale log citations (corrected in
   `verification.md`) and stale worker heads (corrected here).

All confirmed code and evidence findings were fixed and rechecked. Remaining
owner/integration gates are in `remaining-gates.md`, not silently accepted.

## 14. Final verification

See `verification.md` for every command and count. Summary on this head:
typecheck 0, lint 0 errors/3 warnings, **481 tests pass** (69 files, 8,106
assertions), build `assets/index-CuNLPYew.js`, **319.61 kB gzip**, presence
**16/16**, races **42/42**, outage **20/20**, isolation **63/63**, manager dialog
**25/25**, security audit **12 PASS + 4 RLS notices, 0 FAIL** (16 checks),
attachment DB **10/10**, rehearsal **15/15** with **28/28** migrations, storage
**8/8**, schema gate fails on today's production as expected and passes on the
upgraded catalog. The manager author-update check is now target-specific and green
at `6e60494`; the earlier `menu-hidden` signal was a harness false positive.
Cloudflare, Firebase, production deployment and the production schedule are not
verified. Every count is from `/tmp/run10a1-final/*.log`; the QA publication
repair is an isolated-environment fix, not a production change.

## 15. Delivery

This pass updates PR #43 to the final SHA with this report and the verified
changes. Do **not** merge or deploy automatically. The production sequence remains: owner authorization,
Geegle-scoped backup + restore proof, apply `0001`–`0028`, deploy
`release-attachment`, run the security/compatibility gates, deploy the frontend,
then re-run guest and two-account acceptance on the production origin.
