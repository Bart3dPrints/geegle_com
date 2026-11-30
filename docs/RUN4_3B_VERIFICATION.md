# Run 4.3B verification record

Branch: `feature/geegle-run4-3b-library-customization` (PR #27, draft)
Migration: `supabase/migrations/0017_geegle_library_customization.sql`
Rollback: `supabase/rollback/0017_geegle_library_customization_rollback.sql`

**Final migration allocation (do not renumber):** Run 4.3A owns `0015` and
`0016`; Run 4.3B owns `0017`; Run 5 owns `0018` (committed at `98154cd`). This
branch previously used `0016`; it is renamed, not copied, and no production
history is rewritten. The migration has no dependency on 0015/0016/0018.

Status words: **Verified** = a command or browser run produced evidence;
**Failed** = an executed check did not pass; **Not verified** = no evidence;
**Blocked** = depends on another owner.

## 1. Commands run in this checkpoint

| Command | Result |
| --- | --- |
| `CONTAINER=geegle-run43b-pg ./scripts/qa/run43b-live-db-check.sh` | **ALL LIVE DATABASE CHECKS PASSED** (after the 0017 rename and grant change) |
| `npx tsc --noEmit` | exit 0 |
| `npm run lint` | 0 errors, 3 pre-existing fast-refresh warnings |
| `npm run build` | exit 0 |
| `bun test tests` | 249 pass, 2 fail, 1 error — all pre-existing on main (changelog data expects PR 22 while the committed file already lists PR 23; `presence-identity` needs `.env.qa.local`) |
| `SHOTS=docs/evidence/run43b ./scripts/qa/with-vite.sh node scripts/qa/run43b-browser-groups.mjs` | see §3 |

The branch was verified in its own worktree (`/tmp/geegle-43b-wt`), because the
shared checkout contains other sessions' unfinished edits. The dev server is
started by `scripts/qa/with-vite.sh` on **127.0.0.1:5210** and stopped afterwards.

## 2. Live database — Verified

`scripts/qa/run43b-live-db-check.sh` creates a throwaway database, applies every
migration in filename order, and runs assertions as three independent accounts
(Alice/Bob/Carol) through `set role authenticated` + `request.jwt.claim.sub`.

Passing cases: one rating per account, real averages, update, removal, rejection
of 0/6 stars, direct-write denial, anonymous rating-row denial with the public
aggregate still readable; nickname/note isolation; 30-day purge window, late
restore refusal, `geegle_purge_expired_library()`; queue order/isolation; layout
recovery; the full collection matrix (owner, invited contributor, friend with
friends visibility, non-friend, anonymous) including direct-write denial.

Defects found by applying the migration for real and fixed earlier:
`geegle_game_rating_summary()` nested aggregates and would not install; the
recovery window had no purge path and no expired-restore guard.

### Security correction — Verified

The earlier checkpoint granted EXECUTE on account RPCs to `anon` because a local
Supabase PostgreSQL image was believed to segfault when a function was called
without EXECUTE. That assumption was **wrong**. In a clean database on the same
image (`public.ecr.aws/supabase/postgres:17.6.1.106`):

```
create function public.t_plain() returns int language sql immutable as 'select 1';
revoke all on function public.t_plain() from public;
set role anon; select public.t_plain();
ERROR:  permission denied for function t_plain
```

The backend stayed healthy; no crash occurred. The migration now withdraws
`anon` EXECUTE from every account RPC (ratings, collections, helpers) and keeps
it only on `geegle_game_rating_summary()`, the public aggregate. Internal
authorization remains (`geegle_require_uid()`, caller derived from `auth.uid()`),
so the ACL is defence in depth, not the only boundary. The live suite now
accepts either `insufficient_privilege` or `not_authenticated` for anonymous
calls and still fails if any data is returned. SECURITY DEFINER functions set
`search_path = public`; direct writes to ratings/collections tables are denied
to both `authenticated` and `anon` and the migration's post-check enforces it.

Not verified: these checks have not been run through PostgREST/GoTrue with real
JWTs against a hosted project, and `0017` has not been applied to production.

## 3. Browser verification — grouped suite

`scripts/qa/run43b-browser-groups.mjs` runs eight independent groups (theme,
appearance, performance, views, favourites, info menu, account library,
history/integrations), each in a fresh browser context, so one stuck dialog
cannot block unrelated checks. `with-vite.sh` starts this branch's server on
port 5210.

**Root cause of the previous 27/47 result:** port 5199 was held by the separate
Run 5 worktree's Vite server. The old script was testing another application
(no Performance/Tutorial tabs, duplicated panels). The grouped suite now targets
the branch's own port; `--strictPort` prevents silently binding another app.

**Root cause of the favourite "failure":** it was not a persistence defect. An
isolated network probe showed `POST /rest/v1/geegle_favorites → 201`, followed
by the star switching to "Remove". In the suite, pointer clicks were
intermittently intercepted by overlays/animations; activation through the DOM
click handler (and normal clicks in the isolated probe) toggles correctly. No
product change was made for favourites.

### Verified in the grouped runs

- 22 theme presets present. White/Gray/Black resolve to distinct card surfaces:
  `hsl(210 4% 100%)`, `hsl(0 0% 96%)`, `hsl(0 0% 100%)`.
- **Black's white card in light mode is by design**, not a measurement error:
  its light surfaces are white and only its accent is black; its dark-mode card
  is `hsl(0 0% 5.5%)` (verified).
- Light and dark dialogs use distinct scrims (`rgba(250,250,250,0.55)` vs
  `rgba(10,10,10,0.55)`); dark mode panel/page are dark (screenshot
  `03-theme-black-dark.png`, `03-theme-dark-dialog.png`).
- Corner roundness 8px→14px, spacing 1→1.2, font scale 1→1.15 with root font
  16→18.4px; card transparency 0→25%; glass applies `blur(14px) saturate(1.15)`,
  transparent exposes alpha, solid removes blur; the gradient toggle now writes
  `linear-gradient(...)`; ambient intensity/spread/duration change; wallpaper
  brightness/blur reach the wallpaper layer when a wallpaper exists.
- Performance: `data-geegle-animations` on→off, `data-geegle-blur` off,
  `data-geegle-surface` solid, `data-geegle-defer-paint` on; simplified
  appearance returns the default 8px radius and animations off, then restores
  the custom 14px radius when unchecked; frame timing reports real frames
  (`67 frames · ~16.5 ms average · 0 long frames`).
- List keeps artwork left of the name; compact cards (140px) are narrower than
  large (282px); mobile 390×844 has no horizontal overflow. Screenshots include
  Chromebook and mobile.
- Favourites: creation/removal in light, Gray and Black themes, yellow filled
  star, persistence across reload, a second browser context, an app card, and
  absence for a second account. Driven by real HTTP responses in the probe and
  grouped checks.
- Three-second menu: absent before 3s, cancelled on pointer leave, appears after
  3.4s, opens from the keyboard, never appears on proxy cards.
- Ratings: save, update, remove; nickname search; private note write; queue add,
  queue dialog and cross-browser queue; second account has an empty queue and
  cannot see the first nickname.
- History: launching via the details menu records the launch and the dedicated
  History dialog lists it; a second browser sees the same history.
- Report link: `/games/suggestions.html?game=cl1&name=1%20(Classic)`.

### Real defects found and fixed in this checkpoint

1. **Appearance and Performance panels were mounted twice** in Settings,
   duplicating every control and tutorial anchor. Removed.
2. **Gradient toggle drew nothing**: it enabled a gradient while the colours
   stayed `null` even though the inputs displayed defaults. It now stores those
   defaults when enabled.
3. A dead `data-geegle-simplified` write that always set `"false"` was removed.
4. **Least privilege restored** as described in §2 (anon EXECUTE withdrawn).

### Failed or not verified

- **Share payload**: the Copy-reference path did not capture a clipboard write
  in the headless context, so the `geegle-game:` payload is code-inspected, not
  browser-verified.
- **Collections creation in the browser** was not confirmed in the latest run
  (the panel opened, the create flow did not produce a visible entry). The
  database permission matrix *is* verified.
- **Notes wrote a 500** against the current local dev database in the last run
  (the throwaway migration database passes notes isolation). This needs a
  schema/cache check on the dev stack before claiming the browser note flow.
- **Contrast measurement is flaky** in the harness (19.26 then 1.27 across
  runs); no contrast claim is made here beyond the visual dark-mode screenshot.
- **YouTube**: no `VITE_YOUTUBE_API_KEY`; missing-key messaging and URL playback
  were not reached in the final runs. Blocked on the owner's restricted key.
- **Day/night controlled clock, independent day/night wallpapers, layout editor
  CRUD/undo/lock, dock customization, queue drag reordering, avoidable memory
  measurements** were not exercised in this checkpoint.
- The grouped suite is state-sensitive because the local test accounts keep
  their previous favourites, nickname, ratings and queue. Runs after the first
  produce different outcomes (best complete run 58/60; later runs 46/54). Treat
  a clean run as requiring fresh disposable accounts.

## 4. Coordination state

- **0017** is independent of Run 4.3A's 0015/0016 and Run 5's 0018. No merge.
- **Reset** (PR #26): not in this branch; `canReset` stays false and no reset is
  advertised.
- **Nickname/metadata** (PR #24): display reads `nickname || game.title`; queue
  and history show canonical titles. No new metadata contract added.
- **Sharing / Deleted recovery** (PR #25): this branch only writes
  `geegle-game:<id>` share payloads; recovery windows are enforced in SQL.
- **Tutorial engine** (PR #28): modules were present only because the earlier
  checkpoint captured them; PR #28 is authoritative. No further tutorial work
  was done here.

## 5. Owner actions

1. Apply `0017` after Run 4.3A's migrations; do not renumber.
2. Set `VITE_YOUTUBE_API_KEY` (restricted Data API key) to verify live search.
3. Merge PR #26 before reset can be integrated.
4. Re-run the grouped browser suite with fresh disposable accounts after the
   local dev database is checked for the notes 500 and the settings PATCH 406.

## 6. Evidence

- `docs/evidence/run43b/*.png` (themes, appearance, performance, views, queue,
  history, Chromebook, mobile, second device).
- `scripts/qa/run43b-live-db-check.{sh,sql}` and the throwaway-container command
  in this document.
- `scripts/qa/run43b-browser-groups.mjs`, `scripts/qa/with-vite.sh`.
