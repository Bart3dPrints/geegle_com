# Run 10D — Appearance, library, catalog and frontend performance

Status: **partial — every guest-verifiable requirement is complete and verified; authenticated persistence and cross-device synchronization remain blocked** because no isolated QA account was available.
All code, browser evidence and benchmark files are on
`run10/library-appearance-performance`, branched from Worker A's shared base
`cc2a1d8` (Run 10 shared base). Nothing was merged into `main` or `run9/complete`.

| Field | Value |
| --- | --- |
| Branch | `run10/library-appearance-performance` |
| Shared base | `cc2a1d8ad19f8a37e4b8b4347899d0a5e4b59059` |
| Verified code checkpoint | `17372c1e6f99541964c288476df38bc1fd287c85` |
| Production touched | No |
| Migrations added | No |
| Production/QA data changed | No |
| Accounts created | No |

The checkpoint SHA is the last commit whose code was verified end to end
(`17372c1`). The `final9-*` performance files and refreshed audit evidence are
committed with this report. The pushed branch head is the documentation commit
that contains this report, one commit after the code checkpoint; the delivery
message names its exact SHA, and the manifest records both the code head and
where to read the pushed head.

## 1. What actually changed

### Interactive backgrounds

- `src/lib/backgroundRenderer.ts` was rebuilt around one shared `BackgroundScene`
  for the page, the settings preview, reduced motion and low-capacity devices.
- The six presets are preserved: `particles`, `aurora`, `contour`, `grid`,
  `starfield`, `static`. None were removed or renamed.
- Weak designs were replaced with restrained procedural compositions:
  - Starfield now has shallow depth, short trails on near stars and a small
    pointer parallax. It was previously almost invisible at the default
    0.6 density.
  - Static is an engraved dot field with two families of hairlines instead of a
    flat scatter.
  - Aurora is two soft ribbon curtains; contour is nested topographic curves;
    grid is a perspective field with pointer lean; particles is a sparse
    network whose links fade across three measured distance bands. The settings
    preview scales particle count and link distance to its surface, so it does
    not become a full mesh.
- No proprietary artwork or code was copied. No generated wallpaper was added.
- `readableAccent()` darkens the accent for light surfaces so light-mode
  particles/contours remain legible without a glow.
- DPR is capped at 1.5. Particle count is capped at 110, stars at 190. Density
  changes the actual particle/star count and the static/grid pitch. Geometry is
  rebuilt on resize and colour strings are quantised and cached, so the draw
  methods do not build app-level arrays or rgba strings per frame.
- Aurora uses a cached linear gradient keyed by accent/dark/height/intensity.
  There is no offscreen/scratch canvas; the layered curtain strips are painted
  directly on the shared canvas.
- The canvas host is `pointer-events: none`; it is never the hit target.
- `InteractiveBackground.tsx` now redraws one still frame when settings change
  while motion is frozen (Static, reduced motion, low-end). Controls are no
  longer inert in those modes.

### Background controls and lifecycle

- Enable, preset, preview, accent, intensity, speed, density, opacity, cursor,
  reset, static mode, reduced motion and weak-device fallback all have live
  paths.
- Cursor is offered only for presets that implement it
  (particles, contour, grid, starfield). Aurora and Static intentionally report
  no cursor support rather than advertising an inert control.
- Pause covers an open game and a hidden tab. Closing the player resumes the
  same frame loop. Disabling the background unmounts the host and stops RAF.
- The settings preview reads the same renderer and respects reduced motion.

### Startup, themes and wallpaper

- The handwritten wordmark was not recreated. The existing 18-path SVG remains.
- The Preferences toggle is visible, checked by default and writes
  `geegle-startup-animation` immediately.
- Disabled and reduced-motion reloads mount no startup node at all. The switch
  is seeded from the device mirror before the first render, a failed account
  read falls back to that mirror, and a successful account read refreshes it,
  so the next unlock follows the account value. The immediate unlock uses the
  mirror rather than dropping an enabled animation while a request is in
  flight.
- All 22 theme presets were selected through the real picker and applied live.
  Gray, white and black resolve to distinct surfaces.
- Day/night automation, midnight/DST transitions and manual override continue to
  pass the Run 7F appearance suite.
- Wallpaper upload through the real pipeline, painting and removal continue to
  pass the same suite.

### Library and information menus

- Favorites: guest toggle, local storage, reload persistence and removal are
  browser-tested.
- Recently played: a real guest launch writes the game id and it survives the
  player exit.
- Queue: two games can be added from the information menu and reordered with the
  real "Move … earlier" control.
- Collections: owner/contributor policy now comes from actual membership rows,
  never the list RPC's `role` field (which calls every viewer a contributor).
  Only collections the account can edit are offered in the game information menu.
- Notes and nicknames: a rejected write or an invalid value now throws, clears
  the success tick and shows a field-level `role="alert"` instead of pretending
  to save. Each field owns its error, so a note failure cannot print under the
  nickname input.
- Information menu: height and top are clamped to the viewport, including a
  1000×420 viewport; opening it never mounts a game iframe; guests see the
  sign-in restriction. The dialog now takes focus on open, traps Tab, and
  restores focus to the card's Details button on Escape/close.
- Exactly one primary dock, queue control, collections control, library view
  toggle and sort control are present.

### Catalog

- 474 HTML/Ruffle wrappers are in the shipped catalog and each declares a
  target: an absolute URL or a relative file under an external `<base href>`.
  No wrapper has an unexplained missing target. This proves declared targets,
  not that every external CDN asset is reachable or playable today.
- The three real placeholder wrappers (`clpeggle`, `clgangstabean2`,
  `clnickelodeonsuperbrawl2`) had `<embed src="idc about this one">` beside a
  correct `<param name="movie">`.   Their embed source now matches the movie
  parameter. Together with the three `$1` Ruffle loads below, these are the only
  catalog file edits in Run 10D.
- The five historically unresolved launch files remain exactly those five and
  are listed below; no unrelated game or fabricated asset was substituted.
- Artwork paths are now checked against `public/`, not the repository root. The
  previous 2,659 "missing files" were a harness bug; the real number of broken
  indexed artwork files is **0**.
- 25 shipped games have no artwork entry. They fall back to the neutral
  `GameArt` icon; no fake thumbnail was generated.
- 12 duplicate-title groups were inspected. They are distinct files except for
  three same-build duplicates documented below. No stable id or saved-data
  reference was removed.

### Tutorials

- All 19 library steps are live with real targets and copy; the library section
  is 15 steps. Pending/non-shipped steps stay unavailable.
- Start, skip, next, back, full replay, section replay, keyboard advancement,
  Escape focus restoration and mobile placement pass in Chromium.
- The registry is lazy-loaded at tour start. Pure selection lives in
  `src/tutorials/select.ts`, so the entry chunk no longer pays for every step's
  copy.

### Performance

- `vite.config.ts` scans only `index.html`, fixing the development blank page
  caused by the dependency scanner globbing thousands of `public/games/*.html`.
- `SEARCHABLE_BY_ID` removes repeated linear scans over ~2,700 entries from
  recently-played and collection rendering.
- The tutorial registry split reduced the entry chunk by ~7.1 kB gzip.
- The existing overscan stays at roughly 50 cards above and below the viewport;
  the maximum mounted cards in the benchmark is 132, never thousands.

## 2. Verification matrix

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Six presets preserved and visually reviewed | **VERIFIED** | 18 PNGs in `docs/evidence/run10/backgrounds/`; all six render in-app |
| 1 | Professional, restrained redesign | **VERIFIED (VISUAL)** | Renderer art reviewed in light/dark and in-app screenshots |
| 2 | Every background control changes output | **VERIFIED** | `backgrounds.json`: density/colour/intensity/static all true; speed measured on all five animated presets (particle displacement, grid/aurora/contour hashes, starfield depth movement); cursor true for the four cursor presets and honestly false for Aurora/Static |
| 2 | Guest persistence and reload | **VERIFIED** | 18-check audit: stored settings, preset after reload, guest favorites/recent |
| 2 | Authenticated persistence, cross-device, isolation | **BLOCKED** | No isolated QA credentials were available; production was not used |
| 2 | Custom wallpapers preserved | **VERIFIED** | Run 7F appearance suite: upload paints, Remove clears |
| 3 | One renderer, pause/resume, hidden tab, disabled stop | **VERIFIED** | Shared `BackgroundScene`; game pause, simulated visibility pause and resume checks |
| 3 | DPR/density caps, listener/frame cleanup | **VERIFIED (CODE + HARNESS)** | 1.5 DPR, 110 particles, 190 stars; disposal stops RAF and removes listeners |
| 3 | No click interception | **VERIFIED** | `pointer-events: none`, `elementFromPoint` outside host, menu opens normally |
| 3 | Real rendering overhead | **VERIFIED (DESKTOP CHROMIUM)** | 0.01–0.25 ms average draw, 60 frames after a 6-frame warm-up, 1366×768 at DPR 1.5 |
| 4 | Startup wordmark, visible toggle, default on, disabled/reduced skip | **VERIFIED** | 18 SVG paths, 760×305 painted wordmark; toggle screenshot and storage write; no node mounted when off/reduced |
| 4 | Startup account persistence, switching, cross-device | **BLOCKED** | Same missing isolated QA account |
| 5 | All 22 themes applied and distinct | **VERIFIED** | All 22 selected in the real picker; 22 distinct `background|accent` pairs; applied/selected ids correct |
| 5 | Gray, dark and true black distinct | **VERIFIED** | `rgb(222)`, `rgb(31)`, `rgb(5)` page surfaces; card surfaces also differ |
| 5 | Day/night, DST, manual override | **VERIFIED** | Run 7F appearance suite (day/night/DST/winter/manual) |
| 5 | Wallpaper upload/removal | **VERIFIED** | Run 7F appearance suite |
| 5 | Wallpaper cross-device sync | **BLOCKED** | No isolated QA account |
| 5 | Landing customization, clock/date preserved | **VERIFIED (REGRESSION)** | Existing Run 7F/9 suites and landing checks remain green; no landing code changed |
| 6 | Ratings 1–5, update/remove, aggregate, persistence | **BLOCKED (LIVE)** | Guest restriction verified; aggregate and sort unit-tested. `rateGame`/`clearRating` writes have no authenticated session, so they are not claimed |
| 6 | Menu inside viewport, no accidental launch | **VERIFIED** | 1440×900 and 1000×420; no iframe on open |
| 6 | Guest restrictions, Escape/focus | **VERIFIED** | "Sign in to rate games."; dialog receives focus, 24 Tab presses stay inside, Escape returns focus to the Details button |
| 7 | Favorites | **VERIFIED** | Browser toggle, storage, reload survival, removal |
| 7 | Recently played | **VERIFIED** | Real launch records `cl2048`; player exit retains search |
| 7 | Queue add and reorder | **VERIFIED (BROWSER)** | Two games added, "Move 2048 earlier" changes order |
| 7 | Collections CRUD, sharing, permissions, notes, nicknames | **IMPLEMENTED BUT UNVERIFIED (AUTH)** | Permission policy fixed and unit-covered; live CRUD/sharing needs QA accounts |
| 7 | Notes HTTP 500 | **VERIFIED (UNIT), LIVE BLOCKED** | Expired-recovery P0001 path: `tests/run7f-recovery-write.test.mjs` passes |
| 7 | Settings PATCH 406 | **VERIFIED (UNIT), LIVE BLOCKED** | Array-select conditional write: `run7f-settings-write.test.mjs`, `cloud-saves.test.mjs` pass |
| 7 | Account isolation / cross-device | **BLOCKED** | No isolated QA credentials |
| 7 | Exactly one dock/queue/collections | **VERIFIED** | Counts 1/1/1 (plus one view toggle and one sort) |
| 7 | Canceled manual layout editor not restored | **VERIFIED (REGRESSION)** | No layout-editor code or UI added; legacy fields preserved only |
| 8 | Catalog counts and coverage recomputed | **VERIFIED** | `catalog.json`: 2,684 raw rows, 2,683 shipped, 1 owner-authorized excluded row, 20 categories, 2,680 local + 3 external |
| 8 | Duplicate IDs / paths | **VERIFIED** | 0 duplicate ids, 0 duplicate paths |
| 8 | Duplicate builds / titles | **INVESTIGATED** | 12 title groups; 3 same-build duplicate imports preserved; no deletion |
| 8 | Five missing launch files / three incorrect SWFs | **VERIFIED (DECLARED TARGETS)** | Exactly 5 unresolved launch files remain; 3 placeholder SWF embeds and 3 dead `$1` Ruffle loads repaired. All 474 wrappers declare a local or absolute-external target. External CDN reachability was not network-tested. |
| 8 | Missing / placeholder artwork | **VERIFIED** | 0 broken indexed files; 25 games intentionally fall back to the neutral icon |
| 8 | Categories and aliases | **VERIFIED (NO REGRESSION)** | 0 uncategorized shipped rows; aliases/search tests and the 477-test suite pass |
| 8 | Descriptions | **GAP (HONESTLY IDENTIFIED)** | 0 of 2,680 legacy rows carry a description; only 3 curated apps do, and the info menu intentionally does not render them. No copy was fabricated. |
| 9 | BTD5 ranks Bloons TD 5 first | **VERIFIED** | Real search shows `Bloons TD 5` first |
| 9 | Query/filter preserved across grid/list and player exit | **VERIFIED** | Audit keeps `2048` and the Puzzle category after player exit; grid/list and sort checks |
| 9 | Aliases, short queries, relevance | **VERIFIED (UNIT)** | Existing search-index tests in the 477-test suite |
| 10 | Familiar navigation, no redesign | **VERIFIED (VISUAL)** | Dock, tabs, cards and headings unchanged; only renderer and targeted menu/settings work |
| 10 | Typography, spacing, contrast, hierarchy | **VERIFIED (VISUAL)** | Theme, background and surface captures (chat, friends, notifications, collections, player in dark/light); contrast thresholds in Run 7F/Run 4 suites |
| 11 | Tutorial start/skip/next/back/replay/section replay | **VERIFIED** | `run7f-tutorial.mjs`: 15/15 library steps, 45 total, no disabled replays |
| 11 | Keyboard, focus restoration, mobile | **VERIFIED** | Audit: arrow advancement, Escape returns focus to Settings, card 320×206 at 390×844; info dialog also traps 24 Tabs |
| 11 | Missing-target recovery | **VERIFIED (BROWSER)** | Audit hides every target before Next; the overlay retries and settles the card at the viewport centre (x/y within 160 px of centre) |
| 11 | Account sync of tutorial progress | **BLOCKED** | No isolated QA account |
| 11 | Pending steps only when features exist | **VERIFIED** | Eligibility filters `status !== 'available'`; library targets contract test passes |
| 12 | Comparable low-end benchmark | **VERIFIED (SIMULATED)** | 6× CPU, 1366×768, constrained network; five fresh runs, median reported |
| 12 | Startup/search/scroll/long tasks | **VERIFIED (SIMULATED)** | Table below |
| 12 | Vite dev blank page | **VERIFIED** | Dev check renders landing with 0 console errors |
| 12 | Physical Chromebook | **NOT CLAIMED** | No physical hardware; all numbers are CPU/network emulation |
| 13 | Typecheck/lint/build/tests | **VERIFIED** | See commands below |
| 13 | Auth settings tests | **BLOCKED** | No credentials; production untouched |
| 13 | Push branch | **DONE** | Branch pushed after the documentation commit |

## 3. Commands and results

Run from `.run10d` unless noted.

```text
npm run typecheck                    -> exit 0
npm run lint                         -> exit 0, 0 errors, 3 pre-existing warnings
bun test tests                       -> 471 pass, 6 skip, 0 fail (477 tests, 68 files)
npm run build                        -> exit 0; entry index-*.js 1,122.50 kB, gzip 314.36 kB
node scripts/qa/run10d-catalog.mjs   -> exit 0; report written
node scripts/qa/run10d-backgrounds.mjs -> exit 0; 12 scene PNGs + 6 app PNGs
BASE=http://127.0.0.1:41730/ node scripts/qa/run10d-surfaces.mjs
                                     -> exit 0; 10 surface captures, 0 console errors
node scripts/qa/run7f-appearance.mjs -> exit 0; no console errors
node scripts/qa/run7f-tutorial.mjs   -> exit 0; 15/15 library steps, 45 total
node scripts/qa/run10d-dev-check.mjs -> exit 0; 0 console errors
BASE=http://127.0.0.1:41730/ node scripts/qa/run10d-audit.mjs
                                     -> 18 checks, 0 failures, 0 console errors, 15 screenshots
bun test tests/run7f-recovery-write.test.mjs tests/run7f-settings-write.test.mjs tests/cloud-saves.test.mjs
                                     -> 20 pass, 0 fail
```

The production preview used for the browser audit was `vite preview` on
`127.0.0.1:41730`, built from the checkpoint. The development blank-page check
used `vite` on `127.0.0.1:57123`.

## 4. Performance comparison

All runs use Chromium, 1366×768, 6× CPU throttle, 60 ms RTT and a constrained
download profile. They are simulated low-end conditions, not a Chromebook.

| Metric | Run 7A reference | Run 10D pre-optimisation | Run 10D final (median of 5) |
| --- | ---: | ---: | ---: |
| Entry JS transfer | 304,850 B | 321,278 B | **314,655 B** |
| Overlay paint | 157 ms | 120 ms | **105 ms** |
| First card | 392 ms | 412 ms | **388 ms** |
| Interactive library | 488 ms | 435 ms | **403 ms** |
| Longest main-thread task | 88 ms | 69 ms | **61 ms** |
| Mounted cards (entry) | — | 63 | **63** |
| Maximum mounted while scrolling | ~132 | 132 | **132** |
| Search typing | — | 31–39 ms | **28–42 ms** |
| Console errors | 0 | 0 | **0** |

Final runs: `scripts/perf/results/final9-{a,b,c,d,e}.json` at code head `17372c1`.
Pre-optimisation checkpoint: `run10d.json`. Reference: `final-audit.json`.
The final entry is 314,655 B (314.7 kB) as measured by the harness; Run 9 was
~317 kB. It is 9.8 kB above the Run 7A reference and ~2.3 kB below Run 9.
Five runs were taken because this host is noisy after a long session: overlay
ranged 98–114 ms, first card 375–403 ms and interactive 384–409 ms. The table
is the median of those five, not a best-of; earlier three-run sets measured
faster (97/384/400 ms), so the comparison is directional, not precise.
The regression against Run 7A is reported rather than hidden; the additional
features (22 themes, interactive background, cloud/account surfaces) account for
the difference.

Background drawing itself is cheap: 0.01 ms (grid) to 0.25 ms (static) per
frame at 1366×768 with the DPR capped at 1.5, measured over 60 frames after a
6-frame warm-up in `docs/evidence/run10/backgrounds.json`. Static is redrawn
for each benchmark frame; in the app it draws only when its settings change.

## 5. Catalog findings

- **Counts:** 2,684 raw rows; 2,683 shipped (`clsandstone-1` is one of the
  owner-authorized excluded rows); 2,680 local launch paths; 3 external URLs;
  2,860 files in `public/games`; 20 categories; 0 shipped rows without a category.
- **Duplicate ids / paths:** 0 / 0.
- **Missing launch files (5, unchanged and known):**
  `clkengriffeyjr`, `clu-can-t-believe`, `clgdwaveover100mb`,
  `clprecisionclient`, `clundertale-gameboy-1`.
- **Wrappers:** 474 HTML wrappers, all Ruffle-based; 0 missing declared targets
  after resolving absolute and external-base targets. All 474 resolve through
  an absolute URL or an external `<base href>`. External URLs were not fetched,
  so this is target-resolution coverage, not proof of live CDN availability.
- **Repaired wrappers:** `clpeggle.html`, `clgangstabean2.html`,
  `clnickelodeonsuperbrawl2.html` (placeholder embed source now matches the
  movie parameter).
- **Repaired `$1` wrappers:** `clGettothetop…`, `clicantbelieve…` and
  `clumstickman…` also contained `player.load("$1")`, a bare JavaScript
  reference that threw after the Ruffle player was created. The call now loads
  the wrapper's own external `<embed>` source. Their games were already
  resolvable; this removes the dead call rather than inventing a source.
- **Artwork:** 2,687 indexed entries, 2,655 captured + 3 verified + 29 extra
  index ids; 2,658 of 2,683 shipped games covered; 0 missing files; 25 games
  intentionally use the neutral icon.
- **Duplicate titles (12 groups):** all map to distinct files. Three are the same
  build imported twice with only the storage-shim `data-game` id changed:
  Eaglercraft Beta 1.3 Offline, Eaglercraft Indev Offline and Helios Offline.
  They are preserved because ids are stable saved-data keys; deleting either
  would break existing references. The remaining nine differ in wrapper or
  source, including real distinct versions (e.g. Earthworm Jim Game Gear vs
  Genesis).
- **Provenance debt:** 506 of the 2,849 HTML files in `public/games` contain
  Ultimate Game Stash `<Module>` markup before `<html>` (332 of them start with
  it). 474 of them are shipped wrappers whose actual game loads through Ruffle
  and an external base. This was not mass-rewritten in Run 10D; a bulk edit
  without per-file verification would risk breaking working games.

## 6. Evidence and screenshots

- `docs/evidence/run10/audit.json` — 18 browser checks and 15 screenshots.
- `docs/evidence/run10/backgrounds.json` — control matrix (including speed on
  all five animated presets) and draw timings.
- `docs/evidence/run10/surfaces/` — Chat, Friends, Notifications, Collections and
  the player, each in dark and light, with `surfaces.json` recording 10 captures
  and 0 console errors.
- `docs/evidence/run10/catalog.json` — full recomputed catalog report.
- `docs/evidence/run10/backgrounds/*.png` — dark/light renderer captures and
  in-app captures for all six presets.
- `docs/evidence/run10/shots/` — startup wordmark, startup toggle, four
  representative theme surfaces, settings appearance, short-viewport info menu,
  mobile tutorial card.
- `docs/evidence/run10/themes/` and `scripts/qa/shots-run7f/` — day/night,
  gray/white/black and automated appearance captures.
- `scripts/perf/results/final9-*.json` — final low-end runs at `17372c1`.

## 7. Blocked and unverified

These are not claimed as working:

1. **Authenticated appearance/startup/theme/wallpaper persistence,
   cross-device sync and account isolation.** The isolated QA Supabase project
   (`wkdlsaydqyymynoipmhl`) was named in the brief, but no test account, anon key
   or service access was available in the workspace. Production data was not
   touched, so no account was created.
2. **Ratings write flows** (1–5, change, remove, aggregate, failed writes,
   persistence). Guest gate and sorting are verified; authenticated writes are
   blocked by (1).
3. **Collections authenticated CRUD, sharing, invitations, notes, nicknames,
   account isolation and cross-device persistence.** The permission policy is
   fixed and unit-covered, but live writes are blocked by (1).
4. **Physical Chromebook measurement.** All performance figures are simulated.
5. **Live Supabase verification of the notes 500 and settings 406 fixes.**
   Both fixes live in the shared base and pass dedicated regression tests; no
   authenticated request was possible.
6. **Catalog descriptions.** The source has no description copy for legacy
   games, so “correct descriptions” cannot be verified without fabricating it.
   Names and aliases are covered by the catalog/search tests. This is recorded
   as a content gap for the owner, not silently filled.
7. **Inherited Soundboard app.** `Soundboard` is still present in `src/App.tsx`
   and its wrapper loads external ad scripts, but it comes from the shared base
   `cc2a1d8`; Run 10D neither restored nor removed it. Removing a shipped app is
   an owner product decision, so it is recorded here rather than changed.
8. **Cross-device startup changes** apply on the next load. A same-session
   settings read never overrides a switch the visitor has used, so a change
   made on another device is picked up on reload rather than pushed into the
   open session. This is deliberate, not a sync claim.

## 8. Integration instructions for Worker A

1. Fetch `run10/library-appearance-performance`; verify the head commit and that
   the base is `cc2a1d8`.
2. Cherry-pick or merge the branch into the consolidated release branch. No
   database migration and no environment variable is required.
3. Overlapping files:
   - `src/App.tsx` — `SEARCHABLE_BY_ID`, `userId` passed to `CollectionsPanel`.
     Worker B's chat appearance work does not touch these lines, but rebase
     `App.tsx` carefully.
   - `src/components/GameInfoMenu.tsx` — viewport clamp and field errors. Worker C
     should keep save-management controls alongside these changes.
   - `src/hooks/useLibraryCustomization.ts` — membership permissions and throwing
     saves. Worker C owns cloud-save controls; no save logic was changed here.
   - `src/components/Settings.tsx` — untouched by Run 10D.
4. Keep `vite.config.ts`'s `optimizeDeps.entries: ['index.html']`; without it the
   dev server scans thousands of game HTML files and serves a blank page.
5. Run `npm run typecheck`, `bun test tests`, `npm run build`, then the three
   `scripts/qa/run10d-*.mjs` harnesses against a preview. The audit expects a
   guest-capable build and a 1440×768+ preview.
6. Do not restore Xylora, Bull-33, Sandstone proxy shells, Soundboard,
   inactivity-based account deletion or the canceled layout editor. The catalog
   report deliberately keeps Sandstone's raw rows but the app excludes them.
   Soundboard remains inherited from the base; removing it needs owner approval.
7. Before shipping, run the authenticated flows from section 7 against the
   isolated QA project. Those are the only remaining acceptance gaps.
