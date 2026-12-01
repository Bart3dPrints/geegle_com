# Run 7B task manifest

Branch: `feature/run7b-gust-integration`
Foundation: `53cf417261aa8ac7e69471b9b0322da7eb57f748` (PR #33 head)
Run 7A base merged during delivery: `1dac307` (`origin/perf/run7a-chromebook-optimization`)

Status vocabulary: **PENDING**, **IN_PROGRESS**, **VERIFIED**, **FAILED**, **BLOCKED**.
A row is only VERIFIED with linked evidence (command output, test name, screenshot or
measured browser result). Implemented-but-unobserved stays IN_PROGRESS.

## A. Scope and baseline

| # | Criterion | Status | Evidence / next action |
| --- | --- | --- | --- |
| A1 | Isolated worktree at the exact foundation SHA | VERIFIED | Started at `53cf417`; latest Run 7A base `1dac307` merged cleanly before delivery |
| A2 | Baseline typecheck, lint, unit tests and production build | VERIFIED | At merged head: typecheck 0; lint 0 errors / 3 pre-existing warnings; `bun test tests` 396 pass / 6 skip / 0 fail; build success |
| A3 | No production Supabase or migration change | VERIFIED | No `supabase/` file touched; frontend/data/docs only |

## B. External application isolation

| # | Criterion | Outcome | Evidence |
| --- | --- | --- | --- |
| B1 | External apps and proxies use a dedicated player, lazy-loaded only on first launch | VERIFIED | `ExternalAppPlayer` behind `deferred(lazy(...))`; browser audit recorded 0 `ExternalAppPlayer` chunk requests before first launch and 1 after |
| B2 | Only the active external app is mounted; one iframe, one init | VERIFIED | Player renders one frame; audit `frameCount=1`; exit leaves 0 frames and 0 players |
| B3 | Remote iframe cannot read Geegle auth/storage and cannot top-navigate | VERIFIED | `externalFramePolicy` omits every top-navigation permission; `window.top.location` from the frame threw `SecurityError`; cross-origin SOP separates storage |
| B4 | Same-origin bundled proxy UI runs with an opaque origin | VERIFIED | `BUNDLED_SANDBOX` omits `allow-same-origin`; unit test asserts it; no launchable bundled proxy remains (Xylora disabled) |
| B5 | Exit releases frame, listeners and app resources | VERIFIED | Audit: after Back, 0 iframes and 0 `[data-external-player]`; effects abort probe/timers |
| B6 | Slow/blocked destination gives an honest fallback, not a false success | VERIFIED | Aborted Everythingle load showed “Everythingle did not answer.” with Retry / Open in a new tab / Back; no success label |

## C. GUST

| # | Criterion | Outcome | Evidence |
| --- | --- | --- | --- |
| C1 | Existing GUST artifact and upstream inspected without committing them | VERIFIED | Upstream `index.html` `f493f133…` (3,844,591 bytes / 29,519 lines); standalone launchers at `/Users/hobartwang/gust-launchers` reviewed by hash; none added to the repo |
| C2 | Licensing and supported integration mechanism established | VERIFIED | AGPL-3.0 GUST, LGPL-3.0 libcurl.js, public WISP relays; `docs/run7/7B.md` §1 records the obligations and the no-hosting decision |
| C3 | Bundled Discord token client / third-party token collection removed | VERIFIED (constraint) | No GUST build is shipped (`public/games` has no GUST artifact; no `BAKED_TOKEN`/`dtoken`). The only Discord mentions are the disabled-card explanation and its code comment. The reviewed standalone launchers removed Discord/token handling and were not added |
| C4 | No unrestricted forwarding service or circumvention of access controls added | VERIFIED (constraint) | GUST not hosted, proxied or embedded; no relay added; only direct destination frames and the official Krillion embed |
| C5 | Misleading GUST card (hosted URL now serves the Patcher) corrected | VERIFIED | Card disabled with Patcher/AGPL reason; browser audit `gust-card` pass; artwork alt corrected |
| C6 | Authorized alternative for Krillion, Krillion Backup and Everythingle delivered | VERIFIED | Browser audit: official embed + Unlimited switch, backup frame, Everythingle at three sizes |

## D. Destinations and controls

| # | Criterion | Outcome | Evidence |
| --- | --- | --- | --- |
| D1 | Krillion official embed loads, Daily/Unlimited switch works, messages validated | VERIFIED | `krillion-official` pass: `embed/?mode=daily`, switch to `mode=unlimited`, status `Krillion ready` |
| D2 | Krillion Backup direct iframe loads and is labelled fan-made | VERIFIED | `krillion-backup` pass; entry source says “External fan-made site … not affiliated” |
| D3 | Everythingle direct iframe loads its own catalogue | VERIFIED | `everythingle-desktop/chromebook/mobile` pass; frame title “Everythingle – Unlimited Wordle…” |
| D4 | Proxy services audited: status, frame load, dead endpoints marked | VERIFIED | Dated reasons on every disabled endpoint; unit test requires a reason for each; cards render with Open disabled |
| D5 | Duplicate cards/buttons, repeated launches and misleading status removed | VERIFIED | Unique proxy ids and Server labels test; notice guard test (real double-click, one notice, armed confirm, one player) |
| D6 | Endpoints, server defaults and stable IDs preserved | VERIFIED (documented deviation) | Ids/labels/defaults preserved; Helios moved from a same-origin bundled copy to the operator deployment for storage isolation; dead endpoints disabled, not deleted |
| D7 | Favorites, history and artwork preserved | VERIFIED (data) | No favorites/history/artwork schema or storage changed; `performLaunch` still calls `trackPlay`; player exposes the same favorite toggle; artwork files untouched |

## E. Verification and delivery

| # | Criterion | Outcome | Evidence |
| --- | --- | --- | --- |
| E1 | Unit/data tests pin the isolation and catalog contracts | VERIFIED | `tests/run7b-external.test.mjs`: 14 pass, covering sandbox policy, URL rejection, GUST card, unique ids, disabled-endpoint reasons |
| E2 | Typecheck, lint, full tests, production build | VERIFIED | 0 / 0 errors / 396 pass / build success at merged head |
| E3 | Browser verification at desktop, Chromebook and mobile sizes | VERIFIED | `docs/evidence/run7b/browser-audit.json`; 8/8 cases pass; screenshots at 1440×900, 1366×768, 390×844 |
| E4 | Report `docs/run7/7B.md` records SHA, criteria, measurements, blockers and 7C/7D dependencies | VERIFIED | `docs/run7/7B.md` |
| E5 | One PR against `perf/run7a-chromebook-optimization` with the exact title | VERIFIED | https://github.com/Bart3dPrints/geegle_com/pull/38 (open, not merged) |

## Checkpoints

- 2026-11-30: foundation clone, dependency install, baseline green, external/GUST browser audit started.
- 2026-12-01: implementation checkpoint `2b1f21f`; merged Run 7A base `1dac307`; verification `31db681`; 8/8 browser cases pass; report and manifest written; PR #38 opened.
