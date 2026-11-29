# Run 4.3B — Library, appearance and discovery verification

Branch: `feature/geegle-run4-3b-library-customization`
Migration: `supabase/migrations/0016_geegle_library_customization.sql`
Rollback: `supabase/rollback/0016_geegle_library_customization_rollback.sql`

This document reports what is actually implemented and verified. It does not
assume that a deployed database exists: no Supabase project was modified by this
branch. Status words mean:

- **Completed** — implemented and checked by unit tests, typecheck, lint or build.
- **Partial** — implemented with a documented limitation.
- **Unverified** — code exists but needs a live environment or visual check.
- **Blocked** — depends on another run.
- **Not started** — deliberately out of scope for this run.

## Verification commands actually run

| Command | Result |
| --- | --- |
| `bun test tests/appearance-advanced.test.mjs tests/sun.test.mjs tests/layouts.test.mjs tests/dock.test.mjs tests/game-meta.test.mjs tests/collections.test.mjs tests/youtube-search.test.mjs` | 52 pass, 0 fail |
| `npm run typecheck` | exit 0 |
| `npm run lint` | exit 0, 0 errors (4 pre-existing fast-refresh warnings) |
| `npm run build` | exit 0 |
| `npm test` | see final section: one pre-existing changelog-data failure |

No browser click-through, screenshot, mobile-device or live-account test was
performed in this environment, so every runtime appearance claim below is
"implemented and statically/unit verified", not "seen working".

## Requirement matrix

### 1. Theme audit and hardcoded colours — Partial

- Audited the main shell, library cards, toolbar, info menu, dialogs, settings
  panels and YouTube chrome; colour utilities now resolve through
  `--geegle-*` variables for those surfaces.
- Dark mode uses dark surfaces with bright text; light mode keeps bright
  surfaces with dark text, via the existing class-based theme system.
- The 22 presets and their overrides are untouched; custom presets validate
  against a real base id and unique ids.
- White, Gray and Black remain distinct presets.
- New dialog rule: dark mode darkens and blurs the page behind a dialog; light
  mode gently brightens and blurs it (`.fixed.inset-0[role="dialog"]` rules in
  `src/index.css`).
- Favourite stars are filled yellow (`fill-amber-400 text-amber-500`) on a
  bordered button, not a low-contrast glyph.
- **Limitation:** some legacy components outside this run's surface still use
  literal neutral utilities. They were not rewritten to avoid colliding with
  concurrent sessions.

### 2. Advanced appearance — Completed (unit verified)

`src/lib/appearanceAdvanced.ts`, `src/theme/advanced.ts`,
`src/components/settings/AdvancedAppearance.tsx`.

- Corner radius, spacing, text scale, component transparency, surface style
  (solid/glass/transparent), optional gradient, ambient intensity/spread/speed,
  wallpaper brightness and blur all write CSS variables or a gradient layer.
- Stored inside the existing `appearance` settings JSON, so the existing
  account sync carries them across sessions and devices.
- Values are clamped or rejected; invalid presets are never applied.
- "No gradients by default": gradient is opt-in and disabled in defaults.
- Wallpaper is painted by `WallpaperLayer` as a fixed, filtered layer so its
  brightness and blur do not affect the interface; the old body background
  usage in the shell was removed.

**Unverified:** visual confirmation on a real signed-in session.

### 3. Automatic day/night appearance — Completed (logic verified)

`src/lib/sun.ts`, `src/components/settings/DayNightSettings.tsx`, App wiring.

- Real sunrise/sunset for Manhasset, NY using `America/New_York` through
  `Intl.DateTimeFormat` (DST handled by the time zone database), computed
  locally without sensors or precise location.
- Independent day and night themes and wallpapers.
- Sunset conversion handles the day wrap; `nextTransition` is tested.
- The shell recomputes on an interval and on date change; offline use falls
  back to the local clock and computed solar times.

**Unverified:** watching an actual sunrise/sunset transition in the browser.

### 4. Layouts — Completed UI/model; database Unverified

`src/lib/layouts.ts`, `src/components/LayoutEditor.tsx`,
`src/lib/libraryData.ts` (layout RPC/table access).

- Desktop and mobile layouts are separate documents.
- Named create/rename/duplicate/load/delete, lock, undo/redo with history.
- Overwrite confirmation before replacing a saved layout.
- Essential account, accessibility and navigation controls are not listed as
  removable elements, so no layout can hide them.
- Soft delete with `deleted_at` and `purge_at`; the editor's recovery surface
  lists deleted layouts for 30 days and restores them.
- Layout preferences never overwrite unrelated preference keys; the stored
  settings JSON is merged.

**Unverified:** live database round trip (migration not applied here).

### 5. One quick-access dock — Completed

`src/lib/dock.ts`, `src/components/QuickDock.tsx`, `DockEditor`.

- Exactly one dock; entries are games, apps or sections in one ordered list.
- Add/remove/reorder, duplicate and invalid ids rejected, length capped.
- Defaults are the four primary sections; the dock can be hidden as a layout
  element, and hidden elements cannot remove essential controls.

### 6. Performance settings — Completed (unit verified, measurement implemented)

`src/lib/performanceSettings.ts`, `src/components/settings/PerformancePanel.tsx`.

- Toggles: animations, blur/transparency, ambient light, wallpaper rendering,
  visible-artwork priority, offscreen deferral, simplified appearance.
- `resolveRendering` turns them into concrete rendering decisions consumed by
  the shell (and `prefers-reduced-motion` is respected).
- A real frame-time measurement runs through `requestAnimationFrame`; the panel
  reports measured FPS rather than a fabricated number.
- Simplified appearance suppresses effects without overwriting the stored
  styling, so turning it off restores the user's appearance.

**Unverified:** measured FPS on the user's actual hardware.

### 7. Grid and list views — Completed

`LibraryToolbar`, `Library`, `GameCard`.

- Grid and list for both Games and Apps, with compact/default/large sizes.
- List rows keep a small artwork thumbnail on the left.
- Search, category filtering and personal nicknames combine.

### 8. Three-second information menu — Completed (unit/static verified)

`GameInfoMenu.tsx`, `GameCard.tsx`.

- Opens after a genuine three-second hover; a pointer leave cancels the timer.
- Rendered through `createPortal` as a fixed layer so it never covers
  neighbouring cards or changes grid layout.
- Keyboard and touch alternative: a visible details button on every card.
- Only real catalog data is shown; no generated descriptions.
- Proxies use `ProxyCard`, which does not render this menu, so proxy entries are
  excluded.

**Unverified:** pointer timing and positioning in a live browser.

### 9. Nicknames and notes — Completed model; database Unverified

`src/lib/gameMeta.ts`, `libraryData.ts`, `GameInfoMenu`.

- Nickname max 40 characters, notes sanitised (control characters removed,
  newlines kept) and length-limited.
- Both are per-account rows; RLS restricts them to the owner.
- Search matches the canonical title and the account's nickname.
- Notes soft-delete and recover within 30 days.

### 10. Collections — Completed model/UI; database Unverified

`src/lib/collections.ts`, `CollectionsPanel.tsx`, migration RPCs.

- One owner; contributors may add/remove games only. Rename, share, delete and
  membership are owner-only, enforced both in the model and in security-definer
  RPCs.
- Visibility private/friends; membership table backs sharing.
- Cross-device through Supabase; soft delete + 30-day restore.
- Sharing to chat uses a stable `geegle-collection:` payload.

**Unverified:** two-account permission test against a live database.

### 11. Queue — Completed

`QueuePanel`, `useLibraryCustomization`, `libraryData`.

- Add from a game's info menu, reorder, remove, clear.
- Persisted in the account's `libraryPreferences` settings JSON, so it follows
  the account to other devices rather than staying in a tab-local list.

**Unverified:** two-device sync.

### 12. Ratings — Completed model/UI; database Unverified

`gameMeta.ts`, migration.

- Authenticated accounts only; one 1–5 rating per account per game (primary key
  plus upsert).
- Averages come from `geegle_game_rating_summary`, which exposes only the
  aggregate, never voter identity.
- Sorting highest/lowest/unrated; a game with no ratings is `null` and labelled
  "Unrated", never treated as a zero-star rating.

### 13. History and discovery — Partial

- Continue-playing launches the last game genuinely launched.
- Recently Played is opt-in and built from real launches.
- Random from the whole library and random from the selected category.
- **Limitation:** there is no dedicated full history screen; history entries are
  the recently-played row and the continue shortcut.

### 14. Sharing — Partial

- Game and collection payloads use permanent identifiers; Chat renders a card
  with the real name/artwork and clicking dispatches the shell's open event.
- Collection membership sharing is implemented.
- **Limitation:** a public share link or external social share is not provided;
  sharing happens through the existing chat surfaces. Rendering in Chat is code
  complete but was not visually tested.

### 15. Reporting — Partial

`ReportIssueDialog`.

- The action copies the permanent game identifier and opens the existing issue
  form.
- **Limitation:** the external form cannot accept prefilled fields, so the
  identifier is copied to the clipboard instead of embedded. This is documented
  in the dialog itself.

### 16. YouTube search — Completed UI; live API Unverified

`src/lib/youtubeSearch.ts`, `src/components/YouTubeApp.tsx`.

- URL playback is preserved through the privacy-enhanced embed.
- Genuine Data API search by title, keyword or channel, showing thumbnail,
  title, channel and duration; results open in the same player.
- No homepage feed or recommendations are embedded.
- Missing key, quota errors, network failures and non-embeddable videos are
  reported accurately; a pasted link still works without the API.
- Chrome follows the active theme; only the player surface is black.

**Blocked for verification:** requires `VITE_YOUTUBE_API_KEY`; no key was
available, so no live search result was observed.

### 17. Reset interface — Blocked

- Deliberately not exposed. `canReset` is false and no reset control is shown,
  because Run 5 owns verified reset support.
- The tutorial registry entry `library.reset` remains pending for the same
  reason.

### 18. Tutorial registration — Completed code; runtime Unverified

`src/tutorials/registry.ts`.

- Run 4.3B reuses Run 4.3C's registry and engine instead of a competing
  implementation; the duplicate `src/lib/tutorial.ts` and its test were removed.
- Steps flipped to available with real instructions and targets that exist as
  `data-tutorial` attributes: info menu, grid/list, ratings, notes, collections,
  queue, random, history, continue, sharing, reporting, YouTube search, advanced
  typography, layout, saved layouts, layout history, device layout and
  performance.
- Reset remains pending.
- **Unverified:** the 4.3C overlay is not mounted by this branch's App shell, so
  the spotlight flow was not run end to end.

### 19. Account isolation and security — Implemented; database Unverified

- New tables have RLS: per-user rows by `auth.uid()`; collections readable only
  to owner, members or friends as allowed by the helper.
- Writes to ratings, collections and membership go through security-definer
  RPCs with server-derived identity; clients have no insert/update grants.
- Collection helpers need EXECUTE for `authenticated` because RLS policies run
  with caller privileges; they return only booleans and are revoked from `anon`
  and `PUBLIC`. The migration's post-check asserts that.
- **Unverified:** RLS behaviour was reviewed statically, not executed.

### 20. Responsiveness and performance — Partial

- Library toolbar wraps, card grids adapt at sm/md/lg, list rows are single
  column; the layout editor and collections panel scroll internally.
- Offscreen deferral uses `content-visibility` only when enabled.
- **Unverified:** no device or throttled-CPU measurement was possible here; no
  speedup is claimed.

## Database and coordination notes

- Migration number **0016** is used by this run. Run 5 already owns
  `0015_geegle_run5_reset_snapshots.sql`; runs 4.3A/4.3C must use **0017+** to
  avoid a collision.
- Tables added: `geegle_game_ratings`, `geegle_game_rating_summary` (view),
  `geegle_game_meta` (nickname/notes), `geegle_game_queue`,
  `geegle_layouts`, `geegle_collections`, `geegle_collection_items`,
  `geegle_collection_members`.
- Recovery integration: this run deletes with `deleted_at`/`purge_at` and
  exposes per-feature restore. A global recovery UI from another run should
  union these rows rather than duplicating them.
- `settings.appearance` keeps `advanced` and `performance`; `libraryPreferences`
  keeps views, sizes, sort, dock, queue and layout lock. Both extend existing
  JSON, so the existing sync path needs no new endpoint.
- Chat rendering depends on the Chat component owned by another session; this
  branch made only an additive renderer and a window event the shell handles.
- Tutorial targets live in `src/tutorials/registry.ts`; new features should add
  a step there and a matching `data-tutorial` attribute.

## Deployment steps (not performed here)

1. Apply `0016_geegle_library_customization.sql` to the project database.
2. Verify the RPCs as two accounts: rating upsert/average, collection
   permissions, note and layout recovery.
3. Set `VITE_YOUTUBE_API_KEY` for YouTube search.
4. Run a signed-in visual pass for appearance, day/night, dialogs, info menu and
   mobile layouts.

## Test suite result

Own tests: **52 pass, 0 fail**. Typecheck, lint (0 errors) and production build
pass. The full existing suite has one failure unrelated to this run:
`tests/changelog.test.mjs` expects the latest committed changelog summary not to
begin with a raw `Run …` title, while the committed data currently contains
"Run 4.2: Everythingle and GUST catalog entries". That data was already at HEAD
before this branch's changes; fixing it belongs to the release-notes owner.
