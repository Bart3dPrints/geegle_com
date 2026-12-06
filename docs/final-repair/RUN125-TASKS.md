# Run 12.5 task state (branch `run9/complete`, PR #43)

Scope: Everythingle and official Krillion. A task is complete only with the
listed executable evidence.

| Task | State | Evidence |
| --- | --- | --- |
| T01 Fix the A04 measurement | **DONE** | readiness = new blob document + game-specific title + `readyState` + visible controls; 50 ms polls; 24/24 acceptance |
| T02 Measure all ten games | **DONE** | **453–726 ms**, all with `new document true`, per game in `evidence/run124/acceptance.json`; the 96–327 ms figure was withdrawn as a stale-document false positive |
| T03 Full catalogue visual parity | **DONE** | `run125-visual.mjs` 7/7; **60/60** cards, 0 mismatches, 60 painted; 12 categories, 21 search results, category page 30 cards; screenshots inspected |
| T04 Everythingle actual gameplay | **DONE** | `run126-gameplay.mjs` 10/10: nine games returned a verdict (Wordle scored, Fermi answered, Extraplot scored, Perceptle counted, Krillion accepted); Unwordle verified tile input (`CRANE` on its board), no solve claimed |
| T05 Krillion gameplay | **SPLIT** | Everythingle’s official Krillion game: playable, 2/2 + 10-game probe. krillion.cc app: renders (K01) but controls are inert under GUST; K02/K03 fail and document the blocker |
| T06 Krillion Backup | **OUT OF SCOPE** | implementation left intact; not tested or changed in this run |
| T07 Correct Run 12.4 claims | **DONE** | `RUN124.md` / `RUN124-TASKS.md` point here; 12.1 s and 96–327 ms both explained |
| T08 Category navigation | **DONE** | same-origin link forwarding in `everythingle.html`; category page opens `/categories/quick` with 30 cards |
| T09 Regression tests | **DONE** | `tests/run125-gust-wiring.test.mjs` + full `npm test`; typecheck exit 0 |
| T10 One open PR | **DONE** | branch `run9/complete`; only PR #43 open, not merged |
| T11 Production deploy | **BLOCKED** | needs the owner’s second static origin; production unchanged |
| T12 Official krillion.cc interactivity | **BLOCKED (documented)** | Next.js chunks stay remote and the launcher CSP blocks them before hydration; direct iframe refused by `frame-ancestors`; CSP relaxation tested, failed on CORS and reverted; next step is an upstream GUST fix to serialize after `_jsPhase` |
| T13 Audits | **DONE** | auditor findings applied and re-checked; see final report |

## Acceptance command

`npm run acceptance:125` runs the bridge build and the four scripts:
acceptance (24/24), visual (7/7), Everythingle play (2/2), Krillion game
(2/2). `run126-krillion-play.mjs` is a separate limitation probe: K01 passes,
K02/K03 fail with the reasons above.
