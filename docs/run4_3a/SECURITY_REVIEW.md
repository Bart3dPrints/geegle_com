# Run 4.3A — independent security review

Reviewed 2026-11-29 against the local recovery stack (Postgres, Kong, auth,
REST, Storage, Realtime) and this branch's migrations `0015`, `0016`, `0019`.
Production was not touched.

Status: **1 high-severity finding, fixed and re-tested.** Remaining items are
environmental or owner actions, listed at the end.

## 1. High — Realtime `public.tenants` was exposed to `anon`

**Finding.** Realtime's self-hosted schema creates `public.tenants` holding the
tenant `jwt_secret` and JWKS. On this image the table had RLS disabled and was
granted to `anon` and `authenticated`. PostgREST exposes `public`, so anyone with
the public anon key could read it:

```
GET /rest/v1/tenants?select=id&limit=1   -> 200  [{"id":"…"}]
```

The `jwt_secret` column would allow forging access tokens for any account if it
were read, so this is a token-forgery path, not only metadata exposure.

**Fix.** `0019_geegle_recovery_cleanup.sql` enables RLS on `public.tenants` and
revokes all client grants when the table exists. Realtime connects as the
database owner, which bypasses RLS, so the service is unaffected.

**Verification after fix.**

```
GET /rest/v1/tenants?select=id&limit=1   -> 401  permission denied for table tenants
relrowsecurity = t ; has_table_privilege('anon', …, 'select') = f
```

`schema_migrations` client grants were revoked in the same block.

## 2. Authentication and tokens

- Auth issues **ES256** access tokens with a `kid`; the anon key is HS256. Both
  are verified: `GOTRUE_JWT_VALID_METHODS=HS256,RS256,ES256`.
- Storage initially rejected every upload with `"alg" (Algorithm) Header
  Parameter value not allowed`. It was configured with the public JWKS
  (`JWT_JWKS`) and `JWT_ALGORITHMS=ES256,HS256`; ES256 signatures are verified
  against the published key, nothing was downgraded or disabled. Re-tested: a
  valid user token uploads, `probe/…` (wrong folder) is refused by RLS with
  `new row violates row-level security policy`.
- Realtime tenant JWKS is stored as a JSON **object** (`jsonb_typeof = object`,
  1 key, `alg = ES256`), not a JSON string. The earlier `JwtSignerError` was
  caused by the double-encoded value; authenticated delivery could not be
  re-tested because the container is OOM-killed in this environment (see
  `REALTIME_SETUP.md`).
- No service-role key exists in client code or the browser bundle; the QA env
  file contains only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.

## 3. Row-level security and function privileges

Measured on the recovery database after `0019`:

| Check | Result |
|---|---|
| Public tables without RLS | 0 application tables (`extensions`, `schema_migrations` and Realtime's `tenants` were the only three; `tenants` is now hardened) |
| `security definer` functions without `search_path` | 0 |
| `anon`-executable functions | 8, all triggers/guards/public counters: `geegle_handle_new_user`, `geegle_revision_game_save`, `geegle_confirm_synthetic_email`, `geegle_require_moderator` (raises `not_moderator`), `geegle_tg_request_requires_no_block`, `geegle_tg_friendship_requires_no_block`, `geegle_presence_window`, `geegle_visitor_count` |
| Manager RPCs | all gated by `geegle_require_moderator()`; ordinary callers get SQLSTATE `42501` (DB suite sections 10–11) |
| Manager rows in a fresh database | 0 |
| Storage policies | 12, folder-scoped to the owner's UUID or conversation membership |

`geegle_require_moderator()` derives the caller from `auth.uid()` and raises
before returning; it cannot be used to probe other accounts.

## 4. Message privacy

Verified by `scripts/qa/run41b-forward-privacy.mjs` (now 14/14) and the messaging
suite:

- Forwarded previews resolve from the source row and are withheld after unsend,
  delete-for-me, or losing membership of the source conversation; no id,
  conversation, author or timestamp leaks in that state.
- Blocking removes friendship, hides the DM (`conversation_not_found`) and
  refuses new forwards into it; a refused forward stores no pointer row.
- A direct select of `geegle_messages` is denied (`permission denied for table
  geegle_messages`); reads go through definer RPCs that check membership.
- The 72-hour public retention filter is server-side, and expired content is
  refused for saved/pinned/reply targets.

## 5. Sessions, account switching and recovery

- Saved accounts keep **refresh tokens only**, scoped per browser; switching
  performs a full reload so caches, subscriptions, presence and cloud saves
  cannot bleed between accounts (verified in the Run 4.3A browser suites).
- The session list is caller-scoped and read-only; there is no remote sign-out
  that another account could trigger.
- Deleted items are owner-scoped; another account sees an empty list, receives
  `item_not_found` on restore and `ok=false` on permanent delete
  (`scripts/qa/run43a-recovery-integration.sql`).
- Rows past their 30-day window cannot be restored even before the scheduler
  runs; the owning trigger repeats the check.

## 6. Storage isolation

- Buckets are private (`public=false`); images are served through one-hour
  signed URLs, never public object URLs.
- Upload/update/delete policies require the first path segment to equal
  `auth.uid()`; DM backgrounds live at `<user>/<conversation>/<timestamp>.jpg`.
- Verified end-to-end: owner uploads and reads, a second participant of the same
  DM sees no layer, replacement removes the old object, Reset removes the
  current one, and the final object count is zero.

## 7. Cleanup and abuse controls

- `0019` schedules `geegle-purge-expired-public` (hourly :17) and
  `geegle-purge-expired-deleted` (daily 03:47) through `pg_cron` when present.
  Both were observed executing: a temporary one-minute job produced real
  `cron.job_run_details` rows and removed a backdated public message and an
  expired Deleted row.
- Rate limits remain server-side (`geegle_rate_limit`), including the public chat
  burst limit, which held at 40 accepted of 60 parallel attempts.

## 8. Remaining risks / owner actions

- **Blocked (environment):** authenticated Realtime delivery cannot be exercised
  while the 1.9 GB Docker VM is shared with two other full Supabase stacks; the
  node is OOM-killed. Fix on a host with ≥ 4 GB, then run
  `scripts/qa/run43a-realtime.mjs`.
- **Blocked (environment):** an unreachable external destination fires the
  iframe `load` event, so the external player cannot distinguish it from a
  working site; only a framing refusal (no `load`) reaches the fallback. Recorded
  as a limitation, not claimed as verified.
- **Owner action:** enable `pg_cron` in the hosted project if the migration role
  cannot; the migration raises a notice in that case.
- **Owner action:** apply `0019` to production only after approval and a verified
  backup. No production statement was run from this branch.
