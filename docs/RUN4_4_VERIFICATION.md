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
| Games researched in this run | 157 |
| — status `verified` (artifact or documented facts) | 66 |
| — status `partial` (some fields still unknown) | 81 |
| — status `unknown` (sources found, but nothing safe to claim) | 10 |
| Games with verified alternative names | 91 |
| Games with a player-count range | 284 (185 declared by the shipped wrapper config, 99 researched) |
| Games with attributable input methods | 1,263 (Flash/Ruffle and EmulatorJS builds plus research) |
| Games with verified single/multiplayer capability | 132 |
| Catalog entries with platform verified | 2,617 |
| Catalog entries not yet researched for gameplay metadata | 2,551 |

Alternative names are additive only; existing curated aliases in
`src/data/catalog.ts` are untouched. Examples now searchable: `BTD5`,
`Bloons Tower Defense 5`, `FNaF`, `OoT` / `Ocarina of Time`, `SF2`,
`Street Fighter II`, `SSB`, `MK64`, `SMA2`, `1v1 LOL`. Generic keywords and
invented spelling variants are **not** added — only documented names are present.

Research ran in sixteen independent batches (`scripts/run44/research/batch-a…p.json`),
each validated by the shared schema before it can be merged. When a later batch
re-described an already-researched id, the fields were merged into the original
sourced record instead of creating a duplicate or silently overwriting it.

### Unresolved entries (10) and why

These were investigated and deliberately left `unknown`; none inherits another
game's capabilities:

- `clagariolite` — third-party "lite" variant; official Agar.io facts not applied.
- `clchess` — the catalog title identifies no particular implementation.
- `clgeometrydashwave` — fan-made wave game; Geometry Dash facts not applied.
- `clgranny22` — no documented game with that title; DVloper's listed games are Granny and Granny: Chapter Two.
- `clgta2` — no Game Boy Advance release of GTA 2 exists; the GBA Grand Theft Auto is *Advance*, a different game.
- `clmadalinstuntcars` — the developer page lists the game but documents no modes, counts or controls.
- `clmegaman2gba` — no GBA release of Mega Man 2 exists; the planned cartridge was cancelled.
- `clminecraft1-8-8` — the wrapper is not identifiable as the documented Eaglercraft build.
- `clpaperio` — the official listing describes the mobile release, not this browser build.
- `cl1v1tennis` — no documented game with that exact title; the nearest candidate cannot be confirmed as this build.

Two of these (`clgta2`, `clmegaman2gba`) also mean the catalog's *platform* label
for those rows is unverified — the artifact inventory, not the title, still
decides what the UI shows, and the research notes record the mismatch.

Known-good facts remain findable for the rest: `clslope` and similar records that
the publisher identifies but does not describe carry no invented modes.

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

## 5. Bundle size

| Measure | Baseline (`origin/main`) | Run 4.4 |
| --- | --- | --- |
| JS bundle, minified | 2,511.93 kB | 2,606.10 kB |
| JS bundle, gzip | 410.26 kB | 437.49 kB |
| Added network requests | — | 0 |

The +25 kB gzip is the compact metadata itself (platform id lists plus researched
records); sources, notes and research status stay out of the bundle. No runtime
fetch, no catalog rescan per keystroke: the platform map is built once and the
search index only rebuilds when the account's nicknames change. A test performs
200 full-catalog searches and asserts they finish well under two seconds
(measured ~150 ms in this environment).

## 6. Tutorial integration

`src/lib/tutorialSteps.ts` declares two steps in Run 4.3C/4.3B's registry shape
(`src/tutorials/registry.ts` on the library-customization branch): `id`,
`feature`, `section`, `featureVersion`, `title`, `instruction`, `target`,
`status`, `navigate`, `fallback`. The targets are real `data-tutorial` values —
`library-search` and `library-filters` — added to the shell, not CSS selectors.
`registerRun44TutorialSteps(register)` hands the steps to the central registry
and is a no-op when it is absent, so no second tutorial engine exists and no
tutorial UI is rendered by this run. `tests/run44-tutorial.test.mjs` asserts the
shape and that every target still exists in `src/App.tsx`.

## 7. Verification actually run

| Check | Result |
| --- | --- |
| `npm run typecheck` | exit 0 |
| `npm run lint` | exit 0 (2 `react-refresh` warnings in `src/theme/Ambient.tsx`, pre-existing) |
| `npm run build` | exit 0, 2,606.10 kB (437.49 kB gzip) |
| `bun test tests` | 223 pass, 2 fail, 1 error (changelog history, pre-existing) |
| `bun test tests/run44-*.test.mjs` | 26 pass, 0 fail |
| `node scripts/qa/run44-filter-check.mjs` (headless Chromium, dev server) | pass, 0 console/page errors |

The failures and the suite-level error are **pre-existing and unrelated**:
"the committed changelog holds the real merged history" fails identically on a
clean `origin/main` checkout (`/tmp/geegle-main-check`), which also reports
`2 fail, 1 error`. The Run 4.4 files pass in isolation (26/26), and nothing in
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
| Flash + Multiplayer | 10 |
| Remove the Flash chip only | 52 (multiplayer across all platforms) |
| Clear all | 2,708 and the chip row disappears |
| Multiplayer only | 52 |
| Multiplayer + "include unverified details" | 2,658 (widens, as documented) |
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

## 9. Missing game files

Five catalog rows point at a `/games/*.html` file that is not in the repository.
None was deleted, and no launch path was invented. Investigation results:

| Entry | Path | Finding |
| --- | --- | --- |
| `clgdwaveover100mb` | `clgdwaveover100mb.html` | No file and no same-named asset anywhere in `public/games`. |
| `clkengriffeyjr` | `clkengriffeyjr.html` | Missing. The catalog also has a *different* row, `clkengriffeyjrpresentsmajorleaguebaseball`, whose file exists; the two are distinct games (N64 vs SNES), so the existing file was **not** substituted. |
| `clprecisionclient` | `clprecisionclient.html` | No file and no related asset. |
| `clu-can-t-believe` | `clu-can-t-believe.html` | No file and no related asset. |
| `clundertale-gameboy-1` | `clundertale-gameboy-1.html` | Missing. Other Undertale variants exist as separate entries with their own files; none is the Game Boy fan port, so none was reused. |

These rows stay visible and honest: Run 5 owns restoring or retiring catalog
entries, and this run reports the gap instead of hiding it. Restoring a file
requires the legitimate original asset; nothing was downloaded or reconstructed.

## 10. Coordination with Run 4.3B (PR #27)

PR #27 (`feature/geegle-run4-3b-library-customization`, draft, unmerged) was
inspected at commit `04d6086`. The interface split holds:

- **Run 4.4 owns** the global catalog metadata, verified alternative names, the
  search ranking index, the advanced filter engine and its panel.
- **Run 4.3B owns** personal nicknames, notes, collections, ratings, layouts and
  library presentation.

No duplicate engine is introduced on either side:

- The search index takes nicknames as an argument —
  `buildSearchIndex(entries, nicknames)` — so 4.3B's private nicknames are
  searched by the same ranking function instead of a second search engine. The
  index never reads account data itself, so a nickname cannot leak between
  accounts (`tests/run44-search.test.mjs` covers this).
- 4.4's tutorial steps were rewritten into 4.3B/4.3C's registry shape
  (`src/tutorials/registry.ts` there): stable `feature` ids, `section`,
  `featureVersion`, `instruction`, `status`, `fallback`, and a `target` that is
  a real `data-tutorial` value. `src/App.tsx` now carries
  `data-tutorial="library-search"` and `data-tutorial="library-filters"`, and
  `tests/run44-tutorial.test.mjs` fails if a declared target disappears.
  `registerRun44TutorialSteps(register)` hands the two steps to the central
  registry; it is a no-op until that registry is present, so this branch still
  runs alone.
- Filters and search state live in `App.tsx` above the grid/list switch, so a
  view change in 4.3B keeps both. No 4.3B file was modified or overwritten.

## 11. Performance measurements

Measured on this machine with `bun` over the real 2,708-entry catalog
(`buildSearchIndex`, `searchIndex`, `applyAdvancedFilters`, `countFacets`):

| Operation | Result |
| --- | --- |
| Build the search index (2,708 entries, aliases included) | ~13 ms, once per catalog/nickname change |
| Search a query, average of 10 representative queries | ~12.8 ms |
| Worst measured query (`grand theft auto`) | ~42.6 ms |
| Apply an advanced filter across the whole catalog | ~5.3 ms |
| Count all facet values | ~11 ms |
| Browser bundle (gzip) | 437.49 kB total, +~27 kB over the 410.26 kB baseline |

No network requests are added: metadata, aliases and research citations are
bundled at build time, and only the compact fields ship (citations and notes
stay in `docs/run44/progress.json`). Search and filter work happen in memory on
the already-rendered catalog, so the honest limitation is that the worst
three-token query is in the tens of milliseconds rather than single digits.

## 12. Known limitations

- 2,551 of 2,708 catalog entries have no researched gameplay metadata beyond
  platform and (where the wrapper declares it) a player range. They are marked
  unknown, and the interface treats them that way.
- Only 132 games currently have a verified single/multiplayer flag, so the
  play-mode facets are accurate but sparse; the counts make that visible.
- Player ranges from `window.gameconfig` are declared by the shipped wrapper,
  not by the original game's manual. They are labelled as artifact-derived in
  the progress manifest.
- Nickname storage is per-browser per-account; cross-device sync belongs to
  Run 4.3B.
- 96 entries have no platform marker at all; 5 reference files that are not on
  disk.
- No artwork was added, and no new third-party assets or services were used.

## 13. Automated extraction layers (this session)

Manual per-game research was the throughput bottleneck (12 subagents produced 98
games). Two non-manual layers were added before more agents were dispatched.

### 13.1 Artifact extractor — `scripts/run44/extract-artifacts.mjs`

Reads every shipped wrapper and records what the wrapper itself declares, never
what the title implies. Output: `docs/run44/artifacts.json` (provenance
`local-artifact`).

| Measure | Value |
| --- | --- |
| Catalog rows scanned | 2,708 |
| Wrappers exposing an asset URL | 1,333 |
| Asset filenames yielding a name | 1,311 |
| Emulated ROMs yielding a region tag | 306 |
| Unique Unity build manifests reachable | 53 (40 returned `productName`) |
| Rows pointing at one *shared* asset URL | 26 groups |

Two genuine catalog defects surfaced and were **not** silently repaired:

- `clbloons`, `clbloons2`, `clbloonspp1`, `clbloonspp2`, `clbloonspp3` all load the
  same `bloons.swf`; `cljetrush`/`clleaderstrike`/`clpixelcombat2`/`clslope3` share
  one build. Five rows ship one game.
- 122 rows reference an asset whose filename is a placeholder (`i-forgot`).

Both belong to the missing-file work owned by the runtime-classification run, so
they are recorded rather than repointed here.

### 13.2 Derived metadata — `scripts/run44/derive-metadata.mjs`

Deterministic, whole-catalog, and explicitly **not** research. Every value carries
`status: "derived"`.

- Title acronyms (`Bloons TD 5` → `BTD5`, `Super Mario World` → `SMW`) for 852 rows.
- Unity build `productName` when it differs from the shelf title (16 rows).
- Ambiguous inputs are refused: version-like numbers (`Famidash 1.2.8`), embedded
  numerals (`Super Mario 3 Mix`) and all-caps initialisms (`Bloons TD 5`) produce no
  acronym, because the result would be a name the game never has. `Five Nights at
  Freddy's` correctly yields `FNF`, not `FNFS`.

Derived records merge **below** research and are excluded from every researched or
"verified alias" total, so the manifest cannot be inflated by them.

### 13.3 Import sanitiser — `scripts/run44/import-tsv.mjs`

Batch data is written as compact TSV (`docs/run44/research-tsv/`) and expanded into
validated JSON. Columns are located by shape, not position, after a column-drift
bug produced invalid batches. Three rules prevent overstatement:

- a capability claim with no source URL is **dropped** and the record becomes `unknown`;
- a note naming a port, remaster, re-release or "different game" demotes the record to
  `partial`;
- `verified` requires a player range plus both single/multiplayer set.

7 of 270 imported records were demoted by these rules; 22 with claims and no source
had those claims stripped.

## 14. Coverage after this session

| Field | Entries | Share of 2,708 |
| --- | --- | --- |
| Platform (verified from artifact) | 2,617 | 96.6% |
| Researched record (any) | 562 | 20.8% |
| Any alternative name (researched + derived) | 1,291 | 47.7% |
| — researched alternative names only | 496 | 18.3% |
| Player-count range | 263 | 9.7% |
| Singleplayer flag | 282 | 10.4% |
| Multiplayer flag | 219 | 8.1% |
| Local multiplayer flag | 179 | 6.6% |
| Online multiplayer flag | 171 | 6.3% |
| Co-op flag | 148 | 5.5% |
| Competitive flag | 185 | 6.8% |
| Input methods (researched) | 328 | 12.1% |
| Input methods (researched + runtime) | ~1,600 | Flash and EmulatorJS rows inherit documented runtime input |

Research status split: 105 verified, 283 partial, 174 explicitly unresolved.

## 15. Verification after the automated layers

- `bun test tests/run44-*.test.mjs` — 26 pass, 0 fail.
- `npm run typecheck` — exit 0.
- `npm run build` — exit 0, 2,672.69 kB / 452.06 kB gzip (baseline 410.26 kB).
- Headless Chromium (`scripts/qa/run44-filter-check.mjs`): 2,708 cards, Flash 513,
  Flash + multiplayer 17, clear-one 102, clear-all 2,708 with chips gone,
  `BTD5` → 5 results with `BTD 5` and `Bloons TD 5` first, 0 console errors.

The multiplayer facet rising from 10 to 17 is the expected effect of sourced
multiplayer flags for 219 entries; it is not a filter change.
