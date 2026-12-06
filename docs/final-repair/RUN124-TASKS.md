# Run 12.4 task state (branch `run9/complete`, PR #43)

Updated at candidate `6fc3249`. A task is complete only with the listed
executable evidence; a blocked task stays open.

| Task | State | Evidence |
| --- | --- | --- |
| T01 Reproduce the card failure | **DONE** | `tests/run124-gust-wiring.test.mjs`, real click reaches the page |
| T02 Repair game launch | **DONE** | one added block on the frame window; acceptance A04 |
| T03 Verify actual Everythingle gameplay | **DONE** | `run124-krillion-play.mjs`: prompt 1 → prompt 2 with real feedback |
| T04 Visual appearance vs original | **DONE** | `run124-visual-play.mjs`: 58 tiles, 58 painted, 314x314 both; first three cards' text/styles match (A03) |
| T05 Remaining visual defects | **PARTIAL** | fonts blocked by CSP (recorded, not changed); five games' ~12.1 s claim corrected by Run 12.5 (453–726 ms, new document for all ten) |
| T06 Krillion gameplay | **DONE** | `run124-krillion-play.mjs` 2/2; A09/A10 |
| T07 Krillion visual appearance | **DONE** | `run124-krillion-app.mjs` 4/4, P4 38/158 ms |
| T08 Krillion Backup gameplay | **BLOCKED** | `run124-backup-play.mjs` A13 FAILS: the menu's real "DIVE IN ▼" click runs no `/data/d/96.json` request; its own page renders `COULDN'T LOAD THE DIVE / Please reload the page`; next step: instrument the button handler in `public/apps/gust/krillion-backup.html` (a capture listener that reports which handler runs) and hit-test the daily card with `elementFromPoint` |
| T09 Krillion Backup visual appearance | **DONE** | its own `krillionunlimited.org` interface; reopen A18b |
| T10 Loading performance | **DONE** | player 341–353 ms; usable 796–869 ms, with the Everythingle stored run at 1180/2145 ms; ten games 453–726 ms with a new document for each (Run 12.5 corrected the 12.1 s harness bug and withdrew the 96–327 ms false positive) |
| T11 GUST catalog reclassification | **DONE** | one GUST card in Proxies, three application cards, GUST.html bundled, no Patcher URL |
| T12 Security isolation | **DONE** | no sandbox flag, header or access rule changed |
| T13 Deployment readiness | **PARTIAL** | Caddyfile validated with Caddy 2.10.2; production still the 2026-12-04 build, needs the owner's second origin |
| T14 Final acceptance and regression | **DONE** | typecheck 0; 533 tests / 533 pass / 0 fail; build 0; 24/24 acceptance over ten games; visual-play 5/5 (A02, A03), backup 2/2 (A12), reopen 4/4 (A18d fullscreen, results-reopen.json), krillion-app 4/4, krillion-play 2/2 |
| T15 Push to PR #43 | **DONE** | pushed at each candidate; one open PR, not merged |
