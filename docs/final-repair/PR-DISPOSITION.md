# PR disposition

Re-fetched every open PR head on 2026-12-05 (`refs/pull/<n>/head`) and counted
the commits that are not in `origin/main` @ `2abf42a1`.

| PR | Unique commits | Behind main | Verdict |
|----|----------------|-------------|---------|
| #25 | 2 | 196 | Carries chat/appearance evidence documents only (`PROJECT_COMPLETION.md`, `docs/RUN4_3A_*`, `docs/evidence/run43a/*`). Superseded by the merged Run 7–10 work; no code change is unique to it. |
| #27 | 5 | 188 | Carries appearance evidence documents only (`docs/RUN4_3B_*`, `docs/RUN4_3C_*`, `docs/evidence/run43b/*`). Superseded the same way. |
| #34, #35, #36, #37, #38 | 0 | 140–149 | No unique commit at all: every change is already in main. Redundant. |
| #43 | 10 | 46 | This branch (`run12/complete-repair`, rebased on `2abf42a1`). The only PR that must stay open. |

The owner's rule: exactly one open PR (#43), and the owner performs the merge.

Closing #25 and #27 would discard evidence documents that only exist there. They
are not worthless history, so they are **not** closed here; the owner decides.
#34–#38 have no unique content and can be closed without losing anything.
