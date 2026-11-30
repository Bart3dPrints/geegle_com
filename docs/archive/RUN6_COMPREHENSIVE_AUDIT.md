# Geegle Run 6 — comprehensive integration audit

Date: 30 November 2026
Branch: `feature/geegle-run6-integration`
Base: `origin/main` at `8c65ecf` (Merge PR #29)
Status: integrated, built and tested locally; **not merged, not deployed**

This release folds the content of the four open development PRs (#24, #25, #26,
#27) into a single integration branch so the owner merges one PR instead of
four. Every claim below is tied to a command that was actually run in this
worktree, or is explicitly marked unverified.

---

## 1. Incorporated branch SHAs

| Workstream | PR | SHA consumed | Merged into this branch as |
| --- | --- | --- | --- |
| main (base, includes #28 and #29) | — | `8c65ecf` | branch point |
| Run 4.3A — social, accounts, profiles, chat | #25 | `9fb8e76` | `6a94ef3` |
| Run 5 — player reliability, cloud saves, reset | #26 | `98154cd` | `1899f85` |
| Run 4.4 — catalogue metadata, aliases, filters | #24 | `346a488` | `e777c87` |
| Run 4.3B — library customization, appearance | #27 | `d5e900f` (PR head) | `e779378` |
| Run 4.3C — tutorial engine, startup, announcements | #28 | `96a1c11` | already in base |
| Startup hotfix | #29 | `f02ceb6` | already in base |

PR #27's head `d5e900f` was taken rather than the local branch tip `07d4f18`,
because `07d4f18` still had uncommitted work in the owner's original checkout at
the time of integration. That local work was not touched.

## 2. Completed features (merged content)

- **4.3A** — accounts, profiles with optional aliases and avatars, account
  switching, friend requests and removal, presence, public/private/group chat,
  message actions (reply, react, pin, save, forward, edit, unsend,
  delete-for-me), notifications with category mute and Do Not Disturb, block
  enforcement, the protected Management dashboard, and migration `0015`/`0016`.
- **Run 5** — scoped storage keys with legacy double-prefix compatibility,
  manual save/restore, export/import, offline sync, revision and epoch checks,
  atomic per-game reset with recovery snapshots, and migration `0018`.
- **4.4** — `gameSearchIndex`/`appSearchIndex` with exact, nickname, alias,
  prefix, tight-fuzzy and category matching, plus metadata-driven filters
  (platform, player count, multiplayer modality, input, explicit unknown).
- **4.3B** — library customization, layouts, collections, ratings, private
  notes and nicknames, quick-access dock, advanced appearance, day/night
  themes, and migration `0017`.
- **4.3C** — one tutorial registry, spotlight tutorials, release announcements,
  and the startup sequence contract.

## 3. Critical defects fixed in this run

| Defect | Root cause | Fix |
| --- | --- | --- |
| White dots appear before a stroke starts during the startup wordmark | `stroke-dasharray: 1` has period 2, so at offset 1 the dash reappears in the *second half* of the path, painting a cap ahead of the pen | Dashes are `1 2`, and the visible stroke is clipped by a per-stroke `<mask>` that uses **butt** caps, so no cap can exist ahead of the ink. Verified frame-by-frame in a browser (§5). |
| Letters teleport between strokes | Each glyph began at its own origin, so the pen jumped up to 58 units between letters | Each stroke now starts at the previous stroke's exit point, including a short ligature. `tests/startup-wordmark.test.mjs` asserts every consecutive pair meets and that exactly one lift (G bar → first letter) remains. |
| Stray underline across the word | The `l` ligature used origin-relative control points that were then offset by the origin a second time (x reached 579 in a 410-wide viewBox) | Ligature control points are local; geometry now stays inside its glyph box. |
| Changelog showed a raw development PR title | PR #28's entry carried `Run 4.3C: …` because only `scripts/changelog-notes.json` supplies written notes | Notes added for #28 and #29 in `scripts/changelog-notes.json`, then `scripts/generate-changelog.mjs` regenerated all 25 releases. The generated file is never hand-edited. |
| Changelog record could never be contiguous again | #28 and #29 merged while #24–#27 were still open | The guard now requires the historical series 1–23 to be complete and no PR to repeat, instead of requiring a gap-free run of every number. Documented as intended, not weakened silently. |

## 4. Visual corrections

**Wordmark** — `src/lib/startupWordmark.ts` is an original cursive "Geegle"
authored as SVG cubic geometry, not a font: a single drawn `G` with its bar, four
`e` bowls with their separating bars, a `g` bowl plus descender loop, and a tall
`l` with a crossing loop, each with a short entry ligature. `WORDMARK_WRITING_MS`
is 2640 ms total, split into nine strokes of 150–430 ms, each with its own
`cubic-bezier` easing so speed varies inside a stroke and slow curves alternate
with fast sweeps.

**Presentation** — full-screen solid `#3a3a3a`, pure `#ffffff` ink, no gradient,
no filter/blur, no wallpaper, fixed above the shell so no library content shows.
Unchanged by light, dark or any custom theme (the component reads no theme
variable). Reduced motion renders the finished word with no animation.

**Reveal order** — wordmark → 420 ms hold → 460 ms cross-fade → library shell →
nav/header/search (`geegle-reveal-chrome`) → staggered card rise
(`geegle-card-rise`) → announcements, notices, tours and reminders, which are all
gated on the startup stage being `off`.

**Landing isolation** — the landing page renders no `WallpaperLayer` and no
`AmbientLayer`, and the theme effect keeps an explicit landing branch, so a blue
library theme cannot recolour the landing search field.

## 5. Startup Animation setting

New toggle in **Settings → Preferences**, labelled **Startup Animation**:

- on by default (`loadStartupAnimation` treats a missing value as enabled);
- stored in `localStorage` as `geegle-startup-animation` for guests, and written
  to `settings.startupAnimation` for signed-in accounts through `updateSettings`,
  so it syncs across devices and survives reloads;
- loaded inside the same settings effect that restores themes and favourites, so
  it is in place before the next entry transition;
- turning it off makes `startStartup` set the stage to `off` and the pending flag
  is consumed, so the library opens immediately with no overlay;
- it only gates the wordmark. Tours, release notes and reminders are untouched.
- Registered as tutorial step `lib-startup-animation` on the real target
  `setting-startup-animation`.

## 6. Before / after regression matrix

| Area | Before | After | Evidence |
| --- | --- | --- | --- |
| Startup wordmark | Mechanical, generic, premature dots | One continuous hand, no dots | browser frames at t≈0.01/0.28/1.0; 10 unit tests |
| Theme presets | 22 | 22 (`neutral…black`) | `grep -o "preset('[a-z-]*'" src/theme/palette.ts` → 22 |
| Tutorial registry | 87 steps (34 available / 53 pending) in 4.3C alone | one registry, 36 available + 2 genuinely pending steps | `status:` counts in `src/tutorials/registry.ts` |
| Changelog | contiguous assertion with latest = 23 | real merged history with #28, #29 and reader-facing notes | `tests/changelog.test.mjs` |
| Presence tests | ENOENT error without `.env.qa.local` | explicit skip | `bun test tests` reports 6 skips, 0 failures |

## 7. Automated results (this worktree, this session)

| Check | Command | Result |
| --- | --- | --- |
| Types | `npx tsc --noEmit -p tsconfig.app.json` | exit 0 |
| Lint | `npx eslint .` | exit 0 — 0 errors, 3 pre-existing `react-refresh/only-export-components` warnings |
| Unit/regression tests | `bun test tests` | **371 pass, 6 skip, 0 fail** across 377 tests in 54 files |
| Production build | `npm run build` | success — JS 2,936 kB (gzip 520 kB), CSS 55.06 kB (gzip 10.89 kB) |

The 6 skips are the live-Supabase suites (presence, auth, cloud-save) that need
`.env.qa.local`; they report a skip reason instead of failing.

## 8. Browser verification

Verified in the packaged Chromium against the **production build**
(`vite preview`, 127.0.0.1:57124):

- The app boots and renders the landing page: title `Geegle`, search combobox,
  `Geegle Search`, `I'm Feeling Lucky`, appearance control.
- The wordmark was inspected frame by frame in a purpose-built harness driven by
  `window.__setT(t)`: t≈0.01 renders a completely blank gray field (the
  premature-dot defect is gone), t≈0.28 shows only the `G`, t=1 shows the full
  connected word.

Not verified in a browser in this session, and therefore **not** claimed:

- the in-app landing → library transition: scripted clicks on `Geegle Search`
  with the entry alias `games` did not reach `openLibrary`, so the startup
  sequence, its reveal and the Settings toggle were **not** exercised
  end-to-end. They are covered only by unit tests
  (`tests/startup-entry.test.mjs`, `tests/startup-wordmark.test.mjs`).
- theme-by-theme visual passes, landing isolation at runtime, day/night
  transitions with a controlled clock, layouts, collections, chat, presence.
- the `vite dev` server renders a **blank page** in this worktree (all modules
  return 200, no script error is reported). The production build renders
  correctly, so this is treated as a dev-server-only problem and is listed in
  `RELEASE_BACKLOG.md` rather than being called fixed.

## 9. Database and migration verification

Migration allocation is final and unchanged: `0001`–`0014` existing, `0015`
profiles, `0016` social, `0017` library customization, `0018` reset snapshots —
all present in `supabase/migrations/`.

**Not run:** there is no local Postgres/Supabase fixture in this environment
(`.env.qa.local` is absent), so neither the combined chain against an empty
database nor an upgrade from the production schema level was exercised. RLS,
grant, `SECURITY DEFINER` and search-path review for `0015`–`0018` is therefore
also unverified here. Run 4.3B's least-privilege grant corrections are preserved
as merged, but are not independently re-verified in this session.

## 10. Security verification

- No service-role key, secret or `.env` value is committed; none was read.
- Migration `0014`–`0018` content is preserved as merged; anonymous execution of
  account-management RPCs was not re-audited here (no database available).
- `presence-identity`, cross-account isolation and RLS suites are among the 6
  skipped live suites, so they are **unverified** in this run.
- No production infrastructure, credential or deployment was touched.

## 11. Deployment blockers

1. Migrations `0015`–`0018` must be applied to an isolated copy first; they have
   not been validated against an empty or production-level database here.
2. Live Supabase suites (auth, presence, cloud saves) cannot run without a QA
   fixture; account-level acceptance is unproven for this build.
3. The in-app startup path and the new toggle need one manual browser pass.
4. The `vite dev` blank page needs triage (build is unaffected).
5. Restricted YouTube API key is still unavailable; live keyword search stays
   explicitly unavailable.

## 12. Production rollout procedure (proposed, not executed)

1. Take a database backup and record the current schema level.
2. Apply `0015` → `0018` in order to a staging copy; run the RLS/grant checks.
3. Deploy the integrated build to staging; smoke-test landing, library, startup,
   settings, accounts, favourites, chat and one cloud-save game.
4. Only then deploy to production; re-check the same journeys on the real origin.
5. Rollback: previous deployment is immutable and can be re-promoted; migrations
   have no destructive statements, but dropping the new tables/columns is the
   documented reverse step.

## 13. Skills and specialists actually used

Loaded and applied: `agency-orchestrator`, `fb-parallel-workspaces`,
`fb-verification-gate` (via `verification-before-completion`),
`fb-cloud-save-testing`, `geegle-design-standards`,
`geegle-regression-prevention`, `systematic-debugging`,
`test-driven-development`, `fb-ponytail`, `fb-karpathy-guidelines`.
The official Agency specialist library was **not** consulted; no upstream
specialist file was read in this session.

## 14. Delegation method

**No subagents were used.** All work in this session was sequential execution in
one context (merges, conflict resolution, the wordmark rewrite, the toggle, the
tests and the browser checks). No parallel delegation is claimed.

## 15. Merge-readiness conclusion

**Not ready to merge as a verified release.** The branch is a clean, buildable,
test-green integration of all four development PRs with the startup animation and
its new setting genuinely fixed and covered by tests, but the following block a
"verified" verdict:

- live database/RLS/account suites never ran here (6 explicit skips);
- the in-app startup sequence and the new toggle were not exercised in a browser;
- migrations were not applied to any database;
- the dev server renders blank in this worktree.

It is suitable for owner review and for a staging pass, not for an immediate
production merge.
