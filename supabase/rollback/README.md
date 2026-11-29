# Rollback and recovery policy

Geegle's chat migrations after `0008` are **not purely additive**: `0009` zeroes
the stored copies of forwarded message bodies, and `0011` narrows a table grant
so the forward pointer cannot be read directly. Those transformations cannot be
undone from the database alone.

Because of that, recovery is a **forward fix**, not a schema downgrade.

## Why the old rollbacks were wrong

The first drafts of the `0009` and `0010` rollbacks dropped the objects they
added (`geegle_conversation_pins`, `geegle_chat_mutes`, the moderation tables,
`geegle_pair_lock`) while leaving the replacement function bodies in place. Those
bodies reference the dropped objects, so after the rollback every chat read and
send failed with `relation … does not exist`. A rollback that leaves the
application unusable is not a rollback.

## What the scripts in this directory do now

| Script | Behaviour |
| --- | --- |
| `0009_…_rollback.sql` | Keeps the tables and the secure functions. Removes nothing that a live function depends on. Reports what a true downgrade would cost. |
| `0010_…_rollback.sql` | Keeps the pair lock and the locked function bodies. A true downgrade restores a known race between block and accept. |
| `0011_…_rollback.sql` | Refuses to restore the metadata leak. Re-asserts the masking function instead. |
| `0012_…_rollback.sql` | Keeps server-side presence; dropping it would break the visitor counter while the deployed client still calls the RPC. |

Each script is safe to run on the current schema and leaves every chat, friend
and presence path working. They are recovery *guards*, not historical replays.

## Irreversible transformations

`0009` destroyed data by design. Recording it here is the point:

1. **Forwarded message bodies were emptied.** A forward used to store a copy of
   the source text. `0009` set `body = ''` on every row with `forwarded_from`
   and left only the reference. The original words still exist in the source
   message, but the copies are gone. A downgrade cannot recreate them.
2. **Reported and muted conversations may have had text removed.** Moderator
   removal clears `body`; restoration is only possible from a backup taken
   before the removal.
3. **Narrowed grants cannot be widened safely.** Re-granting table-level `SELECT`
   on `geegle_messages` would re-expose the forward pointer.

## Requirements before any recovery on production

- Take a full logical backup (`pg_dump`) **before** applying `0009`–`0012`, and
  verify the dump restores into a scratch database.
- Record the applied migration versions (`supabase_migrations.schema_migrations`).
- Rehearse the sequence against the isolated project first.
- A restore from backup always needs owner approval and a maintenance window;
  it discards any messages written after the dump.

## Recovering without a backup

Forward-fix only: apply the next migration, keep the secure functions, and
accept that emptied forward copies stay empty. This is the documented, supported
path and the one to prefer.
