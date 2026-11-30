# Hotfix: the startup sequence never reached the library entry

Branch `hotfix/startup-animation-trigger`, from the merge of PR #28 into `main`.

## Symptom

The owner unlocked the deployed site and the library opened with no handwritten
wordmark and no reveal animation.

## Root cause

`startupStage` only ever became `'wordmark'` through `consumeStartupPending()`,
and the only producer of that flag was `verifyEntryPassword()` in
`src/lib/entryGate.ts`. No entry-gate UI exists on `main`, so nothing ever set
the flag. The real path into the library is `SearchLanding`'s `onOpenLibrary`
callback, which called `openLibrary()` and only flipped `showLanding` — the
animation was wired to a signal the actual entry transition never emitted.

## Fix

- `openLibrary()` in `src/App.tsx` — the single hand-over from the landing page
  into the library, reached only by a user entry action — now calls
  `startStartup()` before it switches the view.
- `startStartup()` consumes any unlock the entry gate queued (so a future gate
  cannot double-play the sequence), returns early under reduced motion, and sets
  `'wordmark'` in the same React event as `setShowLanding(false)`, so one commit
  paints the overlay and the library is never visible first.
- Refreshes, history traversal, tab changes and account switches never call
  `openLibrary`, so they never replay the sequence. A reload into the library
  renders directly, as before.
- Entry popups — the library notice, the account reminder, the release note, the
  development announcement and the tutorial overlay — are gated on the startup
  stage being `off`. They appear after the reveal, never over it.

## Visual contract

`src/components/StartupAnimation.tsx` no longer uses `var(--geegle-bg)` or
`var(--geegle-text)`. It paints a fixed solid `#3a3a3a` field with `#ffffff`
strokes, so the screen is identical in light, dark and custom themes; there is
no wallpaper, gradient or blur behind the wordmark. Geometry and pen rhythm are
unchanged (`src/lib/startupWordmark.ts`: 11 strokes, 2900 ms writing, 280 ms
hold, 420 ms fade, 690 px wide, `min(690px, 86vw)` centred).

During `'wordmark'` the header, main and footer carry `invisible`, so no cards or
navigation sit behind the mark. The fade releases the chrome with
`geegle-reveal-chrome` (320 ms) while the first 12 visible cards rise 16 px over
420 ms with a 38 ms stagger.

## Browser verification (real entry, Chromium)

Driven from the landing page: typed the library alias into the real search field
and pressed Enter. No synthetic event dispatch.

| Check | Dark theme | Light theme |
| --- | --- | --- |
| Overlay background | `rgb(58, 58, 58)` | `rgb(58, 58, 58)` |
| Stroke | `rgb(255, 255, 255)` | `rgb(255, 255, 255)` |
| Pen strokes / running animations | 11 / 11 | 11 / 11 |
| Wordmark width | 690 px | 690 px |
| Header and main during writing | `hidden` | `hidden` |
| After fade | `geegle-reveal-chrome`, 12 cards animated | same, 12 cards animated |
| Entry notice | appears after the sequence ends | same |

Recordings were captured with the browser recorder and reviewed as extracted
frames. `docs/evidence/startup-hotfix-dark-sequence.png` and
`docs/evidence/startup-hotfix-light-sequence.png` show landing → gray field →
`G`, `Gee`, `Geegl`, `Geegle` → hold → fade → library with cards rising.

## Gates

- `bun test tests`: 228 pass, 2 fail. Both failures are in
  `tests/presence-identity.test.mjs` and time out against the long-running local
  QA Supabase stack; the same file fails identically with this change stashed on
  unmodified `main`, so they are environmental, not caused by the hotfix.
- New guard `tests/startup-entry.test.mjs` (4 tests) fails on `main` and passes
  here; it pins the entry trigger, the single call site, the fixed gray/white
  palette and the popup gating.
- `bun run typecheck`: clean. `bun run lint`: 0 errors, 2 pre-existing
  `react-refresh` warnings in `src/theme/Ambient.tsx`. `bun run build`: clean.

## Not verified in a browser

- OS-level reduced motion: the guard (`if (reduceMotion) return;`) and the CSS
  `prefers-reduced-motion` overrides are in place and unit-guarded, but the
  preview browser cannot emulate the media feature for a live run.
- A genuine password unlock: `main` still ships no gate UI.
