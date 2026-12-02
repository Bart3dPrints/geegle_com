# Run 8.2 — independent audit handoff

The implementation session must not certify its own work. This file is written
after the code was frozen; audit the candidate below, not the branch tip.

## Candidate

- Repository: `Bart3dPrints/geegle_com`
- Branch: `fix/run8-production-repair`
- Base: `main` @ `82320bf`
- PR: **#40 (draft)**, "Run 8: Production Repair and Complete Verification"
- **Candidate SHA: `a935e7dbc4fdc625fafd5851984bb0bb81ded18b`**
  (code, migrations, tests and reports). This handoff is a docs-only commit on
  top; use the SHA above so the target cannot move.

Previous checkpoints: `90721b7` (8.1), `87d45ee` (8.1 code).

## Setup (isolated only; never production)

1. Detached worktree at `a935e7d`, own directory, `node_modules` symlinked from
   the main checkout.
2. Isolated stack in its own project directory (own `project_id`, own ports),
   `supabase start`, then
   `npx supabase functions serve release-attachment --no-verify-jwt`.
   The current CLI injects `SUPABASE_URL`/keys itself; `--env-file` entries with
   a `SUPABASE_` prefix are skipped. Confirm
   `POST /functions/v1/release-attachment` answers **401** without a session
   before trusting anything else.
3. Apply the attachments migration chain to the isolated database. `0025` is new:
   `docker exec -i <db> psql -U postgres -d postgres -v ON_ERROR_STOP=1 -f - < supabase/migrations/0025_...sql`

## Commands and results the implementer obtained

Reproduce, do not copy. A mismatch is a finding.

| Purpose | Command | Implementer result |
|---|---|---|
| Typecheck | `bun run typecheck` | exit 0 |
| Lint | `bun run lint` | 0 errors, 3 warnings |
| Unit suite | `bun test tests` | 444 tests, 438 pass, 6 skip, 0 fail |
| Attachments + moderation | `bun scripts/qa/run7c-attachments-db.mjs` | **98 passed, 0 failed, 0 skipped** |
| Notifications | `bun scripts/qa/run7c-notifications-db.mjs` | 37 passed, 0 failed |
| Build | `bun run build` | exit 0; 1,099.08 kB / 306.32 kB gzip |
| Rehearsal | `bash scripts/qa/run82-rehearsal.sh` | 25/25 on production-shaped **and** empty DB; unrelated objects unchanged; counts preserved |

The rehearsal needs the Supabase image's `auth`/`storage` schemas, which it
restores from the image's own `postgres` database (see `ensure_aux`).

## Attack list

1. **False passes.** Run the attachment harness with the edge function stopped,
   with the wrong `SUPABASE_URL`, and with `0025` reverted. Each must produce
   failures, not a smaller green run. Confirm the script exits non-zero when a
   check fails.
2. **Live message release.** Send an image, then as its author call
   `geegle_queue_attachment_release` (expect `attachment_in_use`), call
   `geegle_complete_attachment_release(path, null)` (must not be `released`, no
   ledger row), and `POST release-attachment` (expect **409**). `/storage`
   HEAD must still return 200.
3. **False completion.** After an unsend, call completion with no error while
   the object exists: expect `pending` + `object_still_present`, then release
   through the function and expect `released` only after a real delete.
4. **Trusted `released` row.** Re-upload an object at a released path and check
   both completion and the function reopen it rather than returning `already`.
5. **Backoff and operator recovery.** Fail once; the account queue must hide the
   row until `nextAttemptAt`, the manager backlog must show it, an ordinary
   account must not requeue, a manager must. Confirm attempts increment and the
   cap holds (30 s doubling, max 6 h).
6. **Path validation.** `../escape.png`, a path in another conversation's
   folder, and an unknown path must all be refused. A queued path whose first
   segment is not the row's conversation must get 403 from the function.
7. **Storage policy stayed closed.** There must be no manager SELECT policy on
   `storage.objects`; `0025` raises if one exists. A manager's direct Storage
   DELETE must still be refused.
8. **Moderator UI permission boundary.** An ordinary account must never see the
   menu item; a manager must. The server must reject a non-manager even when the
   call is made directly. Check the reason is required and recorded in
   `geegle_moderation_actions`.
9. **Rehearsal fidelity.** Inspect `run82-prod-fixture.sql`: it was built from a
   read-only production introspection. Confirm the 18 tables, 45 signatures,
   policies and legacy history rows, and that the fixture's synthetic accounts
   include 5 non-Geegle ones that receive no Geegle rows after the chain.
10. **Function drift.** Recompute the digest comparison (production read-only vs
    a `0001`–`0008`-only database). The implementer measured 37 shared
    signatures, 7 identical bodies, 30 differing, 8 production-only. Confirm the
    rollout document gates on this rather than authorizing a blind replay.

## Known limits (do not treat as passes)

- The edge function's listing-error branch is not executed by any test; it is
  verified by construction only.
- No concurrent unsend/moderation/retry load test was run.
- No browser click-through of the moderator dialog, no mobile/desktop layout
  review, no gameplay cloud-save test, no two-client Realtime/presence test, no
  catalog recount, no GUST gameplay, and **no performance measurement**.
- Production was read-only throughout: no migration, no function deploy, no
  merge.

## Audit status

No independent audit has been performed. An auditor agent was requested against
`a935e7d` on 2 December 2026 and the runtime rejected the spawn with
`freebuff_catalog_stale` ("This model list is out of date"), the same failure
recorded in Run 8.1. The implementer does not certify this work as audited; this
gate is **PENDING** until an independent session runs the checks above.
