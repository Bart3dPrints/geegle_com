# Run 4.3A task manifest

Persistent state for the Run 4.3A assignment. Update this file whenever a
workstream changes state; do not mark a row verified without a current command
or browser run that proves it.

Status vocabulary: NOT STARTED · IN PROGRESS · IMPLEMENTED BUT UNVERIFIED ·
VERIFIED (environment) · PARTIAL · BLOCKED (reason).

Branch: `feature/geegle-run4-3a`, based on `origin/main` (`cf95827`, PR #23
merged). Pull request: not opened in this session; never auto-merged.
Current detail lives in `docs/RUN4_3A_VERIFICATION.md`.

## Baseline established before changes

- PR #23 is merged into `main`; its Run 4.1/4.2 changes are present.
- `bun test tests` on the branch base: 204 passing before this run.
- Local recovery stack (Supabase at 55432/55431/55433/55434, app at 5176) is
  the development and destructive-test environment. Production is never
  written without owner authorization.

## Workstreams

| # | Requirement | State | Evidence / next step |
|---|---|---|---|
| 2 | Independent landing appearance | VERIFIED (local browser, 16/16) | `src/landing/appearance.ts` `landingPalette`, `landing.css`, `App.tsx` surface dataset, `tests/landing-isolation.test.mjs`, `scripts/qa/run43a-landing-isolation.mjs` |
| 3 | GUST reference review / integration decision | VERIFIED — keep external proxy | `docs/run4_3a/GUST_REVIEW.md` |
| 4 | Production migration reconciliation + deployment runbook | VERIFIED (runbook) / production apply BLOCKED | inspect production/isolated schema; `docs/run4_3a/MIGRATION_RECONCILIATION.md` |
| 4b | Cloudflare Pages/Workers failure investigation | BLOCKED (no config/logs) | requires access to deployment logs |
| 5 | Account switching | NOT STARTED | |
| 6 | Profiles (avatar, alias, bio, username change, search) | PARTIAL — alias/bio/avatar/search VERIFIED; username change BLOCKED (auth email mapping) | |
| 7 | Active sessions list + new-session notification | NOT STARTED | |
| 8 | Protected management capabilities | PARTIAL / BLOCKED (no owner grant) | owner authorization required for production privileges |
| 9 | Blocking improvements | VERIFIED (browser + server) | |
| 10 | Full-screen Chat redesign + resizable sidebar | VERIFIED (18/18 browser checks) | |
| 11 | Chat-wide ambient + PM backgrounds + public-chat colour | PARTIAL (existing PM backgrounds) | verify uploads, readability, reduced motion, palette cache |
| 12 | Replies, reactions, pins, saved, copy, mentions, typing, jump, read/unread, unread filter | NOT STARTED | |
| 13 | One-to-one delivery/read receipts | NOT STARTED | |
| 14 | Edit within one hour + unsend | IMPLEMENTED (0009), UNVERIFIED this run | |
| 15 | 72-hour public retention + pagination | NOT STARTED | |
| 16 | Date/time separators | VERIFIED (browser + 7 unit tests) | |
| 17 | Group icons, member search, invitation acceptance | NOT STARTED | |
| 18 | Notification centre | NOT STARTED | |
| 19 | Feedback rename + server reports | PARTIAL — rename verified; report centre absent | |
| 20 | Deleted tab with 30-day recovery | NOT STARTED | |
| 21 | Site-wide theme requirements for new surfaces | IN PROGRESS | new surfaces must be checked in dark and light |
| 22 | Tutorial registration for new features | NOT STARTED | final tutorial system is Run 4.3C |
| 23 | Outstanding Run 4 verification gaps | NOT STARTED | |
| 24 | Full test/typecheck/lint/build/browser evidence | PARTIAL — 226 tests, typecheck, lint, 3 browser harnesses | |

## Blockers

- Production migrations 0009–0014 (and any new ones) are not authorized to
  apply. Reconciliation is prepared as a runbook only.
- The isolated hosted project `wkdlsaydqyymynoipmhl` still lacks the social and
  chat schema; local recovery is used for functional verification.
- No management privileges are assigned. Bart/Bart1 UUIDs must be confirmed by
  the owner before any production grant.
