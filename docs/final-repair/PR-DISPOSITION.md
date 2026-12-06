# Pull-request disposition (2026-12-05)

The owner asked for exactly one open release PR. The final state was
checked with `gh pr list`: **one open PR, #43**, `mergeable: true`.

## The one open PR

- **#43 — Run 10: database, security and production-compatible release
  candidate**, head `run9/complete`.

The branch was **not rewritten**. Its new tip is a fast-forward
(`5b98f3a..24e92d8`) that merges current `main` and the final-repair
branch on top, so its 56 original commits are all still there, and this
work's commits sit on top of them.

## Database reconciliation in it

`main` already carried Run 10B's `0027` social-integrity and B.1's `0028`
realtime-privacy migrations, so the Run 10 branch's `0027`/`0028` collided
(two files per number, no defined order). They were renumbered, not
rewritten:

- `0027_geegle_attachment_release_claim.sql` → `0029_…`
- `0028_geegle_run10a1_hardening.sql` → `0030_…` (requires `0029`)

The manifest test (`the committed manifest describes every migration on
disk, in order`) passes with the new numbers, and the Run 10 report and
`docs/run10/database-reconciliation.md` name them. Nothing was applied to
the production database; Worker A's protections and Worker B/B.1's privacy
migration are unchanged.

## Closed as redundant, with the work preserved

| PR | Head | Why closing loses nothing |
|---|---|---|
| #34 | `fix/run7f-…` | 0 commits unique to it: all in `main` |
| #35 | `fix/run7e-…` | 0 commits unique to it: all in `main` |
| #36 | `fix/run7d-…` | 0 commits unique to it: all in `main` |
| #37 | `fix/run7c-…` | 0 commits unique to it: all in `main` |
| #38 | `feature/run7b-…` | 0 commits unique to it: all in `main` |
| #25 | `feature/geegle-run4-3a` | Features are in `main`; its unique verification record and evidence were preserved first (`docs/RUN4_3A_TASK_MANIFEST.md`, `docs/RUN4_3A_VERIFICATION.md`, `docs/evidence/run43a`, `docs/archive/RUN4_3A_PROJECT_COMPLETION.md`) |
| #27 | `feature/geegle-run4-3b-…` | Features are in `main`; its unique verification record and evidence were preserved first (`docs/RUN4_3B_VERIFICATION.md`, `docs/RUN4_3C_VERIFICATION.md`, the missing `docs/evidence/run43b` pictures) |

Each PR has a comment naming what was preserved. #43 must not be merged by
this work: the owner merges it.
