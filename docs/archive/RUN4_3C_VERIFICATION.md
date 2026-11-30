# Run 4.3C — Onboarding, tutorials and release notes

Branch: `feature/geegle-run4-3c-onboarding-release` (draft PR #28, not merged)
Base: `main` at `cf95827`
Release: `1.5.0` — "Onboarding"

Status vocabulary: **VERIFIED** (with environment), **IMPLEMENTED BUT UNVERIFIED**,
**BLOCKED**, **NOT STARTED**.

Environment used for this pass: local Chromium (Freebuff browser, incognito
partition), Vite dev server on `127.0.0.1:5175`, isolated Supabase stack
`geegle-run43c-qa` (API `127.0.0.1:54341`, migrations 0001–0014, temporary
accounts only). No production credentials, no production infrastructure, no
merge.

## What shipped

| Area | Status | Evidence |
| --- | --- | --- |
| Handwritten startup wordmark, stroke by stroke | VERIFIED — refined version recorded in Chromium at 1440×900 | `docs/evidence/startup-wordmark-v4b.png` (finished mark) and `startup-wordmark-v4-sequence.png` (frames lifted from the recording: G → Gee → Geegl → Geegle). Eleven pen strokes, per-stroke easing, 2.9 s of writing, 280 ms hold, 420 ms fade, then chrome and card reveal |
| Startup plays once per successful unlock, not per reload | VERIFIED at the module contract; browser unlock BLOCKED | `tests/entry-gate.test.mjs` now records `markStartupPending` and proves it fires once for `{valid:true}` and never for invalid, rate-limited, empty or unconfigured results. Red-green checked by deleting the call (test fails) and restoring it (passes). `tests/startup.test.mjs` proves one pending mark is consumed once and an ordinary reload does not replay. Live proof needs the gate UI, which does not exist on this branch (see Blockers) |
| Reduced motion | IMPLEMENTED; browser check BLOCKED | `usePrefersReducedMotion` skips the sequence and consumes the flag; global CSS removes the animations. The browser surface in this session was backgrounded, so no live reduced-motion playback could be observed |
| Bottom-right version indicator | VERIFIED — earlier foreground Chromium run, 1440×900 and 390×844 | `V1.5.0`, 10 px, `pointer-events: none`, at `331,821–363,836` in the 390-wide viewport; does not cover controls |
| Release announcement, once per release | VERIFIED — local Chromium and isolated Supabase | Version, features, four changelog entries, real new entries (`Everythingle`, `GUST`); "Not now"/start writes `geegle-release-ack:<owner>` and the region is absent afterwards |
| Authenticated release acknowledgment | VERIFIED — isolated Supabase, two temporary accounts | Account A finished the release tour; `geegle_user_settings.settings.releaseAcknowledged = "1.5.0"`. After deleting A's local `geegle-release-ack` key and reloading, the announcement stayed hidden and the value was restored from the server |
| Spotlight on the real element, sharp, surroundings dimmed and blurred | VERIFIED — earlier foreground Chromium run, 1440×900 and 390×844 | Four `backdrop-blur-[3px]` / `bg-black/45` panels around the target, ring on the target, card 320×167; see `spotlight-first-step.png` and `spotlight-mobile-390.png` |
| Card placement, viewport clamping | VERIFIED | Card stayed inside the viewport across all available steps at both sizes; settings targets place it beside the panel |
| Exact navigation | VERIFIED | Step 1: `Skip` + `Next`; intermediate: `Skip` + `Back` + `Next`; final: `Skip` + `Back` + `Finish`, including the two-step release tour (`Skip`, `Back`, `Finish` measured in this session); Skip at the card's left edge, the others at the right edge |
| Skip, Back, Finish | VERIFIED | Skip dismissed the tour and the page stayed usable; Back returned 2 → 1; Finish closed the tour and recorded completion |
| Completion persistence | VERIFIED — guest and authenticated | Guest keys stay in `:guest`; signed-in progress is written to `geegle_user_settings.settings.tutorialProgress` and restored with the local key removed |
| Section replay without the full tour | VERIFIED | "Getting started" replay showed `GETTING STARTED · 1 OF 7`; full-tour replay from Settings restarts at `1 OF 34` |
| Missing targets do not break the page | VERIFIED after fix | With the first target hidden, the fallback card centred at `560,367` in 1440×900, opacity 1, no spotlight hole, Skip/Next still worked |
| Navigation between pages during the tour | VERIFIED | The steps moved through library, apps, account, friends, chat and settings destinations; no dead step was presented |
| Keyboard-only use and focus trap | VERIFIED — local Chromium | Focus lands on the dialog card on open/step change; `Tab` cycles card → Skip → Next → Skip; `Shift+Tab` wraps Next → Skip; `Escape` closes the tour; the dialog keeps `role="dialog"`, `aria-modal`, `aria-labelledby`/`aria-describedby` |
| Screen-reader step announcement | IMPLEMENTED | `sr-only` `aria-live="polite"` region announces "Step N of M: title" once per step; the overlay is labelled by title and described by the instruction |
| Background cannot intercept tour interactions | FIXED and VERIFIED by code + DOM hit-testing | The four spotlight panels cover everything outside the target hole; starting a tour now closes Settings, and the library notice / pending-launch reminder are not rendered while a tour is active |
| Touch target size | FIXED and measured | Skip is `-mx-1 inline-flex min-h-6 items-center px-1`, measured 32×24 px, inside the card's padded hit area |
| Focus returns after dismissal | FIXED; live proof contaminated by the backgrounded browser | On unmount the previous element is focused if it is still connected, otherwise the stable header Settings button. Previously a tour started from Settings tried to focus the Replay button after its dialog unmounted and focus fell to the document |
| Pending features hidden | VERIFIED by tests and counts | `selectTutorialSteps` excludes pending entries; section progress counts only available steps |
| Registry validates coverage | VERIFIED | 87 steps over 85 declared features in 9 sections, 0 features without a registration; every available step's target is a real `data-tutorial` anchor; every pending target is absent from this branch |
| Development guideline + automated validation | VERIFIED | `docs/DEVELOPMENT_GUIDELINES.md`; `tests/tutorial-registry.test.mjs` fails on a missing registration, a broken available target, or a pending step leaking into a run |

The full coverage list is registered, but it is **not** complete as a working
tutorial: only features that exist in this base branch are `available`.

## Registry reconciliation with the open runs

Counts on this branch: **87 steps — 34 available, 53 pending — 85 declared
features, 9 sections**. All 53 pending targets were checked against the source:
**0 of 53 anchors exist on this branch**, so none can be activated here without
shipping another branch's feature. They stay pending with their intended
targets.

- **PR #27 (Run 4.3B, library customization).** Still carries copies of the
  whole engine (`src/tutorials/registry.ts`, `logic.ts`, `types.ts`,
  `useTutorial.ts`, `TutorialOverlay.tsx`, `TutorialSettings.tsx`). That is a
  competing implementation. PR #28's engine in `src/tutorials` is authoritative;
  when #27 merges it must delete its copies and register its steps in this
  registry. Not changed from this branch, per the no-overwrite rule.
- **PR #24 (Run 4.4, advanced search/filtering).** Adds
  `src/lib/tutorialSteps.ts` with anchor IDs only (no engine). Its
  `library.filters` feature is already registered pending here; the anchor
  (`library-filters`) is absent on this branch.
- **PR #26 (Run 5, cloud saves).** Also adds `src/lib/tutorialSteps.ts` with
  player anchors (`launch-game`, `cloud-save`, `save-sync`, `reset-game`,
  `restore-save`, `recover-error`). `library.cloud-saves` is registered pending;
  the `cloud-save` anchor is absent here.
- **PR #25 (Run 4.3A, accounts).** No tutorial engine and no entry-gate UI.
  `entry.unlock` / `entry-password` stays pending until that gate exists.

PRs #24 and #26 add two different `src/lib/tutorialSteps.ts` files; whichever
merges second must fold its anchors into the authoritative registry rather than
importing a second step list.

## Authenticated synchronization — isolated Supabase

Two temporary accounts (`qa43c_a`, `qa43c_b`) on `geegle-run43c-qa`, created via
`/auth/v1/signup` with the synthetic username addresses the app derives.

| Check | Result |
| --- | --- |
| Progress writes to the account | A finished the release tour → DB `{"settings.tutorial":"1.5.0","release.announcement":"1.5.0"}`, local `geegle-tutorial-progress:<A uuid>` |
| Persists without the local cache | A's local progress and ack keys deleted, page reloaded → Settings still reported the restored progress and the announcement stayed hidden |
| Isolated between accounts | B signed in fresh: `0 of 34 steps`, announcement visible, B's row only had its own one step; A's row unchanged |
| Account switching does not leak | Switching B → A restored A's progress/ack; switching A → B showed B's own state; per-owner storage keys never cross |
| Guest progress on sign-in | Guest keys (`geegle-tutorial-progress:guest`) remain separate and are **not** merged into the account; the signed-in account starts from its own server record. This is the current designed behavior of the owner-keyed store, not a merge policy |
| New release shows only intended steps | A/B with `1.5.0` acknowledged saw no announcement; the release tour contained exactly the 2 new-feature steps; the full tour remained 34 steps |

The isolated stack's API and DB were reachable; `tests/presence-identity.test.mjs`
also ran green against it. The full browser tab used for this work was
backgrounded by the host, so Chromium throttled `requestAnimationFrame`; Motion
entrance/exit animations froze mid-flight. Data, focus, keyboard and DOM checks
remain valid; animation playback and screenshots from this session are not.

## Startup wordmark refinement

The first handwritten mark read clearly but ran at two speeds (one curve per
letter) and its undrawn strokes left round dots on screen. It was rebuilt as a
pen sequence:

- **Geometry.** One handwritten `Geegle` on a consistent baseline (x-height 104,
  capital top 58, baseline 147, descender 190), even letter spacing, cleaner
  open bowls.   Display width went from 560 px to **690 px (+23.2%)**, still
  `min(690px, 86vw)` so it scales down on mobile; measured at a 390×844
  viewport it renders 335×126 px, horizontally centred, with the overlay
  covering the full viewport.
- **Writing.** Eleven strokes — G bowl + bar, each `e` bar + bowl, g bowl + tail,
  one `l` downstroke — with individual delay, duration and cubic-bezier easing
  (long sweeps glide, bars leave quickly, bowls settle, the descender falls).
  Letters are separated by 70–90 ms pen-lifts, and writing ends at **2.9 s**.
- **Hold and reveal.** The finished word is held for 280 ms, fades over 420 ms
  with an ease-in, then the header/navigation fade in (320 ms) while the first
  12 visible cards rise 16 px with a 38 ms stagger.
- **Defect found in the recording:** a dashed path with a round cap leaves a dot
  at its start while undrawn. Each stroke now sits in a group that stays
  invisible until its own delay, so future strokes cannot appear as dots. The
  pen touchdown is only visible as the stroke begins, which reads as ink.
- **Evidence.** Recorded at 8 fps in Chromium at 1440×900; frames were extracted
  with ffmpeg and reviewed in sequence and as a contact sheet. Browser timing
  was confirmed from `getComputedStyle`/`getKeyframes()`: eleven animations with
  seven distinct durations and the declared beziers (e.g. the G bowl reports
  `cubic-bezier(0.42, 0.02, 0.26, 1)`, 0.47 s). The recording is at
  `~/Library/Application Support/Freebuff/browser-recordings/1795996230091-8076da08-ae5d-4906-9453-5313b756950e.webm`
  (not committed); the committed strip is `docs/evidence/startup-wordmark-v4-sequence.png`.
- **Reduced motion.** The shell still skips the whole sequence and consumes the
  pending flag; the new stroke groups are also forced visible with no animation
  under `prefers-reduced-motion`.

## Gates

| Command | Result |
| --- | --- |
| `bun test tests` (with `GEEGLE_DB_URL` for the isolated DB) | 226 pass, 0 fail, 32 files (5 new wordmark rhythm/legibility guards) |
| `bun run typecheck` | exit 0 |
| `bun run lint` | exit 0, 0 errors, 2 pre-existing `react-refresh` warnings in `src/theme/Ambient.tsx` |
| `bun run build` | exit 0; Vite chunk-size warning only |

## Defects found and fixed during this pass

1. **Tour started from Settings left Settings open**, covering the library and
   making the first step's target unclickable. Starting a tour now closes
   Settings and the transient library dialogs.
2. **Entry notice/reminder could sit above the spotlight.** They are no longer
   rendered while a tour is active, so no state race can put a dialog over a
   target.
3. **Skip's touch target was too small.** Raised to a 32×24 hit area without
   changing its muted, underlined look.
4. **Focus was lost when the tour was started from Settings.** The previous
   element (a Replay button inside the closing dialog) no longer existed on
   dismissal; focus now falls back to the stable header Settings button.
5. **Fallback card was invisible and pushed off-centre** (earlier pass). Motion's
   `transform` overwrote the translate used to centre it; centring now uses the
   standalone `translate` property.
6. **The wordmark read as "Geoqle"** (earlier pass). The paths were redrawn as a
   six-letter handwritten `G e e g l e`.

## Pending tutorial dependencies

Registered as `pending` and never shown until the feature exists and is tested:

- **Run 4.3A — entry gate.** `entry.unlock` / `entry-password`; the gate must call
  `markStartupPending()` on success (already wired in `src/lib/entryGate.ts`).
- **Run 4.3B — library experience.** Grid/list views and display sizes,
  three-second information menus, nicknames and notes, collections, queue,
  random selection, history, sharing, reporting and resetting: all pending.
- **Run 4.4 — advanced filters.** `library.filters` is pending.
- **Run 5 — cloud saves.** `library.cloud-saves` is pending; requires sign-in.
- **Run 6.** No feature IDs were invented for an unknown scope; its features must
  be added to `USER_FACING_FEATURES` and given at least a pending registration
  before they ship, or the coverage test fails.

Other registrations already pending from the approved coverage list (accounts,
friends, chat, notifications, appearance) remain hidden for the same reason.

## Not verified

- A real entry-password unlock in a browser, and the animation that follows it:
  no gate UI exists on `main` or on any inspected PR. The gate→pending→once
  contract is now unit-tested.
- OS-level reduced-motion and touch gestures. The browser surface was
  backgrounded (`visibilityState === "hidden"`), which froze Motion-driven
  animations; the wordmark's CSS stroke animation did advance when frames were
  requested by the recorder, so the refined sequence was recorded and reviewed.
  Resize/orientation during a live step still needs a foreground run.
- Focus-return after dismissal end-to-end: verified in code and via forced DOM
  unmount, but the frozen exit animation kept the closing notice in the DOM and
  stole focus in the harness.
- Account sync with a second physical browser profile: the isolated browser
  partition loaded a non-interactive copy (all controls inert), so the
  server-restore proof used local-key deletion plus reload in the working tab.
- Any deployed environment. This report covers local development only.

## Owner actions

1. Run 4.3A: land the entry-gate UI and confirm it calls
   `verifyEntryPassword`; then replay a genuine unlock and the startup sequence.
2. PR #27: delete the duplicated tutorial engine before merging and register its
   steps in `src/tutorials/registry.ts`; PRs #24/#26: fold
   `src/lib/tutorialSteps.ts` anchors into that registry.
3. When 4.3B/4.4/5 features land, add their real `data-tutorial` targets to the
   source, verify the step in a browser, then flip `status` to `available`.
