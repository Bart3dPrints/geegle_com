# Run 14 — consolidated task manifest

Base: `run14/final-completion`, created at the verified Web Service release
`cd7043caeef632dc58123d5982508c6b06dcaacf` (identical to
`origin/web-service-release`). The checkout that was open when the run started
was the head of PR #51 (`d9d5c64`), which removes `npm start` and `render.yaml`.
PR #51 was later merged into `main`; this branch merged `main` (`9bef0b2`) and
restored those Web Service files. The Run 14 work is unchanged.

Status vocabulary: **VERIFIED** (evidence in this run), **IMPLEMENTED BUT
UNVERIFIED**, **BLOCKED**, **NOT STARTED**, **CANCELED BY OWNER**.

| # | Requirement | Status | Evidence / reason |
|---|---|---|---|
| 1 | Preserve the working Web Service website | VERIFIED (source) | `npm start` -> `scripts/serve-production.mjs`, `render.yaml`, `Procfile`, 60 Everythingle games and the official Krillion embed are present. PR #51's static mirror is kept, but it is not the production path. |
| 2 | Recover unfinished work into one manifest | VERIFIED | This file, plus `docs/final-repair/REQUIREMENTS.md` and `RELEASE_BACKLOG.md`. |
| 3 | Owner announcement | VERIFIED | `src/components/OwnerAnnouncement.tsx`, `src/lib/ownerAnnouncement.ts`, 28/28 browser checks incl. exact copy, both dismissal scopes, 390 px, Escape and one-dialog rule (`docs/evidence/run14/acceptance.json`). |
| 4 | Six interactive backgrounds | VERIFIED | `backgroundRenderer.ts` upgraded with a secondary colour and new compositions. Renderer harness: shared controls true for all six presets, `cursorHonest: true`, still frame stable, 12 screenshots. |
| 5 | Background customization | VERIFIED | Primary/secondary colour pickers and HEX fields, speed, intensity, density, cursor, opacity, reset. Secondary HEX reached the saved appearance; card styling unchanged (`acceptance.json`). |
| 6 | Background performance | VERIFIED (desktop Chromium) | Renderer 0.01–0.26 ms per draw, 0.06–0.6 ms at 4x CPU. Built app: 30.5 draws/s, 60.4 rAF/s, 0 long tasks, 18 MB heap. Settings and game pause: 0 draws, stable pixels, resume works. Hidden-tab visibility: 0 draws, 0 rAF, stable pixels, resume works (emulated event, not a real second window). Reduced motion: still, 0 draws. `docs/evidence/run14/backgrounds.json`. Physical low-end hardware is not measured. |
| 7 | Friends, chat, notifications | VERIFIED | Two real browser contexts on the isolated stack: **66/66** checks passed, 0 skipped, including presence, friend acceptance on both sides, live online dots, manager removal with reason history, groups and blocking (`docs/evidence/run14/social-final.log`). The local database had only migration 0021 recorded; applying 0022–0030 to that isolated database fixed the earlier failures. No product code was changed for this. |
| 8 | Library and catalogue | VERIFIED (sample) | Unit contracts pass. Four-viewport sweep: no overflow, settings reachable, 0 console errors (`docs/evidence/run14/viewports.json`). Live on the built app: Doomscrillion and Scale of Things 2/2 playable, returned and reopened; official Krillion 5/5 with a real verdict and return to the Apps grid (`docs/evidence/run14/apps/`). The full 60-game Run 12.8.2 artifact is preserved and not re-claimed. |
| 9 | Accounts and cloud saves | PARTIAL | Two disposable accounts signed in, switched and stayed isolated through the real dialog (66/66 run). A real in-game cloud-save round trip was not re-run this run; earlier Run 9.2/10C evidence stands as previous verification only. |
| 10 | Appearance and settings | VERIFIED (backgrounds) | New background controls verified; existing 22 themes, day/night, clock, startup toggle and tutorial untouched by this diff. |
| 11 | Application and game regression | VERIFIED (sample) | Live on `npm start`: Doomscrillion and Scale of Things each launched, took input, changed state, returned and reopened (2/2). Official Krillion opened, started a dive, returned a real verdict and closed to the library (5/5). `npm run qa:apps` built and served the local QA bridge on 5006/5007. Full 60-game enumeration was not repeated. |
| 12 | Fix existing bugs | VERIFIED (found + fixed) | A detached `this` in the particle link renderer crashed the page on first frame; fixed and re-tested. The announcement covered Chat and blocked moderation; it now closes for the session on Chat/game entry. Both were reproduced in the real app. |
| 13 | Reduce repository size | PARTIAL | 1,714.8 MB tracked, 1.5 GB of it `public/games`; git pack 1.6 GB. The two largest duplicate files are intentional catalogue entries (`duplicateOf`), so they stay. Two stale local worktrees (6.5 GB) were clean and already merged and were removed; `.gitignore` now excludes worktrees. No history rewrite. |
| 14 | Production database compatibility | BLOCKED (owner action) | Read-only production check: 18 `geegle_*` tables, 37 `geegle_*` functions, 6 recorded migrations, RLS on all 40 public tables. The chain expects 45/180/30. Nothing was applied. Runbook: `docs/run14/PRODUCTION_DB.md`. |
| 15 | Performance optimization | VERIFIED (measured) | Production bundle entry 1,133.72 kB / 318.01 kB gzip. Median cold load: landing 104 ms, landing search to usable library 3,896 ms, Settings 115 ms, app heap 14 MB (`docs/evidence/run14/performance.json`). Background draw 0.01–0.26 ms. Library entry is the slowest step; no speedup is claimed for it. |
| 16 | Execution strategy | VERIFIED (honest) | Work was done as sequential packages in one session; no parallel subagents are claimed. |
| 17 | Completion contract | VERIFIED | Every claim above names a command or a file. Unverified items say so. |
| 18 | Final verification | VERIFIED (local) | Typecheck 0, lint 0 errors, **569 unit tests pass / 0 skip / 0 fail**, production build exit 0 with no QA URL in the bundle, `npm start` smoke 200, 28/28 announcement/background checks, 66/66 two-account checks, 4/4 viewports, background app probe (30.5 draws/s, pause states), live Doomscrillion + Scale of Things + Krillion 7/7. Production deployment is not claimed. |
| 19 | Delivery | VERIFIED | `run14/final-completion` pushed; PR #52 opened against `main` (https://github.com/Bart3dPrints/geegle_com/pull/52). The exact head is shown on the PR. PR #51 has a superseded comment. Nothing merged or deployed. |

## Owner decisions preserved

Soundboard, Xylora, Bull-33 shells, the layout editor, inactivity deletion and
the GUST Patcher stay canceled. The YouTube assignment stays paused. Chat,
notifications and friends stay present until the owner decides.

## Not restored

- No production migration, no deployment, no force-push.
- No new hosting service: the selected Render Web Service stays.
