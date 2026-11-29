# Run 4.4 — catalog metadata, alternative names and advanced filtering

Branch: `feature/geegle-run4-4-catalog-metadata` (draft PR, not merged).
All figures below were produced by the scripts and tests named next to them; the
machine-readable source of truth is `docs/run44/progress.json`.

> **Shared-worktree note.** This branch was developed in a separate Git worktree
> (`../geegle-run4-4-catalog-metadata`) because another FreeBuff session was
> active in the original workspace. That session's branch
> `feature/geegle-run4-3b-library-customization` contains an early snapshot of
> these Run 4.4 files; this branch is the authoritative version.

## 1. Actual catalog inventory

`node scripts/run44/inventory.mjs` (`docs/run44/inventory.json`):

| Measure | Value |
| --- | --- |
| Catalog rows in `src/data/raw/*.txt` | 2,708 |
| Unique canonical ids | 2,708 |
| Duplicate ids | 0 |
| Entries with a local artifact | 2,704 |
| Entries whose launch path is external | 4 |
| Referenced files missing from disk | 5 |
| Entries with a platform verified from the artifact | 2,617 (96.6%) |
| Entries whose platform stays unknown | 91 |

Missing local files (reported, not "fixed" by inventing a path):
`clgdwaveover100mb`, `clkengriffeyjr`, `clprecisionclient`,
`clu-can-t-believe`, `clundertale-gameboy-1`.

Platform distribution, each verified from the shipped artifact:

| Platform | Count | | Platform | Count |
| --- | --- | --- | --- | --- |
| HTML5 | 774 | | NES | 97 |
| Flash | 513 | | SNES | 79 |
| Unity WebGL | 439 | | Nintendo 64 | 88 |
| Game Boy Advance | 253 | | PlayStation | 70 |
| Nintendo DS | 124 | | Sega Genesis | 69 |
| Arcade | 39 | | Atari 2600 | 14 |
| Game Gear | 14 | | Jaguar | 10 |
| Game Boy | 9 | | Master System | 8 |
| Saturn | 5 | | External | 4 |
| Neo Geo Pocket | 3 | | Lynx / WonderSwan | 2 / 2 |
| ColecoVision | 1 | | Unknown | 96 |

### How platform is derived (no guessing from titles or artwork)

`scripts/run44/inventory.mjs` reads the file that would actually be served and
accepts only explicit markers:

- `RufflePlayer` / `ruffle.js` → Flash
- `unityInstance` / `.unityweb` → Unity WebGL
- `window.gameconfig { core: … }` → the declared emulator core
- `EJS_core = "…"` → the declared EmulatorJS core (including `parallel_n64`)
- a remote `<base href>` / HTML5 framework / canvas / iframe → HTML5

An earlier draft scanned loosely for `/gba/` and misclassified
**Hill Climb Racing 2** as Game Boy Advance because its WebGL shader source
contains the token `RGBA`. The detector now uses exact config values, and
`tests/run44-metadata.test.mjs` locks that regression down. Entries without a
marker are reported as `unknown` (91), never assigned the nearest guess.

## 2. Researched metadata and alternative names

`node scripts/run44/build-metadata.mjs` merges the research batches in
`scripts/run44/research/*.json` (validated by `scripts/run44/schema.mjs`) with
the artifact inventory.

| Measure | Value |
| --- | --- |
| Games researched in this run | 59 |
| — status `verified` (artifact or documented facts) | 29 |
| — status `partial` (some fields still unknown) | 27 |
| — status `unknown` (sources found, but nothing safe to claim) | 3 |
| Games with verified alternative names | 41 |
| Games with a player-count range | 216 (185 declared by the shipped wrapper config, 31 researched) |
| Games with attributable input methods | 1,238 (Flash/Ruffle and EmulatorJS builds plus research) |
| Games with verified single/multiplayer capability | 49 |
| Catalog entries with platform verified | 2,617 |
| Catalog entries not yet researched for gameplay metadata | 2,649 |

Alternative names are additive only; existing curated aliases in
`src/data/catalog.ts` are untouched. Examples now searchable: `BTD5`,
`Bloons Tower Defense 5`, `FNaF`, `OoT` / `Ocarina of Time`, `SF2`,
`Street Fighter II`, `SSB`, `MK64`, `SMA2`, `1v1 LOL`. Generic keywords and
invented spelling variants are **not** added — only documented names are present.

Ambiguous entries were deliberately left unresolved rather than credited with the
original game's facts:

- `clagariolite` — a third-party "lite" variant; official Agar.io facts not applied.
- `clgeometrydashwave` — a fan-made wave game; Geometry Dash facts not applied.
- `clslope` — the publisher page identifies the original but documents no modes.

`sources` and `notes` for every record live in `docs/run44/progress.json`; they
are not shipped in the browser bundle.

## 3. Search

`src/lib/search.ts` ranks, best first: exact canonical title → exact personal
nickname → exact verified alternative name → title prefix → nickname/alias
prefix → category → fuzzy token match. Normalisation strips punctuation,
diacritics and spacing, and each query token must match something, so
"five nights at freddys", "1v1 lol" and "1V1.LOL" all resolve correctly, while
unrelated games stay out. Short tokens get a tight edit budget (1 edit for ≤5
characters) after a test showed "the cone game" fuzzy-matching unrelated titles.

Personal nicknames (`src/lib/nicknames.ts`) are stored per account under
`geegle-game-nicknames:<owner>` and are only added to that account's index.
`tests/run44-search.test.mjs` proves the same nickname on another account does
not resolve to the first account's game. Run 4.3B owns the nickname interface and
account sync; this run supplies the storage contract and search integration.

## 4. Advanced filtering

`src/lib/catalogFilters.ts` + `src/components/AdvancedFilters.tsx` add a Filters
control beside the existing category row. Facets: player count, single/multi
player, local/online, input method, platform family, co-op/competitive, plus
"Include games with unverified details".

- Values inside one facet are OR; facets combine with AND.
- Unknown metadata is never treated as "unsupported". A positive filter excludes
  unknown entries; the explicit checkbox includes them, and the panel says so.
- Active filters appear as removable chips with a per-chip ×, a "Clear all"
  action and a visible count; the toggle shows the active-filter count.
- Search, category chips, favourites, collections/ratings, recent games,
  grid/list rendering and game launching are unchanged — filtering only narrows
  the list handed to `Library`.
- Facet counts are computed from the current search + category result, not the
  whole catalog, so the numbers describe what the visitor is looking at.

## 5. Performance

| Measure | Baseline (`origin/main`) | Run 4.4 |
| --- | --- | --- |
| JS bundle, minified | 2,511.93 kB | 2,587.92 kB |
| JS bundle, gzip | 410.26 kB | 435.69 kB |
| Added network requests | — | 0 |

The +25 kB gzip is the compact metadata itself (platform id lists plus researched
records); sources, notes and research status stay out of the bundle. No runtime
fetch, no catalog rescan per keystroke: the platform map is built once and the
search index only rebuilds when the account's nicknames change. A test performs
200 full-catalog searches and asserts they finish well under two seconds
(measured ~150 ms in this environment).

## 6. Tutorial integration

`src/lib/tutorialSteps.ts` declares two steps with stable ids and real anchors
(`#library-search`, `[data-filters-toggle]`) and exposes
`registerRun44TutorialSteps(register)` for Run 4.3C's centralized registry. No
tutorial UI is rendered by this run.

## 7. Verification actually run

| Check | Result |
| --- | --- |
| `npm run typecheck` | exit 0 |
| `npm run lint` | exit 0 (2 pre-existing `react-refresh` warnings in `src/theme/Ambient.tsx`) |
| `npm run build` | exit 0, 2,116 modules transformed |
| `bun test tests` | 217 pass, 1 skip, 2 fail, 1 error |
| `bun test tests/run44-*.test.mjs` | 20 pass, 0 fail |
| `node scripts/qa/run44-filter-check.mjs` (headless Chromium, dev server) | pass, 0 console/page errors |

The failures and the suite-level error are **pre-existing and unrelated**:
"the committed changelog holds the real merged history" fails identically on a
clean `origin/main` checkout (`/tmp/geegle-main-check`), which also reports
`2 fail, 1 error`. The Run 4.4 files pass in isolation (20/20), and nothing in
Run 4.4 touches the changelog.

Browser check of the filter panel: see section 8.

## 8. Browser check

`scripts/qa/run44-filter-check.mjs` drives headless Chromium against the Vite dev
server (start the server, then run the script). Actual output:

| Check | Observed |
| --- | --- |
| Cards before any filter | 2,708 |
| Platform → Flash chip label | "Flash 513" |
| Cards after Flash | 513 (matches the verified inventory) |
| Flash + Multiplayer | 4 |
| Remove the Flash chip only | 22 (multiplayer across all platforms) |
| Clear all | 2,708 and the chip row disappears |
| Multiplayer only | 22 |
| Multiplayer + "include unverified details" | 2,689 (widens, as documented) |
| Suggestions for "BTD5" | "BTD 5", "Bloons TD 5", "Bloons TD 3", "Bloons TD 4", "Bloons Tower Defense 1" |
| Enter on "BTD5" | 5 results (BTD 3/4/5 plus the two full names), status "5 results for “BTD5”" |
| Private nickname "the cone game" for the guest account | Slope is the first suggestion |
| Console and page errors | none |

The browser run also caught a real defect that the unit tests missed: the fuzzy
budget was only enforced inside the distance function, so the acceptance test
compared against the global threshold and **every** entry matched every query
(the library showed 2,698 results for "BTD5"). The root cause is fixed in
`searchIndex`/`tokenFuzzyScore`, and a regression test now asserts that "zzz"
matches almost nothing and that "BTD5" keeps a short result set.

## 9. Known limitations

- 2,649 of 2,708 catalog entries have no researched gameplay metadata beyond
  platform and (where the wrapper declares it) a player range. They are marked
  unknown, and the interface treats them that way.
- Only 49 games currently have a verified single/multiplayer flag, so the
  play-mode facets are accurate but sparse; the counts make that visible.
- Player ranges from `window.gameconfig` are declared by the shipped wrapper,
  not by the original game's manual. They are labelled as artifact-derived in
  the progress manifest.
- Nickname storage is per-browser per-account; cross-device sync belongs to
  Run 4.3B.
- 96 entries have no platform marker at all; 5 reference files that are not on
  disk.
- No artwork was added, and no new third-party assets or services were used.
