# Run 10C.1 — applications, player and authenticated cloud saves

- Branch: `run10/player-cloud-saves`
- Continues Run 10C from `e332eb5` (last independently confirmed head)
- Integration branch: `run9/complete` at `65ce54e`; PR #43 is now **MERGEABLE** on
  `main` (its earlier conflicts are resolved; the failing checks are its own)
- Environment: this machine, 2026-12-03; Chromium (Playwright bundle), the local
  production build served at `http://127.0.0.1:4174`, built with the **isolated
  QA project** `wkdlsaydqyymynoipmhl` (name `geegle`). **Not** production
  (`oizdbkxnzwatytxcrvoo`) and **not** the deployed site.

## Checks at this branch head

Every command ran against the exact candidate; the log is
`docs/run10c/checks/final-checks.txt` (a tracked file — `*.log` is gitignored), it
records the commit it ran at and whether the tree was dirty, and each command
echoes its own exit code.

| Command | Result |
| --- | --- |
| `bun run typecheck` | exit 0 |
| `bun run lint` | exit 0, 0 errors, 3 pre-existing fast-refresh warnings |
| `bun test tests` | exit 0, **0 fail** |
| `bun run build` | exit 0 |
| `bun run build:local` | exit 0 |
| `node scripts/apply-emulator-save-location.mjs --check` | exit 0, 911 wrappers set, 0 to change |

Run 10C's table in `docs/run10c/REPORT.md` described `e332eb5`. This report
supersedes it: the state above is the newer head, and any check this file does
not list was **not** re-run here (it is not claimed).

## 4. Authenticated cloud saves — VERIFIED for two named games

Two disposable accounts in the isolated QA project, signed in through the real
sign-in dialog (no hand-made session): `qauser1`
(`aaaaaaaa-1111-4111-8111-111111111111`) and `qauser2`. The catalogue id and the
account both reach the game through the platform's own launch URL — the signed-in
account's id appears in `?geegle_profile=` only because it *is* that account.

`scripts/qa/run10c1-authenticated-cloud-saves.mjs` ran **16/16 checks**, and
`docs/run10c1/authenticated-cloud-saves.json` records each one:

| Step | Spacebar Clicker | Quantum Clicker |
| --- | --- | --- |
| Real input on the game's own control advanced its own display | 0 → 12 | 0 → 12 |
| The game wrote its own save into this account's namespace | 379 bytes | 740 bytes |
| The automatic 15 s sync reached the backend row as this account | revision set, value `12` | revision set, value `12` |
| The stored value is the progress the game created | `12` = on screen | `12` = on screen |
| A brand-new browser context shows it **before** any play | restored `12` | restored `12` |
| A different account does not receive it | `0` | `0` |
| The second account has no row written by account A | no row | no row |
| Playing raised no uncaught script error | none | none |

The two values in the database are the games' own save formats:
`{"empty":false,"v":12,"items":[…]}` for Spacebar and the Quantum state object
for Quantum. Nothing in the harness writes a game key: every value came from the
game's own save routine after real input on its own button, and every restoration
was read from the game's own on-screen counter before any play.

Screenshots: `shots/clspacebarclicker-{played,restored,account-b}.png`,
`shots/clquantumclicker-{played,restored,account-b}.png`.

## Two real defects found and fixed in this run

### 1. Spacebar Clicker threw on every player's first click

`public/games/clspacebarclicker.html` starts itself (`let game = new Game;
game.init();`), but its leftover ad-SDK bootstrap also called a bare `init()` on
the first page click. No global `init` exists in the file, so the first click
threw `ReferenceError: init is not defined`. Found by the browser harness, not by
reading: it is the only uncaught script error the run recorded.

The dead call is removed. `tests/spacebar-clicker-init.test.mjs` asserts that the
bootstrap never calls a function the file does not define, that the handler is
still registered and removed once, and that the game keeps saving through
`geegleSaveKey`. Written first and seen to fail (2 failures) before the fix.

### 2. Spacebar Clicker crashed its particle system during fast play

The particle system collected expired indices and then spliced them out in
ascending order, so every index after the first removal pointed past the end of
the shrinking array: `Cannot read properties of undefined (reading 'element')`,
twice per run of twelve clicks. It now removes from the end first, which keeps
every collected index valid. The same test file asserts both the defect is gone
and the safe loop is present; it was seen to fail before the fix.

### 3. Pokemon Gold's wrapper could never start inside Geegle

`public/games/clpokemongold.html` called `window.parent.maeExportApis_()`
unguarded, so inside Geegle it threw `window.parent.maeExportApis_ is not a
function` *before* the player existed, and it set `EJS_core = "gba"` for a
**Game Boy / Game Boy Color** ROM. Run 10C recorded its ROM URL as a 404; the
same URL answers **HTTP 200, `application/zip`, 748,283 bytes** today, so that
blocker no longer exists.

Both are fixed: the host hook is guarded like the Spacebar wrapper already was,
and the core is `gb`. `tests/pokemon-gold-wrapper.test.mjs` asserts the guard,
the GB core, a declared battery-backed ROM, the browser save-state location and
the pinned data path; 2 of its checks failed before the fix.

After the repair the title **boots the real Game Boy core**. That is recorded in
`battery-boot.json`, not just in a terminal: `core: "gb"`, `hasEmulator: true`,
a 1272×900 canvas, the core store carrying `gambatte-legacy-wasm.data`, the ROM
store carrying the Pokemon Gold zip, and no battery database yet. The screenshots show the GAME FREAK splash, the Gold title screen, the intro cutscene,
the `NEW GAME / OPTION` menu and a dialogue box carrying Mom's in-game line
*"Will you check the clock for me?"* (`shots/clpokemongold-boot.png`,
`shots/p1-step3-zx12.png`, `shots/p3-step7-zx30.png`,
`shots/clpokemongold-gameplay.png`). That line only occurs after a new game has
started, so it is gameplay; the frame itself is dark and shows neither the room
nor a save confirmation.

## 5. Emulator battery saves — IMPLEMENTED BUT UNVERIFIED

The runtime's own storage now has exactly the expected shape for a
battery-backed title: at boot it holds `/data/saves`, `EmulatorJS-core` and
`EmulatorJS-roms`, and **no** `EmulatorJS-states` — the database that holds
battery saves, save states and NVRAM (`battery-boot.json` records this, including
`hasBatteryDatabase: false`).

`scripts/qa/run10c1-battery-play.mjs` is the scaffolding for the remaining work:
it boots the title, presses real keys through a plan, screenshots every step and
prints the runtime's storage after each step. It asserts nothing, and a battery
claim cannot be made from it — only from a `states: true` reading it prints and a
screenshot of the game's own save confirmation.

What is **not** proven: a battery save written by a game. Two things are missing,
and neither is a platform defect:

1. **No in-game save was reached.** Pokemon Gold saves only from its START menu.
   The harness played real input through the splash, the title, the intro
   cutscene, `NEW GAME`, the naming screen and Oak's speech **into the game
   itself**: `shots/clpokemongold-gameplay.png` shows the dialogue box with
   Mom's in-game line *"Will you check the clock for me?"*, which only occurs
   after a new game has started. That is gameplay, not a menu; the frame is dark
   and shows no save confirmation.

   The scripted route past that point does not converge, and the reason is the
   game, not the wrapper: the title's attract loop runs for a variable number of
   frames, so presses meant for one screen are consumed by another. The same
   prefix stopped on Oak's `……` box at 80 presses and on Mom's dialogue at 112,
   so press counts alone do not converge; the intermediate frames from those runs
   are not retained here. A reliable script needs to *read* the screen — a frame
   signature per screen — before pressing. That is the remaining work, and it is
   one title-specific script per battery-backed game.
2. Run 10C's claim that `clpokemongold` could not boot is corrected above: it
   boots. The claim that 1942 has no battery still holds, so 1942 cannot prove a
   battery save.

No synthetic file writes were used, and `/data/saves` being empty is **not**
evidence of a battery save.

## 6. Save compatibility matrix — unchanged

`docs/run10c`'s matrix and support labels are unchanged; this run added no new
mechanism, so it re-matrixes nothing. The new save-state default (911 wrappers,
`'save-state-location': 'browser'`) is still the only save-state change.

## 7. Player, applications and local build — unchanged this run

Run 10C verified these at `e332eb5` and this run did not re-run them: the
minimal player (two persistent controls, exit/Back/fullscreen), Everythingle,
Krillion Daily/Unlimited, Krillion Backup (today's rotating prompt read from the
site's own published dive book), the YouTube label and proxy destination, Xylora
absence, and the `file://` local build. They are **not** claimed as re-verified
here.

| Area | Status |
| --- | --- |
| Everythingle | VERIFIED at `e332eb5` (Run 10C), not re-run |
| Krillion Daily + Unlimited | VERIFIED at `e332eb5`, not re-run |
| Krillion Backup | VERIFIED at `e332eb5` after the harness repair, not re-run |
| Minimal player | VERIFIED at `e332eb5`, not re-run |
| YouTube label / proxy destination / no Xylora | VERIFIED at `e332eb5`, not re-run |
| Local `file://` build | IMPLEMENTED BUT UNVERIFIED: `bun run build:local` exits 0 here, its browser checks are Run 9.1's |
| True fullscreen / Escape | IMPLEMENTED BUT UNVERIFIED |
| Emulator battery save | IMPLEMENTED BUT UNVERIFIED (this section) |
| Emulator save states | VERIFIED at `e332eb5`: 13,832-byte state through the runtime, restored in a fresh context, account B sees nothing |
| Save management (conflict, reset tombstone, recovery, export/import, offline) | IMPLEMENTED BUT UNVERIFIED this turn: code and unit tests unchanged and passing; no two-account UI run of the menu this turn |
| GUST adopted inside Geegle | **BLOCKED** (unchanged): filtering bypass and unauthorized public relays |
| `1 (Classic)` game's own `/js/main.js` | **BLOCKED** (owner asset, absent) |
| Origin isolation for bundled games | **BLOCKED** (needs a separately hosted game origin) |
| Production deployment / production database | **BLOCKED** (owner authorization) |
| Firefox / WebKit for the applications | NOT STARTED (Chromium only) |
| Audio shutdown, memory recovery, physical touch, Chromebook performance | NOT STARTED |

## 7a. Independent audit and its fixes

An independent `freebuff-auditor` pass reproduced the authenticated cloud-save
result (8/8 for Spacebar Clicker) and confirmed the two new test files are real
red-green tests: 5 failures against the pre-fix files, 10 passes after. Every
actionable finding it raised is fixed in this commit set:

- the handoff it found missing is now `HANDOFF.md`;
- the check evidence is a tracked `.txt` instead of a gitignored `.log`;
- the boot-time runtime claims are in `battery-boot.json`, not only in a terminal;
- "Run 10C's 404 was wrong" is corrected to what the evidence supports;
- unused screenshots are removed and the play script is labelled as scaffolding;
- the unrelated CRLF change in `clpokemongold.html` is reverted, so its diff is
  exactly the guard and the core;
- the older harness's stale 2048 selector is fixed and it passes 6/6 again.

## 8. Coordination

- No migration, no schema change and no production change: the build reads the
  isolated QA project's public URL and anon key from a **gitignored** `.env.local`
  and the values are baked into a local `dist/` only.
- Worker A owns the release; this branch is not merged and `main` is untouched.
  `docs/CLOUD_SAVE_VERIFICATION.md` is deliberately still not rewritten (Run 10C's
  reason stands: its rows belong to the integration owner), but two of its
  statements are superseded here: Pokemon Gold's ROM is **not** a 404, and its
  wrapper is repaired.
- The service worker remains the single owner of storage-shim injection; no static
  shim tags were reintroduced and no wrapper was edited for the shim.
- `scripts/qa/check-cloud-save.mjs` is labelled as the mechanism probe it is, and
  its stale `hasText: /^2048$/` card selector — the exact selector that broke the
  first run of this turn — is fixed to address the card by catalogue id. The new
  `run10c1-authenticated-cloud-saves.mjs` is the authoritative gameplay harness.
