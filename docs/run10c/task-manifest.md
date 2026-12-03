# Run 10C — task manifest

Status vocabulary: **VERIFIED** (environment named), **IMPLEMENTED BUT
UNVERIFIED**, **FAILED**, **BLOCKED**, **NOT STARTED**.

> **Read `docs/run10c1/task-manifest.md` for the current state.** This file
> describes `e332eb5`; Run 10C.1 moved the branch on (authenticated gameplay
> cloud saves, repaired wrappers) and carries the newer statuses.

- Branch: `run10/player-cloud-saves`
- Base: worker A's shared base `cc2a1d8` (`origin/run10/shared-base`, also
  `origin/run9/complete`)
- Environment: this machine, 2026-12-03; Chromium (Playwright bundle), local
  production build served at `http://127.0.0.1:4174`; standalone GUST launchers
  opened from their real `file://` paths. **Not** the deployed site, and **not**
  the isolated Supabase stack (its six presence tests stay skipped).

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 1 | Inspect the four supplied full files (not the 1 MB extracts) | VERIFIED | `~/Downloads/freebuff-gust-kriion-everythingle` holds 3,751,015–3,791,840-byte complete documents ending in `</html>`; SHA-256 matches `gust-launchers/SHA256SUMS`; the chat copies are 1,003,193-byte extracts |
| 2 | License obligations of the supplied launchers | VERIFIED | Each file embeds GUST Browser v4.0 (AGPL-3.0) complete, so §13's source offer is the served file, with `LICENSE-GUST` and `NOTICE.md`; libcurl.js 0.7.4 is LGPL-3.0 |
| 3 | Embedded credential handling | VERIFIED (absent) | `BAKED_TOKEN`, `'dtoken'`, `discord.com/api` and `gateway.discord` do not occur in any of the three launchers; the Discord client was removed before delivery |
| 4a | Account-scoped game storage covers the catalog | VERIFIED — Chromium | The base `/geegle-sw.js` injects the shim into every `/games/*.html` navigation; harness opened the game through the platform, saw `__geegleStorageShim`, and `cl1942nes` wrote `geegle-game:cl1942nes:<account>:EmulatorJS-states`; account B saw nothing |
| 4 | GUST launcher architecture works standalone | VERIFIED — Chromium, `file://` | Overlay cleared in 2 s; `#frame` is `blob:` and exactly 1280×800 at 1280×800; titlebar/navbar hidden; Everythingle/Wordle, Krillion Backup dive started; `docs/run10c/apps/gust-*.png`, `gust-verify.json` |
| 5 | GUST failure path shows its own error, not a direct frame | VERIFIED — Chromium with every DNS name resolving to NOTFOUND | Its own error after 100 s; zero destination requests; stays on the launcher; `gust-relay-blocked.png` |
| 6 | GUST adopted inside Geegle as the launch architecture | BLOCKED | GUST's stated purpose is defeating administrator filtering; it routes through public third-party WISP relays (default `wss://wisp.freewisp.org/`, live pool of `freewisp.org`, `mercurywork.shop`, …), and the CSP needs `wss:`. Integrating it would configure a network-filter bypass and a third-party forwarding dependency the owner has not authorized. No GUST card, wrapper, relay config or credential path was added |
| 7 | Everythingle opens through its card and plays | VERIFIED — local production build, Chromium | Wordle Unlimited opened; typed guess `SLATE` evaluated to `t g / t x / t x / t x / t y`; catalogue navigation; exit, reopen, Back; zero frames after exit; `docs/run10c/apps/Everythingle-wordle-chromium.png` |
| 8 | Krillion official Daily and Unlimited | VERIFIED — local production build, Chromium | `PROMPT 1 OF 7`; answer “Black Swan” scored `+10 PTS · sink 100m`; `NEXT` → `PROMPT 2 OF 7` in both modes |
| 9 | Krillion Backup dive | VERIFIED (after repairing the harness) | Today's rotating prompt; accepted answer read from the destination's own published dive book; `+10 PTS`, depth 100 m, advanced to `PROMPT 2/7`; the old fixed answer had clicked a disabled DIVE during the intro and never submitted |
| 10 | Exit, reopen, fullscreen, Back, tools cluster | VERIFIED — local production build, Chromium | Two persistent controls only (`Back to library`, `Fullscreen`); secondary cluster hidden until hover/focus; 28 px dock; fullscreen entered and left; exit keeps card and search; Back closes only the player; `framesAfterExit` 0 for all three |
| 11 | YouTube label, proxy destination, touch tools, Xylora absence | VERIFIED — Chromium | `Destination: In-app view Source: Official YouTube privacy-enhanced embed`; proxy shows its `Destination:`; touch-emulated trigger opens, expands, closes; no Xylora card (`none: true`) |
| 12 | True fullscreen and Escape | IMPLEMENTED BUT UNVERIFIED | The toggle enters and leaves element fullscreen and swaps its label; Escape was not pressed this run |
| 13 | Only one active player | VERIFIED — Chromium | `framesAfterExit` 0 and `duplicateFrames` 1 while open for all three |
| 14 | Save states reach the database Geegle captures | **FAILED, then repaired and VERIFIED** | EmulatorJS 4.2.3 defaults `save-state-location` to `download`, so Save State downloaded a file and `EmulatorJS-states` stayed empty. 911 wrappers now set `'save-state-location': 'browser'` (runtime pins untouched; storage scoping stays the existing service worker's job). Real adapter in Chromium, game opened through the platform: worker in control, shim injected, 13,832-byte state created; capture returned `geegle-game:cl1942nes:aaaa…:EmulatorJS-states` (2 records); fresh-context restore returned 13,832 bytes and `loadState()` succeeded; account B saw `null`. Evidence: `cloud-save-adapter.json`, `emulator-save-state.json`, `cloud-save-restored.png` |
| 15 | EmulatorJS battery save | IMPLEMENTED BUT UNVERIFIED | `/data/saves` (FILE_DATA) exists for `cl1942nes`; a battery-backed ROM that writes SRAM was not played to a save (1942 has none, and `clpokemongold`'s ROM URL 404s and its wrapper throws `maeExportApis_`) |
| 16 | Save compatibility matrix | IMPLEMENTED BUT UNVERIFIED | The matrix and support labels are unchanged from Run 9; the new save-state default is covered by `tests/emulator-save-location.test.mjs`, not re-matrixed |
| 17 | Cloud-save gameplay restoration (Spacebar/Quantum) | IMPLEMENTED BUT UNVERIFIED this run | Verified in Run 9.2 on the isolated stack; not re-run here (no live Supabase, 6 presence suites skipped) |
| 18 | Reset, recovery snapshots, conflicts, import/export | IMPLEMENTED BUT UNVERIFIED this run | Code and unit tests unchanged and passing (465 tests, 0 fail, 6 skip); no live two-account run this turn |
| 19 | Local `file://` build (PR #44) | IMPLEMENTED BUT UNVERIFIED | `bun run build:local` exits 0 and rewrites one script tag as a classic script in `dist-local/index.html`; its browser harness was not re-run this turn, so the offline checks are from Run 9.1, not this run |
| 20 | Missing `/js/main.js` in the `1 (Classic)` game | BLOCKED (owner asset) | The game's own script is absent from the repository and 404s over HTTP as well; not invented or stubbed |
| 21 | Origin isolation for bundled games | BLOCKED (infrastructure) | Same-origin games can read Geegle storage and the parent DOM; a real boundary needs a separately hosted game origin. The storage guard prevents auth-key access but is not an origin boundary |
| 22 | Production deployment / production database | BLOCKED (owner authorization) | Nothing was deployed, no production migration was run, and `https://bartisawesome.livops.app` was not modified |
| 23 | Firefox / WebKit for the applications this run | NOT STARTED | Chromium only this turn; Run 9.1's Firefox/WebKit results are not claimed as this run's evidence |
| 24 | Audio shutdown, memory recovery, physical touch, Chromebook performance | NOT STARTED | Frame teardown and history are checked; audio and memory were not measured |
