# Run 7B task manifest

Branch: `feature/run7b-gust-integration`
Foundation: `53cf417261aa8ac7e69471b9b0322da7eb57f748` (PR #33 head)

Status vocabulary: **PENDING**, **IN_PROGRESS**, **VERIFIED**, **FAILED**, **BLOCKED**.
A row is only VERIFIED with linked evidence (command output, test name, screenshot or
measured browser result). Implemented-but-unobserved stays IN_PROGRESS.

## A. Scope and baseline

| # | Criterion | Status | Evidence / next action |
| --- | --- | --- | --- |
| A1 | Isolated clone at the exact foundation SHA | VERIFIED | `git rev-parse HEAD` = `53cf417261aa8ac7e69471b9b0322da7eb57f748`; branch `feature/run7b-gust-integration` |
| A2 | Baseline typecheck, lint, unit tests and production build | VERIFIED | `npm run typecheck` 0; `npm run lint` 0 errors, 3 pre-existing warnings; `bun test tests` 381 pass / 7 skip / 0 fail; `npm run build` success |
| A3 | No production Supabase or migration change | VERIFIED | No `supabase/` file touched; work is frontend/data/docs only |

## B. External application isolation

| # | Criterion | Outcome | Evidence |
| --- | --- | --- | --- |
| B1 | External apps and proxies use a dedicated player, lazy-loaded only on first launch | IN_PROGRESS | Add `ExternalAppPlayer.tsx` behind `deferred(lazy(...))` |
| B2 | Only the active external app is mounted; one iframe, one init | IN_PROGRESS | Condition on `active`/`activeProxy`; no hidden preload |
| B3 | Remote iframe cannot read Geegle auth/storage and cannot top-navigate | IN_PROGRESS | Sandbox without top navigation; cross-origin SOP; `referrerPolicy=no-referrer` |
| B4 | Same-origin bundled proxy UI runs with an opaque origin | IN_PROGRESS | Local frame policy omits `allow-same-origin` |
| B5 | Exit releases frame, listeners and app resources | IN_PROGRESS | React unmount + effect cleanup; browser test after exit |
| B6 | Slow/blocked destination gives an honest fallback, not a false success | IN_PROGRESS | Timed hint with Retry / Open in new tab / Back; no fake completion label |

## C. GUST

| # | Criterion | Outcome | Evidence |
| --- | --- | --- | --- |
| C1 | Existing GUST artifact and upstream inspected without committing them | VERIFIED | `/Users/hobartwang/Downloads/GUST.html` 3,781,176 bytes / 28,665 lines; upstream 3,831,970 bytes; neither added |
| C2 | Licensing and supported integration mechanism established | VERIFIED | Upstream `LICENSE` is AGPL-3.0; README documents libcurl.js/WISP and static single-file hosting. AGPL source obligations apply if Geegle hosts a modified copy |
| C3 | Bundled Discord token client / third-party token collection removed | BLOCKED | Artifact contains `Discord Anywhere`, `dtoken`, `GUST_DISCORD_SEED`, `BAKED_TOKEN`; no sanitized GUST build is shipped, so nothing is bundled. `BAKED_TOKEN` and seed are empty; no secret was copied |
| C4 | No unrestricted forwarding service or circumvention of access controls added | VERIFIED (constraint) | GUST not hosted, proxied or embedded; only direct destination iframes and the official Krillion embed are used |
| C5 | Misleading GUST card (hosted URL now serves the Patcher) corrected | IN_PROGRESS | Disable the card with an accurate reason; do not call a build tool a browser |
| C6 | Authorized alternative for Krillion, Krillion Backup and Everythingle delivered | IN_PROGRESS | Official Krillion embed + direct iframes, labelled by host |

## D. Destinations and controls

| # | Criterion | Outcome | Evidence |
| --- | --- | --- | --- |
| D1 | Krillion official embed loads, Daily/Unlimited switch works, messages validated | IN_PROGRESS | Existing wrapper; add sandbox and re-test in browser |
| D2 | Krillion Backup direct iframe loads and is labelled fan-made | IN_PROGRESS | Browser launch reached `krillionunlimited.org` content |
| D3 | Everythingle direct iframe loads its own catalogue | IN_PROGRESS | Browser launch reached `everythingle.com` content |
| D4 | Proxy services audited: status, frame load, dead endpoints marked | IN_PROGRESS | GUST now Patcher; Helios has page errors; Cherry/Arctic loading checked |
| D5 | Duplicate cards/buttons, repeated launches and misleading status removed | PENDING | Inspect Apps/Games/Proxies and rapid-click guard |
| D6 | Endpoints, server defaults and stable IDs preserved | PENDING | Data diff and reload test |
| D7 | Favorites, history and artwork preserved | PENDING | Browser and data test |

## E. Verification and delivery

| # | Criterion | Outcome | Evidence |
| --- | --- | --- | --- |
| E1 | Unit/data tests pin the isolation and catalog contracts | PENDING | `tests/run7b-external.test.mjs` |
| E2 | Typecheck, lint, full tests, production build | PENDING | Re-run after implementation |
| E3 | Browser verification at desktop, Chromebook and mobile sizes | PENDING | Playwright, isolated profile, ports 5197+ |
| E4 | Report `docs/run7/7B.md` records SHA, criteria, measurements, blockers and 7C/7D dependencies | PENDING | Write before PR |
| E5 | One PR against `perf/run7a-chromebook-optimization` with the exact title | PENDING | `gh pr create`; do not merge |

## Checkpoints

- 2026-11-30: foundation clone, dependency install, baseline green, external/GUST browser audit started.
