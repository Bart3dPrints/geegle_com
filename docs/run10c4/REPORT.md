# Run 10C.4 — final player, application and cloud-save completion

Branch: `run10/player-cloud-saves`
Starting remote commit: `d9708b96ca057db45a0376388154e458034335cb`
GUST integration commit: `e93b7ea7b9c7820c483dd55925e77eb69cfa6bf4`
Environment: FreeBuff Desktop on the owner's macOS host, Chromium through Playwright,
production build served at `http://127.0.0.1:4174`.
Isolated QA project: `wkdlsaydqyymynoipmhl` (no production writes).

## 1. Result

The four application cards now launch through GUST, each with its own card image:

| Card | Entry id | Launch document | Card image |
| --- | --- | --- | --- |
| GUST Browser | `gust-browser` | `/apps/gust/GUST.html` | `/artwork/gust.jpg` |
| Everythingle | `everythingle` | `/apps/gust/everythingle.html` | `/artwork/everythingle.webp` |
| Krillion | `clkrillion` | `/apps/gust/krillion.html` | `/artwork/clkrillion.webp` |
| Krillion Backup | `clkrillion-backup` | `/apps/gust/krillion-backup.html` | `/artwork/clkrillion-backup.webp` |

`GUST_ENTRIES` is the only source used by the application grid. The two legacy
file-derived Krillion rows are excluded and no game has two visible cards.

The three derived launchers are byte-identical to each other and differ from the supplied
files only in the GUST bootstrap. They do not contain a launcher overlay, `GUST_LAUNCH_URL`
or the upstream Discord client token. All four launchers and their licences are served from
`public/apps/gust/`. The derived files are AGPL-3.0; notices and SHA-256 sums are shipped
as `THIRD-PARTY-NOTICES.txt` and `SHA256SUMS.txt`.

## 2. Browser verification

Playwright navigated the real production build, signed in as `qauser1`, opened each card,
started GUST, waited for the player to fill its viewport, then read the destination frame.
The run was repeated after the final card-ID change, so the evidence uses the current four IDs.

| Card | Destination frame title | Result |
| --- | --- | --- |
| GUST Browser | `Example Domain` | **pass** |
| Everythingle | `Everythingle – Unlimited Wordle, Globle, Worldle & More` | **pass** |
| Krillion | `Krillion – The Free Rare-Answer Trivia Game \| Daily Dive` | **pass** |
| Krillion Backup | `Krillion Unlimited: Free Unlimited Krillion Game, No Daily Limit` | **pass** |

For every card:

* the iframe `src` was exactly `/apps/gust/<expected-file>`;
* the sandbox did **not** include `allow-same-origin` or `allow-top-navigation`;
* the player filled the card viewport;
* the GUST shell answered `gust://newtab` in its own omnibox;
* `window.origin` inside the shell was `http://127.0.0.1:4174`, and `document.origin`
  inside the destination was `null`;
* `localStorage` and `cookie` inside the shell threw `SecurityError`; in the destination,
  `parentStorage` and `parentDocument` threw `SecurityError`;
* navigating away stayed inside Geegle rather than replacing the application tab.

The seven repeated console messages per card are the expected
`Failed to read the 'localStorage' property ... sandboxed and lacks the 'allow-same-origin' flag`
from the third-party page. They are the isolation working, not application failures.

Artifacts: `docs/run10c4/gust-integration.json` and four screenshots under
`docs/run10c4/shots/`. Raw console errors and per-card isolation captures are in the JSON.

## 3. Checks run on the committed tree

Command results on `e93b7ea` plus the documentation-only changes:

| Check | Command | Result |
| --- | --- | --- |
| TypeScript | `bun run typecheck` | exit 0 |
| Lint | `bun run lint` | exit 0, 0 errors, 3 pre-existing `react-refresh` warnings |
| Focused tests | `bun test tests/run10c3-gust-integration.test.mjs tests/public-content.test.mjs` | 16 pass, 0 fail |
| Full unit suite | `bun test tests` | **477 pass, 6 skip, 0 fail** (483 tests, 70 files) |
| Node-only GUST test | `node --test tests/run10c3-gust-integration.test.mjs` | 7 pass, 0 fail |
| Production build | `bun run build` | exit 0 |
| Browser harness | `node scripts/qa/run10c3-gust-integration.mjs` | 4/4 cards pass |
| Notices regression | `tests/public-content.test.mjs` | pass |

The build reports the existing warning that the main Vite chunk is larger than 500 kB. No
new failing build, type or lint error was introduced. `src/data/changelog.json` is regenerated
by the build and was reverted, not committed, because it is an unrelated generated artifact.

## 4. Launch performance checkpoint

After the GUST integration, the owner reported slow card launches. The measured change is in
`docs/run10c4/PERFORMANCE.md` and the raw four runs are in `docs/run10c4/load-timing.json`.

On Chromium with 4× CPU throttling and Fast 3G:

* player shell: **329 ms cold before → 44–70 ms after**;
* application request: **251 ms → 44–70 ms**;
* GUST shell body: **1,050 ms cold before → 826–1,093 ms cold**, **658–659 ms warm**.

Root causes were the lazy player chunk being fetched only after the click and an extra
uncached `HEAD` of the whole 3.6 MB bundled document on every launch. The probe now runs
only for remote destinations (bounded to 4 seconds), and only the small player chunk is
prefetched after the library paints. The sandbox, card IDs, artwork, WISP relay selection and
licences are unchanged. WISP and the destination's own JavaScript remain external
bottlenecks, so the shell target is measured separately from in-game destination latency.

## 5. Preserved prior work

This change is limited to the application launch path, the catalogue and the matching tests.
It does not alter the save adapter, Supabase schema or migrations, chat, notifications,
account settings, appearance or the emulator wrapper. The previously verified work remains in
place:

* 911 EmulatorJS wrapper configuration and pinned runtime;
* service-worker-only storage shim / account-scoped game storage;
* Spacebar Clicker initialisation and particle cleanup;
* Pokémon Gold host hook / emulator-core repairs;
* authenticated Spacebar and Quantum Clicker cloud-save restoration (12 points) and
  second-account isolation;
* Everythingle artwork, Krillion duplicate removal and exact Krillion Backup title;
* Krillion Daily/Unlimited scoring and round progression;
* minimal player fullscreen, exit, reopen and Back controls.

## 6. Remaining Run 10C work — not claimed as done

These are **not** completed by this session and must not be counted as passes:

1. **Real battery-backed save.** The fixed button plan remains nondeterministic because the
   Game Boy attract loop varies. `docs/run10c1/battery-boot.json` shows the runtime had no
   `EmulatorJS-states` database, so a real Pokémon Gold save was never proven. A screen-state-
   driven route is required. No synthetic SRAM or emulator save state may be substituted.
2. **Authenticated emulator-state restore.** The existing 13,832-byte EmulatorJS state and
   local adapter evidence does not prove write/read/restore through authenticated Supabase in a
   fresh browser context with account B denied.
3. **Game-written IndexedDB saves.** No representative title's own stable storage write has
   been captured and restored through the adapter.
4. **Save-management UI.** Save now, automatic saving, device/cloud revisions, conflicts,
   import/export, reset, recovery and offline flows still need browser acceptance. Migration
   0018's snapshot-reason constraint remains worker A's ownership; do not allocate a competing
   migration.
5. **Firefox and WebKit application acceptance.** Only Chromium has been run.
6. **Local static build browser test.** The build succeeds; its relative paths and offline
   behavior have not been re-verified in a browser in this run.
7. **A genuinely separate game origin.** The current boundary is an opaque-origin sandboxed
   iframe, not a separately hosted origin. The sandbox blocks parent storage, cookies and
   top navigation, but it is not the stronger separate-origin architecture requested.
8. **External WISP relay availability.** GUST's default pool is third-party infrastructure
   (`wss://wisp.mercurywork.shop/`, `wss://wisp.freewisp.org/`, `wss://anura.pro/`, and others).
   The integration works in this run, but relay availability and authorization are outside this
   repository.

Production was not modified, deployed or merged. PR #43 was not merged.

## 7. Handoff to worker A

The branch is ready for the final PR once the documentation commit is pushed. Worker A should:

1. Re-run `bun run typecheck`, `bun run lint`, `bun test tests` and `bun run build` on the
   final branch head.
2. Re-run `node scripts/qa/run10c3-gust-integration.mjs` against a fresh production build.
3. Confirm all four card IDs appear once and resolve to `/apps/gust/`.
4. Integrate the branch into PR #43; do not create a competing PR or merge into `main`.
5. Treat the battery-save, authenticated state, IndexedDB and save-management gaps above as
   remaining work, not as completed acceptance.

No production Supabase schema or migration changed. No credentials or tokens are committed.
