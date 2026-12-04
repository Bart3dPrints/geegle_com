# Run 10 — database reconciliation (production `oizdbkxnzwatytxcrvoo`)

Read-only introspection on **3 December 2026**. No production write, migration,
function deployment or configuration change was made.

## 1. Current production state (verified again this run)

| Object | Count | Detail |
|---|---|---|
| Public tables | 40 | 18 Geegle, 22 unrelated client-site |
| Public functions | 45 | 37 Geegle, 8 unrelated |
| Public policies | 68 | |
| Geegle tables with RLS | 18 / 18 | enabled, not forced |
| Migration ledger | 6 rows | legacy numbering, none of `0001`–`0028` |
| Geegle buckets | 1 | `geegle-chat-backgrounds`, private, 0 objects |
| Realtime publication | 5 Geegle tables | messages, conversations, members, friend requests, friendships |

The production chat schema is pre-0009: no `kind`, `reaction`, `reply_to`,
attachment or moderation columns, and no managers, moderation or release tables.
`geegle-chat-attachments` does not exist there.

## 2. Function reconciliation (all 37 signatures)

Method: compare each production function's identity (`proname` + identity
arguments), owner, `SECURITY DEFINER`, `search_path` and a whitespace-normalized
body digest with the fully upgraded schema (`0001`–`0028` on the
production-shaped fixture).

| Class | Count | Evidence |
|---|---|---|
| Signature present in the chain outcome | 36 | name + arguments match |
| Body byte-equivalent after whitespace normalization | 19 | digest equal |
| Body differs only by comments / blank lines | 1 | `geegle_chat_leave_group`; normalized digest `2502dbdc…` on both sides |
| Body replaced by `0009`–`0025` | 15 | each is redefined by a later migration; the chain outcome is the repository behaviour |
| Production-specific hotfix | 1 | `geegle_verify_entry_password` |
| Signature superseded | 1 | `geegle_chat_send(uuid, text)` → `(uuid, text, uuid)`; `0016` drops both old forms |

The earlier Run 9 statement "30 of 37 bodies differ from the `0001`–`0008`
definitions" is a different baseline (repository originals, not the final
schema). Both are consistent: most of those 30 are replaced again later.

### The one hotfix

Production's `geegle_verify_entry_password` qualifies `extensions.digest` and
`extensions.crypt` because its `search_path` is pinned. The repository version in
`0003` pins `pg_catalog` plus the pgcrypto schema and adds a 24-hour attempt
cleanup. The behaviour is equivalent; the repository version is the one the chain
installs. Nothing is lost by replaying `0003`.

### The one signature change

`0016_geegle_run43a_social.sql` drops `geegle_chat_send(uuid, text)` and
`geegle_chat_send(uuid, text, uuid)` and recreates the three-argument form with
`p_reply_to` defaulted. The client calls three arguments and keeps a two-argument
legacy fallback for databases that have not been upgraded
(`src/lib/chat.ts:506`, `:524`). No stale two-argument overload remains after the
upgrade.

## 3. Security findings and migration 0026

`0026_geegle_run10_function_privileges.sql` is new in this run.

Before it, the chain left **21 Geegle functions executable by `anon`**, because
functions created without an explicit `REVOKE` inherit PostgreSQL's default
`PUBLIC EXECUTE`. That included collection and rating mutations and
`geegle_require_moderator`. Every one of them also checks `auth.uid()` internally,
so anonymous callers were refused in practice — but the privilege was unnecessary
and invisible.

`0026`:

- captures each function's **real** `authenticated` privilege before changing
  anything, then revokes `PUBLIC` and `anon` on every `public.geegle_*`
  function;
- grants `authenticated` back only where it already had EXECUTE. A blanket
  grant was the first draft and was wrong: it silently undid the explicit
  revokes in `0017`/`0018`/`0019`/`0021` on the expiry purges,
  `geegle_snapshot_set_window` and `geegle_release_attachment`, which would let
  any signed-in account run maintenance work;
- grants `service_role` explicitly, which it previously had through `PUBLIC`;
- keeps three intentionally anonymous entry points:
  `geegle_verify_entry_password` (pre-sign-in gate), `geegle_visitor_count`
  (public counter) and `geegle_confirm_synthetic_email` (signup hook). They also
  keep an authenticated grant, because the browser sends a persisted session
  token when one exists; this is deliberately wider than `0006` and documented;
- verifies inside its transaction that PUBLIC has nothing, the anon set is
  exactly those three, no service-only function gained an authenticated grant,
  and no function that had one lost it.

After `0026`: **0** functions executable by `PUBLIC`, **3** by `anon`, the
service-only set closed to `authenticated`, every `SECURITY DEFINER` function
pins `search_path`, every Geegle table has RLS, and `anon` holds no table
privilege. The audit's cross-account purge attempt now returns
`ERROR: permission denied for function geegle_purge_expired_deleted`.

### Run 10A.1: migration 0027

`0027_geegle_attachment_release_claim.sql` adds the service-only
`geegle_claim_attachment_releases(integer)` RPC used by the unattended worker.
It leases due rows with `FOR UPDATE SKIP LOCKED`, so concurrent workers cannot
process the same path, and a crashed worker's five-minute lease expires back
into the queue. `PUBLIC`, `anon` and `authenticated` are explicitly revoked;
`service_role` alone may execute it.

The migration also adds a before-insert/update trigger that refuses to attach a
path whose release is still pending. Without it, a new message could reuse an
unsent picture's path and the queued cleanup would then delete live bytes; the
A1 race suite reproduced exactly that before the fix.

Finally, 0027 repairs inherited grants on system purge, trigger and helper
functions. A database that had an earlier hand-patched 0026 could otherwise
carry an authenticated grant on `geegle_purge_expired_deleted` and the other
service-only helpers; the repair closes them without touching client RPCs. The
fresh chain does not depend on this repair, but an upgraded drift state is made
safe.

### Run 10A.1: migration 0028

`0028_geegle_run10a1_hardening.sql` is the audit follow-up. It closes the four
trigger-only functions that 0027's fixed list missed
(`geegle_revision_game_save`, `geegle_guard_forwarded_attachment`,
`geegle_tg_friendship_requires_no_block`,
`geegle_tg_request_requires_no_block`), and it makes the moderation reason a
server invariant: null, empty or whitespace input raises `reason_required`
instead of storing an empty audit reason. The migration asserts that no
client-executable trigger function remains, except the documented anonymous
signup-confirmation hook. The security audit now derives that check from
`pg_proc` instead of relying on a hand-maintained name list.

## 4. Production-only index

Production has `geegle_friend_requests_pending_pair_idx`, a non-unique duplicate
of the unique partial index `geegle_friend_requests_pending_pair` on the same
expression and predicate. It is not repository state and is not created by the
chain. It is harmless and was **not** dropped: dropping an index on a live shared
database is an unnecessary risk with no correctness benefit. The rehearsal
therefore accepts exactly this one structural difference and fails on any other.

## 5. Upgrade path

1. Owner authorizes the change and the maintenance window.
2. Take the Geegle-scoped backup (`scripts/run10/backup.sh`) and verify it by
   restoring into an isolated database (see `backup-restore.md`).
3. Apply `0001`–`0028` in order, one file per transaction, inserting each ledger
   row in the same transaction (`docs/run9/production-rollout.md` §5).
4. Validate counts, the function/RLS/grant audit
   (`scripts/run10/security-audit.sql`), and the compatibility gate against a
   fresh catalog (`scripts/run10/check-schema-compat.mjs`).
5. Deploy `release-attachment` only after `0024`/`0025` are applied.
6. Deploy the frontend only when the compatibility gate passes against the
   upgraded catalog. Against today's production catalog it fails with **45
   missing functions** (`docs/run10/run10-report.md` §5); the same frontend
   passes against the upgraded catalog.

The six legacy ledger rows are left in place. Unrelated tables, functions,
policies, accounts and billing are untouched; the rehearsal asserts their names
are unchanged.

## 6. Remaining risk

- Production's 22 unrelated tables and 8 functions are outside this scope and
  were only counted, never modified.
- `geegle-chat-attachments` must be provisioned before image messages work.
  Migrations do not create the bucket.
- The chain's `0009` deliberately purges copied forward text (production has one
  such row). This is documented, not a surprise.
- Production migration history uses a foreign six-row ledger. Do not run
  `supabase db push`; apply repository files explicitly.
