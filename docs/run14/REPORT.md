# Run 14 — final completion report

Branch: `run14/final-completion`, based on the verified Web Service release
`cd7043caeef632dc58123d5982508c6b06dcaacf`. PR #51 was later merged into
`main` by mistake (`9bef0b2`); this branch merged that main and restored
`npm start`, `render.yaml` and the Web Service deployment files. The Run 14
work below is unchanged. Run 14 itself merged nothing and wrote nothing to
production.

Pull request: **#52**, https://github.com/Bart3dPrints/geegle_com/pull/52
(target `main`, no merge). PR #51 is merged into main; PR #52 restores the
Web Service path on top of it.

Post-merge verification: `bun test tests` -> **570 pass, 0 fail**; build exit
0, entry 1,133.72 kB / 318.00 kB gzip; `npm start` HTTP 200 on
`127.0.0.1:5092` (5091 was already occupied by an older server). The restored
`render.yaml`, `README.md`, `docs/final-repair/DEPLOYMENT.md` and
`docs/final-repair/RUN1281.md` match `origin/web-service-release`.

## Final result

| Gate | Result | Evidence |
|---|---|---|
| Typecheck | 0 errors | `npm run typecheck` |
| Lint | 0 errors | `npm run lint` |
| Unit tests | **569 pass, 0 skip, 0 fail** | `docs/evidence/run14/tests.log`, 79 files |
| Production build | pass, entry **1,133.72 kB / 318.01 kB gzip** | `docs/evidence/run14/build.log` |
| `npm start` smoke | HTTP 200 on `127.0.0.1:5091` | live server |
| Announcement + backgrounds | **28/28** browser checks | `docs/evidence/run14/acceptance.json` |
| Two-account social | **66/66** checks | `docs/evidence/run14/social-final.log` |
| Four viewports | 4/4, no overflow, 0 console errors | `docs/evidence/run14/viewports.json` |
| Background renderer | six presets, shared controls, 4x throttle, 12 screenshots | `docs/evidence/run14/backgrounds.json` |
| Background in the app | 30.5 draws/s, 0 long tasks, 18 MB heap, all pause states | `docs/evidence/run14/backgrounds.json` |
| Latency | landing 104 ms, landing search to usable library 3,896 ms, settings 115 ms, app heap 14 MB | `docs/evidence/run14/performance.json` |

The clean build contains no local Supabase URL (`grep` for `127.0.0.1:56421`
in `dist/assets/*.js` finds nothing). The QA build used for the multi-account
run was rebuilt without the QA environment before these gates.

## What changed

- `src/lib/backgroundRenderer.ts`: secondary colour in all six presets, new
  particle links, aurora ribbons, contour bands, grid horizon and starfield
  depth, eased pointer, cached gradients. Still one canvas and one RAF loop.
- `src/lib/interactiveBackground.ts`: `secondary` parsing and clamping.
- `src/components/InteractiveBackground.tsx`: passes the secondary colour and
  releases the scene on unmount.
- `src/components/settings/InteractiveBackgroundSettings.tsx`: Primary and
  Secondary colour pickers with HEX inputs, Reset to defaults.
- `src/components/OwnerAnnouncement.tsx`, `src/lib/ownerAnnouncement.ts`:
  exact owner copy, no heading or icon, X / Close / Never show again, Escape,
  focus trap and restore, reduced motion, session vs browser scope with the
  versioned key `owner-2026-12`.
- `src/App.tsx`: the announcement mounts only in the library when startup is
  off, no game/proxy/tutorial/dialog is active, and it closes for the session
  when Chat or a game opens. Background pauses while settings are open.
- `scripts/qa/run14-acceptance.mjs`, `run14-perf.mjs`, `run14-viewports.mjs`:
  new repeatable evidence harnesses.
- `tests/run14-owner-announcement.test.mjs`, `tests/run14-backgrounds.test.mjs`:
  contracts for the copy, dismissal scopes, gates and renderer controls.
- `.gitignore`: ignores `.run*-worktree/`, `.run*-integration/`, `.run*-qa/`.

## Announcement

The dialog uses the owner text verbatim, with no heading, title, developer
label or icon. The only icon is the small close cross. Controls are `Close`
(session only) and `Never show again` (browser, versioned key), plus the X.
Escape closes it, focus starts on Close and returns to the trigger. It does not
mount on the landing page or over a game, and it waits behind the library
notice and other dialogs instead of stacking. It is 364 px wide at a 390 px
viewport. Screenshots: `announcement-1440x900.png`,
`announcement-390x844.png`.

Tests also found and fixed a real conflict: the dialog used to stay open over
Chat and block the moderation control. It now closes for the session when Chat
or a game opens. This was reproduced with two accounts and re-tested.

## Backgrounds

Six presets gained a second colour and richer composition. Primary/Secondary
colour pickers and HEX fields, speed, intensity, density, cursor, opacity and
Reset all work. The harness confirms the shared controls change output for all
six presets; Aurora and Static ignore the pointer by design, so their cursor
hash is unchanged. It also confirms one animated canvas at a time and no second
canvas after preset switches.

Draw time is **0.01–0.26 ms** per frame at 1366x768 DPR 1.5, and **0.06–0.6 ms**
with the page throttled to 4x CPU. In the built app the page layer drew **30.5
frames/s** — its 30 fps cap — while the browser ran at 60.4 frames/s. The same
2-second window had **0 long tasks** and an **18 MB** JS heap.

Opening Settings stopped the layer: **0 draws** in 0.7 s with identical pixels,
and closing it resumed 15 draws in 0.5 s. Opening a real game player stopped it
the same way. A hidden-tab visibility change stopped both draws and rAF
(**0 draws, 0 rAF**) and returning to the tab resumed 15 draws in 0.5 s. With
reduced motion the layer is still (0 draws, identical pixels). Headless Chromium
does not hide a background page: the DevTools method failed with
`Protocol error (Emulation.setPageVisibilityOverride): ... wasn't found`. The
hidden state was therefore emulated with the same `visibilitychange` event the
browser sends (`method: "synthetic"`), not a real second window. Twelve
light/dark screenshots are in `docs/evidence/run14/backgrounds/`.

One real crash was found in the browser and fixed: the particle link renderer
called `this.color` unbound (`Cannot read properties of undefined (reading
'colorCacheAccent')`). Aurora's hard horizontal band and the grid's
vanishing-point spike were also removed after screenshot review.

## Social, library, accounts and saves

The two-account run uses two isolated browser contexts and a real local
Supabase stack. Final result: **66/66**. It covers public chat, DMs, edits,
unsend, reactions, replies, attachments, saved/pinned lists, notifications and
badges, presence and visitor counts, friend requests and acceptance on both
sides, live online dots, groups, invites, blocking, manager moderation with
reason history, account switching and isolation. No page errors and no failed
API calls.

Important environment finding: the local Supabase database had only migration
`0021` recorded, while the app expects `0030`. That missing schema caused the
earlier presence, friend-acceptance and manager-removal failures and a
non-existent `geegle_manager_unsend_message`. I applied `0022`–`0030` to the
**isolated local QA database only**. The same 66/66 run then passed. Production
has the same gap, much larger (6 migrations; see below), so the frontend and
database must ship together.

Library, collection, rating, notes, favorites, recent and queue behaviour is
covered by the passing unit contracts. A full 60-game re-enumeration and a fresh
cloud-save gameplay round trip were **not** re-run in this session; the Run
12.8.2 60/60 artefact is preserved and not re-claimed.
The four-viewport sweep checks the library and settings for overflow at
1440x900, 1366x768, 1024x600 and 390x844; all pass with zero console errors.

## Live applications

`npm run qa:apps` built the bridge bundle, started the shell on 5006 and the
second GUST origin on 5007, then stopped both. Its log records the build,
startup URLs and clean stop; it is a local QA environment, not a test suite
(`docs/evidence/run14/apps/qa-apps.log`).

On the built app served by `npm start` (port 5091):

- **Doomscrillion** launched in 509 ms, took real text input after a button,
  changed state, returned to the catalogue and reopened. Screenshot:
  `docs/evidence/run14/apps/everythingle/shots/08-Doomscrillion.png`.
- **Scale of Things** launched in 636 ms, accepted a real button input, changed
  state, returned and reopened. Screenshot:
  `docs/evidence/run14/apps/everythingle/shots/42-Scale of Things.png`.
  The focused catalogue record is `everythingle/catalogue.json`: 2 tested,
  2 playable, 2 returned, 2 reopened. That run exited 0; the same script with an
  `ONLY` filter that matched no game exited 1, so a focused sample cannot pass
  by selecting nothing.
- **Official Krillion** passed 5/5: the `https://krillion.cc/embed/` frame opened
  from the real Apps card, the home screen rendered, BEGIN DESCENT started a
  dive, typing `pizza` returned the game's own verdict
  (`“pizza”: no echo. try again`), and Back to library returned to the Apps
  grid with 6 cards. The whole open flow, from navigation to a playable home,
  took 36.1 s including the library, Apps tab, card and sign-in/notice waits;
  that is an end-to-end network wait, not a renderer measurement. Results and two screenshots:
  `docs/evidence/run14/apps/krillion-live.json`, `krillion-home.png`,
  `krillion-answered.png`.

One 404 for `/js/main.js` appeared when a bundled game player opened. The player
still rendered and played. Many bundled game HTML files reference that common
path; the missing file is pre-existing and was not introduced by Run 14.

## Latency

Measured in the built app at 1440x900 in headless Chromium, median of three
cold page loads (`docs/evidence/run14/performance.json`):

- landing usable: 104 ms
- landing search submitted to usable library: 3,896 ms
- Settings button to dialog: 115 ms
- app JS heap after entry: 14 MB

Library entry is the slowest user step. It includes the virtualized grid's
first paint and artwork decode, not a network fetch of the whole catalogue.
No speedup is claimed for it.

## Repository size

- Tracked files: 1,714.8 MB; `public/games` is 1,517 MB in 2,858 files; `.git`
  is about 1.6 GB. `src` is about 4.7 MB, so the announcement's "3 gb of code"
  line is the owner's wording, not a measurement of `src`.
- The two largest duplicate game files are deliberate catalogue entries
  (`duplicateOf`), so they were kept.
- Two stale local worktrees (`.run43c-worktree`, `.run6-integration`, 6.5 GB)
  had no unique commits; they were removed. `.gitignore` now covers worktree
  folders. No history rewrite, no game or evidence deletion.

## Production database

Read-only check of `oizdbkxnzwatytxcrvoo`: 18 `geegle_*` tables, 37
`geegle_*` functions, 6 recorded migrations, RLS on 40 of 40 public tables. The
repository chain expects 45 tables, 180 functions and 30 migrations. Production
is therefore **not compatible** with this frontend yet: notifications, ratings,
notes, collections, presence, attachment release, moderation and realtime
privacy call objects that are absent. The `wkdlsaydqyymynoipmhl` project is not
an upgraded copy (5 functions, 7 tables, 1 migration).

Nothing was applied. The ordered backup, rehearsal, apply, verify and rollback
procedure is in `docs/run14/PRODUCTION_DB.md`. The Web Service deploy order and
env vars are in `docs/run14/DEPLOYMENT.md`.

## Not verified / limits

- No production migration, backup or deploy. Owner approval is required.
- No full 60-game playthrough. Only Doomscrillion, Scale of Things and one
  official Krillion round were exercised live; the Run 12.8.2 60/60 evidence
  stands as previous verification.
- No new in-game cloud-save write/restore. Account sign-in, switching and data
  isolation were verified in the 66/66 run.
- Physical low-end hardware and real mobile devices were not tested. The 4x
  CPU throttle covers the renderer on a constrained main thread, and the still
  frame covers reduced motion and weak devices. Hidden-tab was emulated with the
  standard visibility event; a real second browser window was not used.
- The local Realtime container needed a manual network alias and the missing
  migrations; a normal `supabase start` may not reproduce that state.

## PR #51

PR #51 (`d9d5c64`) is the static-site attempt. It removes `npm start` and
`render.yaml` and adds a 234-file `/gust-assets` mirror. Under the Web Service
the request-time proxy is already fixed and same-origin, so the mirror is
redundant. Its `public/_headers` file is inert on Render Web Services. The only
idea worth keeping, a sandbox CSP on proxied assets, is not required for this
candidate. PR #51 can be closed as superseded by this branch once the owner
reviews the Run 14 PR. This run did not merge or close it. The superseded
comment is at https://github.com/Bart3dPrints/geegle_com/pull/51#issuecomment-7571019460.
