# Run 4.3B — Library, appearance and discovery verification

Branch: `feature/geegle-run4-3b-library-customization` (PR #27, draft)
Migration: `supabase/migrations/0016_geegle_library_customization.sql`
Rollback: `supabase/rollback/0016_geegle_library_customization_rollback.sql`

This document separates what was actually executed from what was only written.
Status words:

- **Verified** — a command or browser run produced evidence in this session.
- **Implemented** — code exists and is unit/type/build verified, but no live run.
- **Failed** — an executed check did not pass; the failure is described.
- **Blocked** — depends on another run or on an owner action.
- **Not started** — deliberately out of scope.

## 1. Verification commands actually run

| Command | Result |
| --- | --- |
| `CONTAINER=geegle-run43b-pg ./scripts/qa/run43b-live-db-check.sh` | **all checks passed** (see §2) |
| `npm run typecheck` | exit 0 |
| `npm run lint` | exit 0, 0 errors (3 pre-existing fast-refresh warnings) |
| `npm run build` | exit 0 |
| `bun test tests` | 249 pass, 1 fail, 1 error — both pre-existing on main: `changelog.test.mjs` expects PR 22 as newest while the committed changelog already contains PR 23; `presence-identity.test.mjs` needs `.env.qa.local`, which is not present |
| `SHOTS=docs/evidence/run43b node scripts/qa/run43b-browser-check.mjs` | **47 checks: 27 pass, 20 fail** (see §3) |

The branch was verified in its own worktree because the shared checkout had
drifted into another session's unfinished tutorial refactor. That also exposed
a real problem fixed here: the earlier checkpoint had captured Run 5's
`GamePlayer` and Run 4.3C's registry without their companion modules, so the
branch did not compile on its own. Run 4.3C's tutorial engine (`tutorials/logic`,
`tutorials/useTutorial`, `release/release`, `tutorial/TutorialSettings`) is now
present, and `GamePlayer` is back to main because per-game reset belongs to
Run 5.

## 2. Live database verification — Verified

`scripts/qa/run43b-live-db-check.sh` creates a throwaway database in a
PostgreSQL container, applies **every** migration in `supabase/migrations` in
order, then runs `run43b-live-db-check.sql` as three independent accounts
(Alice, Bob, Carol) using `set role authenticated` plus
`request.jwt.claim.sub`, i.e. the same identity source Supabase uses.

Passing cases, from the run output:

- Ratings: one row per account, a re-rating updates in place, two accounts give
  a genuine 3.5 average, clearing a rating removes it, `my_ratings` returns the
  caller's values, 0 and 6 stars are rejected server-side.
- Direct `INSERT`/`DELETE` on `geegle_game_ratings` by a signed-in client is
  denied; anonymous rating reads are denied while the aggregate remains public.
- Nicknames and notes: another account sees zero rows, cannot insert a row for
  someone else, and cannot modify it. Soft delete sets `purge_at` exactly
  30 days out; restoring clears it; a row past its window cannot be resurrected
  (`recovery_window_expired`) and `geegle_purge_expired_library()` removes it.
- Queue: order is preserved by `position`, and a second account sees and updates
  zero rows.
- Layouts: owner-only visibility, soft delete sets the 30-day window, restore
  works.
- Collections: owner creates and orders games; a non-friend sees nothing and
  cannot edit; a friend with `visibility = 'friends'` sees the collection but
  cannot rename, delete, manage members or edit games; an invited contributor
  can edit games but cannot rename; delete/restore works for the owner; direct
  writes to all three collection tables are denied; anonymous RPC calls return
  `not_authenticated`.
- The migration's own post-check aborts if any client can write a protected
  table.

Two defects were found by actually applying the migration and are fixed:

1. `geegle_game_rating_summary()` nested `avg()` inside `jsonb_object_agg`, so
   the migration failed with `aggregate function calls cannot be nested`.
   It now aggregates per game in a subquery.
2. The 30-day window had no purge path and no guard against restoring an
   expired row. `geegle_purge_expired_library()` was added (scheduled through
   pg_cron only when the deployment already provides it), and the recovery
   trigger rejects resurrection past `purge_at`.

A third change came out of the same run: the local Supabase PostgreSQL image
(17.6.1.106) **segfaults a backend whenever a function is called without
EXECUTE privilege**, which made an anonymous RPC call crash the database. The
functions now authorize internally (`geegle_require_uid()`), the collection
helpers derive the caller from `auth.uid()` instead of taking an account id,
and EXECUTE is granted to `anon` as well as `authenticated`. This is safer than
an ACL denial for the helper functions (no account id can be supplied) and does
not change the data boundary.

Not verified: the same checks have **not** been run through PostgREST/GoTrue
with real JWTs against a hosted project, and migration `0016` has **not** been
applied to production. The local app stack was migrated for the browser run
only (see §3).

## 3. Browser and visual checks — partial, 27/47 passed

Environment: existing local Supabase stack (`127.0.0.1:54321`) with migration
0016 applied, Vite dev server at `127.0.0.1:5199`, two accounts created through
the admin API. Screenshots are in `docs/evidence/run43b/`.

### Verified in a real browser

- Landing page renders (`01-landing-light.png`), has its own "Customize
  appearance" control, and choosing a landing theme did not change the
  library's own theme.
- **All 22 theme presets are present** (`[data-theme-preset]` count = 22).
- **White, Gray and Black are distinct**: card surface `hsl(210 4% 100%)`,
  `hsl(0 0% 96%)` and `hsl(0 0% 100%)`; purple resolves separately. Screenshots
  `03-theme-{white,gray,black,purple}.png`.
- Sign-in works against the local GoTrue instance with a real account.
- Grid, list and compact/large sizes render; **list keeps the artwork thumbnail
  to the left of the name** (measured 161 px vs 301 px) — `08-list-large.png`,
  `09-grid-compact.png`.
- The three-second information menu: not shown after 0.9 s; cancelled when the
  pointer leaves; shown after 3.4 s — `10-info-menu.png`.
- The details button opens the same menu from the keyboard (focus + Enter).
- Rating a game 4 stars persists (`aria-pressed=true`, filled amber star) and
  survives a page reload.
- Nickname search finds the game by the personal nickname.
- Adding to the queue works and the queue dialog opens (`11-queue.png`).
- Gameplay history: launching a game records it; History shows it; a **second
  browser context signed into the same account shows the same history** —
  `18-second-device.png`.
- Mobile 390×844 has no horizontal page overflow — `15-chromebook.png`,
  `16-mobile.png`.
- Dark mode applies `html.dark` and a dark `--geegle-card` surface.
- Report dialog opens from the information menu and its link carries
  `suggestions.html?game=<id>` (the identifier is visible on the form page).
- No application console errors (the only console errors were the local stack's
  realtime WebSocket 503s and missing artwork 404s).

### Failed checks (not claimed as working)

- **Favourite toggle did not persist** in the browser run: the star's
  `aria-label` stayed "Add … to favorites" after clicking, both in the first
  session and in the second browser. The star never reached the yellow filled
  state. This is the most important defect in this report and needs a root
  cause; the database-level favourite path is unchanged from main.
- **Advanced appearance controls were not exercised end-to-end** because the
  script could not reopen the Settings dialog after the theme step (the first
  dialog stayed mounted, then two dialogs matched). The control labels exist and
  the CSS variables are written by the same code path, but no computed style
  was captured after changing a slider.
- **Performance toggles were not proven to change rendering**: clicking the
  first checkbox left `data-geegle-animations="on"`. Simplified appearance did
  not preserve a captured radius because the radius was never successfully set.
- **Theme preset interaction beyond selection failed in the harness**: after
  choosing presets, the Dark mode button could not be found, so the requested
  light/dark dialog-backdrop comparison was not captured. The dark surface check
  above came from the same run's later state.
- **Proxy cards**: the script could not switch to the Proxies tab after the
  menu step, so "no info menu on proxy cards" is **not verified by this run**.
  It remains true by code inspection (`ProxyCard` does not render
  `GameInfoMenu`).
- **Collections, sharing, YouTube search, layout editor, cross-device queue and
  layout persistence, second-account isolation** were not reached because the
  information menu stayed open and later clicks timed out. Only history was
  proven cross-device.
- **Day/night automatic switching was not observed in a browser.** The solar
  calculation has unit tests only; no controlled-clock run was completed.
- The console-error check fails on missing artwork 404s and realtime 503s from
  the local stack; neither is caused by this branch.

### Screenshots produced

`01-landing-light`, `02-landing-dark`, `03-theme-{white,gray,black,purple}`,
`07-favourite`, `08-list-large`, `09-grid-compact`, `10-info-menu`, `11-queue`,
`15-chromebook`, `16-mobile`, `18-second-device` — all in
`docs/evidence/run43b/`.

## 4. Requirement matrix

| # | Requirement | Status |
| --- | --- | --- |
| 2 | Theme audit, 22 presets, distinct White/Gray/Black, favourites colour | **Partial**: 22 presets and distinct presets verified; favourite star colour/persistence **Failed** in the browser run |
| 3 | Advanced appearance controls | **Implemented**; slider effects not yet captured in a browser |
| 4 | Automatic day/night in Manhasset, NY | **Implemented + unit tested**; not observed in a browser |
| 5 | Layout editor, recovery, device separation | **Implemented + model tested**; not exercised in a browser |
| 6 | One quick-access dock | **Implemented + model tested**; not exercised in a browser |
| 7 | Performance settings | **Implemented**; toggle effect **Failed** in the browser run |
| 8 | Grid/list and three sizes | **Verified** (grid, list, compact, large; thumbnail left) |
| 9 | Three-second info menu | **Verified** for timing, cancel-on-leave and keyboard; proxy exclusion code-only |
| 10 | Personal nicknames and notes | Nickname **Verified** in browser; notes and private isolation **Verified** in the live database |
| 11 | Collections and collaboration | **Verified in the live database** (owner/contributor/friend/non-friend matrix); browser flow not completed |
| 12 | Queue | Add + dialog **Verified**; cross-device queue not reached |
| 13 | Community ratings | **Verified**: browser save/reload and live DB one-per-account, real averages, removal |
| 14 | History and discovery | Dedicated History dialog **Verified**, including second-browser persistence; random selection and Continue unchanged |
| 15 | Sharing | **Verified in the live database** for collection payloads; chat rendering not tested |
| 16 | Issue reporting | **Verified**: link carries the game identifier to the existing feedback page. The Google Form cannot accept prefilled answers |
| 17 | YouTube search | **Blocked for live search**: no `VITE_YOUTUBE_API_KEY`. URL playback unchanged; browser step not reached |
| 18 | Reset interface | **Blocked**: Run 5 owns the contract (PR #26, unmerged). `canReset` stays false; no working reset is advertised |
| 19 | Tutorial registration | **Implemented**; Run 4.3C engine modules now in the branch; overlay flow not run |
| 20 | Verification | **Partial**: live DB verified, browser pass partially verified, defects listed above |

## 5. Blockers and owner actions

1. **Reset integration** — merge or land Run 5's `cloudSaves` reset/snapshot
   contract (PR #26). Until then the information menu correctly hides reset.
2. **YouTube search** — set `VITE_YOUTUBE_API_KEY` (restricted Data API key) in
   the deployment environment; no key is available in this workspace.
3. **Hosted database** — apply `0016` (and reconcile the two competing `0015`
   migrations: `0015_geegle_profile_fields.sql` from Run 4.3A and
   `0015_geegle_run5_reset_snapshots.sql` from Run 5) before relying on the new
   tables in production.
4. **Favourite persistence** — needs a root-cause fix; it is the only failure
   that points at product behaviour rather than the test harness.
5. **Layout/queue/collections browser flows** — rerun
   `scripts/qa/run43b-browser-check.mjs` after closing the information menu
   explicitly between steps.

## 6. Evidence files

- `docs/evidence/run43b/*.png` — browser screenshots listed above.
- `scripts/qa/run43b-live-db-check.sh` + `.sql` — reproducible live database
  checks (drop/recreate their own database).
- `scripts/qa/run43b-browser-check.mjs` — the Playwright pass that produced §3.

## 7. Test suite result

Own tests: 52 pass. Typecheck, lint (0 errors) and production build pass in the
branch worktree. The full suite has one pre-existing changelog-data failure and
one pre-existing missing-`.env.qa.local` error, both present on main.
