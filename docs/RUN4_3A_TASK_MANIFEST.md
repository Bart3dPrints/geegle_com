# Run 4.3A task manifest

Persistent state for the Run 4.3A assignment. Update this file whenever a
workstream changes state; do not mark a row verified without a current command
or browser run that proves it.

Status vocabulary: NOT STARTED · IN PROGRESS · IMPLEMENTED BUT UNVERIFIED ·
VERIFIED (environment) · PARTIAL · BLOCKED (reason).

Branch: `feature/geegle-run4-3a` (do not replace). Pull request: **#25** (do not
merge). Checkpoint at the start of this continuation: `f66c9cd`. Detail lives
in `docs/RUN4_3A_VERIFICATION.md`.

## Baseline

- PR #23 is merged into `main`; its Run 4.1/4.2 changes are present.
- Local recovery stack (Supabase 55431–55434, app 5176) is the development and
  destructive-test environment. Production is never written without owner
  authorization.
- Current gates: 238 tests pass, typecheck pass, lint 0 errors, production build
  pass, database suite 12/12 sections, two-account messaging suite 30/30,
  background/shared-card suite 15/15, storage suite 15/15, forward-privacy 14/14,
  concurrency 13/13, recovery integration and final chain 0001→0019 (0017 Run 4.3B, 0018 Run 5).

## Workstreams

| # | Requirement | State | Evidence / next step |
|---|---|---|---|
| 2 | Preserve completed work | VERIFIED | Landing 16/16, chat layout 18/18, blocked list, profiles, Feedback rename, migration docs; suite rerun |
| 3 | Profiles (screens, avatars, aliases, search formatting, username change) | VERIFIED (local browser + DB) | `ProfileView`, `Avatar`, `Friends`, Chat author/DM names, `Avatar`; `geegle_change_username` preserves UUID; browser sign-in with new handle and old-handle refusal |
| 4 | Account switching | VERIFIED (local browser) | Refresh-token-only saved accounts; Add another account; full-page reload isolates caches/subscriptions/presence/cloud saves; active account marked |
| 5 | Active sessions + login notifications | VERIFIED (local browser + DB) | Caller-scoped session list, browser/device/last-seen, login trigger notification; no remote sign-out |
| 6 | Management dashboard | IMPLEMENTED + SERVER-VERIFIED; production grants BLOCKED | Search, restriction, clear, friendship removal, deletion confirmation, feedback/report review, audit; DB section 10; needs owner-confirmed Bart/Bart1 UUIDs |
| 7 | Blocking | VERIFIED | Independent public/group display prefs; server refuses requests/DMs; both directions tested |
| 8 | Chat ambient + personal public background | VERIFIED (browser + DB) | Public room saved `#3b0764`, computed `rgb(59, 7, 100)`, survived reload; second account had no layer; screenshots in `docs/evidence/run43a/` |
| 9 | Messaging completion | VERIFIED | All earlier items plus Run 4.3B's exact game-card contract rendered in public, DM and group threads; card opens `/games/clslope.html?...geegle_game=clslope`; 15/15 browser checks |
| 10 | Receipts | VERIFIED (two accounts) | Sending/Sent/Delivered/Seen/failed-retry; recipient-written rows; Seen appears only after real view; no timers |
| 11 | Edit/unsend | VERIFIED (DB + code) | No unsent placeholder; body/preview destruction; one-hour server window; Edited indicator |
| 12 | 72-hour retention + pagination | VERIFIED (DB + tests) | Public filter/purge, saved/pin/reply refusal, latest-page + upward pagination, DM/group separators only |
| 13 | Groups | VERIFIED (browser + DB) | Icons, member search, invitation card, acceptance creates membership, repeated/declined/revoked/expired handling |
| 14 | Notification centre | VERIFIED (browser + DB) | Left of Chat; all categories; navigation, read state, filter, mark-all, mute/DND/previews; DND does not stop delivery |
| 15 | Feedback + server reports | VERIFIED (local) | Report form, rate limit, manager review/resolve, audit; no routing changes |
| 16 | Deleted recovery | VERIFIED (final chain) | 30-day expiry, Restore/Permanent delete, ownership/withdrawal; 4.3B notes/layouts/collections listed and restored through the same RPCs; `run43a-recovery-integration.sql` passes |
| 17 | External applications | PRESERVED (decision) | GUST review, no unreviewed HTML in authenticated origin, no selfbot/token paths, catalogue and server controls kept |
| 18 | Outstanding Run 4 gaps | PARTIAL | Presence collapse/recovery verified; uploaded backgrounds 15/15 with signed URLs; palette cache measured (1 pixel read per URL); forwarding after departure/blocking 14/14; external-player failure handling unreachable in this environment (documented limitation) |
| 19 | Database/deployment | LOCAL + CHAIN VERIFIED; production BLOCKED | Final allocation: 0015/0016 4.3A, **0017 4.3B**, **0018 Run 5**, 0019 cleanup — all applied to `geegle_chain_final`; production needs approval, backup and pg_cron; Cloudflare logs missing |
| 20 | Theme + tutorial hooks | PARTIAL | Theme tokens on new surfaces; stable `data-tutorial` hooks added including chat sidebar and composer; tutorial engine is Run 4.3C |
| 21 | Final verification | PARTIAL | Fresh tests/typecheck/lint/build, DB, messaging 30, background+share 15, storage 15, privacy 14, concurrency 13 and recovery integration pass; ES256 JWKS fixed, authenticated Realtime delivery blocked by the shared 1.9 GB VM; grants and Cloudflare remain owner actions |

## Blockers

- Production migrations 0009–0016 require explicit owner approval and a verified
  backup. No production write has been made.
- Bart/Bart1 permanent UUIDs are unconfirmed, so no production management grant
  exists.
- The local recovery stack has no Realtime container; live `postgres_changes`
  tests cannot run here.
- Cloudflare deployment logs/configuration are unavailable.
- Game-card payload sharing needs the Run 4.3B contract.
