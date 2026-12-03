# Run 10A.1 verification record

Date: **3 December 2026**. Environment: the owner's macOS host, isolated QA
Supabase `wkdlsaydqyymynoipmhl` in Docker (`supabase_db_geegle-run8-qa`, API
`http://127.0.0.1:58321`), app `http://127.0.0.1:5176`, disposable accounts.
Production `oizdbkxnzwatytxcrvoo` was **not** written to, migrated or redeployed.

Status vocabulary: **VERIFIED**, **IMPLEMENTED BUT UNVERIFIED**, **FAILED**,
**BLOCKED**. A count below is from the command output saved in the named log;
nothing is inferred from a previous run.

## Final head checks

| Check | Command | Result |
|---|---|---|
| Typecheck | `bun run typecheck` | **0 errors**, exit 0 |
| Lint | `bun run lint` | **0 errors, 3 pre-existing warnings**, exit 0 |
| Unit/integration tests | `bun test tests` | **470 pass, 0 fail**, 67 files, 8,088 assertions |
| Production build | `bun run build` | exit 0; entry `index-9qEgDMSS.js`, **319.35 kB gzip** |
| EmulatorJS wrappers | `node scripts/apply-emulator-save-location.mjs --check` | **911 wrappers, 0 changed** |

Logs: `/tmp/run10a1-typecheck.log`, `/tmp/run10a1-lint.log`,
`/tmp/run10a1-tests2.log`, `/tmp/run10a1-build.log`,
`/tmp/run10a1-wrappers.log`.

## Presence and realtime browser checks

Command:

```bash
GEEGLE_BASE=http://127.0.0.1:5176 bun scripts/qa/run43a-realtime.mjs
```

Result: **15 PASS, 0 FAIL**, exit 0. This is a fresh run against the integrated
candidate with two disposable accounts, not the Run 9.2 result. The six required
presence behaviours are all covered:

- live socket reported (`presence reports a live socket`);
- visitor counter is a real number (`7`);
- accepted friend shown online;
- presence recovers after the network returns;
- two tabs of one account collapse into one presence row (`1`);
- account switch establishes a new live subscription and removes the previous
  account's conversation (`0` leaked).

It also passes live message, typing, Seen, notification, reconnect message
delivery, and `no page errors were raised`.

## Attachment concurrency

Command:

```bash
RELEASE_URL=http://127.0.0.1:58330 bun scripts/run10-a1/attachment-races.mjs
```

Result: **36 PASS, 0 FAIL**, exit 0. Independent author, manager, friend and
outsider sessions; real uploads, real `geegle_chat_unsend`,
`geegle_manager_unsend_message`, `geegle_chat_send_image`, Storage HEAD and
service queue reads.

Covered: simultaneous author unsend + manager removal (one queue row, object
retained); concurrent author/manager release; duplicate cleanup; interrupted
request retry; two concurrent workers on distinct rows; worker-token rejection;
outsider release refusal; unrelated attachment preservation.

**Defect reproduced and fixed:** the first run failed
`a path with a pending release cannot back a new message` with HTTP 200. A new
message could reuse the unsent picture's path while cleanup was queued, so the
queued delete could remove a live picture. Migration `0027` adds the
`geegle_messages_no_pending_attachment_reuse` trigger, and the edge function now
also refuses a path that any live message still references. The same suite then
passed. Logs: `/tmp/run10a1-races.log` (red), `/tmp/run10a1-races2.log` (green).

## Genuine Storage-listing failure

Command:

```bash
bash scripts/run10-a1/storage-failure.sh
```

Result: **20 PASS across prepare/failure/recover phases, 0 failed checks**,
exit 0. The script stops the real `supabase_storage_geegle-run8-qa` container
(HTTP 503), not a database flag.

- Two concurrent workers answer 200; exactly **one** claims the due row.
- The row stays `pending`, `last_error=verification_unavailable`, `attempts=1`,
  `next_attempt_at` set, `released_at=null`.
- The manager backlog still lists it and names the error.
- Ordinary user and manager cannot execute the claim RPC (403).
- Manager requeue clears the delay and attempts while keeping it pending.
- After Storage restarts (HTTP 200), the worker releases the row; the object
  bytes are actually gone and the backlog says `released`.

Log: `/tmp/run10a1-storage-failure.log`.

## API and Storage isolation

Command:

```bash
SUPABASE_JWT_SECRET=... bun scripts/run10-a1/isolation-api.mjs
```

Result: **45 PASS, 0 FAIL**, exit 0. Three disposable accounts, real REST,
Storage and RPC calls:

- cross-account profile update is a no-op; B's username is unchanged;
- cross-account save insert is `403`; update/delete affect 0 rows; B's payload
  survives; A's own save works;
- private attachment read/sign/overwrite/delete by an outsider is refused; the
  other participant may read but not delete; the uploader may delete;
- private DM background read/sign/delete by another account is refused;
- anonymous table reads and chat RPC are denied; an anonymous private object
  read is denied;
- invalid JWT is `401` for REST/RPC; invalid Storage is denied;
- a locally signed **unexpired** token is accepted, proving the signature; the
  same claims with `exp` in the past are `401` for REST and RPC;
- ordinary account cannot moderate, read the release backlog, requeue, run the
  expiry purge or claim unattended work (`403`);
- a switched account's token cannot read the previous account's saves.

Log: `/tmp/run10a1-isolation3.log`.

## Manager removal dialog

Command:

```bash
GEEGLE_BASE=http://127.0.0.1:5176 bun scripts/run10-a1/manager-dialog.mjs
```

Result: **22 PASS, 0 FAIL**, exit 0, Chromium at 1440×900.

- An ordinary group member sees no `Remove as moderator` action.
- The manager sees the action on another account's picture.
- Clearing the reason and confirming leaves the dialog open, shows the
  “Give a short reason” error and leaves `moderated_at` null.
- With a real reason, only the target message is moderated; text is cleared,
  moderator and reason are stored, attachment path is cleared, and one
  `geegle_moderation_actions` row is recorded.
- The author's already-open session shows `data-moderated="true"` without a
  reload.
- The target object is released and gone; a second picture and a control text
  message remain untouched.
- The ordinary account is refused by the manager RPC and cannot delete the
  surviving picture.
- `no page errors were raised`.

Log: `/tmp/run10a1-manager-dialog2.log`.

## Database, migration and security gates

| Gate | Command | Result |
|---|---|---|
| Security audit | `psql ... -f - < scripts/run10/security-audit.sql` | **11 PASS lines + 4 RLS notices, 0 FAIL** (15 checks), exit 0 |
| Attachment DB | `psql ... -f - < scripts/run10/attachments-db.sql` | **10/10 RUN10PASS**, 0 RUN10FAIL |
| Migration rehearsal | `bash scripts/run10/rehearsal.sh` | **15/15 PASS**, 27 migrations, exit 0 |
| Storage round-trip | `bash scripts/run10/storage-rehearsal.sh` | **8/8 PASS**, exit 0 |
| Schema gate, production | `check-schema-compat.mjs --catalog production-catalog.json` | **FAIL as expected:** 45 missing functions + 1 signature mismatch |
| Schema gate, upgraded | `--catalog upgraded-catalog.json` | **PASS**, exit 0 |
| 0027 ACL probes | `psql -f 0027...` | claim executable only by `service_role`; anon/authenticated refused |

Logs: `/tmp/run10a1-security2.log`, `/tmp/run10a1-attachments-db.log`,
`/tmp/run10a1-rehearsal.log`, `/tmp/run10a1-storage-rehearsal.log`,
`/tmp/run10a1-0027-apply3.log`.

The 0026 review found no ownership, definer or search-path defect: 135 Geegle
functions are `SECURITY DEFINER`, **0** lack a pinned `search_path`, **0** are
owned outside `postgres`/`supabase_admin`, and **0** rely on a null/default ACL.
The QA database did carry stale authenticated grants on eight service-only
helpers from an earlier hand-patched state; `0027` explicitly revokes them and
grants only `service_role`. The clean 27-migration rehearsal confirms the chain
does not need that repair, while the repair makes a drifted upgrade safe.

## Not verified in this record

- Production migration, deployment, DNS, scheduler or production accounts:
  **BLOCKED** on owner authorization.
- Hosted Cloudflare/Firebase deployment: **BLOCKED**; available check summaries
  show build failures and the dashboard build logs were not accessible.
- Worker B/D/E features: branches absent; not claimed.
- Full matrix at 1366×768 and 390×844 for the manager dialog: not run; the
  dialog was exercised at 1440×900 only.
- The app's local edge endpoint still serves the earlier function bundle; the
  candidate edge source was verified separately on `127.0.0.1:58330`, as noted
  in `unattended-release.md`.
