# Run 8.1 — independent audit handoff

The implementation session must not certify its own work. Fill in the candidate
SHA only after the work is frozen, then hand this file to the auditor unchanged.

## Candidate

- Repository: `Bart3dPrints/geegle_com`
- Branch: `fix/run8-production-repair`
- Base: `main` @ `82320bf`
- Pull request: **#40** (draft) — "Run 8: Production Repair and Complete Verification"
- Candidate SHA: **`87d45ee05cf85d289ebc1eb4ac87b6ffd3251e2d`** — the commit that
  carries every code, migration, test and report change. This handoff file was
  filled in by a docs-only commit afterwards; audit `87d45ee`, not the branch
  tip, so the target cannot move under you.
- Supersedes `docs/run8/audit-handoff.md` (that one audited `3a919fc`).

## Setup

1. Detached worktree at the candidate SHA, own directory, `node_modules`
   symlinked from the main checkout.
2. Isolated database; never production. `supabase start` in a private project
   directory (own `project_id`, own ports), then
   `supabase functions serve release-attachment --no-verify-jwt --env-file <file>`
   where the env file sets `SUPABASE_URL=http://host.docker.internal:<port>` and
   the anon/service keys. The function must be reachable at
   `/functions/v1/release-attachment`; the attachment harness depends on it.
3. Browser work must use a production build made against the isolated stack:
   `VITE_SUPABASE_URL=… VITE_SUPABASE_ANON_KEY=… npm run build` then
   `npx vite preview --host 127.0.0.1 --port 4xxx`.

## Commands and expected results

Counts below are the implementation session's; reproduce them rather than copy
them. A mismatch is a finding.

| Purpose | Command | Expected |
| --- | --- | --- |
| Typecheck | `npm run typecheck` | exit 0 |
| Lint | `npx eslint .` | 0 errors, 3 warnings |
| Unit tests | `bun test tests` | 444 tests, 438 pass, 6 skip, 0 fail |
| Build | `npm run build` | exit 0, entry ≈ 306 kB gzip |
| Attachments + moderation | `bun scripts/qa/run7c-attachments-db.mjs` | 77 passed, 0 failed |
| Notifications | `bun scripts/qa/run7c-notifications-db.mjs` | 37 passed, 0 failed |
| Rehearsal fixture | apply `scripts/qa/run81-prod-fixture.sql` to an empty `public` | 18 geegle tables, 6 history rows |
| Rehearsal chain | apply `supabase/migrations/*.sql` in order | 24/24 exit 0 |
| Rehearsed schema | `scripts/qa/run81-schema-fingerprint.sql` | 789 lines, matches clean install except one cosmetic parenthesis |

## Attack list

1. **False passes.** Stop the database, point the harness at a build with no
   Supabase config, delete the function, and remove a selector. Any "pass" in
   those states is a defect. The harnesses must exit non-zero on a short check
   set.
2. **`0024` and the release function.** Confirm the queue row is pending before
   the delete and released after; that the object is gone by service-role HEAD;
   that a previously minted signed URL returns 400; that a stranger gets 403
   from the function and 400 from the queue/completion RPCs; that the manager
   cannot delete directly through Storage (the policy must stay closed); that a
   replay returns `already: true` and does not recreate the object; that a
   failure increments `attempts` and keeps the row retryable; that `last_error`
   is bounded.
3. **Privilege.** No service key in `dist/`. `geegle_attachment_releases` has no
   grants to `anon`/`authenticated`. `geegle_pending_attachment_releases`
   returns only the caller's rows (or all rows for a manager). Every new
   SECURITY DEFINER function sets `search_path`.
4. **Moderation.** `geegle_manager_unsend_message` refuses a non-manager, refuses
   the author's own message, and is idempotent on an already-moderated row.
5. **Rehearsal honesty.** Rebuild the fixture and repeat §3 of
   `docs/run81/run81-report.md`: 18→45 tables, 0 failed files, data fingerprint
   change explained solely by the 0009 forward purge and regenerated save
   revisions. Try to make the chain lose a favourite, setting or save payload.
6. **Regression.** Catalog ids, favourites, saved server preferences, one
   navigation dock, the information menu position, guest refusal paths.

## Known limits to state honestly

- Production is untouched and still a Run 6-era schema until the owner
  authorizes §7 of the report; every newer feature is expected to fail there.
- The GUST launchers were observed over HTTP only; `file://` could not be
  exercised by the browser tool.
- No cloud-save gameplay restoration, two-client Realtime browser session,
  presence/typing UI check, responsiveness pass or performance measurement was
  performed in this pass.
- The production project also hosts an unrelated client-site app; any
  reconciliation must be scoped to `geegle_*`.

## Report format

PASS / FAIL / BLOCKED per item, with the exact command, the observed output and a
reproducer. A claim supported only by reading code is not a pass.
