# Run 10C.4 task manifest

Status as of the GUST integration commit `e93b7ea` plus this documentation commit.

| # | Task | Status | Evidence / blocker |
| --- | --- | --- | --- |
| 1 | Recover DeepAI `d9708b9` without losing local work | done | Remote branch fast-forwarded; stash reapplied cleanly. |
| 2 | Preserve 911 wrapper, pinned runtime and shim | done | Existing tests and source untouched by this change. |
| 3 | Preserve account-scoped storage and Spacebar/Pokémon repairs | done | Save adapter and emulator wrapper untouched. |
| 4 | Preserve Spacebar/Quantum authenticated cloud saves | done | 12 points and isolation were verified earlier; not re-run here. |
| 5 | Preserve Everythingle artwork and exact titles | done | Artwork and `catalog.ts` tests pass. |
| 6 | Remove duplicate Krillion rows | done | Legacy file IDs in `EXCLUDED_IDS`. |
| 7 | Four distinct card images | done | `/artwork/gust.jpg`, `everythingle.webp`, `clkrillion.webp`, `clkrillion-backup.webp`. |
| 8 | Integrate all four through GUST | done | Four cards resolve to `/apps/gust/`; 4/4 browser pass. |
| 9 | No direct embeds misrepresented as GUST | done | `externalFrame.ts` accepts only `/apps/*.html`; tests assert it. |
| 10 | Real battery-backed Pokemon Gold save | **blocked** | Fixed key plan remains nondeterministic; no `EmulatorJS-states` battery data. Needs screen-state-driven route. |
| 11 | Authenticated battery-save upload/restore/isolation | **blocked** | Requires task 10 first; prior boot JSON has `hasBatteryDatabase: false`. |
| 12 | Authenticated emulator save-state restore | **not done** | Existing state/local adapter evidence is not authenticated Supabase round-trip evidence. |
| 13 | Game-written IndexedDB save | **not done** | No representative title inspected and restored. |
| 14 | Complete save-management UI acceptance | **not done** | Conflicts, import/export, reset, recovery and offline flows untested. |
| 15 | Migration 0018 snapshot-reason constraint | **worker A** | Do not allocate a competing migration. |
| 16 | Firefox application acceptance | **not done** | Chromium only. |
| 17 | WebKit application acceptance | **not done** | Chromium only. |
| 18 | Local static build browser test | **not done** | Build passes; browser check not rerun. |
| 19 | Separate game origin isolation | **partial** | Opaque sandbox blocks parent storage/top navigation; not a separate origin. |
| 20 | Full final regression suite | done | 477 pass, 6 skip, 0 fail; typecheck 0; lint 0 errors; build 0. |
| 21 | GUST launch performance | done | Player shell 44–70 ms, request 44–70 ms, warm shell 658–659 ms on 4× CPU / Fast 3G; `PERFORMANCE.md`. |
| 22 | Independent audit | pending | Run after this commit; fix confirmed defects. |
| 23 | Push branch and prepare PR #43 | pending | Push only after audit fixes; never merge PR #43. |

## External dependencies

* GUST's public WISP relay pool is third-party infrastructure.
* The bundled GUST client is derived from the owner-supplied launcher and shipped under
  AGPL-3.0 with notices and hashes.
* No production credentials, tokens or migrations are included.
