# Run 8.1 — Complete production repair

Branch `fix/run8-production-repair` · base `main` @ `82320bf` · continued from `3a919fc`
Repository `Bart3dPrints/geegle_com` · PR **#40** (kept in draft)

This report records what was executed in this pass, the command that produced
each result, and what remains unverified. Status claims without a command are
deliberately absent.

---

## 1. Attachment security completed (brief §1)

### The gap that 0023 left

0023 stopped the server from lying about a delete it could not perform, but the
release still depended on the **uploader's browser** being online:

- `geegle_chat_unsend` refuses anyone but the author, so there was no moderator
  path at all;
- the storage delete policy (`0021`) is uploader-only;
- the release record had no owner, state or attempt count, so a failed or
  interrupted release was indistinguishable from a completed one and nothing
  could enumerate or retry what was still owed.

### What was added

**`supabase/migrations/0024_geegle_run81_attachment_release_worker.sql`**
(idempotent; replays cleanly, verified by applying it twice):

| Object | Purpose |
| --- | --- |
| `geegle_attachment_releases` +`requested_by`, `requested_reason`, `status`, `attempts`, `last_error`, `last_attempt_at`, `released_at` | the queue now describes work: who owes it, whether it is pending or released, how many attempts failed and why |
| `geegle_release_attachment()` (replaced) | records the uploader and reason (`unsent` / `moderated`) on the queue row |
| `geegle_can_release_attachment(path)` | author, queued requester or manager — never a bare conversation member |
| `geegle_queue_attachment_release(path)` | queue or re-queue one object; idempotent; refuses a stranger |
| `geegle_pending_attachment_releases()` | what still has to be deleted; a manager sees all, everyone else only their own — this is what an interrupted client resumes from |
| `geegle_complete_attachment_release(path, error?)` | records success or a failure with its attempt count; idempotent both ways |
| `geegle_manager_unsend_message(message, reason?)` | the moderation entry point that did not exist: destroys another account's message and returns the attachment path still owed a release |

**`supabase/functions/release-attachment/index.ts`** — the only path that can
delete on someone else's behalf. It authenticates the caller's own JWT, decides
(author / queued requester / `geegle_is_manager()` **as that user**), then deletes
with the service role. The service key lives only in the function's environment.
It verifies the object is actually gone before recording `released`, treats a
missing object as success, and reports `already: true` on replay, so retries,
duplicate requests and resumed pending rows all converge.

**Client (`src/lib/chat.ts`, `src/components/Chat.tsx`)** —
`releaseAttachment()` prefers the function and falls back to the Storage API
(server-enforced by the bucket policy) when the function is not deployed; either
way a failure is recorded as pending with its error.
`retryPendingAttachmentReleases()` runs when the chat opens, so a closed tab or
dropped connection finishes on the next visit. An in-flight map prevents a
retry loop, a reconnect and a manual unsend from racing into duplicate deletes.

### Why the storage policy was deliberately NOT widened

Supabase Storage resolves the target object through `storage.objects` before
deleting, so a manager DELETE policy is only usable if managers can also SELECT
that bucket — which would expose every private conversation's pictures to the
manager role. That is a far larger privacy change than moderation requires, so
deletion on behalf of another account stays in the server function. 0024 asserts
this in a comment and drops any stale `geegle_chat_attach_delete_manager` policy.

### Evidence

`bun scripts/qa/run7c-attachments-db.mjs` against the isolated stack
(`127.0.0.1:58321`, project `geegle-run8-qa`) with the edge runtime serving:

```
77 passed, 0 failed, 0 skipped
```

The new checks, with observed output:

| Check | Observed |
| --- | --- |
| an ordinary account cannot moderate another account's message | 400 `not_manager` |
| a manager can remove another account's picture message | 200 |
| the moderator response names the attachment still owed a release | path returned |
| a moderated picture enters the release queue as pending | `{"status":"pending","requested_by":"<author>","requested_reason":"moderated"}` |
| moderation alone leaves the object in storage | HEAD 200 |
| an outsider cannot queue / complete another account's release | 400 / 400 |
| an outsider sees no pending releases | `[]` |
| a manager sees the pending release in the queue | row present |
| a manager cannot bypass the server function with a direct storage delete | 400 |
| an outsider is refused by the release function | 403 |
| **the server function releases a moderated picture without the uploader** | `{"released":true}` |
| the release function requires a session | 401 |
| **the moderated object is actually gone from storage** | HEAD 400 |
| **a link minted before moderation stops resolving** | sign 400 |
| a duplicate release request is idempotent | `{"released":true,"already":true}` |
| a duplicate release does not resurrect the object | HEAD 400 |
| the uploader sees their own pending release after an unsend | row present |
| a failed attempt increments the attempt count and stays pending | `{"status":"pending","attempts":1}` |
| the pending row carries the recorded failure so a retry can resume | `lastError` present |
| the interrupted release resumes on the next attempt | 200 |
| an outsider still cannot delete a released path | 400 |

Deletion is proven against the object itself (service-role HEAD), not against
metadata, which is the false proof the brief forbids.

---

## 2. Production schema, inspected read-only through the Supabase integration (brief §2)

`SUPABASE_RUN_READ_ONLY_QUERY` as `supabase_read_only_user` against
`oizdbkxnzwatytxcrvoo`. This supersedes the earlier existence-only probe and
gives column-level truth. No write was made.

| Fact | Value |
| --- | --- |
| Geegle tables | **18** |
| Geegle functions | **37** |
| Recorded migrations | **6** (`20261125021037`, `…021048`, `…021327`, `20261126180218`, `…180229`, `…180239`) |
| Accounts (`auth.users`) | 35 |
| `geegle_profiles` / messages / game_saves / favorites / friendships / conversations / settings | 30 / 33 / 28 / 5 / 3 / 5 / 30 |
| Buckets | `site-assets` (public), `geegle-chat-backgrounds` (private) — **no attachment bucket** |
| Extensions | `plpgsql`, `pg_stat_statements`, `uuid-ossp`, `pgcrypto`, `supabase_vault` |

Two findings that change the plan:

1. **The production project is shared with an unrelated app.** `public` also
   contains `client_sites`, `client_services`, `leads`, `billing_accounts`,
   `custom_domains`, `admin_*` and others. Any reconciliation must be scoped to
   `geegle_*` objects and must not touch those tables.
2. **The drift is exactly a missing 0009→0024, not a foreign schema.** The 18
   live tables match the repository's own pre-0009 shapes: `geegle_messages`
   has no `kind`, `payload`, `reply_to`, `moderated_at` or attachment columns;
   `geegle_profiles` has only `id/username/created_at/updated_at`;
   `geegle_user_settings` has only `theme/settings`. The six recorded rows name
   Run 6-era files, so history understates what is present.

`docs/run8/production-schema-inventory.json` remains the existence-level record.

---

## 3. Upgrade rehearsal on a production-equivalent database (brief §2)

### Method

`scripts/qa/run81-prod-fixture.sql` recreates, from the introspection above,
the **exact** production shape: all 18 tables with their columns, defaults,
constraint definitions, indexes and the two triggers, the six migration rows,
and production-shaped rows (unsent message, forward with copied text — the only
forward shape the production body constraint permits — hidden message, report,
favourite, save, friendship, block, DM background).

It is applied to a dedicated database `prod_sim` inside the isolated stack
(clone of the local Supabase schemas, `public` replaced by the fixture), then
every repository migration is applied in order with `ON_ERROR_STOP=1`, one
transaction per file.

### Result

```
0001…0024   all exit 0   failed files: 0
tables   18 → 45
functions 2 → 134 (all public)
```

**The existing chain is replayable against real production drift.** No
reconciliation migration was necessary, and nothing had to be hand-written to
bridge the gap.

### Schema equivalence

`scripts/qa/run81-schema-fingerprint.sql` emits one normalized line per Geegle
table, column, constraint, index, trigger, function signature and policy.

```
rehearsed: 789 lines   candidate (clean install): 789 lines
diff: 1 hunk — a cosmetic parenthesis in geegle_conversations_title CHECK
```

The two schemas are equivalent.

### Data preservation

Fingerprint over messages, saves, favourites, settings, friendships and
conversations, before vs after the chain:

```
before 2f3a9851c90765397cee66fc911cda78
after  58356fe9d7ac3aa1292772aef0937f1c
```

The difference is fully accounted for:

- message `…0006`, a **forward**, lost its copied body. That is 0009's stated
  purpose ("Existing forwards were written with a copy of the original text.
  Remove the copies"), not data loss.
- `geegle_game_saves.revision` values were regenerated by the 0002/0018
  revision triggers. Revisions are internal concurrency tokens, not user data.
- Every other message body, unsent timestamp, favourite, save payload, setting,
  friendship and conversation is byte-identical, including the account-visible
  `save_data` JSON.

Accounts survive: `auth.users` rows are untouched by every migration.

### Backup and rollback, proven

```
pg_dump --format=custom --no-owner --no-privileges prod_sim  → 677,326 bytes
pg_restore into prod_sim_restore
restored geegle tables: 45
data fingerprint: identical to the rehearsed database
geegle accounts preserved: 3/3
```

`pg_restore` reports one expected refusal: `permission denied for table
secrets` (the Supabase-managed `vault` schema). Rollback procedure must exclude
vault (`--exclude-schema=vault`) and let Supabase restore it, or the restore
stops early.

---

## 4. GUST launchers (brief §3)

The four attached launchers (`GUST.html`, `krillion-gust.html`,
`krillion-backup-gust.html`, `everythingle-gust.html`) are single-file HTML apps
with vendored Acorn 8.14 and an AST-based location rewriter.

Served over localhost HTTP (`python3 -m http.server`, port 4501) and opened in
the shared Chromium:

- `krillion.html` loads with **no uncaught console error**; title `Krillion`;
  220 buttons, 25 inputs, 3 scripts; body shows "Recent History", "Gust Adblock
  — Protection Active", "Initializing…".
- Network: `cdnjs.cloudflare.com` (font-awesome CSS + webfont),
  `fonts.googleapis.com`, `fonts.gstatic.com` all 200.
- One console **warning**: an iframe uses both `allow-scripts` and
  `allow-same-origin`, which lets sandboxed content escape its sandbox.

Consequences, stated as observation rather than approval:

- They need `http://`, not `file://` for their fetches to behave; the `file://`
  case could **not** be exercised because this browser tool only accepts
  HTTP(S) URLs — mark it unverified, not fixed.
- They depend on three external CDNs. With no network they degrade (icons and
  fonts missing); they are not self-contained.
- The Geegle app deliberately does **not** integrate them: `src/data/proxies.ts`
  keeps the GUST card disabled with an honest reason (upstream now serves the
  Patcher build tool; AGPL-3.0; unrestricted proxy). Nothing in this pass
  changes that, and the launchers are not bundled.

---

## 5. Gates actually run in this pass

| Gate | Command | Result |
| --- | --- | --- |
| Typecheck | `npm run typecheck` | exit 0 |
| Lint | `npx eslint .` | 0 errors, 3 pre-existing react-refresh warnings |
| Unit tests | `bun test tests` | **444 tests: 438 pass, 6 skip, 0 fail** (8,088 assertions) |
| Build | `npm run build` | exit 0 — entry 1,098.48 kB / **306.16 kB gzip** |
| Attachments | `bun scripts/qa/run7c-attachments-db.mjs` | **77 passed, 0 failed** |
| Notifications | `bun scripts/qa/run7c-notifications-db.mjs` | **37 passed, 0 failed** |
| Migration manifest | `bun test tests` after adding 0024 | pass (manifest must name every file, newest owner `Run 8`) |

The 6 skips are the presence suites that require `.env.qa.local`; they are
reported as skipped, never as passing.

---

## 6. Not verified in this pass — do not read as working

| Item | Why |
| --- | --- |
| Cloud-save gameplay restoration in a browser | not exercised; the schema and unit tests cover the shape only |
| Two-client Realtime messaging | server channel reachability is asserted by the notification suite; no two-browser session |
| Presence dot, typing indicators, unread badges in the UI | schema + units only |
| Ratings, notes, nicknames, collections, queue in the UI | schema + units only |
| Desktop/mobile responsiveness, chat fixed-height, long conversations | not re-measured |
| Performance (load, animation, memory, Lighthouse) | not measured this pass; no numbers are claimed |
| Physical Chromebook | unavailable |
| Production behaviour of any kind | production DB is unmigrated; nothing was deployed |

---

## 7. Rollout runbook (not executed — needs owner authorization)

1. **Freeze writes** and take a backup:
   `pg_dump --format=custom --no-owner --no-privileges "$PRODUCTION_DB_URL" > geegle-pre-run81.dump`
2. **Prove the dump restores** into a scratch database with
   `--exclude-schema=vault`, then compare row counts on `geegle_profiles`,
   `geegle_messages`, `geegle_game_saves`, `geegle_favorites`,
   `geegle_friendships`.
3. **Rehearse on a copy of production**, not an empty database (this section's
   method), because the chain must start from the 18-table shape.
4. **Apply 0001→0024 in order**, one transaction per file, recording each in
   `supabase_migrations.schema_migrations` (the rehearsal applied files directly
   with psql, so the history rows must be written explicitly; never use
   `db push` against drifted state).
5. **Validate**: 45 Geegle tables, 134 functions, the fingerprint diff above,
   `geegle_are_friends` EXECUTE for `authenticated`, four private buckets, then
   two accounts exchanging a message and a rating.
6. **Deploy the `release-attachment` function** and set its secrets
   (`supabase functions deploy release-attachment`). Until it exists the client
   falls back to the Storage API, which cannot delete another account's picture.
7. **Rollback**: per-file for additive migrations, otherwise restore the dump.
   Rolling back 0021 after pictures exist discards those pictures — say so
   before applying.

**Still blocked on the owner:** production write authorization, the function
deployment, and a decision on the retention policy for releases that fail
repeatedly.

---

## 8. Continuation instructions

- Freeze point: this branch's head after this commit. Audit it detached; do not
  audit a moving branch.
- Reproduce with `docs/run81/audit-handoff.md`; every number above names the
  command that produced it.
- The rehearsal databases (`prod_sim`, `prod_sim_restore`) live only in the
  isolated stack and can be rebuilt from `scripts/qa/run81-prod-fixture.sql`.
- PR #40 stays a draft until an independent audit passes and the owner
  authorizes the production migration and function deployment.
