# Run 6.1A — production chat repair

Status: code ready for review. Production database rollout is prepared but **not applied**;
it needs the owner's backup confirmation, as required by the run instructions.

## 1. Root cause

`geegle_chat_send` on the production project (`oizdbkxnzwatytxcrvoo`, shared with one
other application) is still the 0008 version:

```
geegle_chat_send(p_conversation uuid, p_body text)
```

The Run 6 frontend always sends three arguments (`p_conversation`, `p_body`, `p_reply_to`),
so PostgREST answers `PGRST202` (function not found in schema cache) before the message is
ever inserted. The interface translates that to *"Chat is not available on this deployment
yet."* The mismatch is the whole of the reported symptom; the RPC body itself is fine.

The mismatch is a symptom of a wider drift: production's `supabase_migrations` history stops
at 0006, and migrations **0009, 0012 and 0015–0019 were never applied**. Verified directly
against the live schema:

| Expected | Production |
| --- | --- |
| `geegle_chat_send(uuid, text, uuid)` | only `(uuid, text)` |
| `geegle_conversation_pins`, `geegle_moderators`, `geegle_chat_mutes`, `geegle_moderation_actions` (0009) | missing |
| `geegle_presence` (0012) | missing |
| profile `alias`, `bio`, `avatar_path` (0015) | missing |
| reactions, saved messages, pins, receipts, typing, notifications, chat prefs, group invitations, server reports, deleted items (0016) | missing |
| library ratings/notes/queue/layouts/collections (0017) | missing |
| save snapshots + `geegle_game_saves.epoch` (0018) | missing |
| recovery cleanup (0019) | missing from the repo until this PR |

Basic conversations, messages, public chat, direct messages and groups use the older
functions that are present and only touch tables that exist. That is why plain chat can be
restored immediately, while reactions, receipts, typing, notifications and pins need the
schema rollout.

## 2. What this PR changes

1. **Backward-compatible send** (`src/lib/chat.ts`). `sendMessage` tries the three-argument
   call. If, and only if, PostgREST reports the legacy two-argument signature
   (`isLegacySendSignature`), it retries without `p_reply_to`, so a plain message still
   sends on the current production schema. A reply link is not persisted until 0016 is
   applied; nothing else is dropped or faked.
2. **Composer layout** (`src/components/Chat.tsx`). The textarea's flex container was not
   `flex-1`, so the input collapsed toward its content width and the send button crowded
   it. The row now grows, the reply preview sits above the input instead of beside it, and
   the composer no longer squeezes on narrow layouts.
3. **Recovered migration 0019** (`supabase/migrations/0019_geegle_recovery_cleanup.sql`)
   from the Run 4.3A checkpoint (`3fce7e7`), which PR #30 never integrated.
4. **Ordered rollout runner** (`scripts/qa/apply-run61-migrations.sh`): applies 0009–0019
   in dependency order, one transaction per file with `ON_ERROR_STOP=1`, after a read-only
   preflight and an explicit backup confirmation. It does not use `supabase db push`,
   because the untracked 0007/0008 history would make that replay 0001–0008.
5. **Regression test** (`tests/chat-send-compat.test.mjs`) — the fallback must match the
   legacy signature and must not swallow unrelated errors.

No RLS policy, grant, or authorization check is weakened. The fallback still runs the same
security-definer RPC as the caller; it only omits an optional argument that the old
function never had.

## 3. Required production database action

Merging and deploying the frontend restores **sending, reading, direct messages, groups and
public chat** on the current schema. It does **not** create the missing tables. To enable
reactions, receipts, typing, notifications, pins, saved messages, library customization and
save snapshots:

1. Take a backup (Dashboard → Database → Backups) or `pg_dump`.
2. Run, with the direct/session connection string:

   ```bash
   SUPABASE_DB_URL='postgresql://…' GEEGLE_BACKUP_CONFIRMED=1 \
     ./scripts/qa/apply-run61-migrations.sh
   ```

3. The script finishes with `notify pgrst, 'reload schema'` and prints the resulting RPC
   signatures and table list.
4. Run `scripts/qa/run4-chat-check.mjs` with two real accounts (it reads
   `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` from `.env.qa.local`).

This was **not applied by the coding agent**: the run instructions require owner approval
before modifying production, and no approval was available in the session.

Rollback: every migration is additive (`create table if not exists`, `add column if
not exists`, `create or replace`). Reverting a single file means dropping the objects it
created; do not drop `geegle_messages`, `geegle_conversations`, profiles, saves or any
existing table. A database-level restore point is the safer rollback.

## 4. Verification performed

- `npm run typecheck` — pass.
- `npm run lint` — pass (only the repository's existing warnings).
- `bun test tests` — pass; includes the new send-compatibility test.
- `npm run build` — pass.
- Live schema inspection through the read-only Supabase integration: migration history,
  RPC signatures, table list, RLS flags, and the deployed function bodies of
  `geegle_chat_send`, `geegle_chat_overview`, `geegle_chat_messages`,
  `geegle_chat_mark_read`.

Not verified (and not claimed):

- Two-account end-to-end chat on production. No test accounts or credentials are available
  in this environment, and creating accounts against production was not authorized.
- Applying 0009–0019. No database credential and no owner approval; also no local
  PostgreSQL server is available to dry-run the sequence.
- Reactions, pins, receipts and typing — these cannot work until the rollout above.
