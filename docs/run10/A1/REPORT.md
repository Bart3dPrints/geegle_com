# Run 10A.1 — complete unfinished Run 10A work

Repository: `https://github.com/Bart3dPrints/geegle_com`
Branch: `run9/complete` · PR: **#43**
Production: `https://bartisawesome.livops.app` · Production Supabase:
`oizdbkxnzwatytxcrvoo` (read-only, untouched)
Isolated QA: `wkdlsaydqyymynoipmhl`

Date: **3 December 2026**. Candidate under verification: the merge of worker C
`e332eb5` and the A1 changes described here. The PR head is the final pushed SHA;
see the PR description for its exact value. No production schema, data, DNS,
deployment or schedule was changed. No PR was merged or closed.

## 1. Scope and preservation

Continued Run 10A only. Fetched `origin` and inspected the latest worker state;
preserved the existing database, security, backup, rollback and integration work.
Worker B (`run10/social-completion`) and worker D
(`run10/library-appearance-performance`) still have no origin branch; nothing was
fabricated for them. Worker C was integrated at `e332eb5` (including `2307924`);
worker E was not otherwise active in this pass. The previous candidate
`65ce54e2e7469e8af3040d2ef72ed9730acc47c8` remains in history.

The completed migrations `0023`–`0025`, the corrected per-function ACL model,
the ledger-aware restore/rollback and the production compatibility gate are
preserved. Migration `0026` was reviewed independently (see §8); `0027` is new.

## 2. Presence — VERIFIED (local QA, real browser)

`GEEGLE_BASE=http://127.0.0.1:5176 bun scripts/qa/run43a-realtime.mjs`
→ **15 PASS, 0 FAIL**. Fresh run on this candidate, two disposable accounts,
not the Run 9.2 result.

All six required behaviours pass: online/offline live socket, multiple tabs
collapse to one presence row, network disconnect/reconnect, account switching
with subscription cleanup, real visitor count, and stale presence recovery.
The same run covers live message, typing, Seen, notification, reconnect delivery
and zero page errors. Detail: `verification.md`.

No frontend presence defect was found, so no worker-B defect was raised.

## 3. Attachment race safety — VERIFIED, with a fixed defect

`bun scripts/run10-a1/attachment-races.mjs` → **36 PASS, 0 FAIL** after the fix.
Independent author/manager/friend/outsider sessions and real RPC/Storage calls.

Covered: simultaneous author unsend and manager removal; concurrent removal
requests; duplicate cleanup; dropped response retry; concurrent workers on
distinct rows; pending-path reuse; unrelated attachment preservation; author,
manager, ordinary and anonymous authorization.

**Defect reproduced red, then green:** a message could claim a path whose release
was still pending (`HTTP 200` where the suite expects refusal). That would let
queued cleanup delete a picture that had just become live again. Fixed with the
`geegle_messages_no_pending_attachment_reuse` trigger in `0027` and a second
live-use check in the edge function. The first run log
`/tmp/run10a1-races.log` shows the failure; `/tmp/run10a1-races2.log` shows all
36 passing.

## 4. Storage-listing failure — VERIFIED (genuine outage)

`bash scripts/run10-a1/storage-failure.sh` → **20 checks across prepare/failure/
recover, 0 failed**, exit 0. The script stops the real QA Storage container
(HTTP 503); it does not change a database flag.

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
**45 PASS, 0 FAIL**, exit 0. Real PostgREST, Storage and RPC requests with three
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

`bun scripts/run10-a1/manager-dialog.mjs` → **22 PASS, 0 FAIL**, 1440×900.

The real message menu and dialog show: ordinary member has no moderation action;
manager action visible on another account's picture; empty reason blocks removal
and leaves the message intact; a real reason removes **only** that message,
stores moderator/reason, writes one `geegle_moderation_actions` row, clears the
attachment path, updates the author's open session without reload, releases the
target bytes, and preserves an unrelated picture and control text. The ordinary
account is refused by the manager RPC.

The only browser-test fixture defect was the synthetic email local part; it was
corrected in the harness (the app derives email from username). No frontend
defect in the dialog was found.

## 8. Migration 0026 review — VERIFIED, with a repair in 0027

Independent catalog review: 135 Geegle functions are `SECURITY DEFINER`; 0 lack a
pinned `search_path`; 0 are owned outside `postgres`/`supabase_admin`; no
function relies on a null/default ACL. Overloads are handled per OID by
`regprocedure`; defaults and trigger functions are untouched; the corrected
per-function authenticated capture is preserved.

The QA database carried stale authenticated grants on eight service-only helpers
(purge, trigger and internal helpers) from an earlier hand-patched state. The API
suite exposed it on `geegle_purge_expired_deleted` (ordinary call returned 200).
`0027` now explicitly revokes all system purge, trigger and helper functions
from `PUBLIC`/`anon`/`authenticated` and grants only `service_role`, while leaving
every client RPC alone. The ordinary purge now returns `403`, and the 15-check
security audit is clean. The fresh 27-migration rehearsal proves the chain itself
does not depend on the repair; the repair makes a drifted upgrade safe.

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

- `bash scripts/run10/rehearsal.sh`: **15/15 PASS**, clean chain **27/27**,
  production-shaped chain **27/27**, 30 users/33 messages preserved, six legacy
  ledger rows, 27 new ledger rows, schema equivalence apart from the documented
  production-only index, fingerprint restore, controlled failure changes
  nothing, committed-defect rollback restores the ledger and original state,
  unrelated objects unchanged.
- `bash scripts/run10/storage-rehearsal.sh`: **8/8 PASS**, byte-for-byte
  upload/backup/delete/restore/cleanup.

No production migration was executed.

## 12. Integration — VERIFIED for worker C; absent branches not claimed

`run10/player-cloud-saves` advanced to `e332eb5` (from `2307924`). Its scope is
the account-scoped storage shim, EmulatorJS save-state capture and evidence. It
was merged into `run9/complete`; the merged tree passes typecheck, lint, 470
tests and build, and the wrapper check reports 911 wrappers set/0 changed. One
stale changelog assertion from C's older base was corrected to accept the real
hosting merges #45/#46; the changelog content already had them. No migration was
added by C.

B/D branches remain absent; no claim of integration was made.

## 13. Independent audits

Three focused independent reviews were run after the implementation:
database/authorization, attachment concurrency/retry, and migration/backup/
integration. Their confirmed findings were fixed and rechecked; the final
results are recorded in `verification.md` and the PR description. Findings that
were not reproducible or were out of Run 10A scope are listed in
`remaining-gates.md` rather than silently accepted.

## 14. Final verification

See `verification.md` for every command and count. Summary on this head:
typecheck 0, lint 0 errors/3 warnings, **470 tests pass**, build **319.35 kB
gzip**, presence **15/15**, races **36/36**, outage **20/20**, isolation
**45/45**, manager dialog **22/22**, security audit **15/15**, attachment DB
**10/10**, rehearsal **15/15**, storage **8/8**, schema gate fails on today's
production as expected and passes on the upgraded catalog. Cloudflare, Firebase,
production deployment and the production schedule are not verified.

## 15. Delivery

PR #43 is updated with this report and the verified changes. Do **not** merge or
deploy automatically. The production sequence remains: owner authorization,
Geegle-scoped backup + restore proof, apply `0001`–`0027`, deploy
`release-attachment`, run the security/compatibility gates, deploy the frontend,
then re-run guest and two-account acceptance on the production origin.
