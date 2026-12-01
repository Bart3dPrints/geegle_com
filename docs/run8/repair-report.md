# Run 8 — Production repair report

Branch `fix/run8-production-repair` · base `main` @ `82320bf` · started 1 December 2026

This is a working report: it records what was actually observed and repaired, the
commands that produced the evidence, and what still blocks a production
rollout. Per-item status lives in `docs/run8/task-manifest.md`.

---

## 1. The production service is not where the brief assumed

The brief names Render as production hosting but not the URL. Three Render
static sites are attached to this repository:

| Service | URL | State |
| --- | --- | --- |
| `geegle_com` | https://geegle-com-av2k.onrender.com | **live** — commit `82320bf`, deploy `dep-dc7bv26tlv9c73fc4520`, status `live` |
| `bartisawesome` | https://bartisawesome.onrender.com | **suspended by the owner** (`suspenders: ["user"]`) → HTTP 503 "This service has been suspended by its owner." |
| `geegle` | https://geegle.onrender.com | **suspended by the owner** → HTTP 503 |

Evidence: `RENDER_LIST_SERVICES`, `RENDER_LIST_DEPLOYS`, and `curl` against each
URL. The deployed bundle is `/assets/index-Da_VE-ev.js` and contains the public
publishable key and project URL for Supabase project `oizdbkxnzwatytxcrvoo`.

**Owner action:** if the intended production address is still
`bartisawesome.onrender.com`, that service must be un-suspended in Render and
re-pointed; only `geegle_com` currently serves the application.

## 2. The production database is a Run 6-era schema (the root cause)

Read-only existence probe (`scripts/qa/run8-prod-probe.mjs`) against the
production PostgREST endpoint, using the publishable key that the deployed
bundle already ships to every visitor. Table probes are `GET …?select=*&limit=0`
(no rows read, no writes); function probes post `{}`, which cannot satisfy a
required argument, so no function body runs.

Result (`docs/run8/production-schema-inventory.json`):

- **18 of 44 tables exist.** 26 are missing: `geegle_notifications`,
  `geegle_game_ratings`, `geegle_game_notes`, `geegle_game_nicknames`,
  `geegle_collections`, `geegle_collection_games`, `geegle_collection_members`,
  `geegle_game_queue`, `geegle_game_save_snapshots`, `geegle_layouts`,
  `geegle_presence`, `geegle_typing`, `geegle_message_receipts`,
  `geegle_message_pins`, `geegle_message_reactions`, `geegle_saved_messages`,
  `geegle_group_invitations`, `geegle_conversation_pins`, `geegle_chat_prefs`,
  `geegle_chat_mutes`, `geegle_deleted_items`, `geegle_moderators`,
  `geegle_managers`, `geegle_moderation_actions`, `geegle_account_restrictions`,
  `geegle_server_reports`.
- **Only 3 of 129 functions could be confirmed callable**: `geegle_chat_overview`,
  `geegle_list_social`, `geegle_require_uid`.
- Every existing table reports `42501 permission denied for table …` to `anon`,
  which is the intended least-privilege posture.

This independently reproduces the owner's report and explains every
owner-visible failure in one sentence: **the merged Run 7 frontend calls RPCs and
tables that do not exist in production.**

Classification against the repository chain:

| Migration | Production state |
| --- | --- |
| `0001`–`0006` (init, save revision, entry gate, grants, signup, least privilege) | **Applied** — all base tables present |
| `0007`–`0016` (social, chat, pair locks, forward privacy, presence, profiles, Run 4.3A) | **Partially applied / drifted** — `geegle_blocks`, `geegle_friendships`, `geegle_friend_requests`, `geegle_messages`, `geegle_conversations`, `geegle_conversation_members`, `geegle_dm_backgrounds`, `geegle_social_rate`, `geegle_reports`, `geegle_message_reports`, `geegle_message_hidden` exist, but `geegle_presence`, `geegle_typing`, `geegle_message_receipts`, `geegle_message_pins`, `geegle_message_reactions`, `geegle_saved_messages`, `geegle_group_invitations` do not, and the matching RPCs are absent. |
| `0017` (library customization) | **Missing** — no collections, queue, notes, nicknames, ratings, layouts |
| `0018`–`0019` (reset snapshots, recovery cleanup) | **Missing** |
| `0020` (Run 7C notifications) | **Missing** |
| `0021` (attachments) | **Missing** |
| `0022` (Run 7G `are_friends` grant) | **Missing** |

Applied-but-unrecorded versus genuinely missing cannot be separated without a
DB credential: the brief's own inspection reports **six** rows in
`supabase_migrations.schema_migrations`, while at least `0001`–`0007` worth of
objects are present. So the recorded history understates the real schema. That
is drift, and it is why a naive `supabase db push` would be unsafe.

**Blocked:** full column-level diff. `GET /rest/v1/` now answers
`{"message":"Secret API key required"}`, and `anon` has no table grants, so
columns cannot be enumerated with the publishable key. Confirming the owner's
column findings (`geegle_profiles` = id/username/created_at/updated_at;
`geegle_game_saves` without newer fields) needs a read-only DB credential
(owner action, below).

## 3. Reconciliation plan (not executed — production writes need owner approval)

1. **Capture the true state.** With a read-only credential:
   ```sql
   select version, name, inserted_at from supabase_migrations.schema_migrations order by version;
   select table_name from information_schema.tables where table_schema='public' order by 1;
   select p.proname, pg_get_function_identity_arguments(p.oid)
   from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' order by 1;
   ```
   Compare with `docs/run8/production-schema-inventory.json`; every object the
   probes report as MISSING must also be absent from `information_schema`.
2. **Back up and prove the backup restores.** `pg_dump --format=custom
   --no-owner --no-privileges "$PRODUCTION_DB_URL" > geegle-pre-run8.dump`, then
   `pg_restore --list` and a restore into a scratch database, then row counts on
   `geegle_profiles`, `geegle_messages`, `geegle_game_saves`, `geegle_favorites`,
   `geegle_friendships`.
3. **Rehearse on a production-equivalent copy**, not on an empty database: a
   database containing exactly the 18 live tables plus real-shaped rows, then
   apply the pending migrations in order, one transaction per file.
4. **Apply** in order, recording each in `supabase_migrations.schema_migrations`,
   never with `db push` against drifted state.
5. **Validate**: 44 tables, 129 functions, `geegle_are_friends` EXECUTE true for
   `authenticated`, four private buckets, notifications arriving for two
   accounts, a rating upserted and averaged, a note saved, an image uploaded and
   unsent.
6. **Compatibility ordering**: the current production bundle (`82320bf`) already
   expects the newer schema, so the migration is a forward fix; there is no
   frontend rollback that makes the old schema work with these features.
7. **Rollback**: per-file for the additive parts; otherwise restore
   `geegle-pre-run8.dump`. `0021` creates a bucket and columns — rolling it back
   after pictures exist discards those pictures, so say so before applying.

The chain was proven to install cleanly from scratch this run (§4), which is the
first half of the gate. The upgrade half still needs step 3.

## 4. What this run has verified so far (real commands, real stack)

| Check | Command | Result |
| --- | --- | --- |
| Clean install of the full chain | `supabase start` in `~/geegle-run8-db` (project `geegle-run8-qa`, port 58321) | 22 migrations, 44 tables, 129 functions, `are_friends` EXECUTE = true, 4 private buckets (before 0023; `supabase migration up` then applied 0023 cleanly) |
| Notifications, end to end over the real HTTP API with real signed-in accounts | `bun scripts/qa/run7c-notifications-db.mjs` | **37 passed, 0 failed, 0 skipped** |
| Attachments, end to end incl. every negative case | `bun scripts/qa/run7c-attachments-db.mjs` | **43 passed, 2 failed** |
| Production schema existence | `node scripts/qa/run8-prod-probe.mjs` | 18/44 tables, 3/129 functions |
| Render deploy state | `RENDER_LIST_DEPLOYS` | live @ `82320bf` |

## 5. Defects found

### D8-1 (High) — Unsending a picture does not release the stored object
Harness checks `a previously shared link stops resolving` and `the storage
object itself was released` both fail with HTTP 200 after unsend.

Root cause: `geegle_release_attachment()` (migration `0021`) clears the message's
attachment columns and then `delete from storage.objects`. That removes the
**metadata row only**; Supabase Storage keeps the underlying object, so a signed
URL minted before the unsend still resolves and the bytes stay in the bucket.
This is precisely the "deleting only a storage metadata row" false proof the
brief forbids. Orphans are only reclaimable by `geegle_purge_chat_attachments()`,
which is operator-only and never scheduled.

### D8-2 (High) — Production schema behind the deployed frontend
See §2. Everything the owner reported (notifications, ratings, game info, notes,
collections) follows from this.

### D8-3 (Medium) — Run 7H audited a stale SHA
The recovered 7H report audited `c924e63`, which contained **only Run 7A**, and
reported FAIL/BLOCKED. Its two confirmed defects (duplicate Queue/Collections at
desktop; 534 px horizontal overflow at 390 px) must be re-tested against the Run
8 candidate rather than assumed fixed. Run 7G did add browser checks for exactly
these two; they are re-run in §6.

## 6. Run 8 results after the repairs

| Check | Command | Result |
| --- | --- | --- |
| Attachments (was 43 passed / 2 failed) | `bun scripts/qa/run7c-attachments-db.mjs` | **49 passed, 0 failed, 0 skipped** |
| Guest browser audit | `node scripts/qa/run8-browser-audit.mjs http://127.0.0.1:4318` | **15 passed, 0 failed** |
| Authenticated browser audit | `node scripts/qa/run8-authenticated-audit.mjs http://127.0.0.1:4318` | **10 passed, 0 failed** |
| Unit tests | `bun test tests` | 437 pass, 7 skip, 0 fail |
| Typecheck | `npm run typecheck` | exit 0 |
| Lint | `npx eslint .` | 0 errors, 3 pre-existing react-refresh warnings |
| Build | `npm run build` | exit 0, entry 1,097.39 kB / 305.92 kB gzip |
| Notifications | `bun scripts/qa/run7c-notifications-db.mjs` | 37 passed, 0 failed |

What the browser audits actually observed:

- the wordmark appears 17 ms after the entry click, is written, held and gone in
  about 3.8 s, and the library then mounts 63 cards (not 2,700);
- Settings → Preferences → Startup Animation is checked by default, unchecks, and
  the next entry opens the library immediately with no overlay;
- a card's information menu opens at `74,8 280x336`, fully inside a 1366x768
  viewport, with zero player elements, and closes on Escape;
- Queue and Collections each appear once, and `scrollWidth == clientWidth` at
  390 px — the two Run 7H defects do not reproduce on this candidate;
- Bull-33 is absent from the catalogue;
- signing in as a disposable account writes a real `geegle_game_ratings` row of
  four stars, the aggregate reads average 4, the rating survives a reload, and
  Remove deletes the row; a guest gets zero star buttons and the sign-in prompt;
- a message from a second account produces an unread count of 3 and a visible
  badge of 2 on the first account;
- the attachment suite confirms the object is still present after an unsend, is
  deleted by the uploader's Storage API call, and that a previously minted
  signed link then returns 400.

## 7. Owner actions required

1. **Enable a read-only database credential** for `oizdbkxnzwatytxcrvoo`
   (`SUPABASE_DB_URL` with a read-only role, or a Supabase access token) so the
   real schema and migration history can be diffed and the upgrade rehearsed.
2. **Confirm the production address.** `bartisawesome.onrender.com` is suspended
   by the owner; `geegle-com-av2k.onrender.com` is live.
3. **Authorize production migration execution** after reviewing §3. No
   production write has been made by this run.
4. **Decide the attachment-retention policy** for §5 D8-1 before approving a
   release that claims unsend is complete.
