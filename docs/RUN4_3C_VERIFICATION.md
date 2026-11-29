# Run 4.3C — Onboarding, tutorials and release notes

Branch: `feature/geegle-run4-3c-onboarding-release` (draft PR, not merged)
Base: `main` at `cf95827`
Release: `1.5.0` — "Onboarding"

Status vocabulary: **VERIFIED** (with environment), **IMPLEMENTED BUT UNVERIFIED**,
**BLOCKED**, **NOT STARTED**.

## What shipped

| Area | Status | Evidence |
| --- | --- | --- |
| Handwritten startup wordmark, stroke by stroke | VERIFIED — local Chromium, 1440×900 | `docs/evidence/startup-wordmark-v3.png`; six SVG `pathLength=1` strokes staggered 40–1840 ms, fade-out, then chrome and card reveal |
| Startup plays once per successful unlock, not per reload | IMPLEMENTED BUT UNVERIFIED against the real gate | `markStartupPending()` is called from `entryGate.verifyEntryPassword`; the shell consumes the flag once. Main has no entry-gate UI yet, so the browser check fired the documented `geegle:entry-unlocked` hand-off instead |
| Reduced motion | IMPLEMENTED BUT UNVERIFIED in a browser | `usePrefersReducedMotion` skips the sequence and consumes the flag; global CSS also removes the animations. No OS-level reduced-motion profile was exercised |
| Bottom-right version indicator | VERIFIED — local Chromium, 1440×900 and 390×844 | `V1.5.0`, 10 px, `pointer-events: none`, at `331,821–363,836` in the 390-wide viewport; does not cover controls |
| Release announcement, once per release | VERIFIED — guest, local Chromium | Version, features, four changelog entries, real new entries (`Everythingle`, `GUST`); "Not now" writes `geegle-release-ack:guest = "1.5.0"` and the region is absent after reload |
| Authenticated release acknowledgment | BLOCKED — no Supabase env in this workspace | Persistence path writes `settings.releaseAcknowledged`; not exercised |
| Spotlight on the real element, sharp, surroundings dimmed and blurred | VERIFIED — local Chromium, 1440×900 and 390×844 | Four `backdrop-blur-[3px]` / `bg-black/45` panels around the target, ring on the target, card 320×167; see `spotlight-first-step.png` and `spotlight-mobile-390.png` |
| Card placement, viewport clamping | VERIFIED | Card stayed inside the viewport across all 29 available steps at both sizes; settings targets place it beside the panel at `left 409–540` |
| Exact navigation | VERIFIED | Step 1: `Skip` + `Next`; intermediate: `Skip` + `Back` + `Next`; step 29: `Skip` + `Back` + `Finish`; Skip sits at the card's left edge, Back/Next/Finish at the right edge |
| Skip, Back, Finish | VERIFIED | Skip dismissed the tour and the page stayed usable; Back returned 2 → 1; Finish closed the tour and recorded completion |
| Completion persistence | VERIFIED — guest, localStorage | `geegle-tutorial-progress:guest` holds feature → version entries; Tutorial tab reports `29 of 29 steps` |
| Section replay without the full tour | VERIFIED | "Getting started" replay showed `GETTING STARTED · 1 OF 7` |
| Missing targets do not break the page | VERIFIED after fix | With the first target hidden, the fallback card centred at `560,367` in 1440×900, opacity 1, no spotlight hole, Skip/Next still worked |
| Navigation between pages during the tour | VERIFIED | The 29 steps moved through library, apps, account, friends, chat and settings destinations; no dead step was presented |
| Pending features hidden | VERIFIED by tests and by the 29-step count | `selectTutorialSteps` excludes pending entries; section progress counts only available steps |
| Registry validates coverage | VERIFIED | 87 steps over 85 declared features, 0 features without a registration; pending steps carry targets that are intentionally not rendered |
| Development guideline + automated validation | VERIFIED | `docs/DEVELOPMENT_GUIDELINES.md`; `tests/tutorial-registry.test.mjs` fails on a missing registration, a broken available target, or a pending step leaking into a run |

The full coverage list is registered, but it is **not** complete as a working
tutorial: only features that exist in this base branch are `available`. The
remaining entries are `pending` and are deliberately invisible.

## Gates

| Command | Result |
| --- | --- |
| `bun test tests` | 212 pass, 1 error — `tests/presence-identity.test.mjs` cannot start because `.env.qa.local` is absent in this workspace. Every other file passed |
| `bun run typecheck` | exit 0 |
| `bun run lint` | exit 0, 0 errors, 2 pre-existing warnings |
| `bun run build` | exit 0; Vite chunk-size warning only. The build rewrote `src/data/changelog.json` identically |

## Defects found and fixed during browser verification

1. **Fallback card was invisible and pushed off-centre.** The Motion entrance
   animation owns `transform`, which overwrote the `translate(-50%, -50%)` used to
   centre the card when a target is missing. Centring now uses the standalone
   `translate` property, so the fallback is centred and visible.
2. **The wordmark read as "Geoqle".** The two `e` glyphs closed into `o` shapes
   and the old closing flourish looked like a macron. The paths were redrawn as a
   six-letter handwritten `G e e g l e` with an open `e` bowl, a tall `l`
   ascender and no stray flourish.

## Pending tutorial dependencies

Registered as `pending` and never shown until the feature exists and is tested:

- **Run 4.3A — entry gate.** `entry.unlock` / `entry-password` was added to the
  registry for the unlock step; it becomes available when the gate lands. The
  gate must call `markStartupPending()` on success (already wired in
  `src/lib/entryGate.ts`).
- **Run 4.3B — library experience.** Grid/list views and display sizes,
  three-second information menus, nicknames and notes, collections, queue,
  random selection, history, sharing, reporting and resetting: all registered
  `pending`.
- **Run 4.4 — advanced filters.** `library.filters` is registered `pending`.
- **Run 5 — cloud saves.** `library.cloud-saves` is registered `pending` and
  requires a signed-in visitor.
- **Run 6.** No feature IDs were invented for an unknown scope; its features must
  be added to `USER_FACING_FEATURES` and given at least a pending registration
  before they ship, or the coverage test fails.

Other registrations already pending from the approved coverage list (accounts,
friends, chat, notifications, appearance) remain hidden for the same reason.

## Not verified

- A real entry-password unlock and the animation that follows it (no gate in
  `main`).
- Authenticated release acknowledgment, tutorial progress sync and account-only
  steps (no Supabase configuration in this workspace).
- Screen-reader output, keyboard-only traversal of the overlay, touch gestures
  and window resizing during an active step.
- Any deployed environment. This report covers local development only.

## Owner actions

1. Provide `.env.qa.local` (isolated QA project) to run
   `tests/presence-identity.test.mjs`.
2. When Run 4.3A lands, confirm it calls `markStartupPending()` on a successful
   unlock and replay the startup sequence.
3. When 4.3B/4.4/5 features land, replace their pending registrations with real
   `data-tutorial` targets and instructions, then add the targets to the source
   before flipping `status` to `available`.
