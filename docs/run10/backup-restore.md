# Run 10 — Geegle-scoped backup, restore and rollback

Tools live in `scripts/run10/` and write outside Git. They never drop a role, a
schema or an unrelated table, and they never use `supabase db reset` or a
project-wide `pg_restore`.

| File | Purpose |
|---|---|
| `fingerprint.sql` | Canonical Geegle-scoped fingerprint (data, functions, grants, RLS, triggers, constraints, indexes, sequences, realtime, ledger, storage metadata, unrelated object names) |
| `backup.sh` | Writes a backup directory for one database |
| `restore.sh` | Restores a backup into an existing database, `--replace` only Geegle objects, then proves the fingerprint matches |
| `storage-backup.mjs` | Backs up and restores the bytes of every `geegle-*` storage object |
| `storage-rehearsal.sh` | Uploads a probe, backs it up, deletes it, restores it and compares bytes |
| `rehearsal.sh` | Full migration matrix, backup/restore and rollback rehearsal |

## Backup

```bash
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
DB_CONTAINER=<container> BACKUP_DIR=/secure/geegle-backups \
  bash scripts/run10/backup.sh <database> "/secure/geegle-backups/$STAMP"
```

Captured:

- `public.geegle_*` table definitions, constraints, indexes, triggers, policies
  and table/sequence grants (`schema.sql`);
- all rows (`data.sql`, no trigger disabling in the dump);
- function definitions with owner and exact grants (`functions.sql`);
- realtime publication membership **with column lists** (`realtime.tsv`,
  `realtime.sql`);
- policies, triggers, sequences, ledger and storage metadata (`*.tsv`);
- storage object bytes for every `geegle-*` bucket when `STORAGE_URL` and
  `SERVICE_KEY` are set (`storage/`, `storage-manifest.json`);
- `fingerprint.txt` and `MANIFEST` with SHA-256 hashes and counts.

The service key is read from the environment and is never written to disk.

## Restore / rollback

```bash
docker exec -i <container> psql -U postgres -d <database> -c \
  "create database geegle_restore template template0"

DB_CONTAINER=<container> STORAGE_URL=... SERVICE_KEY=... \
  bash scripts/run10/restore.sh geegle_restore /secure/geegle-backups/<stamp> --replace
```

Restore order is functions → tables → data → migration ledger → realtime
membership, because table
definitions carry triggers and policies that name functions. Function bodies are
created with `check_function_bodies = off` while the tables do not yet exist;
data is copied with `session_replication_role = replica` so foreign keys do not
depend on dump order and audit triggers cannot rewrite restored values.

Before dropping anything, `restore.sh` refuses when a non-Geegle view, policy,
trigger or foreign key depends on a Geegle object. Only `public.geegle_*` objects
are dropped.

The migration ledger is restored for the Run 10 numbering range (`0001`–`0099`)
only: rows in that range that the backup does not contain are removed, rows it
does contain are re-inserted. Without this, rollback after a migration that
committed its ledger row could never reproduce the fingerprint. Rows outside
the range belong to the hosting platform or the unrelated application and are
never touched. After restoring, the script re-computes the fingerprint and fails
on any difference.

## Verified in this run

`bash scripts/run10/rehearsal.sh` — **15/15 checks, exit 0**, against the
isolated Docker stack (`supabase_db_geegle-run8-qa`):

```
PASS  clean chain applied 26 migrations
PASS  production-shaped chain applied 26 migrations
PASS  fixture carries existing users (30) and messages (33)
PASS  row counts preserved across the chain
PASS  six legacy ledger rows survive
PASS  the chain records 26 ledger rows
PASS  clean and upgraded schemas are identical apart from the documented production-only index
PASS  geegle-scoped backup written
PASS  restore reproduces the backup fingerprint
PASS  failing migration returned a non-zero status
PASS  failing migration left no partial change
PASS  defective migration applied and committed
PASS  the committed defect really changed the database
PASS  rollback restored the original state after a committed defect (the defect wrote its ledger row)
PASS  unrelated object names unchanged in the fixture
```

`bash scripts/run10/storage-rehearsal.sh` — **8/8 checks, exit 0**: probe
uploaded, backed up byte-for-byte, deleted (download 400), restored, bytes
identical, manifest records it, probe cleaned up.

## Known limits

- The rehearsal is a Docker fixture, not production. It reproduces production's
  pre-0009 shape from read-only introspection; it cannot prove the live shared
  database's exact current contents.
- Storage contents were rehearsed locally. A production backup must supply the
  project's service key to the tool; do not paste it into a shell history.
- Backups are not encrypted by the tool. Store them in an access-controlled
  location and delete them after the rollback window.
