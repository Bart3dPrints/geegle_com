# Run 7G — Complete Release Integration Task Manifest

Branch: `release/run7-integrated` · Base: `origin/main` @ `67c716e` · Draft PR: **#39**
Last updated: 2026-12-01 (continuation session)

Status: PENDING · IN_PROGRESS · VERIFIED · FAILED · BLOCKED
Every VERIFIED row cites evidence that was actually produced, not planned.

## 1. Inventory and integration

| ID | Task | Status | Evidence |
| --- | --- | --- | --- |
| I1 | Inspect all open PRs (#25, #27, #33–#38) and source branches | VERIFIED | `gh pr list`: 8 open PRs; every Run 7 head matches the assignment checkpoint |
| I2 | Read the source-run manifests and reports | VERIFIED | `docs/run7/{7A,7A-final-audit,7B,7C,7D,7E,7F}.md` present on their branches |
| I3 | Create `release/run7-integrated` from latest `origin/main` | VERIFIED | branch at `67c716e` + 41 commits, independent checkout `~/geegle-run7g` |
| I4 | Integrate 7A (#33, `1dac307`) | VERIFIED | merged at the earlier checkpoint; 28 files |
| I5 | Integrate 7B (#38, `884de24`) | VERIFIED | `8e0d3f7`, automatic merge, 49 files |
| I6 | Integrate 7C (#37, `8a97b05`) | VERIFIED | `9316e5b`, `App.tsx` auto-merged, 50 files |
| I7 | Integrate 7D (#36, `332b2ed`) | VERIFIED | `072b47d`, automatic, 886 files |
| I8 | Integrate 7E (#35, `92f495e`) | VERIFIED | `e06113d`, 2 conflicts resolved on intent, 589 files |
| I9 | Integrate 7F (#34, `e1c302f`) | VERIFIED | `3f263ab`, 6 conflicts resolved on intent, 64 files |
| I10 | Recover unique work from #25 without reverting newer repairs | VERIFIED | already in `main` via Run 6 merge `6a94ef3`; 4.3B write-path fixes ported at `1cf109a` |
| I11 | Recover unique work from #27 without reverting newer repairs | VERIFIED | already in `main` via Run 6 merge `e779378`; no unincorporated unique commit |
| I12 | Resolve shared-file conflicts (App, Chat, GameInfoMenu, cloudSaves, libraryData, userData, chat.ts, jamesbond) | VERIFIED | six resolutions recorded in `docs/run7/7G.md` §1 |
| I13 | Remove competing implementations and repeated controls | VERIFIED | `run7f-interface.mjs`: `docks: 1`, `secondDock: 0`, `layoutButtons: 0`, `dockEditors: 0` |

## 2. Defects found by integration and fixed

| ID | Defect | Status | Evidence |
| --- | --- | --- | --- |
| F1 | `App.tsx` passed a removed `onOpenQueue` prop to `LibraryToolbar` (second Queue control) | VERIFIED | `npm run typecheck` clean after removal (`796be7c`) |
| F2 | `useLibraryCustomization.ts` guest fallbacks broke the load-error scan's typing | VERIFIED | typed `OpResult<…>`; `npm run typecheck` clean (`796be7c`) |
| F3 | Migration 0017 revoked EXECUTE on `geegle_are_friends` from `authenticated` and never restored it → avatar storage policy failure | VERIFIED | `0022_geegle_run7g_are_friends_execute.sql`; `tests/migration-acl.test.mjs` 5/5 pass (`6a7cd05`) |
| F4 | Run 7B audit rated an errored case `pass` and used a non-existent card id | VERIFIED | audit rewritten; `krillion-official` now records 5 real checks, all true (`2f143fc`) |
| F5 | Attachment harness sent `Content-Type: application/json` on bodyless requests | VERIFIED | harness fixed; cannot be executed until BLK-1 clears (`6a7cd05`) |
| F6 | `scripts/qa/migration-manifest.json` stopped at 0020 (0021 unregistered) | VERIFIED | 0021 + 0022 registered; `tests/migration-acl.test.mjs` asserts completeness (`6a7cd05`) |
| F7 | Changelog generator/test inconsistency reported by 7C | VERIFIED | does not reproduce: `generate-changelog.mjs` idempotent, `tests/changelog.test.mjs` 8/8 afterwards |

## 3. Mandatory acceptance criteria

| ID | Criterion | Status | Evidence |
| --- | --- | --- | --- |
| A1 | Chat card never grows with conversation length | BLOCKED | static contract confirmed (`Chat.tsx` 1736/1796/2092/2336); browser proof needs a signed-in conversation (BLK-1) |
| A2 | Message history scrolls internally | BLOCKED | `h-full overflow-y-auto` on the surface (2098); browser proof blocked |
| A3 | Header and composer remain accessible | BLOCKED | composer sits outside the scroller (2336); browser proof blocked |
| A4 | Sidebar scrolls independently | BLOCKED | `min-h-0 flex-1 overflow-y-auto` (1816); browser proof blocked |
| A5 | Public chat always first | BLOCKED | implementation present; needs two-account browser run |
| A6 | Exactly one primary dock | VERIFIED | `run7f-interface.mjs` `docks: 1`, `secondDock: 0` |
| A7 | One visible Queue and one visible Collections control | VERIFIED | `run7f-interface.mjs` dock items list both exactly once |
| A8 | No horizontal overflow at 390 px | VERIFIED | `run7f-interface.mjs` mobile overflow 0, clipped 0 |
| A9 | No duplicate controls / dock editors | VERIFIED | `layoutButtons: 0`, `dockEditors: 0`, `manageDock: 0` |
| A10 | Search ranks BTD5 first | VERIFIED | `run7e-browser-audit.mjs` top ids `clbloonstd5, clbtd5, …` at all three viewports |
| A11 | Catalog unchanged in integrity | VERIFIED | 2,684 rows, 0 duplicate paths, 0 duplicate builds |
| A12 | Compact translucent save notifications | BLOCKED | needs a live save round-trip (BLK-1) |
| A13 | Buttons perform advertised actions without errors | VERIFIED (surveyed surfaces) | 7B/7E/7F audits: 0 console errors, 0 failures; chat/save surfaces blocked |
| A14 | Startup animation and branding intact | VERIFIED | 7A audit scenes + `run7f-tutorial.mjs` version/announcement (`V1.5.0`) |
| A15 | Run 7A performance improvements intact (structurally) | VERIFIED | mounted cards 132 max, entry JS 306,217 B, 0 console errors |
| A16 | Run 7A performance comparable to reference | FAILED (measurement) | 289–329 ms overlay vs 157 ms reference; host load 5.1–5.7 with 3.7 GB swap. Needs an idle-host re-measure (BLK-3) |

## 4. Feature surfaces

| ID | Surface | Status | Evidence |
| --- | --- | --- | --- |
| U1 | Landing, unlock, startup animation | VERIFIED | 7A audit scenes; 7F appearance/tutorial audits |
| U2 | External apps (Everythingle, Krillion, Krillion Backup, GUST disabled) | VERIFIED | `run7b-browser-audit.mjs` 8/8 pass |
| U3 | Search, filters, layout persistence, player launch | VERIFIED | `run7e-browser-audit.mjs` `failures: []` |
| U4 | Cloud saves, emulator runtime, reset | BLOCKED | implementation merged from 7D; authenticated round-trip needs BLK-1 |
| U5 | Chat, DMs, groups, notifications, attachments | BLOCKED | implementation merged from 7C; needs BLK-1 for any live proof |
| U6 | Friends, profiles, moderation, admin controls | BLOCKED | needs BLK-1 |
| U7 | Settings, themes, wallpapers, day/night, tutorials | VERIFIED | `run7f-appearance.mjs`, `run7f-tutorial.mjs` |
| U8 | Responsive desktop / Chromebook / mobile | VERIFIED | 1440, 1366, 390 measured in three audits |
| U9 | Console errors, failed requests, incorrect state | VERIFIED (surveyed surfaces) | 0 errors and 0 failures in every audit run |

## 5. Database and security

| ID | Task | Status | Evidence |
| --- | --- | --- | --- |
| D1 | Complete migration chain on a clean database (0001–0022) | BLOCKED | VM disk 100 % full: `could not create directory "base/…"` |
| D2 | Upgrade from a production-equivalent schema | BLOCKED | no isolated Postgres headroom (BLK-1) |
| D3 | RLS, grants, SECURITY DEFINER, pinned search_path review | VERIFIED (static) | grant/revoke chain machine-checked by `tests/migration-acl.test.mjs`; runtime probes blocked |
| D4 | Attachment storage policies and membership enforcement | BLOCKED | policies read and reasoned about; runtime proof needs BLK-1 |
| D5 | Production schema inspection | BLOCKED | no authorised read-only connection (BLK-2) |
| D6 | Backup / rollout / validation / rollback runbook | VERIFIED | `docs/run7/7G.md` §6 |
| D7 | Production never written to | VERIFIED | no database writes attempted or performed |

## 6. Release candidate

| ID | Task | Status | Evidence |
| --- | --- | --- | --- |
| R1 | Automated test suite | VERIFIED | 431 pass / 6 skip / 0 fail, plus 5 new migration-ACL tests |
| R2 | Typecheck | VERIFIED | 0 errors |
| R3 | Lint | VERIFIED | 0 errors, 3 pre-existing warnings |
| R4 | Production build | VERIFIED | `vite build` succeeds, 6.04 s |
| R5 | Browser regression audits | VERIFIED (5 suites) | see §3/§4 |
| R6 | Database suites | BLOCKED | BLK-1 |
| R7 | Live Realtime two-client test | BLOCKED | BLK-1 (Realtime container OOM-killed previously) |
| R8 | Performance re-measure on idle host | BLOCKED | BLK-3 |
| R9 | `docs/run7/7G.md` written | VERIFIED | includes continuation instructions and last SHA |
| R10 | Draft PR "Run 7: Complete Geegle Release" | VERIFIED | #39, draft, body carries the full evidence table |
| R11 | Independent Run 7H audit | BLOCKED | must run against a frozen SHA |
| R12 | Close superseded source PRs | PENDING | only after 7H passes; PRs #25, #27, #33–#38 stay open |
