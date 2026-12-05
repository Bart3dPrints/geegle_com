# Requirement manifest — final repair

Status vocabulary: VERIFIED (evidence attached), IMPLEMENTED BUT UNVERIFIED,
FAILED, BLOCKED, CANCELED BY OWNER.

| ID | Requirement (owner) | Status | Evidence / reason |
|----|---------------------|--------|-------------------|
| R1 | GUST itself must not take excessively long to initialize | VERIFIED (dev + production-shaped build) | Was: never finished (40 s+). Now: destination usable in 0.85–1.61 s; the bundled copy shows an immediate explanation instead of a spinner (`docs/final-repair/APPLICATION-PERFORMANCE.md`) |
| R2 | Everythingle must open quickly | VERIFIED (dev) | 1.10 s / 1.61 s / 1.07 s / 1.09 s at 1440×900, 1366×768, 1024×600, 390×844; 119 controls; exit works |
| R3 | Krillion must open quickly | VERIFIED (dev) | 0.85 s / 1.07 s / 0.85 s / 0.86 s at the same four viewports; 126 controls; exit works |
| R4 | Krillion Backup needs verification and optimization | PARTIAL | Boots through the player in 0.85 s with 70 controls and a Krillion destination; the backup app's own gameplay is not exercised yet |
| R5 | Parts of Everythingle/Krillion render incorrectly | NOT REPRODUCED YET | The blank tiles in the first post-mount screenshot are unexplained; lazy artwork vs blocked images not yet measured |
| R6 | Invisible/broken/inaccessible elements across the site | PARTIAL | Library and player measured earlier in this branch: no horizontal overflow, no broken images, nav reachable at four viewports; no full sweep this pass |
| R7 | Player keeps only Exit (left) and Fullscreen (right) | VERIFIED (source + earlier screenshots) | Player chrome unchanged; no extra toolbars added |
| R8 | Bundled pages never get `allow-same-origin` | VERIFIED (unit tests + live frame) | Frame policy keeps the opaque origin; the notice replaces the endless mount |
| R9 | No CSS overrides hiding failures | VERIFIED (diff) | No CSS was added |
| R10 | Do not edit vendored GUST builds | VERIFIED | `public/apps/gust/*` untouched |
| R11 | Cloud saves: every supported mechanism, real gameplay | NOT VERIFIED THIS PASS | Earlier-run evidence only; a real save/reload cycle is not re-run here |
| R12 | Database/frontend compatibility | BLOCKED | No authorized read of the production database in this pass; production serves a build from 2026-12-04 03:05 |
| R13 | One PR (#43) against current main, owner merges | IN PROGRESS | Branch `run12/complete-repair` rebased on `origin/main` (2abf42a); PR body updated, not merged |
| R14 | Production must actually work | BLOCKED | `bartisawesome.livops.app` still serves the old build without the isolation headers; the second origin for the GUST builds does not exist yet (`docs/final-repair/DEPLOYMENT.md`) |
| R15 | The second origin must not be created by weakening the sandbox | VERIFIED (decision) | The bundled page keeps its opaque origin; `allow-same-origin` is only proposed for a separate origin that holds no Geegle data |

## Not restored (owner decisions)

- The GUST Patcher proxy entry stays disabled.
- Automatic inactivity deletion stays removed.
- Soundboard, Xylora, the Bull-33 shells and the layout editor stay canceled.
