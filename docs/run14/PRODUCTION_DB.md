# Production database compatibility — read-only check, Run 14

Checked through the authorized Supabase integration on 2026-12-09. Only
`SELECT` statements were run. No migration, grant, policy or row was changed.

## What production currently has

Project `oizdbkxnzwatytxcrvoo` (the live site's project):

| Measure | Production | Repository chain |
|---|---|---|
| `public.geegle_*` tables | **18** | 45 |
| `public.geegle_*` functions | **37** | 180 |
| Recorded migrations | **6** | 30 |
| Public tables with RLS | 40 of 40 | every public table |

The second project (`wkdlsaydqyymynoipmhl`) is not an upgraded copy: it has
5 `geegle_*` functions, 7 tables and 1 recorded migration. It cannot be used as
the production target.

This is the same gap reported in Runs 8–12. The application's newer surfaces
(notifications, ratings, notes, collections, queue, presence, receipts,
attachment release and realtime privacy) call functions and read tables that do
not exist in production. **The frontend must not be deployed ahead of the
schema.**

## What this run did not do

- No production migration.
- No production data read beyond counts.
- No RLS, grant or function body change.
- No backup, because a backup is a write to storage and needs owner approval.

## Safe rollout procedure (owner approval required)

1. **Freeze writes.** Announce a short maintenance window. Stop deploys.
2. **Back up.** Take a Supabase dashboard database backup or `pg_dump` with the
   connection string. Store the dump outside the repository. Record the time,
   the project ref and the migration count (6).
3. **Rehearse on a copy.** Restore the dump into an isolated project. Apply
   `supabase/migrations/0001…0030` in filename order. The Run 12.2 rehearsal
   applied all 30 cleanly to an isolated database (43 RLS policies, 45 public
   tables, 180 functions, zero tables without RLS).
4. **Verify before switching traffic.** On the rehearsal copy, run:
   - `select count(*) from pg_proc ... where proname like 'geegle%'` -> 180
   - every `public` table has `relrowsecurity = true`
   - `geegle_claim_attachment_releases` is executable by `service_role` only
   - a two-account check: A cannot read B's profile, saves, messages or
     attachments; one account cannot call a manager RPC.
5. **Apply to production** only with explicit approval, in one window. Apply the
   same ordered files; do not edit them during the window.
6. **Rollback.** Restore the dump into the production project (or point the
   application back to the pre-migration copy). Session tokens issued after the
   restore will be invalid; users sign in again.
7. **Deploy the frontend** only after step 4 passes against the migrated
   database. Keep the old build available for a fast revert.

## Exact owner actions still needed

1. Approve the database window and the backup location.
2. Provide the production connection string or run the ordered files in the
   Supabase SQL editor.
3. After migration, confirm the counts above on production.
4. Approve the Render Web Service deploy of the candidate PR (see
   `docs/run14/DEPLOYMENT.md`).

## Why tests must not be made to pass by weakening security

The migration chain is the source of truth. Granting new `EXECUTE` to `anon` or
disabling RLS to silence a 404 would expose other accounts' data. The correct
fix is to apply the missing functions and tables, then test isolation again.
