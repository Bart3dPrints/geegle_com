# Run 10B.1 — verification record

All commands were run from the `.run10b` worktree on the isolated QA stack
`geegle-run8-qa` (Kong `http://127.0.0.1:58321`, Postgres `:58322`) with a
production build served at `http://127.0.0.1:4319`. Disposable accounts only.
Production Supabase `oizdbkxnzwatytxcrvoo` was not contacted or modified.

Verified code candidate: `0cfbf04889e77d3376375fec5e9a7abdaa4c390f`. The
documentation-only commit that records this line is the branch head in the
delivery message.

## Commands and outcomes

| Command | Outcome |
| --- | --- |
| `node scripts/qa/run10b1-realtime-probe.mjs` | **42/42 SECURE, exit 0**; positive control observed a real table frame; zero Geegle table frames; direct reads denied/empty |
| `node scripts/qa/run10b1-privacy.mjs http://127.0.0.1:4319` | **21/21 PASS, exit 0** |
| `node scripts/qa/run10b1-attachments.mjs http://127.0.0.1:4319` | **21/21 PASS, exit 0** |
| `node scripts/qa/run10b1-accounts.mjs http://127.0.0.1:4319` | **19/19 PASS, exit 0** |
| `node scripts/qa/run10b1-edges.mjs http://127.0.0.1:4319` | **23/23 PASS, exit 0** |
| `node scripts/qa/run10b-social.mjs http://127.0.0.1:4319` | **66/66 PASS, exit 0**; known library 401s = **0** |
| `bun test tests` | **473 pass, 1 skip, 0 fail**; 474 tests, 68 files, 8,088 assertions, exit 0 |
| `bun test tests/presence-identity.test.mjs` | **6/6 PASS, exit 0** |
| `npx tsc --noEmit -p tsconfig.app.json` | exit 0 |
| `npx eslint <touched sources and all new harnesses>` | exit 0 |
| `vite build --outDir dist-qa --emptyOutDir` (isolated env) | exit 0; `index-XGC7qEAL.js` 1,143.84 kB / **319.84 kB gzip** |
| `docker exec … psql < scripts/qa/run10b-purge-probe.sql` | 3 PASS + cleanup, exit 0 |
| Migration manifest, all 63 probes | **63/63 true** (`migration-manifest.log`) |
| Migration ledger | 28 rows, 28 distinct, max `0028` |

## Migration application

Applied in order with `ON_ERROR_STOP=1` on the isolated stack:

```
0024_geegle_run81_attachment_release_worker.sql
0025_geegle_run82_attachment_hardening.sql
0026_geegle_run10_function_privileges.sql      # worker A, unchanged
0027_geegle_run10_social_integrity.sql         # this branch
0028_geegle_run10b1_realtime_privacy.sql       # this branch
```

`0028` is idempotent. Final post-check output:

```
post-check ok: no Geegle table is published to Realtime
post-check ok: private notification hint trigger installed
post-check ok: private social hint triggers installed
```

Publication membership was audited after the final `0028` application and again
after the 42-check probe: **0** `geegle_%` tables in `supabase_realtime`.

One earlier check found 11 Geegle tables back in the publication (a pre-existing
local fixture from outside this branch's migration list had re-added them). The
manifest probe caught it; `0028` was re-applied and the final state is zero. This
is recorded because it shows the check is not vacuous.

## Realtime transport evidence

`realtime-probe-after.log` — A and B share a private DM, C is not a participant.
Both the application's ordinary subscriptions and malicious direct subscriptions
were opened, and raw WebSocket frames were inspected (not rendered UI). A
disposable non-Geegle control table is published, inserted into, and must arrive
as a real `postgres_changes` frame before the negative checks, so a listener that
cannot see table frames fails instead of reporting SECURE:

- zero `postgres_changes` table frames for messages, conversations, members,
  reactions, receipts, typing, notifications, friend requests or friendships;
- content-free `{at, id}` hints at `geegle:notifications:<uid>` and
  `geegle:social:<uid>`; 27–28 ms observed hint latency;
- C refused or returned zero foreign rows on every direct read;
- forged topic naming another account refused;
- expired and switched sessions covered.

## Performance evidence

`performance.log` (production build, 150-message history):

```
Visible 20s: 10 thread reads, 3 list reads, 1 unread read, 19 other
Delivery p50 1601 ms / p95 1630 ms (polling, not instant delivery)
10-message burst: 6 thread reads / 8s, 10 unread reads
Hidden 20s: 0 thread, 0 list, 0 unread
73 loaded rows: 10 thread reads / 12s
```

## Skips and limitations

- One unit test is skipped (pre-existing; unchanged by this branch).
- Group invitation **cancellation** has no product control or RPC; recorded as
  NOT SUPPORTED in `remaining-requirements.md` and not counted as a pass.
- Hosted/production Realtime isolation is **BLOCKED**: only the isolated stack
  was tested. Production was not deployed to or migrated.
- The audit found that a failing `reconcileThread` could clear a newly selected
  conversation; the ticket guard is now checked after every await in that path,
  and the 2 s fast beat no longer stacks overlapping reads. This specific
  reconcile-failure race is **IMPLEMENTED BUT UNVERIFIED** by a browser test; the
  existing delayed-response test covers the `loadThread` path.
- The one-hour edit limit was exercised by an aged row inserted as the service
  role, because the schema forbids backdating `created_at`; the authenticated
  edit RPC is the code under test and returned `edit_window_expired`.

## Fix made during verification

`0026` revoked anon execute on every `geegle_%` function. The signed-out library
reads the aggregate rating summary, so it logged one 401 per load (the previously
"known, ignored" noise). `0027` restores execute on
`geegle_game_rating_summary()` only. The 66-check run now reports
`known library 401s (same URL, deduped): 0`.

The manifest's 0021 probes referred to a non-existent `geegle_chat_messages`
table; they now point at `geegle_messages`, where the attachment columns live. The
0026 anon allowlist now names the rating summary explicitly.
