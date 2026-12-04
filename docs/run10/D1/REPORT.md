# Run 10D.1 — authenticated completion (time-boxed)

Branch: `run10/library-appearance-performance`
Base: `cc2a1d8ad19f8a37e4b8b4347899d0a5e4b59059`
Verified code head: `1ac74576d4cee11df61f93b991e701654fbf1d53`
Final head: the commit containing this report (delivery message names the exact SHA).
No merge, deploy or production change was made.

The owner set a 15-minute execution limit, so this continuation prioritized
authenticated appearance, ratings, collections, the 406/500 errors, isolation
and Soundboard removal. Catalog descriptions, artwork recovery, unresolved
launch files and extra performance probes were deliberately deferred.

## Environment (real account-backed, not mocked)

The existing isolated local Supabase stack (`127.0.0.1:58321`, Worker B's local
QA project) was reused. Two new disposable accounts, `d1qa1` and `d1qa2`, were
created; no schema, publication or other account's data was changed. A QA-mode
production build was served on `127.0.0.1:41731`, and every check below ran in
Chromium against that build and was verified in Postgres.

Harness: `scripts/qa/run10d1-auth.mjs`
Evidence: `docs/evidence/run10d1/auth.json`, two screenshots.

## Results

| Requirement | Status | Evidence |
| --- | --- | --- |
| Theme mode + preset persist to account | **VERIFIED** | dark mode and Navy preset stored in `geegle_user_settings.settings.appearance` |
| Interactive background enable/preset/intensity/speed/density/opacity/cursor/accent persist | **VERIFIED** | six values stored, restored after reload |
| Appearance syncs to an independent browser context | **VERIFIED** | Aurora/0.75/pointer seen in a second context of the same account |
| Account isolation and switching | **VERIFIED** | B starts default, B's Rose does not touch A's Navy, switching loads the incoming account and clears the previous one |
| Startup preference | **VERIFIED** | toggle stored `startupAnimation=false` in the account |
| Ratings 5, update to 4, remove, reload, aggregate | **VERIFIED** | Postgres row 5→4→deleted; UI pressed state; aggregate "3.0 ★ · 2 ratings"; each account sees its own |
| Ratings 2 and 3 | **IMPLEMENTED BUT UNVERIFIED** | same five-star control as 1/4/5; not separately driven before the deadline |
| Guest rating restriction | **VERIFIED** | "Sign in to rate games." |
| Notes save, reload, isolation | **VERIFIED** | `geegle_game_notes` row, other account cannot see it |
| Notes HTTP 500 recovery | **VERIFIED** | forced expired recovery row; save produced 201/400/204/201, no 500, active note correct |
| Settings PATCH HTTP 406 | **VERIFIED** | every appearance save PATCH returned 200; no 406 or other 4xx |
| Collection create/rename/add game/delete/restore | **VERIFIED** | rows in `geegle_collections` and `geegle_collection_games`; stable id `clbloonstd5`; soft delete then restore |
| Collection isolation | **VERIFIED** | second account sees no private collection |
| Collection invitations / shared collections / contributor permissions | **BLOCKED** | requires friendship setup and invitations; not exercised in the time box |
| Nickname save | **FAILED** | UI save ran but no `geegle_game_nicknames` row persisted; needs investigation (notes use a different path and pass) |
| Favorites / Recently Played / queue reordering | **IMPLEMENTED BUT UNVERIFIED this run** | covered by Run 10D guest suites, not re-driven after this change |
| Uploaded wallpaper sync / day-night sync / tutorial progress sync | **IMPLEMENTED BUT UNVERIFIED this run** | deferred by the deadline |
| Soundboard removed from active catalog and interface | **VERIFIED** | curated app, three generated-catalog rows and three standalone pages removed; no Soundboard reference remains in `src` app code |
| Catalog descriptions / artwork / five unresolved launch files / duplicate groups / wrapper reachability | **DEFERRED** | explicit owner instruction for this continuation |

The harness reports **43/46** checks. Two reported failures are test artifacts,
not product failures: the rating aggregate assertion counted a third account's
row while the rendered UI correctly showed two ratings, and the console log
contains the expected 400 from the deliberately forced expired-recovery write
before the successful retry. The nickname failure is real.

## Verification actually run after the Soundboard removal

```text
npm run typecheck -> exit 0
bun test tests    -> 471 pass, 6 skip, 0 fail (477 tests, 68 files)
npm run build     -> exit 0; entry 1,122.38 kB, gzip 314.33 kB
```

The 18-check guest audit, appearance/tutorial suites and final9 benchmark were
verified at the previous head; they were not re-run after the catalog removal
inside the 15-minute limit. No physical Chromebook claim is made.

## Integration notes for Run 11

- Fetch this branch and verify `1ac7457` (code) plus the report commit as head.
- Overlapping files with other workers: `src/App.tsx`, `src/data/generated-catalog.ts`,
  `src/data/saveCoverage.ts`, `src/data/artwork*.ts`. Prefer a semantic merge;
  do not drop Worker B's social changes in `App.tsx`.
- The Soundboard deletions are intentional owner-canceled removal; do not restore.
- Reuse `scripts/qa/run10d1-auth.mjs` against an isolated stack with `d1qa1`/`d1qa2`
  (or `D1_USER_A`/`D1_USER_B`) to re-check the authenticated matrix.
- Remaining work: nickname persistence bug, ratings 2/3, collection invitations
  and contributors, wallpaper/day-night/tutorial sync, catalog backlog.
