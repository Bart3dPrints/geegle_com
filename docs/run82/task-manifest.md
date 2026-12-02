# Run 8.2 — task manifest

Branch `fix/run8-production-repair`, PR **#40 (draft)**. Base `main` @ `82320bf`.
Run 8.1 checkpoint `90721b7`. This file is the single status authority for Run
8.2. `VERIFIED` always names the environment; nothing here is certified as
independently audited.

Status vocabulary: **VERIFIED**, **IMPLEMENTED BUT UNVERIFIED**, **BLOCKED**,
**NOT VERIFIED**, **NOT STARTED**.

| # | Requirement | Status | Evidence (this session unless stated) |
|---|---|---|---|
| 1 | Recover state, preserve 8.1 work | **VERIFIED** | worktree clean at `90721b7`; branch and remote in sync; 8.1 migrations/functions/tests intact; new work is additive (`0025`, new QA scripts, docs) plus two guarded edits (`0001` policy drops, release client/UI). |
| 2 | Moderator unsend UI (permissions, confirmation, reason, feedback, correct updates) | **IMPLEMENTED BUT UNVERIFIED (browser)** | `Chat.tsx` offers the action only when `geegle_is_manager()` returns true for the signed-in account; confirmation modal + required reason; server re-checks the grant; attachment released through the server; thread and conversation list reloaded. Typecheck exit 0, lint 0 errors. Not clicked through in a browser. |
| 2a | Release function must not delete an attachment still referenced by a live message | **VERIFIED (isolated DB + function)** | `0025` restricts `geegle_can_release_attachment` to a queued row whose message is no longer visible; queue refuses `attachment_in_use`; edge function returns 409 `attachment_in_use`. Harness checks: queue refused, completion not `released`, no ledger row, object still present. |
| 2b | Clients must not be able to mark pending releases complete | **VERIFIED (isolated DB)** | `geegle_complete_attachment_release(path, null)` no longer writes `released`; it reads `storage.objects` and only marks released when the object is absent. Harness: a bare claim returns `pending` + `object_still_present`; the row is not `released`. |
| 2c | Failed verification must not return success | **VERIFIED (isolated DB + function)** | Listing error → `pending`, `verification_unavailable`, backoff; a remove without a positive receipt re-checks the listing; only a named removal or an absent listing counts as proof. Function-level listing failure cannot be forced in the DB harness (noted as a limit). |
| 2d | Already-released ledger rows must not be trusted blindly | **VERIFIED (isolated DB)** | Re-uploading an object at a released path reopens the row (`pending`) instead of returning `already`; the edge function re-checks storage before returning `already:true`. |
| 2e | Queued paths validated against message/authorization state | **VERIFIED (isolated DB)** | `0025` requires the `<conversation uuid>/<file>` shape, rejects traversal, rejects unknown paths (`attachment_unknown`), refuses live messages, and the function refuses a path whose conversation prefix disagrees with the queue row. |
| 2f | Races: unsend vs moderation vs retry | **IMPLEMENTED BUT UNVERIFIED (load)** | manager unsend locks the row (`for update`); the body CHECK constraint refuses a text body on a moderated row, so a stale author update cannot win; completion locks the ledger row. No concurrent-load test was run. |
| 2g | Recovery when every client is offline | **VERIFIED (isolated DB)** | Trigger-queued release; manager releases another account's path with only the manager's session; uploader token never reused. Harness "server function releases a moderated picture without the uploader" passes. |
| 2h | Bounded retries, backoff, monitoring, operator recovery | **VERIFIED (isolated DB)** | `next_attempt_at` with 30 s→6 h exponential cap; pending RPC hides rows in backoff from ordinary accounts; `geegle_attachment_release_backlog()` (manager) shows failures; `geegle_requeue_attachment_release()` (manager) resets. Harness covers all four. |
| 2i | Missing objects / transient Storage errors | **VERIFIED (isolated DB)** | Missing object = released (idempotent); transient remove/listing error = pending with recorded error, never a claimed release. |
| 2j | No broader private-image access; public uploads stay disabled | **VERIFIED (isolated DB)** | No manager SELECT policy is created; `0025` raises if one ever exists; manager direct Storage delete still refused (harness); attachments bucket is private and images remain DM/group-only. |
| 2k | Preserve 77 attachment checks and expand coverage | **VERIFIED** | `scripts/qa/run7c-attachments-db.mjs`: **98 passed, 0 failed, 0 skipped** (77 prior checks retained; 21 new security checks). Two prior checks were changed to assert the new verified contract (documented in the report). |
| 3 | Correct the production rehearsal (real functions/dependencies) | **VERIFIED (isolated stack)** | `run82-prod-fixture.sql` built from read-only production introspection: 18 exact tables, 45 real function signatures/owners/ACLs, 77 policies, 2 buckets, realtime set, 6 legacy history rows, synthetic data at production counts, synthetic unrelated-app objects. |
| 3a | Run the whole chain on fresh + drifted fixture | **VERIFIED (isolated stack)** | `run82-rehearsal.sh`: **25/25 applied, exit 0** on the production-shaped DB and on an empty DB; production-vs-fresh schema diff is only the unrelated app objects and two production-only functions. |
| 3b | Verify unrelated application isolation | **VERIFIED** | `client_sites`, `leads`, `billing_accounts`, `admin_users` and their rows/policies unchanged; 5 non-Geegle auth accounts received no Geegle profile or settings row. |
| 3c | Data preservation incl. 0009 forward purge | **VERIFIED** | Row counts unchanged (33 messages, 28 saves, 30 profiles/settings, 5 conversations, 5 favorites, 3 friendships, 35 users). Exactly the 3 forwarded bodies cleared; all 30 ordinary bodies kept. |
| 3d | Compare function bodies, grants, policies, signatures | **VERIFIED (comparison) / BLOCKER (consequence)** | 37 shared signatures; **7 bodies identical, 30 differ**; 8 production-only signatures; grants/owners identical by construction. See 3e. |
| 3e | Accurate history reconciliation, no blind replay | **BLOCKED (owner decision)** | Production has **no** repository migration rows (its 6 rows are a different, legacy numbering). Replaying 0001–0008 would rewrite **30 live function bodies**; for 20 chat functions 0009+ immediately supersede them, but 10 non-chat functions (e.g. `geegle_verify_entry_password`, `geegle_search_users`, `geegle_send_friend_request`, `geegle_handle_new_user`) have no later repo definition. Whether production carries newer hotfixes cannot be decided from digests. Rollout is gated on per-function review. |
| 3f | Geegle-scoped rollout and rollback; backup covers data/storage/auth state | **IMPLEMENTED BUT UNVERIFIED** | `docs/run82/production-rollout.md`: preflight, per-file transactional apply with ledger insert, validation, function deploy, rollback by forward fix / Geegle-scoped restore, no full-project destructive restore. No production execution. |
| 4 | GUST/external HTML functional gameplay | **NOT VERIFIED** | Not revisited this session. 8.1 established only that `krillion.html` renders an initializing interface over HTTP. The `allow-scripts`+`allow-same-origin` warning, `file://` behaviour and gameplay remain unverified; no new claim is made. |
| 5 | Cloud saves — actual gameplay, cross-device | **NOT VERIFIED** | No game launched this session. Prior evidence is storage/RPC-level only. |
| 6 | Two-client Realtime, presence, unread 3-vs-2, six skipped suites | **NOT VERIFIED** | No second browser context or presence suite run this session. |
| 7 | Chat/moderation layout, long conversations, responsive | **NOT VERIFIED** | Attachment moderation is verified at API/DB level; layout, mobile widths, scrolling and the full action menu were not inspected in a browser. |
| 8 | Game/app information menus, ratings, notes, collections | **NOT VERIFIED** | Not exercised this session. |
| 9 | Appearance, startup animation, themes, tutorial | **NOT VERIFIED** | Not exercised this session. |
| 10 | Catalog integrity, artwork, wrappers, YouTube | **NOT VERIFIED** | Not recomputed this session. |
| 11 | Performance audit with real numbers | **NOT VERIFIED / NOT STARTED** | No measurement was produced, so no speed claim is made. The 7A reference numbers are quoted as reference only. |
| 12 | Independent audit replacing 7H | **PENDING** | Handoff written for a frozen candidate SHA; implementer does not self-certify. |
| 13 | Final gates and reports | **VERIFIED (automated only)** | typecheck 0; lint 0 errors/3 warnings; unit suite and notifications re-run (see report); attachments 98/0; rehearsal 25/25 both. Browser QA not run. |
| 14 | No production writes / no merge / no paid purchases | **VERIFIED** | Production touched read-only only (Supabase read-only SQL); no `db push`, no function deploy, no merge, no purchase. |

## Blockers requiring the owner

1. **Function-body drift decision (3e).** Review the 30 differing bodies before
   any replay of 0001–0008, or authorize a different reconciliation (e.g. mark
   0001–0008 applied after review, then apply 0009–0025). See the rollout doc.
2. **Production migration + function deployment** still require explicit
   authorization.
3. **Retention policy** for a release that keeps failing after the bounded
   backoff (operator requeue exists; no automatic abandonment).
4. **Production URL** confirmation (`geegle-com-av2k.onrender.com` reported
   live; `bartisawesome`/`geegle` reported suspended).
