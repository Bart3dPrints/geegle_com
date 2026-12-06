# Requirement manifest — final repair

Status vocabulary: VERIFIED (evidence attached), IMPLEMENTED BUT UNVERIFIED,
FAILED, BLOCKED, CANCELED BY OWNER.

| ID | Requirement (owner) | Status | Evidence / reason |
|----|---------------------|--------|-------------------|
| R1 | GUST itself must not take excessively long to initialize | VERIFIED (production-shaped build, no headers) | Was: never finished (40 s+). Now, two static servers with no isolation headers: Everythingle 1.07/1.04/1.08/1.33 s, Krillion 0.84–1.03 s, Backup 1.07 s at 1440×900, 1366×768, 1024×600, 390×844; bundled copy shows an immediate notice (`docs/final-repair/APPLICATION-PERFORMANCE.md`) |
| R2 | Everythingle must open quickly | VERIFIED (production-shaped build) | 1.28/1.05/1.04/1.07 s at the four viewports; 119 controls; EXIT and Back to library both work; its grid paints 70/71 images (see R5) |
| R3 | Krillion must open quickly | VERIFIED (production-shaped build) | 1.03/1.03/1.05/0.85 s at the same four viewports; 126 controls; full UI in its screenshot |
| R4 | Krillion Backup needs verification and optimization | PARTIAL | Boots in 1.07 s with 70 controls and a Krillion destination; the backup app's own gameplay is not exercised |
| R5 | Parts of Everythingle/Krillion render incorrectly | **VERIFIED (artwork renders and cards open)** | The grid renders in the application’s own `blob:` document: **71 images, 70 painted, 128 tiles** at 1440×900 and 390×844, with 142/142 bridge requests answered in the built player (two static origins, no isolation headers, `/gust-assets/*` proxied). The earlier "Loading.." reading was the outer shell frame, a false negative. |
| R6 | Invisible/broken/inaccessible elements across the site | PARTIAL | Library and player measured earlier in this branch: no horizontal overflow, no broken images, nav reachable at four viewports; no full sweep this pass |
| R7 | Player keeps only Exit (left) and Fullscreen (right) | VERIFIED (source + earlier screenshots) | Player chrome unchanged; no extra toolbars added |
| R8 | Bundled pages never get `allow-same-origin` | VERIFIED (unit tests + live frame) | Frame policy keeps the opaque origin; the notice replaces the endless mount |
| R9 | No CSS overrides hiding failures | VERIFIED (diff) | No CSS was added |
| R10 | Bundled GUST builds stay licensed and documented | VERIFIED (owner-authorized modification) | The four pages carry one added block each (Run 12.4) under the owner's authorization, with the AGPL-3.0 notice, `LOCAL-MODIFICATIONS.md`, regenerated `SHA256SUMS.txt` (`shasum -c`: 8 OK) and `tests/run124-gust-wiring.test.mjs`. No sandbox or access rule changed |
| R11 | Cloud saves: every supported mechanism, real gameplay | NOT VERIFIED THIS PASS | Earlier-run evidence only; a real save/reload cycle is not re-run here |
| R12 | Database/frontend compatibility | BLOCKED | No authorized read of the production database in this pass; production serves a build from 2026-12-04 03:05 |
| R13 | One PR against current main, owner merges | VERIFIED | **PR #43 is the only open PR** (`mergeable: true`, head `24e92d8`): it merges current `main` plus this branch. The six PRs whose commits main already had (#34–#38) plus #25/#27 (features in main; their verification records preserved here) are closed |
| R14 | Production must actually work | BLOCKED (owner infra step) | `bartisawesome.livops.app` still serves the 2026-12-04 build and has no second origin. Exact step: create one static site from this repository serving `dist`, set `VITE_GUST_APP_ORIGIN` to it and redeploy the main build (`docs/final-repair/DEPLOYMENT.md`) |
| R15 | The second origin must not be created by weakening the sandbox | VERIFIED (decision) | The bundled page keeps its opaque origin; `allow-same-origin` is only proposed for a separate origin that holds no Geegle data |

## Historical requirement sets (recovered, not re-run)

These are the earlier runs' own requirement groups, recovered from the
archived reports so nothing is lost from the manifest. Each was verified in
its own run against its own SHA; they are **not** re-verified here, and the
rows above are the current pass. Source files are named so a later worker
can read the evidence instead of trusting a status word. `docs/archive/`
holds the Run 1–6 reports, `docs/run7/` to `docs/run10/` the later ones.

| Run | Requirement group | Its own status | Source |
|-----|------------------|----------------|--------|
| 1 | Landing page, search, library entry, settings and appearance | Verified in Run 1 | `docs/archive/RUN1_VERIFICATION.md` |
| 2 | Apps and player controls, artwork pass | Verified in Run 2 | `docs/archive/RUN2_VERIFICATION.md` |
| 3 | Friends, presence, Everythingle removal | Verified in Run 3 | `docs/archive/RUN3_VERIFICATION.md` |
| 4 | Production Friends repair and the chat system | Verified in Run 4 | `docs/archive/RUN4_VERIFICATION.md` |
| 4.1 | Chat corrections and site-wide themes | Verified in Run 4.1 | `docs/archive/RUN4_1_VERIFICATION.md` |
| 4.2 | Everythingle and GUST | Verified in Run 4.2 | `docs/archive/RUN4_2_VERIFICATION.md` |
| 4.3A | Profiles, messaging, notifications, management, shared games, recovery, Storage | Verified; records preserved here | `docs/RUN4_3A_VERIFICATION.md` |
| 4.3B | Library customization, advanced appearance, discovery | Verified; records preserved here | `docs/RUN4_3B_VERIFICATION.md` |
| 4.3C | Onboarding, tutorials, release notes | Verified in Run 4.3C | `docs/RUN4_3C_VERIFICATION.md` |
| 4.4 | Catalog metadata, alternative names, advanced filtering | Verified in Run 4.4 | `docs/archive/RUN4_4_VERIFICATION.md` |
| 5 | Compatibility, player reliability and cloud saves | Verified for one real game, including reset/recovery | `docs/archive/RUN5_VERIFICATION.md` |
| 6 | Comprehensive integration audit (accounts, chat, DB security) | Audited in Run 6 | `docs/archive/RUN6_COMPREHENSIVE_AUDIT.md` |
| 7A | Startup, catalog, navigation, opening things, network, memory, appearance, delivery | Verified in Run 7A | `docs/run7/7A.md`, `7A-final-audit.md` |
| 7B | External application isolation and GUST decision | Verified in Run 7B | `docs/run7/7B.md`, `7B_task_manifest.md` |
| 7C | Chat, notifications, database and security | Verified in Run 7C | `docs/run7/7C.md` |
| 7D | Game player, cloud saves and emulator completion | Verified in Run 7D | `docs/run7/7D.md` |
| 7E | Catalog, search and filter completion | Verified in Run 7E | `docs/run7/7E.md` |
| 7F | Interface consolidation and customization data | Verified in Run 7F | `docs/run7/7F.md` |
| 7G | Theme, chat layout and account surfaces | Verified in Run 7G | `docs/run7/7G.md` |
| 8 / 8.1 / 8.2 | Production schema repair, attachment release, release hardening | Verified in Run 8.x, production conflicts recorded | `docs/run8/`, `docs/run81/`, `docs/run82/` |
| 9 / 9.1 / 9.2 | Player chrome, backgrounds, offline build, live fixes | Verified in Run 9.x | `docs/run9/`, `docs/run91/` |
| 10 / 10A / 10B / 10C / 10D | Database, security, social completion, cloud saves, appearance performance | 10A/10A.1 verified here; B, B.1, C and D are in `main` | `docs/run10/` |

## Not restored (owner decisions)

- The GUST Patcher proxy entry stays disabled.
- Automatic inactivity deletion stays removed.
- Soundboard, Xylora, the Bull-33 shells and the layout editor stay canceled.

## Release verification recorded 2026-12-05 (Run 12.2)

- `deploy/Caddyfile` **validates**: Caddy 2.10.2,
  `caddy validate --config deploy/Caddyfile` → `Valid configuration`. It is
  still not deployed: the application origin needs a real hostname and DNS.
- **Migrations rehearsed in an isolated database** (`aud122_rehearsal`,
  discarded afterwards): all **30 migrations applied cleanly** — **43 RLS
  policies, 45 public tables, 180 functions, zero public tables without RLS**;
  `geegle_claim_attachment_releases` is `service_role`-only;
  `geegle_realtime_notifications_read` and `geegle_realtime_social_read`
  exist on `realtime.messages`. Nothing was applied to production and no
  grant or RLS policy was weakened.
- **Verified in Run 12.4:** a real Everythingle card click opens the game
  (Krillion Unlimited, Perceptle Unlimited, Merrillion) and a real Krillion
  dive advanced from prompt 1 to prompt 2 with real answer feedback.
- **Not verified, no substitute claimed:** cloud-save cold/warm launch,
  account switching, chat/notifications, private attachments, nickname
  persistence, collections and appearance sync (no credentials).


## Run 12.3 — catalog and application status

| ID | Requirement | Status | Evidence |
| R17 | GUST Browser is a Proxies card, not an application | **VERIFIED (card, artwork, endpoint, notice) — mounting needs the second origin** | Applications grid: 0 GUST Browser cards (Everythingle, Krillion, Krillion Backup remain). Proxies grid: exactly 1 GUST Browser card with painted `/artwork/gust.jpg` and one `Server 1` endpoint `/apps/gust/GUST.html`; Open shows the external-destination notice. The obsolete Patcher address appears nowhere. Screenshots `/tmp/g123/apps.png`, `proxies.png`, `gust-open.png`. With `VITE_GUST_APP_ORIGIN` set, the card mounts the bundled browser (address bar, New Tab, Ready, Protected, G.U.S.T v4.0 tour, no page errors); without it the card shows the same own-origin notice as the other bundled pages, so the second origin is part of this requirement, not only of DEPLOYMENT.md. |
| R18 | Bundled GUST artwork renders in the player | **VERIFIED (built player) — production build still old** | 70 of 71 images and 128 tiles paint in the application's own document (Run 12.2 measurement, `scripts/qa/run121-verify.mjs`). Production `bartisawesome.livops.app` still serves the older build; the owner must deploy it. |

Tests at this commit: 525 total, 519 pass, 6 skip, 0 fail; typecheck 0; build 0.

| R16 | Opening a game from Everythingle's grid | **VERIFIED (five games, real clicks)** | The launcher's handler rejects messages without a source, and the proxied page's router never posts; the launcher now forwards the card's destination itself from a capture listener on the frame's window (owner-authorized AGPL-3.0 modification). Real clicks opened ten cards each onto its own game; five opened in 530–613 ms and five (Extraplot, Perceptle Extreme, Wordle, Unwordle, Fermi) took about 12.1 s; a real Krillion dive went from prompt 1 to prompt 2 with real answer feedback. `npm run acceptance:124`: 24/24 real assertions across ten games; a real answer gets the game's own verdict (`"krillion": not in our answer bank`) and Back returns 58 catalogue tiles. |