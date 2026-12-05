# Run 10A — database, security and final integration

Date: **3 December 2026**. Production was inspected **read-only**; no migration,
deployment, merge to main or production write was performed.

> **Run 10A.1 update (3 December 2026).** The current evidence is
> `docs/run10/A1/REPORT.md` and `docs/run10/A1/verification.md`. Presence,
> attachment concurrency, real Storage failure, unattended release, API-level
> isolation and the manager dialog were subsequently run on this branch; the
> chain is now `0001`–`0028`. Where this report's §9 matrix says “not re-run”
> or “IMPLEMENTED BUT UNVERIFIED”, the A1 documents supersede it.

## 1. Branch and integration state

| Item | Value |
|---|---|
| Release branch | `run9/complete` (PR #43) |
| Initial shared base | `cc2a1d8ad19f8a37e4b8b4347899d0a5e4b59059` (`run10/shared-base`) |
| Worker branch integrated | `run10/player-cloud-saves` `2630fdf` (merge `dceaacc`; branch later advanced to `a252385` with docs only) |
| Main merged | `b136537` (PR #45 Firebase, PR #46 Cloudflare) on top of `6e175ef` (PR #44) |
| Integration merges | `d47ce40` (cloud saves) and `81db929` (main hosting, PR #45/#46) |

The branch preserves the PR #44 player/history work, the minimal player,
interactive backgrounds, startup preference, Xylora removal, browser history
fixes, the local HTML build, external-application repairs, the Run 8 migrations
`0023`–`0025`, and the owner's later save-menu commits. Worker B
(`run10/social-completion`) and worker D
(`run10/library-appearance-performance`) were published after this candidate; they
are deliberately unintegrated and need a separate pass. See §7.

## 2. Verification performed on the merged candidate

| Check | Command | Result |
|---|---|---|
| Typecheck | `bun run typecheck` | **0 errors** |
| Lint | `bun run lint` | **0 errors**, 3 pre-existing fast-refresh warnings |
| Unit tests | `bun test tests` | **481 pass, 0 fail**, 69 files, 8,106 assertions |
| Build | `bun run build` | exit 0; entry **319.61 kB gzip** (`index-CuNLPYew.js`) |
| Offline build | `bun run build:offline` | exit 0 |
| Local build | `bun run build:local` | exit 0; classic-script rewrite applied |
| EmulatorJS wrappers | `node scripts/apply-emulator-save-location.mjs --check` | **911 set, 0 to change**, 2,849 scanned |
| Migration matrix + backup/rollback | `bash scripts/run10/rehearsal.sh` | **15/15 PASS**, exit 0 |
| Storage content round-trip | `bash scripts/run10/storage-rehearsal.sh` | **8/8 PASS**, exit 0 |
| Security audit | `scripts/run10/security-audit.sql` | **15/15 PASS**, 0 FAIL |
| Attachment queue | `scripts/run10/attachments-db.sql` | **10/10 PASS**, 0 FAIL |
| Compatibility gate, today's production | `node scripts/run10/check-schema-compat.mjs --catalog docs/run10/production-catalog.json` | **FAIL: 45 missing functions + 1 signature mismatch** (expected; proves the order) |
| Compatibility gate, upgraded schema | same, `docs/run10/upgraded-catalog.json` | **PASS** (48/48 functions) |
| Firebase workflow install | `npm ci --ignore-scripts --dry-run` | exit 0; lockfile in sync |

The 481 tests include the merged Run 10C suite and C.1's ten game-wrapper
regressions. The six presence requirements were re-run as browser checks in Run
10A.1 (16/16 realtime checks); see `docs/run10/A1/verification.md`.

## 3. Database and security work

- Production was re-read read-only; counts still match (18 Geegle tables,
  37 Geegle functions, 68 policies, 6 legacy ledger rows, one Geegle bucket).
- All 37 production function identities were compared with the `0001`–`0028`
  outcome: 36 signatures match, 19 bodies identical after normalization, 1
  comment-only difference, 15 replaced by later migrations, 1 documented
  entry-gate hotfix, 1 superseded signature (`geegle_chat_send`, old forms
  dropped by `0016`). Detail: `database-reconciliation.md`.
- **`0026_geegle_run10_function_privileges.sql`** now removes PUBLIC/anon
  EXECUTE **while preserving each function's real authenticated privilege**. An
  earlier draft granted `authenticated` everywhere, which silently undid the
  `0017`/`0018`/`0019`/`0021` revokes on `geegle_purge_expired_*`,
  `geegle_snapshot_set_window` and `geegle_release_attachment`. The audit caught
  this; the regression is fixed and proved:
  `geegle_purge_expired_deleted()` as an ordinary authenticated account now
  returns `ERROR: permission denied for function geegle_purge_expired_deleted`.
- After `0026`: 0 functions executable by PUBLIC, exactly 3 by `anon` (entry
  gate, visitor count, signup confirmation), and the service-only set is closed
  to authenticated. The migration verifies all four invariants inside its own
  transaction.
- **`0029_geegle_attachment_release_claim.sql`** adds the service-only atomic
  claim used by the unattended release worker, refuses reuse of a path whose
  release is pending, and explicitly repairs stale service-only grants from a
  previously hand-patched database. It is covered by the 16/16 security audit
  and the 28-migration rehearsal.
- **`0030_geegle_run10a1_hardening.sql`** closes four trigger-only functions
  still executable by `authenticated`, requires a non-empty moderation reason
  in `geegle_manager_unsend_message`, and adds a catalog-derived trigger check
  to the security audit. Red/green evidence is in
  `/tmp/run10a1-0028-audit-red.log` and `/tmp/run10a1-0028-audit-green.log`.
- Backup/restore/rollback are rehearsed end to end: clean install,
  production-shaped upgrade with 30 users/33 messages, six legacy ledger rows,
  fingerprint-identical restore, a controlled failing migration that changes
  nothing, and rollback after a **committed** defect that **writes its migration
  ledger row**. The ledger repair is part of `restore.sh`.
- Storage bytes round-trip byte-for-byte. The one production-only redundant
  index is documented, not dropped.

## 4. Attachment backend

The 10 database checks call the **real** author unsend RPC
(`geegle_chat_unsend`) and the **real** manager-removal RPC
(`geegle_manager_unsend_message`), not direct table updates:

1. a live message's object cannot be queued;
2. the author unsend queues exactly one row;
3. the manager path queues exactly one row and does not duplicate the author's;
4. a false "object is gone" claim is refused while the storage row exists;
5. a release is accepted only when the object is genuinely absent;
6. a failure applies backoff and hides that row from the ordinary account;
7. retries are bounded at six hours (13 failures);
8. the backlog is manager-only; ordinary accounts cannot requeue;
9. a manager requeue makes the row due again.

Run 10A.1 later verified the two-session race (42 checks), the genuine
storage-listing failure (20 checks), unattended cleanup and the manager dialog
(25 browser checks); see `docs/run10/A1/verification.md`. The isolated QA
`supabase_realtime` publication had to be repaired to its intended table list
before chat `postgres_changes` would deliver the manager update; that is a test
environment repair, not a production change. The candidate edge function was
exercised from source on an isolated container; it was not deployed.

## 5. Production compatibility and hosting

- The frontend calls **48 RPCs**. Today's production exposes 37 Geegle functions,
  so **45 required names are absent** and one more is incompatible: the frontend
  sends three parameters to `geegle_chat_send`, while production still has only
  the two-parameter form. That is **46 incompatible dependencies**; deploying the
  frontend first would break chat, notifications, collections, ratings and saves.
- The gate checks names, tables and the literal argument count of **every** RPC
  call site. A call that does not match an overload fails unless the catalog
  explicitly lists that arity as a documented legacy fallback; only the
  two-argument `geegle_chat_send` retry is listed. It cannot see columns or
  dynamic argument objects, so it is a dependency gate, not a full API contract.
- Runtime fallbacks remain: cloud saves handle a missing `epoch` column and
  snapshot tables, library loads suppress missing-schema errors, and chat keeps
  a two-argument legacy send fallback.
- Main now contains Firebase Hosting (`firebase.json`, project `claink-a736f`)
  and Cloudflare static assets (`wrangler.jsonc`, `dist`, SPA fallback). The
  Firebase workflow installs with `npm ci`; the committed lockfile passes a
  dry-run. Its actual deployment needs the repository's
  `FIREBASE_SERVICE_ACCOUNT_CLAINK_A736F` and `VITE_SUPABASE_*` secrets and was
  **not run**. No check was disabled. The Worker config has no build step of its
  own; it serves an existing `dist`.
- The deployed origin is `https://bartisawesome.livops.app`; the source has no
  hardcoded host. That deployment serves a bundle older than this branch and
  still contains Xylora; no deployment was attempted.
- **CI state at the time of writing** (3 December 2026, 21:30 UTC): on the final
  head `d5ceed4`, Cloudflare Pages is **IN_PROGRESS**, Vercel and Vercel Preview
  Comments are **SUCCESS**, and the PR is **MERGEABLE / UNSTABLE** while checks
  run. On the previous head `acf7b9f`, Cloudflare Pages **FAILED**, Workers
  Builds `geeglecom` **FAILED**, and the unrelated `manhasset-instructure`
  Worker **FAILED**. On `main` `b136537`, Workers `geeglecom` **SUCCEEDED** and
  Pages **FAILED**. The repository build is green without secrets and the new
  `wrangler.jsonc` passes `wrangler deploy --dry-run`, so the Pages cause needs
  the Cloudflare dashboard log. No check was disabled.

## 6. Authentication and isolation

- The isolated stack and two disposable accounts are present; `0026` is applied
  there and the migration chain was rebuilt during the rehearsal.
- The security audit's live block proves account A reads its own save and not
  account B's, a non-manager is refused by the manager RPC, and `anon` cannot
  read Geegle tables.
- Run 10A.1 re-ran the six presence behaviours against this candidate: **16
  PASS, 0 FAIL** (two disposable accounts, real browser, not the Run 9.2
  result). No production account was used.

## 7. Integration

- `run10/player-cloud-saves` is merged through `2630fdf` (merge `dceaacc`). It
  adds the `save-state-location: browser` fix to **911 EmulatorJS wrappers**
  (0 left to change), the auth-scoped storage shim, two authenticated
  gameplay-save fixes with ten red-green tests, and captured Chromium evidence
  for the applications and the two-account save round trip. Its handoff states
  what remains **not verified**: a game-written battery save, a representative
  IndexedDB save, and the full save-management UI against two accounts.
- `run10/social-completion` (head `1c64368`) and
  `run10/library-appearance-performance` (observed at `66e8926`, still active) exist on origin but are
  deliberately not merged. B's migration `0026_geegle_run10_social_integrity`
  collides with this candidate's `0026` and reopens
  `geegle_require_moderation_reader` to `authenticated`; D is frontend-only.
  Their handoff is documented in `docs/run10/A1/remaining-gates.md`.
- PR #40 remains a **draft** and `DIRTY`; its Run 8 work is already represented
  through the Run 8 migrations and merged history.
- PR #25 (Run 4.3A) and #27 (Run 4.3B) remain open and `DIRTY`. Run 10A.1
  reviewed their unique commits against this candidate; no missing Run 10A
  backend, migration or security change was found. Their UI deltas belong to
  worker D. Do not merge them, and do not close them without the owner.

## 8. Deployment order (owner-authorized)

1. Approve the schema change and a maintenance window.
2. Geegle-scoped backup + isolated restore proof (`backup-restore.md`).
3. Apply `0001`–`0028`, one file per transaction with ledger rows.
4. Provision `geegle-chat-attachments`, then deploy `release-attachment`.
5. Run `security-audit.sql` and the compatibility gate against the upgraded
   catalog.
6. Deploy the frontend (Firebase, Cloudflare or the current host); verify the
   bundle hash changed from `index-D-neWgvk.js`.
7. Re-run guest and two-account acceptance on `bartisawesome.livops.app`.

## 9. Status matrix

| Requirement | Status |
|---|---|
| Shared base, conflict resolution, typecheck/build, publish | **VERIFIED** (`cc2a1d8`; later merges on the same branch) |
| Preserve PR #44 / Run 9 / Run 8 / owner save work | **VERIFIED** by merge content, tests and migrations |
| Worker integration | **VERIFIED** for `run10/player-cloud-saves` through `2630fdf` (merge `dceaacc`; later `a252385` is docs only); B `1c64368` and D `66e8926` exist but are deliberately unintegrated (B's migration `0026` collides) |
| Authenticated QA with disposable accounts | **VERIFIED**; A1 ran presence, API isolation, attachment races and the manager dialog |
| Production reconciliation of 37 functions | **VERIFIED** read-only |
| Production-specific hotfix preserved | **VERIFIED** (`geegle_verify_entry_password`) |
| Function privilege model | **VERIFIED** (15/15 audit; purge exploit refused) |
| Backup/restore/rollback tooling | **VERIFIED** in isolation (15/15 + 8/8) |
| Controlled failure + committed-defect rollback with ledger | **VERIFIED** in isolation |
| Migration matrix (clean, prod-shaped, data, legacy, failure, rollback) | **VERIFIED** (28/28, 15/15) |
| Attachment completion/backoff/requeue/real RPC paths | **VERIFIED** at database level (10/10); A1 adds 42 race checks, 20 outage checks and 25 manager-dialog checks |
| Frontend/schema compatibility guard | **VERIFIED** for names, tables and literal argument counts (fails on production with 46 incompatibilities, passes on upgrade); columns/dynamic params not covered |
| Security: grants, RLS, definer paths, storage-policy catalog, save-read/manager/anon behavior | **VERIFIED** (16/16); A1 adds 63 real-API/Storage isolation checks including expired sessions |
| Firebase deployment | **IMPLEMENTED BUT UNVERIFIED** (config inspected, install dry-run; the workflow now runs the production-env gate, but secrets/hosted deploy were not exercised) |
| Cloudflare Pages / Workers Builds | **FAILED** at `acf7b9f` and Pages on `main`; **IN_PROGRESS** at final `d5ceed4` when recorded. Workers `geeglecom` succeeded on main, failed at `acf7b9f`, no run yet at `d5ceed4`. Dashboard owner action |
| Production migration / deployment | **BLOCKED** — owner authorization required; intentionally not executed |

## 10. Final verdict

The branch is a coherent, tested release candidate for the database, security,
player and cloud-save scope of Run 10. Run 10A.1 completed the outstanding
presence, attachment-race, storage-outage, unattended-release, isolation and
manager-dialog verification and integrated C's verified handoff. It is still not
a complete Run 10 delivery: B and D exist on origin but are deliberately
unintegrated, and no production change is authorized. Merge readiness of PR #43
depends on the owner accepting migrations `0001`–`0028` and the remaining
hosting/merge gates. See `docs/run10/A1/remaining-gates.md`.
