# Run 10C — applications, player and cloud saves

> **Superseded by Run 10C.1 (`docs/run10c1/REPORT.md`).** The checks below
> describe `e332eb5`, not the newer branch head. Run 10C.1 corrects two claims
> here: `clpokemongold`'s ROM is **not** a 404 (it answers HTTP 200) and its
> wrapper is repaired, and Spacebar Clicker's bootstrap/save path is fixed. Read
> this file as the history of what was verified at `e332eb5`.

- Branch: `run10/player-cloud-saves`
- Shared base: `cc2a1d8` (worker A's `run10/shared-base`)
- Environment: this machine, 2026-12-03. Chromium (Playwright bundle); local
  production build at `http://127.0.0.1:4174`; the launchers from `file://`.
  **Not deployed**, **no production database** and **no live Supabase project**.
- PR #44 and the Run 9 improvements are preserved: the base is worker A's,
  no player or save code outside the change below was rewritten, and no
  migration was added.

## Checks (this branch, after the change)

| Command | Result |
| --- | --- |
| `bun run typecheck` | exit 0 |
| `bun run lint` | exit 0, 0 errors, 3 pre-existing fast-refresh warnings |
| `bun test tests` | **0 fail** (465 tests, 67 files; 6 presence suites skipped) |
| `bun run build` | exit 0; entry 319.03 kB gzip (unchanged) |
| `bun run build:local` | exit 0; rewrote one script tag as a classic script in `dist-local/index.html` |
| `node scripts/apply-emulator-save-location.mjs --check` | exit 0; 911 wrappers set, 0 to change |
| `APPS_OUT_DIR=docs/run10c/apps bun scripts/qa/run91-apps-verify.mjs … chromium` | exit 0; 3/3 applications passed |
| `bun scripts/qa/run10c-gust-verify.mjs` | exit 0; 3/3 launchers + failure path passed |
| `bun scripts/qa/run10c-ejs-save-state-verify.mjs` | passed; 13,832-byte state restored after reopen |
| `bun scripts/qa/run10c-cloud-save-adapter.mjs` | passed; real adapter captured the state, fresh-context restore returned 13,832 bytes, second account saw nothing |
| `node scripts/inject-storage-shim.mjs` | **not run**: the base `/geegle-sw.js` already injects the shim into every `/games/*.html` navigation; no wrapper file needs the tag |

The six skipped tests are the presence suites that require a live Supabase
project. They are skipped, not failed; no live cloud-save run was made.

## 1. Supplied applications

The four originals are complete (3.75–3.79 MB, `</html>`); the three launcher
files' SHA-256 match `gust-launchers/SHA256SUMS` exactly, and `GUST.html` (not
listed there) hashes to
`386ebf86b90ee8dad6fb6ce23547992eecc597fb19d13850f61066e3016c417b`. The chat
extracts are 1 MB truncations. All four
are the **GUST proxy**, not the applications in their names. Their credentials
are clean (no Discord client, no token), and their licensing obligations are
AGPL-3.0 source + `LICENSE-GUST` + `NOTICE.md`. Details:
`gust-assessment.md`. GUST adopted as Geegle's launch architecture is
**BLOCKED** (network-filter circumvention, public third-party relays); the
standalone launchers themselves were verified and are not counted as an
in-application integration.

## 2. Everythingle, Krillion, Krillion Backup — VERIFIED (Chromium)

Opened through their real cards from the library search and exercised in the
player this branch ships (`docs/run10c/apps/`):

- **Everythingle** `https://everythingle.com/`: Wordle Unlimited opened; guess
  `SLATE` evaluated (`t g`, four `t x`, `t y`); the site's other games were
  reachable in Run 9.1. Exit, reopen and Back all passed; no frame remains.
  Screenshots: `Everythingle-wordle-chromium.png`,
  `Everythingle-chromium-catalogue.png`, `Everythingle-navigation-chromium.png`.
- **Krillion** (bundled official embed): Daily and Unlimited each started at
  `PROMPT 1 OF 7`, answer “Black Swan” scored `+10 PTS · sink 100m`, and `NEXT`
  advanced to `PROMPT 2 OF 7`.
- **Krillion Backup** `https://krillionunlimited.org/`: `DIVE IN` started the
  round and the current prompt ("Name a city in Central Asia") was answered
  “Tashkent”, read from the destination's own published dive book; it scored
  `+10 PTS`, depth 100 m, and advanced to `PROMPT 2/7`
  (`Krillion-Backup-chromium.png`).

The Backup check had been failing because the harness answered with a *fixed*
word: the live site rotates its prompt daily, only answers from that day's
published list count, and DIVE stays disabled during the “get ready” intro, so
the click submitted nothing. The harness now waits for the destination's own
enablement and reads `/data/d/<day>.json` to answer the prompt it actually
shows. This was a harness defect, not an application regression — the
application rendering, chrome and teardown passed before and after.

## 3. Minimal player — preserved and re-verified

Exactly two persistent controls: EXIT (`Back to library`) and FULLSCREEN. The
secondary cluster (favourite, reload, new tab, save management) stays hidden
until hover, keyboard focus or a tap on its 28 px target; the dock is narrow.
Fullscreen entered and left (its label toggled); exit restored the card and the
search; browser Back closed only the player; `framesAfterExit` is 0 and only one
player frame existed while open. Touch-emulated tool opening passed. YouTube
still reports `Destination: In-app view`, `Source: Official YouTube
privacy-enhanced embed`; the proxy card still shows its destination; no Xylora
card exists. Not re-checked this run: Escape, audio shutdown, memory recovery,
physical-device touch and Chromebook performance.

## 4. Real repair: EmulatorJS save states never reached cloud storage

**Symptom.** The player can describe an emulator game as cloud-saving “save
states”, but EmulatorJS 4.2.3 defaults `save-state-location` to `download`:
Save State downloaded a file and the `EmulatorJS-states` database stayed empty.
The cloud adapter captures `/data/saves` and `EmulatorJS-states`, so save states
were never captured — a database row or an empty store is not a save.

**Fix.** `scripts/apply-emulator-save-location.mjs` sets
`'save-state-location': 'browser'` in every EmulatorJS wrapper's existing
`EJS_defaultOptions` object (or adds one before the loader config): **911
wrappers** changed, 0 remaining. Runtime pins are untouched — the catalog's
4.2.3 CDN pin, and the wrappers that already load the existing jsDelivr mirror.
`tests/emulator-save-location.test.mjs` guards both the pin/mirror and the
setting, and keeps the captured database list honest (`/data/saves`,
`EmulatorJS-states`).

**Browser proof** (`docs/run10c/apps/emulator-save-state.json`, Chromium, real
ROM `cl1942nes`, no synthetic file writes): runtime reads `browser`; a
13,832-byte state written through `storage.states.put`; after EXIT and
reopening the card, the same 13,832 bytes were read and `loadState()` loaded
them, with `getState()` returning 13,832 bytes afterwards. This is the runtime
path the Save State control uses.

The account scoping is the **existing service worker's** job: `public/geegle-sw.js`
intercepts every `/games/*.html` navigation and injects
`/games/geegle-storage-shim.js` at response time (the comment there explains
why rewriting the wrapper files is the wrong approach). My first harness bypassed
the worker by opening the wrapper directly, so `capture()` saw an unprefixed
database and returned `null` — a harness artifact, not a product defect. The
rebuilt harness registers the worker, computes the game URL with the player's own
`launchPath(user)`, and then harness sees `__geegleStorageShim`, `capture()`
returns `geegle-game:cl1942nes:aaaa…:EmulatorJS-states` and account B sees
`null`. No wrapper file was edited for the shim. The duplicate options objects
are handled too: `clsupersmashbros.html` and 75 other wrappers assign
`EJS_defaultOptions` twice and every assignment now carries the setting.

**Real adapter proof** (`docs/run10c/apps/cloud-save-adapter.json`, Chromium):
play `cl1942nes` under account A, create a 13,832-byte state through the
runtime; `adapterFor('cl1942nes','/games/cl1942nes.html').capture(A)` returns a
snapshot whose only database is
`geegle-game:cl1942nes:aaaa…:EmulatorJS-states` (`states`, 2 records); restore
in a brand-new browser context, reopen the game → `storage.states.get` returns
the same 13,832 bytes, `loadState()` succeeds; account B sees nothing
(`null`). No synthetic file writes: the state came from the runtime itself.

**Still unverified.** A battery save written by a game. `/data/saves` exists for
`cl1942nes`, but 1942 has no battery, and battery candidates were not played to
a save; `clpokemongold` cannot boot at all — its ROM URL 404s and its
“Ultimate Game Stash” wrapper throws `window.parent.maeExportApis_ is not a
function`, so it is broken independently of Geegle and was not stubbed.

## 5. Cloud saves and save management

Unchanged from Run 9.2 and still covered by the suite: revision conflicts,
reset tombstones and epochs, recovery snapshots, export/import validation,
offline recovery, account and game isolation (`465 tests`, 0 fail, 6 skip). Verified in Run 9.2
on the isolated stack: Spacebar 13→13, Quantum 18→18 in a new browser context,
second account at 0; 2048 honestly skipped. **Not re-run this turn** (no live
Supabase), and production restoration remains owner-authorized.

## 6. Local build and origin isolation

`bun run build:local` still produces `dist-local/` with relative assets and a
classic script tag (PR #44's `file://` path); its browser checks were not
re-run this turn. The `1 (Classic)` game's own `/js/main.js` is absent from
the repository and 404s over HTTP: **BLOCKED**, owner asset. Bundled games are
same-origin; the storage guard hides auth keys but is not an origin boundary, so
full origin isolation remains **BLOCKED** on a separately hosted game origin.

## 7. Coordination and handoff

- No migration was added; worker D's information-menu and worker B's chat files
  were not edited.
- `docs/CLOUD_SAVE_VERIFICATION.md` was deliberately not rewritten; its
  “EmulatorJS battery saves and save-state reload — not verified” row should be
  updated by the integration owner with this run's save-state evidence.
- New files: `scripts/apply-emulator-save-location.mjs`,
  `scripts/qa/run10c-cloud-save-adapter.mjs`,
  `scripts/qa/run10c-ejs-save-state-verify.mjs`,
  `scripts/qa/run10c-gust-verify.mjs`,
  `tests/emulator-save-location.test.mjs`, `docs/run10c/*`, plus the 911
  wrapper option lines. `public/geegle-sw.js` and `src/main.tsx` are unchanged:
  the service worker that scopes storage already existed and is the test's
  asserted owner of the injection.
- `scripts/qa/run91-apps-verify.mjs` gained an `APPS_OUT_DIR` override so this
  run records its own screenshots instead of copying the 723-line harness, and
  its Backup check reads the destination's published day book instead of a fixed
  answer.
- `src/data/changelog.json` is generated by `bun run build`
  (`scripts/generate-changelog.mjs` fetches the merged PRs), which is why the
  committed file is the base version while the test's newest-release allowlist
  also covers the PRs the generator currently returns (45/46).
- Share this branch's head SHA (reported with the push) with worker A; merge is
  the owner's decision, not automatic.
