# Run 10A — database, security and final integration

Date: **3 December 2026**. Production was inspected **read-only**; no migration,
deployment, merge or production write was performed.

## 1. Branch and shared base

| Item | Value |
|---|---|
| Release branch | `run9/complete` (PR #43) |
| Shared base published first | `cc2a1d8ad19f8a37e4b8b4347899d0a5e4b59059` (`run10/shared-base`) |
| Base content | `run9/complete` at `740e839` merged with `origin/main` `6e175ef` (PR #44), conflict-free |
| PR #43 state after the base | open, **MERGEABLE**, checks pending |

The merge preserved the merged PR #44 player/history work, the minimal player,
interactive backgrounds, startup preference, Xylora removal, local HTML build,
external-app repairs and the Run 8 migrations `0023`–`0025`. Two uncommitted
Run 9.2 files (offline `public/` prefix resolution) were completed and committed
as part of the base; `build:local` is unchanged by them.

Workers B, C and D never published `run10/social-completion`,
`run10/player-cloud-saves` or `run10/library-appearance-performance` to the
remote. Their work could not be integrated because it does not exist; see §7.

## 2. Verification performed in this run

Every command was run from `.run9` on this branch, against the isolated Docker
stack. No test was weakened or skipped.

| Check | Command | Result |
|---|---|---|
| Typecheck | `bun run typecheck` | **0 errors** |
| Lint | `bun run lint` | **0 errors**, 3 pre-existing fast-refresh warnings |
| Unit tests | `bun test tests` | **464 pass, 0 fail**, 8,088 assertions, 66 files |
| Build | `bun run build` | exit 0; entry **319.25 kB gzip** |
| Offline build | `bun run build:offline` | exit 0; `Geegle-offline.html` **1.56 MB** |
| Local build | `bun run build:local` | exit 0 |
| Migration matrix + backup/rollback | `bash scripts/run10/rehearsal.sh` | **15/15 PASS**, exit 0 |
| Storage content round-trip | `bash scripts/run10/storage-rehearsal.sh` | **8/8 PASS**, exit 0 |
| Security audit | `scripts/run10/security-audit.sql` | **14/14 PASS**, 0 FAIL |
| Attachment queue | `scripts/run10/attachments-db.sql` | **10/10 PASS**, 0 FAIL |
| Compatibility gate, today's production | `node scripts/run10/check-schema-compat.mjs --catalog docs/run10/production-catalog.json` | **FAIL, 45 missing functions** (expected; proves the deployment order) |
| Compatibility gate, upgraded schema | same, `docs/run10/upgraded-catalog.json` | **PASS** (48/48 functions, table dependency present) |

## 3. Database work

- Production re-read read-only; counts match the Run 9 record (18 Geegle tables,
  37 Geegle functions, 68 policies, 6 legacy ledger rows, one Geegle bucket).
- All 37 production function identities were compared programmatically with the
  `0001`–`0026` outcome: 36 signatures match, 19 bodies unchanged, 1 comment-only
  difference, 15 replaced by later migrations, 1 documented entry-gate hotfix,
  1 superseded signature (`geegle_chat_send`, old form dropped by `0016`).
  Full detail: `database-reconciliation.md`.
- **Migration `0026_geegle_run10_function_privileges.sql`** closes a real
  least-privilege regression: the chain had left 21 Geegle functions executable
  by `anon` through the implicit `PUBLIC` default. After `0026`, 0 are
  executable by `PUBLIC`, exactly 3 by `anon` (entry gate, visitor count, signup
  confirmation), and every client RPC remains executable by `authenticated`.
- Backup/restore/rollback are implemented as tools and rehearsed: clean install,
  production-shaped upgrade with existing users and messages, legacy ledger,
  fingerprint-identical restore, a controlled failing migration that changes
  nothing, and rollback after a **committed** defect. Storage object bytes are
  backed up and restored byte-for-byte.
- The one production-only redundant index is documented, not dropped.

## 4. Attachment backend

`attachments-db.sql` proves, against real rows and real storage rows:

1. a live message's object cannot be queued;
2. unsend queues exactly one release row;
3. a concurrent moderation path does not duplicate or resurrect it;
4. a false "object is gone" claim is refused while the object exists;
5. a release is accepted only when the object is genuinely absent;
6. a failure applies backoff and hides the row from the ordinary account;
7. retries are bounded at six hours (13 failures tested);
8. the backlog is manager-only; ordinary accounts cannot requeue;
9. a manager requeue makes the row due again.

Not verified: the edge function's storage-*listing* failure branch (cannot be
induced from SQL) and a browser click-through of the manager dialog on this
branch. `release-attachment` was not deployed.

## 5. Production compatibility

- The frontend depends on **48 RPCs**; today's production exposes 37 Geegle
  functions and 45 of the required RPCs are missing. Deploying this frontend
  before the schema would produce function-not-found errors in chat,
  notifications, collections, ratings and saves.
- The gate is now executable: it fails against the production catalog and passes
  against the upgraded catalog. Use it as a release gate in both directions.
- Existing runtime fallbacks remain: cloud saves handle a missing `epoch` column
  and missing snapshot tables (`src/lib/cloudSaves.ts`), library loads suppress
  missing-schema errors (`src/hooks/useLibraryCustomization.ts`), and chat keeps
  a two-argument legacy send fallback (`src/lib/chat.ts`).
- Active production references use `https://bartisawesome.livops.app`. The
  deployed bundle is older than this branch and still contains Xylora; no
  deployment was attempted.
- Cloudflare Pages/Workers Builds failures were not reproduced in this run; no
  check was disabled. The release artifact is a static Vite build and a Supabase
  edge function, neither of which is built by Cloudflare here.

## 6. Auth and isolation

- The local isolated stack and two disposable accounts are present; 0026 was
  applied to it.
- The security audit ran against the live QA database: account A reads its own
  save and not account B's; a non-manager is refused by the manager RPC; `anon`
  cannot read Geegle tables.
- The six presence tests were verified in Run 9.2 (6/6) and were **not re-run as
  browser tests in this run**. They remain verified from that evidence, not from
  this one.
- No production account was used.

## 7. Integration and older PRs

- `run10/social-completion`, `run10/player-cloud-saves` and
  `run10/library-appearance-performance` do not exist on `origin`. Nothing was
  fabricated or merged in their place.
- PR #40 is still a **draft** and `DIRTY`; its Run 8 work is already represented
  in this branch through the Run 8 migrations and the merged Run 9 history.
- PR #25 (Run 4.3A) and #27 (Run 4.3B) remain open and `DIRTY`. Their feature
  areas are present in this branch (profiles, messaging, notifications,
  collections, library customisation, saved views). Their unique commits were
  **not** reviewed line by line this run; do not close them without that review.

## 8. Deployment order (owner-authorized)

1. Approve the schema change and a maintenance window.
2. Geegle-scoped backup + isolated restore proof (`backup-restore.md`).
3. Apply `0001`–`0026` one file per transaction with ledger rows.
4. Provision `geegle-chat-attachments` (image messages stay unavailable without
   it), then deploy `release-attachment`.
5. Run `security-audit.sql` and the compatibility gate against the upgraded
   catalog.
6. Deploy the frontend; verify the bundle hash changed from `index-D-neWgvk.js`.
7. Re-run guest and two-account acceptance on `bartisawesome.livops.app`.

## 9. Status matrix

| Requirement | Status |
|---|---|
| Shared base, conflict resolution, typecheck/build, publish | **VERIFIED** (`cc2a1d8`; later commits on the same branch) |
| Preserve PR #44 / Run 9 / Run 8 work | **VERIFIED** by merge content, tests and migrations |
| Authenticated QA with disposable accounts | **VERIFIED** for RPC/DB isolation on the local stack; browser presence not re-run this run |
| Production reconciliation of 37 functions | **VERIFIED** read-only |
| Production-specific hotfix preserved | **VERIFIED** (`geegle_verify_entry_password`) |
| Backup/restore/rollback tooling | **VERIFIED** in isolation (15/15 + 8/8) |
| Controlled migration failure + rollback | **VERIFIED** in isolation |
| Migration matrix (clean, prod-shaped, data, legacy, failure, rollback) | **VERIFIED** (26/26, 15/15) |
| Attachment completion/backoff/requeue/concurrency | **VERIFIED** at database level (10/10); edge listing-failure branch **IMPLEMENTED BUT UNVERIFIED** |
| Frontend/schema compatibility guard | **VERIFIED** (fails on production, passes on upgrade) |
| Security: grants, RLS, definer paths, storage policies, isolation | **VERIFIED** (14/14) |
| Worker branch integration | **BLOCKED** — branches do not exist |
| Production migration / deployment | **BLOCKED** — owner authorization required; intentionally not executed |

## 10. Final verdict

The branch is a coherent, tested, production-compatible release candidate for the
**database and security** scope of Run 10. It is **not** a complete Run 10
delivery: the three worker branches were never published, and no production
change is authorized. Merge readiness of PR #43 depends on the owner accepting
the migration (including new `0026`) and the browser-level acceptance still
listed as unverified.
