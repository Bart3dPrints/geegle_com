# Run 10B.1 — social completion and private Realtime transport

Branch: `run10/social-completion` (worktree `.run10b`).
Base: `65ce54e2e7469e8af3040d2ef72ed9730acc47c8` (`origin/run9/complete`, PR #43).
Verified code candidate: `0cfbf04889e77d3376375fec5e9a7abdaa4c390f`. This
documentation-only commit follows it on the same branch; the delivery message
names the resulting branch head.

Status vocabulary: **VERIFIED**, **IMPLEMENTED BUT UNVERIFIED**, **FAILED**,
**BLOCKED**. Production Supabase (`oizdbkxnzwatytxcrvoo`) was not modified,
deployed to or re-verified. PR #43 was not merged.

## Result

| Check | Result |
| --- | --- |
| Raw WebSocket privacy probe (`scripts/qa/run10b1-realtime-probe.mjs`) | **42/42 SECURE, exit 0** (positive control sees a real table frame) |
| Forward removal + stale selection (`run10b1-privacy.mjs`) | **21/21 PASS, exit 0** |
| Private attachments (`run10b1-attachments.mjs`) | **21/21 PASS, exit 0** |
| Account and profile (`run10b1-accounts.mjs`) | **19/19 PASS, exit 0** |
| Chat and social edges (`run10b1-edges.mjs`) | **23/23 PASS, exit 0** |
| Existing 66-check acceptance (`run10b-social.mjs`) | **66/66 PASS, exit 0** |
| Presence suites (`tests/presence-identity.test.mjs`) | **6/6 PASS, exit 0** |
| Derivative-purge probe (`run10b-purge-probe.sql`) | **PASS + cleanup, exit 0** |
| Unit suite (`bun test tests`) | **473 pass, 1 skip, 0 fail** |
| TypeScript (`tsc --noEmit -p tsconfig.app.json`) | exit 0 |
| ESLint (every touched source file and new harness) | exit 0 |
| Production build (`vite build`, isolated env) | exit 0, 319.84 kB gzip entry |
| Migration manifest probes (all migrations) | **63/63 true** |
| Migration ledger | 28 rows, 28 distinct, max `0028` |

Exact commands, environment and log paths are in
[`verification.md`](verification.md). Requirement-by-requirement status is in
[`remaining-requirements.md`](remaining-requirements.md).

## The Realtime decision

The prior isolated experiment showed both failure modes of the old design:

- a `postgres_changes` subscription filtered by `user_id` delivered **zero**
  events, so the badge froze; and
- an unfiltered subscription delivered a **foreign account's notification row**.

Realtime 2.177.1 enforces RLS per row, but relying on that for private content
still streams rows to the browser, and the publication/`replica identity`
configuration is deployment state outside this repository. A client filter or a
callback that discards fields is not authorization.

Migration `0028_geegle_run10b1_realtime_privacy.sql` therefore removes **every**
`geegle_%` table from `supabase_realtime` (the probe requires
`pg_publication_tables` to contain none), and the client no longer subscribes to
`postgres_changes` anywhere. Updates arrive as authenticated, content-free hints:

- `geegle:notifications:<uid>` — payload `{at, id}` only;
- `geegle:social:<uid>` — payload `{at, id}` only, joined only by that account.

Every displayed message, member, receipt or relationship is re-read through the
same RLS-scoped RPC as first paint. RLS was not weakened. If a deployment has no
Realtime service, the polling backstops below still reconcile.

`scripts/qa/run10b1-realtime-probe.mjs` creates four disposable accounts, opens
the actual WebSocket, and inspects raw frames — not the rendered UI. It covers a
private DM between A and B with C outside it: message creation, edit, unsend,
moderation, membership removal, reactions, typing, receipts, friend requests,
friendships and notifications. It also opens malicious direct subscriptions to
the same topics and to a forged topic naming another account. Result: **42/42 SECURE, zero Geegle table frames, zero foreign rows**, 27–28 ms
hint latency, and every direct table read by C denied or empty. The probe first
publishes one disposable non-Geegle control table, requires a real
`postgres_changes` frame naming it, then drops it — so the listener is proven
capable of seeing a table payload before the negative checks run. It also reads
`pg_publication_tables` directly and fails if any `geegle_%` row is published.

## What else changed

### Forward removal

A forward is a deliberate copy **plus** a reference to the original. Removing the
original (author unsend or manager removal) unbinds the reference, so the embed
reports `forwarded.available=false` with no body or identity, while the copied
text that the forwarder deliberately sent remains. The privacy suite opens the
forwarded message in another authorized conversation, removes the original
through the real UI, and checks the server response and the DOM **without a
reload**. This is the documented, approved forwarding semantics; no new retention
path was introduced.

### Stale selection

`Chat.tsx` drops a selected conversation that the server reports as
`conversation_not_found`/`not_a_member`, or that disappears from an authorized
non-empty list. The privacy suite removes the reader from a group while the
thread is open: the content and selection clear with **zero further thread
loads**, no reload/remount, and unrelated conversations stay available. The edges
suite adds the account-switch and delayed-response cases: an in-flight older
thread response cannot restore the previous selection.

### Group members and private attachments

`0027` adds owner-only `geegle_chat_remove_member(uuid, uuid)` (authenticated
only; `anon`/`PUBLIC` revoked) and the chat has an inline confirm. A site manager
may remove a private picture as a **destruction** action without gaining the
ability to read the private conversation. The attachments suite uploads real
images in a DM and a group, renders the pixels in the recipient, cancels, refuses
oversize input, unsends as the author, removes as a manager, releases the object,
and confirms an unauthorized account cannot retrieve the signed URL (400). Public
chat remains text-only in both layers.

### Accounts and edges

The account suite covers alias, bio, avatar upload/reload/removal, username
display and change, session listing, account switching, preference isolation
(DND) and cross-account write refusal. The edges suite covers the server-enforced
one-hour edit limit, friend refusal/cancel, unblock, message reporting, manager
vs chat-moderator vs ordinary permissions, server-enforced mutes/restrictions,
mention notifications and per-category mute, offline/reconnect, simultaneous
sends, switching during a pending request, and group invitation refusal. Group
invitation **cancellation** is not implemented by the product; the suite records
it as a documented limitation rather than a pass.

### Migration coordination

Worker A keeps `0026_geegle_run10_function_privileges.sql`. This branch's social
integrity migration is `0027_geegle_run10_social_integrity.sql` (requires
`0026`), and the Realtime privacy migration is
`0028_geegle_run10b1_realtime_privacy.sql` (requires `0027`). The manifest,
dependencies, ledger and docs use those numbers. `0027` restores **anon execute
on `geegle_game_rating_summary()` only** — `0026` had revoked it with every other
`geegle_%` function, which made the signed-out library log a 401. It is aggregate,
non-personal data. All other new functions are `authenticated`/`service_role`
only, and the manifest asserts zero `PUBLIC` execute functions.

`0027` also preserves the derivative purge trigger, the removed-message backfill,
moderation reader permissions, the per-conversation acknowledgement advisory lock
and deterministic receipt insertion order.

### Performance (measured, not claimed instant)

`docs/run10/B/performance.log`, production build, 150-message history, 1366×768:

- visible thread, 20 s: 10 thread reads (2 s beat), 3 list reads (10 s beat),
  1 unread read, 19 other social/presence/typing reads;
- delivery latency for five messages: **p50 1601 ms, p95 1630 ms** — this is
  polling, not Realtime delivery;
- 10 messages sent in one second: 6 thread reads in the next 8 s and 10 unread
  reads (one per hint), no request storm;
- tab hidden for 20 s: **0** thread, list and unread reads;
- after loading 73 rows: 10 thread reads in 12 s (the 6 s full-range reconcile),
  still bounded by the loaded window.

The fast beat merges only the newest page; the 6 s beat reconciles the whole
loaded range only when more than 30 rows are loaded, so the cost grows with what
the reader actually loaded, not with total history. No loop grows with total
history.

## Limitations

| Item | Status | Detail |
| --- | --- | --- |
| Hosted/production Realtime isolation | **BLOCKED** | Proven only on the isolated QA stack. Production Supabase was not touched and no production migration was applied. Re-run the probe against the target project before relying on hints there. |
| Group invitation cancellation | **NOT SUPPORTED** | No product control or RPC exists. Documented, not counted as a pass. |
| Polling vs instant delivery | **VERIFIED limitation** | Chat updates are reconciled at 2 s; measured p50 1.6 s. Do not describe this as instant Realtime delivery. |
| Appearance/theme (worker D) | **NOT CHANGED** | The chat keeps the shared CSS variables and the 66-check layout/contrast coverage; no appearance code was added here. |
| Production schema/deploy | **BLOCKED** | Not authorized and not performed. |

## Integration instructions for worker A

1. Take this branch's `0027` and `0028` after your `0026`; do not renumber again.
   `0027` requires `0026`, `0028` requires `0027`.
2. Apply in order with `ON_ERROR_STOP=1`; then run
   `scripts/qa/run10b1-realtime-probe.mjs` and the migration manifest probes
   against the target project. `0028` must leave zero `geegle_%` tables in
   `supabase_realtime`.
3. Keep the client hint channels; do not reintroduce `postgres_changes` for any
   `geegle_%` table.
4. The rating-summary anon grant is intentional; keep it when reconciling `0026`.
5. Run `run10b1-{privacy,attachments,accounts,edges}.mjs` and the 66-check suite
   against the integrated build. Evidence from this branch is in
   `docs/run10/B/*.log`.

## Prior Run 10B fixes preserved

Public-chat-first, own-right/other-left geometry, fixed-height panel with internal
scrolling, header/composer visibility, server-authoritative unread counts,
presence heartbeat ordering, loaded-history reconciliation, removed-message
privacy across replies/saved/pinned/notifications, concurrent acknowledgement
deadlock repair, manager moderation history, account-switch isolation, upward
message menu and public text-only. The 66-check suite still covers them.

## Evidence

| File | Contents |
| --- | --- |
| `docs/run10/B/realtime-probe-after.log` | 37/37 SECURE raw WebSocket probe |
| `docs/run10/B/privacy-browser.log` | 21/21 forward removal and stale selection |
| `docs/run10/B/attachments-browser.log` | 21/21 private upload workflow |
| `docs/run10/B/accounts-browser.log` | 19/19 account/profile |
| `docs/run10/B/edges-browser.log` | 23/23 edges and moderation |
| `docs/run10/B/performance.log` | measured request counts and latency |
| `docs/run10/B/browser-acceptance.log` | 66/66 existing acceptance |
| `docs/run10/B/presence-suites.log` | 6/6 presence |
| `docs/run10/B/derivative-purge.log` | purge probe |
| `docs/run10/B/grants.log` | anon/auth/moderator/manager/service grants, zero published tables |
