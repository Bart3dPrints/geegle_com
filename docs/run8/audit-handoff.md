# Run 8 — independent audit handoff

The implementation session must not certify its own work. This file is the exact
brief for a separate audit pass. Fill in the candidate SHA below only after the
work is frozen, then hand this file to the auditor unchanged.

## Candidate

- Repository: `Bart3dPrints/geegle_com`
- Branch: `fix/run8-production-repair`
- Base: `main` @ `82320bf`
- Pull request: **#40** (draft) — "Run 8: Production Repair and Complete Verification"
- Candidate SHA: _record the pushed SHA here before auditing; do not audit a moving branch_
- Run 7H's report is **not** an approval. It audited `c924e63`, which contained
  only Run 7A, and returned FAIL/BLOCKED. Its verdict says nothing about this
  candidate.

## Setup the auditor needs

1. Fresh checkout, own directory, detached at the candidate SHA:
   `git worktree add ../run8-audit <SHA> && cd ../run8-audit && ln -s <main-checkout>/node_modules node_modules`
2. Isolated database (never production):
   ```bash
   mkdir -p ~/geegle-run8-audit-db/supabase
   cp supabase/config.jsonc ~/geegle-run8-audit-db/supabase/
   cp -R supabase/migrations ~/geegle-run8-audit-db/supabase/
   # change project_id and all ports in the copy so no container name collides
   cd ~/geegle-run8-audit-db && supabase start -x studio,imgproxy,edge-runtime,logflare,vector,supavisor,mailpit,pg-meta
   ```
   Export `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` from
   `supabase status -o env`. Never commit them.
3. Production builds for browser work must be built against the isolated stack:
   `VITE_SUPABASE_URL=… VITE_SUPABASE_ANON_KEY=… npm run build`, then
   `npx vite preview --host 127.0.0.1 --port 4xxx`.

## Commands to repeat

| Purpose | Command | Expected |
| --- | --- | --- |
| Typecheck | `npm run typecheck` | exit 0 |
| Lint | `npx eslint .` | 0 errors (3 pre-existing react-refresh warnings) |
| Unit tests | `bun test tests` | 437 pass, 7 skip, 0 fail |
| Build | `npm run build` | exit 0, entry ≈ 306 kB gzip |
| Migration chain | `supabase start` on a fresh volume | 23 migrations, 45 tables, `geegle_are_friends` EXECUTE true |
| Notifications | `bun scripts/qa/run7c-notifications-db.mjs` | 37 passed, 0 failed |
| Attachments | `bun scripts/qa/run7c-attachments-db.mjs` | 49 passed, 0 failed |
| Guest browser audit | `node scripts/qa/run8-browser-audit.mjs http://127.0.0.1:4xxx` | 15 passed, 0 failed |
| Authenticated audit | `node scripts/qa/run8-authenticated-audit.mjs http://127.0.0.1:4xxx` | 10 passed, 0 failed |
| Production schema probe | `node scripts/qa/run8-prod-probe.mjs` | read-only; 18/44 tables |

Counts are the implementation session's results. The auditor must reproduce
them rather than copy them; a mismatch is a finding.

## What to attack first

1. **False-pass hunting.** Every harness above exits non-zero when its check set
   is short. Try to make a check pass without doing the work: remove a selector
   from the DOM, run with the database stopped, point the audit at a build
   without Supabase configuration. A pass in any of those cases is a defect.
2. **The attachment release path (migration 0023).** Confirm that after unsend
   the object is still present until the Storage API delete runs, that the
   release row is written, that the object is gone afterwards, and that a
   previously minted signed URL stops resolving. Check that the uploader is the
   only account that can delete, and that no client can read
   `geegle_attachment_releases`.
3. **The information menu.** Open it on the first card, on a card near the top,
   on a card near the bottom, and at 390×844. It must stay fully inside the
   viewport, must never launch the game, and must close on Escape and outside
   click. Re-test 7H's D1 (duplicate Queue/Collections) and D2 (534 px overflow).
4. **Ratings.** Rate, reload, rate again, remove, and confirm the aggregate
   counts one rating per account. Try rating while signed out and while blocked.
5. **Notifications.** Two accounts, mark one/all/conversation, cross-account
   isolation, guest refusal. Then attempt to read another account's rows
   directly.
6. **Security.** RLS on every new table (particularly
   `geegle_attachment_releases`), SECURITY DEFINER `search_path`, grants on the
   new migration, and that no service key appears in the bundle.
7. **Regression.** Nothing removed by accident: catalog ids, favourites, saved
   server preferences after Bull-33's withdrawal, one navigation dock.

## Known limits to state honestly

- Production cannot be verified: the database is a Run 6-era schema, so every
  newer feature is expected to fail there until the migration is approved.
- The two older Render sites (`bartisawesome`, `geegle`) are suspended by the
  owner; only `geegle-com-av2k.onrender.com` is live.
- No cloud-save gameplay restoration, no two-client Realtime browser test, no
  performance re-measure and no physical Chromebook run were performed in the
  implementation session. Mark them NOT VERIFIED rather than assuming.

## Report format

PASS / FAIL / BLOCKED per item, each with the exact command, the observed
output, and a reproducer. Do not accept a claim that is only a code reading.
