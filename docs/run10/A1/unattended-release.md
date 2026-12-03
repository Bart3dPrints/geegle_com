# Unattended attachment release

Run 10A.1 adds the backend path that releases attachment bytes without a signed-in
browser or manager. It is **implemented and tested locally**; no production
schedule is created by this branch.

## What exists

`supabase/functions/release-attachment/index.ts` has two modes, selected by the
bearer token, never by the request body:

| Caller | Body | Behaviour |
|---|---|---|
| A signed-in account | `{ "path": "<conversation-uuid>/<file>" }` | Releases one queued path after checking the caller is the author, requester or a manager, and that no live message still uses it. |
| The service key | `{ "limit": 20 }` (optional) | Claims due rows and releases them with no user session. |

Worker mode calls the service-only RPC
`public.geegle_claim_attachment_releases(integer)` (migration `0027`). The RPC:

- selects due `pending` rows with `FOR UPDATE SKIP LOCKED`;
- pushes `next_attempt_at` five minutes ahead as a lease, so a crashed worker's
  rows become due again without a status change;
- returns paths, message IDs, conversation IDs and attempt counts;
- is executable only by `service_role`; `PUBLIC`, `anon` and `authenticated` are
  revoked, and the migration proves that inside its transaction.

Each claimed path goes through the same release function as user mode: it must
still have a queue row, its conversation prefix must match, no live message may
reference the path, Storage listing must succeed, the object must actually be
gone after the delete, and only then is the row marked `released`. A listing or
delete failure keeps the row `pending`, records the error, increments
`attempts` and sets a bounded exponential retry time.

## Authorization boundary

- The worker mode comparison is against `SUPABASE_SERVICE_ROLE_KEY` from the
  function environment. A manager's normal JWT cannot invoke it; the attempt is
  treated as user mode and fails on the missing body path.
- An anonymous request is `401`.
- No client can execute the claim RPC.
- The service key is never sent to the browser or committed to the repository.

## Production schedule (owner action, not enabled)

1. Apply migrations through `0027` and deploy the updated
   `release-attachment` function.
2. Create a Supabase Vault secret containing the project's service-role key.
   Do not put the key in a migration, repository file or cron SQL literal.
3. In the Supabase Dashboard, create a Cron job every five minutes that POSTs to
   `https://<project-ref>.supabase.co/functions/v1/release-attachment` with:
   - `Authorization: Bearer <service-role key from Vault>`
   - `Content-Type: application/json`
   - body `{"limit": 20}`
4. Confirm `geegle_claim_attachment_releases` is executable only by
   `service_role`, then watch the first runs in the function logs.
5. Use the manager `geegle_attachment_release_backlog` RPC to confirm failed rows
   remain visible and can be requeued.

A pg_cron/pg_net equivalent is acceptable only if the key is read from Vault at
run time. Do not hard-code it. Do not create the schedule in a migration: every
environment, including preview stacks, would then start deleting attachment
bytes without an explicit owner decision.

## Local verification

`scripts/run10-a1/storage-failure.sh` stops the real isolated Storage container,
runs two concurrent worker calls, proves exactly one claims the row, checks the
pending row's `verification_unavailable`, attempts, retry time and manager
backlog, requeues it, restarts Storage, and proves the same row releases with the
bytes actually gone. `scripts/run10-a1/attachment-races.mjs` covers concurrent
workers on different rows and rejects a signed-in manager invoking worker mode.

The local edge function was run from the candidate source with Deno on
`127.0.0.1:58330`; it was not deployed to production. The app's normal local
`release-attachment` endpoint still serves the earlier function bundle, so the
manager-dialog browser check and the worker checks are separate evidence.
