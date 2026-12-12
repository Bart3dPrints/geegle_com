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

Post-merge verification (final tree): `bun test tests` -> **572 pass, 0 fail**; build exit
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

PR #51 (`d9d5c64`) is the static-site attempt. It removed `npm start` and
`render.yaml` and added a 234-file `/gust-assets` mirror. It was accidentally
merged into `main` (`9bef0b2`). This branch merged that main and restored the
Web Service files; the mirror and `public/_headers` stay in the tree, but they
are not the production path. `npm start` and the fixed proxy serve those assets.
The update did not create another PR, merge, deploy or write to production.

## Run 15 addendum — owner games and Everythingle

The owner supplied seven game addresses. Each one is now an app card that
opens a fixed-destination **GUST session**: a 3.76 MB `krillion.html`-derived
launcher under `public/apps/gust/`, pinned to the game's own play or embed
address and auto-launched. The player mounts it with the same opaque-origin
sandbox, CSP and WISP routing as the other bundled GUST pages; there is no
general proxy and no change to auth or RLS.

| Card | Launcher | Destination | What the session shows |
| --- | --- | --- | --- |
| Eraly Unlimited | `/apps/gust/eraly-unlimited.html` | `https://eraly.cc/embed/?mode=unlimited` | the site's own embed route |
| Clueffy | `/apps/gust/clueffy.html` | `https://clueffy.games/embed/` | the site's own embed route |
| Stranded | `/apps/gust/stranded.html` | `https://stranded.run/embed` | the site's own embed route |
| Cosmillion | `/apps/gust/cosmillion.html` | `https://cosmillion.com/` | the site's own full-window game screen, auto-started |
| Hopdown | `/apps/gust/hopdown.html` | `https://www.hopdown.io/play` | the site's own play screen |
| Anthropeum | `/apps/gust/anthropeum.html` | `https://anthropeum.com/embed` | the site's own embed route |
| Minecraft Krillion | `/apps/gust/minecraft-krillion.html` | `https://cartovoxel.com/minecraft-krillion` | the single-game page |

Cosmillion and CartoVoxel publish no game-only route. On Cosmillion, `/embed`,
`/play`, `/game` and `/embed/game` all return 404; `?play=1`, `?play` and `#play`
still show the landing page. Its launcher therefore clicks the site's own Launch
control after hydration; that control replaces the landing page with the
full-window game screen. CartoVoxel's session pins the
single-game page, whose quiz is the page body. Hopdown publishes `/play`, so its
session drops the site landing page. The other four use the site's own embed
route. The destinations come from the owner's addresses where a route exists.

Browser check through the real player (built `dist`, 1440x900): all seven
cards appear and each frame loaded the destination above. Eraly painted its
canvas and intro. Clueffy reached mission #49. Stranded showed its run screen;
after the run started it read `SCORE 0`, `RUN #63`, `01 / 06` and the first
question, with no page error. Cosmillion auto-started the site's own
full-window game screen and accepted a test answer (`a` → `GROUNDED`).
Hopdown painted "Play today's dig". Anthropeum painted "Play today's game".
Minecraft Krillion accepted `caves` for **+10**, then Dig deeper reached
`PROMPT 2 OF 7`. No game-side page error appeared.

The first Everythingle pass in this round opened all 60 cards; a page-error scan
is not proof of play. A second pass played the two
cards that had failed before. Chess started a computer game; `e4` was accepted,
the Club bot replied `d5` (Scandinavian Defense) and the game returned to
"Your turn". Farflung accepted a dropped pin, returned an answer result, and
Next prompt reached `PROMPT 2 OF 5`. Both ran through the real player.

Six local fixes were needed, all inside the launchers:

- The player mounts bundled pages in an opaque sandbox. The shell reads
  `localStorage` and opens IndexedDB before the proxied page's shim exists, so
  all seven launchers carry the `data-geegle-opaque-storage` fallback that
  Everythingle uses.
- A proxied page's nested game frame must be parented to the launcher
  (`window.parent`), not to Geegle (`window.top`). All seven launchers set
  `const parent = window.parent;`.
- Turbopack reads `script.getAttribute('src')` after hydration. The launchers
  keep the authored URL in `data-authored-src` and return it from
  `getAttribute('src')` while `.src` resolves normally.
- Stranded derives its Cloud Functions host from `location.hostname`, which is
  empty in the opaque frame, and preloads artwork with `new Image()` outside the
  DOM. Its launcher rewrites the Functions host and routes detached image
  preloads through the proxy.
- All seven launchers skip 402/non-JS classic script bodies before inlining. An ad
  script that answers "Payment required" or "Page not found" no longer raises a
  `data:` module error. Stranded and Hopdown both hit the advertising variant;
  both now log no page error.
- Cosmillion has no embed route. Its launcher clicks the site's own Launch
  control after hydration, which opens the full-window game screen.
- Minecraft Krillion's form has no `action`; the runtime interceptor now leaves
  it to the game's own React handler instead of navigating to `blob:null/…?`.

Everythingle needed three more fixes in its Worker shim: inline every
`importScripts()` target through the proxy, queue worker messages posted before
the worker is ready, and skip non-JS error bodies before creating `data:`
modules. Chess and Farflung were replayed after these changes; see above.

Seven thumbnails were captured from the live start screens and added with
provenance records (`scripts/artwork/captured.json`, `reviewStatus:
awaiting-review`). The artwork index still has 2,695 entries, one per
`public/artwork/*.webp` file. The cards are searchable: typing "cosmillion"
or "anthropeum" suggests the game in the library.

### Everythingle

The owner said many Everythingle pages do not work. A page-error scan is not
proof of play, so Run 15's follow-up pass played the two cards that had failed
before, Chess and Farflung, through the real player. Chess accepted `e4`, the
Club bot replied `d5` (Scandinavian Defense), and the game returned to "Your
turn". Farflung accepted a dropped pin, returned an answer result, and Next
prompt reached `PROMPT 2 OF 5`. The earlier **60/60 launch, accept input, return
and reopen** result is the Run 12.8.2 record (`docs/evidence`); this pass does
not re-claim it.

Run 15 did not repeat the full 60-game play-through; that evidence stays the
Run 12.8.2 record. It did run a fresh error scan of every one of the 60 cards.
The first pass found one page error: Farflung Unlimited. Everythingle's proxy rewrites `location` reads in fetched scripts to
its own names. A rewritten script can also run outside the page: a Web Worker
(the Chess engine is one), a service worker, or a frame the page creates. Those
scopes had no runtime, so the game threw `__gustLoc is not defined` and that
part of the game silently stopped.

Two fixes were made, both in `everythingle.html`:

1. A small guard is prepended to a script the proxy rewrote. It defines the
   names only when they are missing and is a no-op in a normal page. It goes
   after the directive prologue and after a leading `#!` line, so `"use
   strict"` stays a directive.
2. The Worker shim defines the same names at the top of every worker it builds.
   Farflung's map worker is built from rewritten function source, so the
   per-script guard never reached it; it threw `ReferenceError: __gustLoc is not
   defined at t.F.receive`. After the shim change the worker reports
   `typeof __gustLoc === "object"`.

Follow-up fixes in the same file made the games play, not only open. The Worker
shim now fetches and inlines every `importScripts()` target through the proxy
and queues messages posted before the worker is ready; `jsBufToDataUrl` and the
dynamic `qjs` path skip error-page bodies before creating a `data:` module.

Final 60-card scan on the built `dist`: **60/60 opened**. One page error
remained: `Unexpected identifier 'found'` on Farflung Unlimited. It comes from a
third-party ad script that returns "Page not found", not from the game. It does
not block play: Farflung accepted a dropped pin, returned a result, and Next
prompt reached `PROMPT 2 OF 5`. Chess accepted `e4`, the Club bot replied `d5`
(Scandinavian Defense), and the game returned to "Your turn". No other game
reported a page error in the scan.

Final tree: `npm run typecheck` and `npm run build` pass, **572 tests pass**,
and `shasum -a 256 -c public/apps/gust/SHA256SUMS.txt` reports **11/11 OK**.

The fixes are recorded in `docs/final-repair/GUST-LOCAL-MODIFICATIONS.md`, and
`SHA256SUMS.txt` and `THIRD-PARTY-NOTICES.txt` were regenerated.

No commit, PR, merge or deploy was made for this addendum. PR #52 was already
merged before this work, so these changes are uncommitted on the local branch.
