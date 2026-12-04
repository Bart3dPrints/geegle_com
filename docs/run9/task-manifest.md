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
| Remove Xylora | VERIFIED — source, build, browser | Proxy and catalogue rows, artwork, save coverage, aliases, wrapper and catalog override removed; `restore-catalog.mjs` excludes it; rendered search returns 0 cards and the old wrapper path serves the Geegle SPA; absence test in `tests/run42-catalog.test.mjs` |
| Production domain updated | VERIFIED — source and docs | Active QA scripts and handoff/verification docs use `https://bartisawesome.livops.app`; historical URLs preserved only as history |
| Run 9 audit | COMPLETE — 3 passes, final at `60d3eb5` | Third audit reproduced no blocking defect; its findings applied to the player/background work |
| Run 9.2 independent audit | IN PROGRESS — candidate under audit | A prior audit does not cover the new fixes; final verdict recorded in `audit-handoff.md` after the last pass |

## Checked, but not fully verifiable here

| Area | Status | Why |
|---|---|---|
| Signed-in startup sync across devices/accounts | IMPLEMENTED BUT UNVERIFIED | Isolated QA accounts exist, but cross-device startup sync was not re-run in Run 9.2 |
| Authenticated cloud saves and gameplay restore | VERIFIED — isolated local stack, fresh contexts | Spacebar Clicker 13→13 and Quantum Clicker 18→18 after sign-out/reload in a new browser; account B starts at 0; 2048 stores nothing (honest skip); automatic sync, export/import and offline recovery pass |
| Realtime, notifications, DM/group chat, presence | VERIFIED — two isolated accounts | Realtime 15/15, messaging UI 30/30, presence 6/6, notifications 37/37; header and tab badges read one store; account switching cleared A's rows |
| Ratings, collections, notes PATCH/500 investigation | NOT STARTED in Run 9.2 | Needs authenticated data and the production schema; not re-run in this slice |
| EmulatorJS battery save / save state | PARTIAL — real runtime probe | Pinned 4.2.3 boots `cl1942nes`, `getState()` returns 13,832 bytes, quickSave writes to the account-scoped `/data/saves` database; a full reload/restore was not completed |
| Manager moderation in a real browser | PARTIAL — database/RPC evidence only | Moderation suite passes at the RPC/DB level; the manager-only dialog was not clicked through in this run |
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
5. Run 9.2 completed two-account acceptance, cloud-save restoration and Xylora removal. Next: apply the final audit fixes, freeze the candidate SHA, update the five Run 9 documents with that SHA, and obtain owner authorization before production migration or deployment.

## Run 9.2 completion (3 December 2026)

| Area | Status | Evidence |
|---|---|---|
| Xylora removal | VERIFIED | Zero rendered/search cards; no proxy/catalog/artwork/wrapper; old path serves the SPA; absence test passes |
| Production domain | VERIFIED in docs/scripts | Active references use `https://bartisawesome.livops.app`; the deployed bundle is still older than this branch |
| Disposable auth fixtures | VERIFIED | Isolated local Supabase stack; two accounts through the real signup/sign-in UI; `.env.qa.local` gitignored |
| Presence, Realtime, chat | VERIFIED | 6/6, 15/15, 30/30; friend dot and Seen fixes; header badge uses the shared unread store |
| Moderation, attachments, notifications | VERIFIED at RPC/DB level | Moderation all pass; forward privacy all pass; attachments 98/98; notifications 37/37 |
| Cloud-save gameplay | VERIFIED for Spacebar/Quantum | Fresh-context restore 13→13 and 18→18; B starts at 0; auto/export/import/offline 37/37, 1 skip (2048) |
| Player regression | VERIFIED | 15/15 player-history and background lifecycle checks |
| Unit/build gates | VERIFIED | 450 pass, 0 fail; typecheck 0; lint 0 errors; build 317.29 kB gzip; offline 1.44 MB |

## Run 9.2 continuation — 3 December 2026

Branch `run9/complete`; PR #43 is **MERGEABLE**. The exact candidate SHA is the
PR head at delivery (a commit cannot contain its own SHA).

| Area | Status | Evidence |
|---|---|---|
| PR #43 conflict with main | RESOLVED | `4777493` merges `main` (`6e175ef`, PR #44); GitHub reports MERGEABLE; `origin/main` is an ancestor of HEAD |
| Fork resolution (player/catalog/artwork/changelog) | VERIFIED | 16 conflicts resolved by taking main's shipped implementation; Run 9.2 work layered on top; typecheck/lint/tests/build green |
| Dead fork modules removed | VERIFIED | `PlayerControls`, `lib/offline`, `hooks/usePlayerFullscreen` deleted; no references remain |
| Information-menu save controls | IMPLEMENTED + UNIT VERIFIED | Save now / Restore from cloud / Reset; 13 behavioural tests in `tests/save-menu-actions.test.mjs` |
| Reset tombstone from "Save now" | FIXED + RED-GREEN VERIFIED | a save from the menu no longer adopts a reset (which cleared the device); it refuses and leaves the device's progress, and import cannot resurrect a reset |
| Import overwriting cloud progress | FIXED + RED-GREEN VERIFIED | refuses real cloud progress without `confirmed`; the menu asks first; a recovery copy needs a snapshot `reason` migration (0018 allows only `reset`) and is recorded as a limitation |
| Branch scope | PRESERVED, OUT OF SCOPE | concurrent Run 10 commit `ddd3172` adds migration `0026` and `docs/run10/*`; freeze a commit and review it separately |
| Capability-resolver re-render defect | FIXED | resolver memoized per game; effect no longer re-runs on every library render; signing out clears it |
| `restoreCloudSave` result shape | FIXED | returns shared `RestoreResult` with `restored: false` on every refusal |
| Offline build regression | FIXED + VERIFIED in browser | `.offline-build` outDir restored; single-file build declares `./public`; Chromium `file://` 7/7 checks |
| `file://` path resolution | FIXED + UNIT VERIFIED | `__GEEGLE_PUBLIC_PREFIX__`; `tests/local-file-paths.test.mjs` pins both layouts |
| App.tsx player props after merge | FIXED | favorite state/action now passed to the merged player |
| `/js/main.js` missing resource | INVESTIGATED — documented | inert scaffold reference in 15 wrappers; no file exists; not edited |
| Save-now data-loss defect (found by audit) | FIXED + RED-GREEN VERIFIED | menu save now runs the player's save session; stale-device and never-synced tests fail on the old code and pass on the fix |
| Cloudflare Pages check | BLOCKED — hosting side | fails identically on `main` `6e175ef`; no repo-side Pages/wrangler config |
| Workers Builds check | BLOCKED — unresolved, project-wide | fails on every PR branch head (`3bebd6f`, `f568314`, `d0bea7f`, `cc2a1d8`, `11c1655`) and succeeds on `main` `6e175ef`; no repo cause found; needs the Cloudflare build log |
| Vercel preview | VERIFIED | check passes on the branch |
| Two-account Realtime/messaging/presence/moderation/attachments/notifications | PREVIOUSLY VERIFIED, not re-run | passed earlier in Run 9.2; this session did not start the local Supabase stack |
| Production deployment, migrations, origin isolation | BLOCKED — owner authorization | unchanged |

## Run 9.2 continuation — resume point

1. Read the `Workers Builds: geeglecom` log for the candidate SHA in the
   Cloudflare dashboard and fix whatever step fails; it succeeds on `main`, so
   the cause is branch-specific and must be understood before merging.
2. Re-run the two-account suites against the isolated stack (`npm run dev` +
   `scripts/qa/run43a-*.mjs`) to refresh the evidence for this SHA.
3. Decide the Cloudflare Pages project with the owner (delete the stale Pages
   project or point it at the same build as Workers Builds); it is not a code
   defect.
4. Obtain authorization for migrations `0001`–`0025`, the Geegle-scoped backup
   and the frontend deployment.
