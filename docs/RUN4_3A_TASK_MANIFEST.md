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
- Current gates: 233 tests pass, typecheck pass, lint 0 errors, production build
  pass, database suite 12/12 sections pass, two-account browser suite 30/30.

## Workstreams

| # | Requirement | State | Evidence / next step |
|---|---|---|---|
| 2 | Preserve completed work | VERIFIED | Landing 16/16, chat layout 18/18, blocked list, profiles, Feedback rename, migration docs; suite rerun |
| 3 | Profiles (screens, avatars, aliases, search formatting, username change) | VERIFIED (local browser + DB) | `ProfileView`, `Avatar`, `Friends`, Chat author/DM names, `Avatar`; `geegle_change_username` preserves UUID; browser sign-in with new handle and old-handle refusal |
| 4 | Account switching | VERIFIED (local browser) | Refresh-token-only saved accounts; Add another account; full-page reload isolates caches/subscriptions/presence/cloud saves; active account marked |
| 5 | Active sessions + login notifications | VERIFIED (local browser + DB) | Caller-scoped session list, browser/device/last-seen, login trigger notification; no remote sign-out |
| 6 | Management dashboard | IMPLEMENTED + SERVER-VERIFIED; production grants BLOCKED | Search, restriction, clear, friendship removal, deletion confirmation, feedback/report review, audit; DB section 10; needs owner-confirmed Bart/Bart1 UUIDs |
| 7 | Blocking | VERIFIED | Independent public/group display prefs; server refuses requests/DMs; both directions tested |
| 8 | Chat ambient + personal public background | IMPLEMENTED; public UI browser check pending | Whole-surface ambient retained; public rooms now store a per-account background (SQL + client); DB isolation test passes; new public UI not photographed |
| 9 | Messaging completion | VERIFIED except game cards | Replies/reactions/pins/saved/copy/mentions/typing/jump/read-unread/mute/search scope; game-card payloads await Run 4.3B |
| 10 | Receipts | VERIFIED (two accounts) | Sending/Sent/Delivered/Seen/failed-retry; recipient-written rows; Seen appears only after real view; no timers |
| 11 | Edit/unsend | VERIFIED (DB + code) | No unsent placeholder; body/preview destruction; one-hour server window; Edited indicator |
| 12 | 72-hour retention + pagination | VERIFIED (DB + tests) | Public filter/purge, saved/pin/reply refusal, latest-page + upward pagination, DM/group separators only |
| 13 | Groups | VERIFIED (browser + DB) | Icons, member search, invitation card, acceptance creates membership, repeated/declined/revoked/expired handling |
| 14 | Notification centre | VERIFIED (browser + DB) | Left of Chat; all categories; navigation, read state, filter, mark-all, mute/DND/previews; DND does not stop delivery |
| 15 | Feedback + server reports | VERIFIED (local) | Report form, rate limit, manager review/resolve, audit; no routing changes |
| 16 | Deleted recovery | IMPLEMENTED + SERVER-VERIFIED; restore UI browser-checked | 30-day expiry, Restore/Permanent delete, purge, ownership/withdrawal checks; appearance restore wired; asset/save contracts await 4.3B/5 |
| 17 | External applications | PRESERVED (decision) | GUST review, no unreviewed HTML in authenticated origin, no selfbot/token paths, catalogue and server controls kept |
| 18 | Outstanding Run 4 gaps | PARTIAL | Earlier Run 4 suites cover forwarding/membership/presence basics; multi-device presence recovery, uploaded-background readability, palette cache and external-player failure were not rerun and are not claimed |
| 19 | Database/deployment | LOCAL VERIFIED; production BLOCKED | 0016 idempotent locally; runbook/reconciliation updated; production needs approval + backup; Cloudflare logs missing |
| 20 | Theme + tutorial hooks | PARTIAL | Theme tokens on new surfaces; stable `data-tutorial` hooks added; tutorial engine is Run 4.3C |
| 21 | Final verification | PARTIAL | Fresh 233 tests/typecheck/lint/build/DB/30-check UI pass; Realtime transport, game cards, production grant, Cloudflare and several Run 4 gaps remain |

## Blockers

- Production migrations 0009–0016 require explicit owner approval and a verified
  backup. No production write has been made.
- Bart/Bart1 permanent UUIDs are unconfirmed, so no production management grant
  exists.
- The local recovery stack has no Realtime container; live `postgres_changes`
  tests cannot run here.
- Cloudflare deployment logs/configuration are unavailable.
- Game-card payload sharing needs the Run 4.3B contract.
