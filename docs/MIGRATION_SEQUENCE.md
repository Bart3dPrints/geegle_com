# Authoritative migration sequence

Last reconciled: 2026-11-29, against `origin/main` (`cf95827`) and PRs #25, #26, #27.
No migration in this sequence has been applied to production. Production is at
the 0008 schema level (see `docs/run4_3a/MIGRATION_RECONCILIATION.md`), so
renumbering unmerged files rewrites no applied history.

## The rule

One number, one file, one owner. Numbers are allocated in merge order, not by
branch name. A later run takes the next free number; it never reuses a number
another run has already pushed, even if that branch has not merged.

## Allocation

| Version | Owner | File | Depends on |
| --- | --- | --- | --- |
| 0001–0014 | main | existing migrations | — |
| 0015 | Run 4.3A | `0015_geegle_profile_fields.sql` | 0001 |
| 0016 | Run 4.3A | `0016_geegle_run43a_social.sql` | 0007, 0009–0014, 0015 |
| 0017 | Run 4.3B | library customization (currently `0016_geegle_library_customization.sql`, **must be renamed**) | 0001, 0007; no dependency on 0015/0016 |
| 0018 | Run 5 | `0018_geegle_run5_reset_snapshots.sql` | 0001; no dependency on 0015–0017 |

Run 4.4 adds no migration.

## Why 0015 and 0016 belong to Run 4.3A

- Run 4.3A pushed `0015_geegle_profile_fields.sql` and
  `0016_geegle_run43a_social.sql` first (PR #25 opened 04:18 UTC).
- Run 4.3B later pushed a second `0016` (PR #27 opened 20:35 UTC).
- Run 5's reset migration moved from `0015` to `0018` (commit on PR #26).
- 4.3B's header says it owns 0016 and that later runs use 0017+. That is
  correct for later runs, but it missed that 4.3A had already taken 0016.
  Reusing a number that another branch has pushed is the collision this
  document exists to prevent, so 4.3B moves to 0017.

## Required action on PR #27 (Run 4.3B)

Rename `supabase/migrations/0016_geegle_library_customization.sql` to
`0017_geegle_library_customization.sql` and update the header text. No SQL
change is required; the migration has no dependency on 0015/0016 objects.

Until that rename lands, merging #27 after #25 would leave two files starting
with `0016`; the Supabase CLI would apply both but one would be recorded under
the same version prefix, and `supabase db push` would refuse or skip one.

## Merge order

1. #25 (0015, 0016)
2. #27 after its 0017 rename
3. #26 (0018)

Run 5 can be merged independently in a database that has no 0015–0017, because
0018 depends only on 0001. But the shared project should follow the order above
so the recorded history matches the repository.

## Verified combined chain

`scripts/qa/run5-combined-migration-check.sh` builds a throwaway Supabase
project from `origin/main`, adds 4.3A's 0015/0016, 4.3B's 0016 renamed to 0017
and Run 5's 0018, and applies the whole chain from an empty database. Evidence:
`docs/evidence/run5/combined-migrations.txt`. Production is never touched.

## Never do this

- Renumber or edit an applied migration. Production history is immutable.
- Push a migration whose number another branch already pushed.
- Apply 0015–0018 to production without the owner-approved rollout and backup.
