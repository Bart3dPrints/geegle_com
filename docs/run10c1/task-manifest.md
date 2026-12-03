# Run 10C.1 — task manifest

Status vocabulary: **VERIFIED** (environment named), **IMPLEMENTED BUT
UNVERIFIED**, **FAILED**, **BLOCKED**, **NOT STARTED**.

- Branch: `run10/player-cloud-saves`, continued from `e332eb5`
- Environment: this machine, 2026-12-03; Chromium (Playwright), the local
  production build at `http://127.0.0.1:4174` built against the **isolated QA
  project** `wkdlsaydqyymynoipmhl`. Not production, not the deployed site.
- The exact candidate SHA is recorded in `HANDOFF.md`.

| § | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Recover the existing worktree without restarting completed work | VERIFIED | `.run10c` was clean at `e332eb5`; fetched; `origin/run9/complete` at `65ce54e`; PR #43 `MERGEABLE`; no work rewritten |
| 2 | Preserve the 911 wrapper fixes, runtime pins, multiple-`EJS_defaultOptions` handling, service-worker-only shim injection, removed static tags, adapter storage, player controls, Xylora removal | VERIFIED | `node scripts/apply-emulator-save-location.mjs --check` → 911 set, 0 to change; `git diff cc2a1d8 -- public/games | grep -c data-geegle-storage` → 0; `public/geegle-sw.js` unchanged |
| 3 | Rerun typecheck, lint, tests, production build, local build, wrapper config check | VERIFIED | `docs/run10c/checks/final-checks.txt`: every command exit 0, 0 test failures |
| 3 | Correct the report so pre-revert results are not presented as final-commit verification | VERIFIED | `docs/run10c1/REPORT.md` states it supersedes Run 10C's table and lists what was not re-run |
| 4 | Two disposable authenticated accounts, isolated QA environment | VERIFIED | `qauser1` (`aaaaaaaa-1111-4111-8111-111111111111`) and `qauser2` in `wkdlsaydqyymynoipmhl`, both email-confirmed; sign-in through the real dialog |
| 4 | Spacebar Clicker — real gameplay cloud save round trip | **VERIFIED** | 0 → 12 by real clicks on the game's own SPACEBAR; game wrote 379 bytes; auto-sync row value 12; fresh context restored 12 before play; account B saw 0 and no row |
| 4 | Quantum Clicker — real gameplay cloud save round trip | **VERIFIED** | 0 → 12 by real clicks on CLICK; 740 bytes; row value 12; restored 12; account B 0 and no row |
| 4 | Representative LocalStorage games | VERIFIED | Spacebar and Quantum are exactly this family (explicit adapters over account-scoped localStorage) |
| 4 | Representative IndexedDB games | IMPLEMENTED BUT UNVERIFIED | The generic adapter's IndexedDB capture/restore was proven for `EmulatorJS-states` at `e332eb5`, not for a game-written IndexedDB save this turn |
| 4 | EmulatorJS save states | VERIFIED at `e332eb5`, not re-run | 13,832-byte state created through the runtime, restored in a fresh context, account B `null` |
| 4 | EmulatorJS battery saves | IMPLEMENTED BUT UNVERIFIED | See §5 |
| 5 | A battery-backed title boots and is playable in Geegle | **VERIFIED** | `clpokemongold` with the repaired wrapper: core `gb`, Gambatte + ROM loaded, canvas 1272×900, screenshots of splash → title → intro → `NEW GAME / OPTION` |
| 5 | Actual in-game progress and the game's own save | **FAILED this turn** | Real input reached gameplay: `NEW GAME`, name, Oak's speech, and Mom's clock request in the player's room (`shots/clpokemongold-gameplay.png`). The START-menu `SAVE` was not reached, so no battery data was produced; the attract loop makes a fixed press plan land differently each run |
| 5 | Battery save captured, uploaded, restored, recognised by the game | NOT STARTED | Depends on the previous row |
| 5 | Pokemon Gold's 404 claim | **CORRECTED** | The same ROM URL answers HTTP 200, `application/zip`, 748,283 bytes today, so that blocker no longer exists; the earlier 404 is not disproven, only superseded |
| 5 | Pokemon Gold's `maeExportApis_` failure | **FIXED** | Unguarded host call guarded; `tests/pokemon-gold-wrapper.test.mjs` (failed before, passes after) |
| 5 | Pokemon Gold's wrong core | **FIXED** | `EJS_core` was `gba` for a GB/GBC ROM; now `gb`; asserted by the same test |
| 6 | Save compatibility matrix updated | VERIFIED (no change needed) | No new mechanism this run; `docs/run10c` matrix stands |
| 7 | Save management: conflict, reset tombstone, recovery, export/import, offline, concurrent sessions, account/game isolation | IMPLEMENTED BUT UNVERIFIED this turn | Code and unit tests unchanged and passing; no two-account UI run of the information menu this turn |
| 7 | Migration coordination for recovery snapshots | VERIFIED (none needed) | No migration added; `0018`'s reason constraint untouched |
| 8 | Player completion (two controls, fullscreen, Escape, focus, teardown, audio, memory, touch) | VERIFIED at `e332eb5` for the parts Run 10C ran; the rest NOT STARTED | Run 10C's player evidence stands; this run did not re-run it |
| 9 | Applications in Chromium (Everythingle, Krillion Daily/Unlimited/Backup) | VERIFIED at `e332eb5`, not re-run | Run 10C's 3/3 harness result and screenshots stand |
| 9 | Firefox and WebKit | NOT STARTED | Chromium only this turn |
| 9 | GUST inside Geegle | **BLOCKED** | Filtering bypass + public relays; unchanged from Run 10C |
| 10 | Local `file://` build browser checks at the final candidate | IMPLEMENTED BUT UNVERIFIED | `bun run build:local` exits 0 here; the browser harness was not re-run |
| 10 | `1 (Classic)` `/js/main.js` | **BLOCKED** (owner asset) | Absent from the repository and 404s over HTTP; not invented |
| 11 | Origin isolation for bundled games | **BLOCKED** (infrastructure) | Needs a separately hosted game origin; storage namespacing is not an origin boundary |
| 12 | Other workers' scopes untouched | VERIFIED | No chat, social, appearance, catalog or Cloudflare files edited; no migration or schema change |
| 13 | Independent audit after implementation | IN PROGRESS | `freebuff-auditor` runs after this commit; findings and fixes recorded in `HANDOFF.md` |
| 14 | Final report and manifest | VERIFIED | `docs/run10c1/REPORT.md`, this file |
| 15 | Push checkpoints and hand worker A the exact SHA | VERIFIED | Pushed to `run10/player-cloud-saves`; commits, results, blockers and reproduce steps in `docs/run10c1/HANDOFF.md` |
| — | Production deploy / production database | **BLOCKED** (owner authorization) | Nothing deployed; `oizdbkxnzwatytxcrvoo` untouched |
