# Run 9 — task manifest

Branch: `run9/complete` (worktree `.run9`, based on `origin/main` `f931e69`, then integrated `origin/main` `d1a31cc` / PR #42).
Status vocabulary: **VERIFIED**, **IMPLEMENTED BUT UNVERIFIED**, **BLOCKED**, **NOT STARTED**.
Production was inspected read-only only. No production migration, function deployment, merge or site deployment was performed.

## Delivered in this branch

| Area | Status | Evidence |
|---|---|---|
| One full-viewport player for native games | VERIFIED — local Chromium 1366x768 | `player-game.png`, `player-gameplay.png`, `player-fullscreen.png`; iframe exactly 1366x768; exit top-left, fullscreen top-right; score 1024 and tile progress observed |
| External-app shells | VERIFIED — local Chromium, Everythingle/Krillion Backup | `player-everythingle*.png`, `player-krillion-backup*.png`; exit bottom-left, fullscreen top-right |
| Bundled Krillion wrapper | VERIFIED — local Chromium | `player-krillion*.png`; uses the game player, exit top-left, fullscreen top-right |
| Exit restores the previous library view | VERIFIED — local Chromium | Search `1 (Classic)` and card count preserved after exit; reopen works |
| Browser Back and history | VERIFIED — local Chromium, 15/15 checks | Back closes only the player and keeps the searched library; Forward normalizes the stale entry; exit consumes the player entry so three launch/exit cycles do not grow `history.length` |
| True browser fullscreen and Escape | VERIFIED — local Chromium | Fullscreen entered; explicit Escape exits without closing the game; rejection notice implemented |
| Remove duplicate player chrome and save bar | VERIFIED — source + screenshots | Only two controls in the player; save actions moved to the information menu |
| Startup animation toggle | VERIFIED for guests and reduced motion | Default overlay present and clears after the wordmark; `false` skips it; reduced motion skips it; persisted in `geegle-startup-animation`; `startup-disabled.png`, `startup-wordmark.png` |
| Six interactive backgrounds | VERIFIED visually, light/dark | `background-{particles,aurora,contour,grid,starfield,static}[-dark].png`, `background-settings.png` |
| Background settings and persistence | VERIFIED for guest | Enable, preset, preview, colors, sliders, reset; opacity .5, intensity .35 survived reload; paused during game; resumes after exit (1710 arc/s → 0 → 1710); Static draws once then 0 arcs over 2 s; reduced-motion still mode |
| Background performance | VERIFIED — headless desktop Chromium, 4 s sample | Off 4–7 ms main-thread task; on 107–177 ms (~3–4%); paused game ~1 ms; no long tasks; JS heap 11–17 MB; 2-core device draws one still frame |
| `file://` client | VERIFIED — local Chromium, actual disk URL | `Geegle-offline.html` 1.44 MB; full guest library; `1 (Classic)` launched in iframe `./public/games/cl1.html`; exit restored the library; Back also closed only the player; no page/JS errors; `offline-file-player.png` |
| GUST supplied bundles | BLOCKED, documented | `docs/run9/gust-assessment.md`; all four attachments are 1,000,000-char extracts and none closes as a document; GUST needs public WISP relays and includes a Discord user-token client |
| Sandstone proxy shells | QUARANTINED — catalog exclusion + files removed | `clsandstone`, `clsandstone-1` were WISP proxy shells, not games; excluded from the catalog, removed from `public/`, guarded by a test; documented in `gust-assessment.md` |
| Production function reconciliation | VERIFIED read-only | 37 Geegle functions: 7 byte-identical to 0001–0008, 30 differ; 20 last-defined in 0001–0008 reviewed; 17 superseded by 0009–0025; 8 unrelated-app functions untouched; no unpublished hotfix |
| Production-shaped migration rehearsal | VERIFIED in isolated Docker database | 25/25 migrations on production-shaped fixture and on empty DB; unrelated app objects unchanged; `scripts/qa/run82-rehearsal.sh` exit 0 |
| PR 40 integration | VERIFIED locally | Merge commit preserves migrations 0023–0025, release function, chat safety and Run 8 docs; typecheck/lint/tests/build pass |
| PR 42 integration | VERIFIED locally | Merged latest main; preserves the pointer-lock removal and Krillion load fallback; 3-engine external checks imported; no upstream fix dropped |
| Independent audit | COMPLETE — 3 passes, final at `60d3eb5` | Third audit reproduced no blocking defect; remaining gates are authenticated two-account acceptance, physical Chromebook testing and owner-authorized deployment |

## Checked, but not fully verifiable here

| Area | Status | Why |
|---|---|---|
| Signed-in startup sync across devices/accounts | IMPLEMENTED BUT UNVERIFIED | No test account; existing settings sync path not exercised against production |
| Authenticated cloud saves and gameplay restore | NOT STARTED in Run 9 | Requires disposable accounts and production/isolated auth; previous local Quantum Clicker evidence remains the only gameplay-restore evidence |
| Realtime, notifications, DM/group chat, presence | NOT STARTED in Run 9 | Requires two authenticated sessions; six presence tests remain skipped and are reported as skipped |
| Ratings, collections, notes PATCH/500 investigation | NOT STARTED in Run 9 | Needs authenticated data and production schema |
| Production player/GUST/Everthingle behaviour on the deployed build | BLOCKED | Run 9 is not deployed; production currently serves V1.5.0. Deployment requires owner approval |
| Physical Chromebook testing | BLOCKED | No physical device; only 1366x768/390x844/desktop Chromium emulation |
| All catalog artwork/duplicate/missing-wrapper audit | NOT STARTED in Run 9 | No mass re-download or invented assets; existing catalog untouched except GUST status copy |
| Full 22-theme and tutorial re-audit | NOT STARTED in Run 9 | Existing systems preserved; only startup toggle and player/background surfaces were exercised |

## Known limitations

- `Geegle-offline.html` is a single HTML document, but artwork and local games still live in the sibling `public/` directory. Copy the HTML **and** `public/` together. This avoids duplicating a 1.6 GB asset tree into the HTML.
- The offline client has no Supabase session in `file://` mode; it runs as a guest. Accounts and cloud saves are unavailable and the app says so. Local catalog and bundled games work.
- One legacy game wrapper (`public/games/cl1.html`) requests `/js/main.js`; the file does not exist, under either HTTP or `file://`. The actual game engine loads and renders. It is recorded as a known failed request, not hidden.
- GUST is intentionally disabled. There is no invented Geegle-hosted GUST endpoint and Bull-33 remains withdrawn.
- Bundled games run same-origin. The storage guard hides auth keys, but a malicious bundled game can read other Geegle storage and the parent DOM. Full origin isolation remains an owner gate.
- Production migration history is still the six legacy rows. The rollout is prepared, rehearsed and **not applied**.

## Resume point

1. Review `docs/run9/production-rollout.md` with the owner.
2. Obtain explicit authorization, a Geegle-scoped backup and a maintenance window.
3. Apply 0001–0025 per file, validate counts/functions/policies, deploy `release-attachment`, then run guest and two-account acceptance.
4. Deploy this branch only after the migration gate; verify on the deployed origin, not localhost.
5. The independent-audit gate is complete (3 passes, no blocking defect at `60d3eb5`). Next: two-account acceptance with disposable accounts, then owner-authorized deployment.
