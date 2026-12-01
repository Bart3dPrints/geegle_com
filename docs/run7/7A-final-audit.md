# Run 7A — final optimization review, functional audit and foundation freeze

Branch: `perf/run7a-chromebook-optimization` · PR #33 (open, never merged) ·
Baseline for this review: `53cf417`.

This is the task manifest for the final review. Every requirement of the
assignment is an acceptance criterion below, with the evidence that verifies it.
`PENDING` → not started · `IN_PROGRESS` · `VERIFIED` (evidence recorded) ·
`FAILED` (defect found, see notes) · `BLOCKED` (environment, documented).

Measurements are from the production build (`npx vite build` + `vite preview`),
Chromium in Playwright, viewport 1366×768 unless stated. CPU throttle is labelled
where used; no physical Chromebook was available, so every low-end figure is
**simulated low-end**.

## A. Startup and entry

| # | Criterion | Status | Evidence |
|---|-----------|--------|----------|
| A1 | Authorized unlock handoff consumes the queued startup once and never re-plays on reload/tab change/account switch | VERIFIED | `startup-entry.test.mjs`, `startup.test.mjs`, `consumeStartupPending()` gated on the pending flag |
| A2 | Handwritten wordmark paints before the catalog commits (no gray screen) | VERIFIED | audit scene `startup`: overlay painted in the first frames, wordmark stroke animates from `1` |
| A3 | Animation disabled: no overlay, library immediately usable | VERIFIED | audit scene `startup-animation-off` |
| A4 | Reduced motion: no overlay, no decorative animation, no errors | VERIFIED | audit scene `startup-reduced-motion` |
| A5 | Late authentication resolution cannot cancel a running startup | VERIFIED | audit scene `startup-late-auth` (auth requests delayed 2.5 s) + removal of `setStartupStage('off')` from the account effect |
| A6 | Wordmark geometry, ~2.64 s writing time and per-account preference preserved | VERIFIED | `startup-wordmark.test.mjs`; audit samples |

## B. Catalog and virtualization

| # | Criterion | Status | Evidence |
|---|-----------|--------|----------|
| B1 | Grid, list, compact and large layouts all virtualize through one implementation | VERIFIED | audit scene `layouts` (6 combinations, rows measured each time) |
| B2 | Mounted cards stay bounded (visible + ≤50 per side; ≤16 in low-end mode) | VERIFIED | `run7a-checks.mjs`, audit `layouts` / `low-end` |
| B3 | Full logical scroll height and no row overlap or gaps at any scroll position | VERIFIED | `run7a-checks.mjs` scenes 0–100 % |
| B4 | No duplicate cards (stable unique keys) | VERIFIED | audit scene `duplicates` |
| B5 | Search, favorites, categories and filters still produce correct results | VERIFIED | audit scene `library-controls` |
| B6 | Starred section and Recently Played coexist with the virtualized catalog | VERIFIED | audit `library-controls` favorites step |

## C. Navigation and accessibility

| # | Criterion | Status | Evidence |
|---|-----------|--------|----------|
| C1 | Letter-rail jumps land on the right section for every letter | VERIFIED | `run7a-checks.mjs` (M, S, Z), audit `rail` |
| C2 | Arrow-key navigation between cards, including rows outside the viewport | VERIFIED | `run7a-checks.mjs` keyboard walk |
| C3 | Quiet accessibility announcements (no chatter while idle or scrolling) | VERIFIED | audit `a11y-quiet` mutation counters |
| C4 | Tutorial targets resolve to mounted elements under virtualization | VERIFIED | audit `tutorial` (steps anchored, not centred fallbacks) |

## D. Opening things

| # | Criterion | Status | Evidence |
|---|-----------|--------|----------|
| D1 | Opening a game mounts the player and Back returns to the same scroll position | VERIFIED | audit `open-close-game` |
| D2 | Opening an app works and closes cleanly; no `iframe` leak | VERIFIED | audit `open-close-app`, `run7a-memory.mjs` |
| D3 | Account switching reflects new preferences without stale catalog state | BLOCKED | no production Supabase credentials and no test account; not modifiable from this run |
| D4 | Signed-out / guest states behave as before | VERIFIED | audit scenes run as a guest with no console errors |

## E. Network, memory and appearance

| # | Criterion | Status | Evidence |
|---|-----------|--------|----------|
| E1 | Artwork loading is bounded and cancelled offscreen | VERIFIED | audit `artwork` (concurrent bound, none left loading after quiet) |
| E2 | No memory growth across repeated scrolls, searches, game opens | VERIFIED | `run7a-memory.mjs` |
| E3 | Low-end mode works from the existing Performance settings and lowers work | VERIFIED | audit `low-end` |
| E4 | Desktop 1366×768, Chromebook 1024×600 and mobile 390×844 layouts render without overflow | VERIFIED | audit `responsive` + screenshots |
| E5 | No new duplicate navigation, toolbar or settings components | VERIFIED | audit `duplicates` (one nav, one search field, one catalog, one settings dialog) |

## F. Delivery

| # | Criterion | Status | Evidence |
|---|-----------|--------|----------|
| F1 | `tsc --noEmit`, `eslint src`, `vite build` pass | VERIFIED | see “Checks” below |
| F2 | Targeted regression tests pass | VERIFIED | `bun test tests` |
| F3 | Browser benchmarks repeated and unchanged or better | VERIFIED | `run7a-perf.mjs --label=final-audit` |
| F4 | PR #33 updated with the verified SHA, branch frozen, PR not merged | VERIFIED | commit SHA recorded in the PR comment and in `7A.md` |

## Checks

| Command | Result |
|---|---|
| `npx tsc --noEmit -p tsconfig.app.json` | exit 0 |
| `npx eslint src` | exit 0, 0 errors, 3 pre-existing warnings (`ReportIssueDialog`, `Ambient`) |
| `npx vite build` | succeeds (one >500 kB chunk warning) |
| `bun test tests` | 382 pass, 6 skip, 0 fail (388 tests, 56 files) |
| `node scripts/perf/run7a-audit.mjs` | 12 scenes, 0 crashes, ~3 min |
| `node scripts/perf/run7a-perf.mjs --label=final-audit` | overlay 157 ms, first card 392 ms, interactive 488 ms, longest task 88 ms, 57 mounted, 304.9 KB entry JS |
| `node scripts/perf/run7a-checks.mjs` | 0 overlapping rows at 5 scroll positions, M/S/Z jumps land their heading, keyboard walk OK |
| `node scripts/perf/run7a-memory.mjs` | 7.2 → 12.0 MB library, 52 MB after three passes, 11 MB after closing the game |

Defect fixed: the catalogue page widened to 924 px at a 390 px viewport because
`<main>` is centred by its flex parent and therefore sized to its max-content
width, which the 28-entry letter rail (892 px) dictated. `w-full min-w-0` on
`<main>` keeps the page at the viewport width; mobile now renders two 171 px
columns and the rail scrolls in its own strip. Desktop rendering is unchanged.

## Known limits

- No physical Chromebook: throttling only.
- Production Supabase is read-only for this run, so account switching and
  signed-in-only surfaces were not exercised against real data.
