# Run 10A.1 remaining gates

These are **owner actions or external blockers**, not claims that the local work
passed. Nothing here was enabled or deployed silently.

## 1. Production database and deployment — BLOCKED

Required authorization before any production change:

1. Approve a maintenance window and the schema change.
2. Take the Geegle-scoped backup and prove the isolated restore
   (`docs/run10/backup-restore.md`).
3. Apply `0001`–`0028` in order, one file per transaction with its ledger row.
   `0026` is the privilege migration; `0027` adds the service-only claim and the
   pending-release reuse refusal; `0028` closes the remaining trigger grants and
   requires a moderation reason. Skipping any is not acceptable.
4. Before deploying the frontend, confirm production's `supabase_realtime`
   publication still lists the five chat/social tables (`geegle_messages` with
   the 0014 column list, conversations, members, friend requests, friendships).
   The migrations only add tables when the platform-created publication already
   exists; the isolated QA stack had to be repaired by hand because its
   publication was created empty after migration. No production query was run
   in this pass.
5. Deploy `supabase/functions/release-attachment` **after** `0028`.
6. Run `scripts/run10/security-audit.sql` and the schema gate against the
   upgraded production catalog; verify the expiry purge is `403` for a normal
   account.
7. Deploy the frontend only after the gate passes; verify the bundle hash changed
   from `index-D-neWgvk.js` and re-run the guest/two-account acceptance on
   `bartisawesome.livops.app`.

No production migration, edge deployment, DNS change or account creation was
performed.

## 2. Unattended release schedule — OWNER ACTION, NOT ENABLED

Deploy the function, create a Vault secret for the service-role key, and add a
five-minute Supabase Cron HTTP job as described in `unattended-release.md`.
Confirm only `service_role` can execute `geegle_claim_attachment_releases`, then
watch the first runs and the manager backlog. Do not commit the key or schedule
it in a migration.

## 3. Cloudflare — BLOCKED ON DASHBOARD

At `65ce54e`, Cloudflare Pages, Workers `geeglecom` and the unrelated
`manhasset-instructure` Worker all report **failure**; Vercel passes. GitHub
exposes only “Build failed” and dashboard links, not the build log, so the cause
cannot be established from this environment. The owner should:

1. Open the Pages build `bf2dcded-af95-4da4-a517-fd9651a81c4c` and the Workers
   build `dfd75f52-1941-4f05-8722-3bf09ef1876c`; read the first failing command.
2. Confirm the configured build command is `npm ci && npm run build` (or the
   project’s Bun equivalent) and that `VITE_SUPABASE_URL` /
   `VITE_SUPABASE_ANON_KEY` are available at build time. The repository gate
   intentionally fails a bundle without them.
3. Confirm the Workers service name and assets directory: `wrangler.jsonc` uses
   name `geegle` and `./dist`, while the dashboard check is `geeglecom`. Align
   the dashboard configuration rather than renaming the repository Worker
   blindly.
4. Confirm the Pages project’s production branch and root directory. Do not
   disable either check to make the PR green.

Worker branches now exist on origin and are deliberately **not** merged into this
Run 10A PR. They need a separate integration pass:

- `run10/social-completion` — moved to
  `1c64368d8f3480fa19fac48a1514b54aa9d7d605` (`7553da2`, `1c64368` since the
  reviewed `6b83196`). It adds chat/presence/notification fixes and migration
  `0026_geegle_run10_social_integrity.sql`. That number **collides** with this
  candidate's `0026_geegle_run10_function_privileges.sql`. Renumber B after
  `0028`, verify its `geegle_purge_message_derivatives` trigger and ledger, and
  remove its `grant execute on geegle_require_moderation_reader() to
  authenticated` — `0027`/`0028` deliberately keep that helper service-only. Then run
  the 28-migration rehearsal, security audit and B's two-account suite.
- `run10/library-appearance-performance` — observed at
  `66e89262ea40f48bc9dd28ebd5b8a66c428f019c` and still moving (no migration).
  Review/rebase and run its appearance/tutorial tests against this candidate in
  its own PR; it is frontend-only.

Do not merge either branch silently into PR #43.

## 4. Firebase — IMPLEMENTED BUT UNVERIFIED

The workflow is valid and builds with the production gate, but it was not run.
Before expecting a deploy:

1. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` repository secrets to the
   intended project `oizdbkxnzwatytxcrvoo` (not the isolated QA project).
2. Confirm `FIREBASE_SERVICE_ACCOUNT_CLAINK_A736F` is present and belongs to
   project `claink-a736f`.
3. Merge/authorize first, then run **Deploy to Firebase Hosting** via
   `workflow_dispatch` and inspect the hosted bundle and a real sign-in. A green
   build alone is not hosted verification.

## 5. PR decisions — OWNER ONLY

- **PR #43**: keep as the one consolidated release PR; review the final head and
  merge only after the owner accepts the schema and hosting gates.
- **PR #25**: draft/conflicting; no missing backend change. Do not merge; close
  only with owner approval.
- **PR #27**: draft/conflicting; UI/library deltas belong to worker D. Do not
  merge; do not close without the owner.
- **PR #40**: draft/conflicting; zero unique commits against this candidate and
  its Run 8 backend changes are represented. Owner may close it; not closed here.

## 6. Scope limits and handoffs

- Worker C's verified handoff (`2630fdf`) is integrated at `dceaacc`; C later
  advanced to `a252385` with docs/evidence-only commits, not new code. Its own
  remaining verification limits are listed in `docs/run10c1/HANDOFF.md`.
- Worker B (social) and worker D (library/appearance) have published branches,
  but their features were not taken over or claimed as integrated. The exact B
  migration/grant collision is above.
- The manager dialog was exercised at 1440×900 only. A 390×844/1366×768 visual
  pass remains a frontend acceptance item, not a backend failure.
- A reader deliberately scrolled up keeps their position and gets a badge; the
  moderated message is replaced on the next thread load, not in place. This is a
  UI design limitation, not covered by the manager acceptance check.
- The local app’s edge endpoint served the earlier function bundle; the candidate
  worker code was tested separately from source. Re-test the deployed function
  on the hosted origin after deployment.
- The schema gate covers RPC names, table names and literal argument counts; it
  does not prove column-level or dynamically-shaped RPC compatibility. This is
  unchanged from Run 10A.
- Production Cloudflare/Firebase logs and the Supabase dashboard were not
  available; no hosted result is claimed.
