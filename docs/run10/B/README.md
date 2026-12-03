# Run 10B — chat, notifications, friends, accounts and moderation

Branch: `run10/social-completion` (worktree `.run10b`)
Base: `4777493` — the recovered local head that merges `main` (Run 9.1 / PR #44)
into the Run 9 branch. `run10/shared-base` did not exist on the remote, so this
branch starts from that recovered head; PR #44 and the Run 9 work are preserved.

Code checkpoints on this branch:

| Commit | Contents |
| --- | --- |
| `5151db7` | Chat delivery, presence and notification count fixes |
| `5e1ec3d` | Migration 0026 (derivative purge, manager moderation reads), manifest and migration test |
| final commit | Two-account harness, purge probe, presence log, browser log, screenshots, this report, manifest-test generalisation |

Status vocabulary: **VERIFIED**, **IMPLEMENTED BUT UNVERIFIED**, **BLOCKED**,
**FAILED**. Production (`oizdbkxnzwatytxcrvoo`) was not modified, deployed to or
re-verified. No merge was performed.

## Result

| Check | Result |
| --- | --- |
| Two-account browser acceptance (`scripts/qa/run10b-social.mjs`) | **54/54 PASS, exit 0** |
| Six previously skipped presence suites | **6/6 PASS, exit 0** |
| Migration 0026 derivative-purge probe | **3/3 PASS + cleanup, exit 0** |
| Unit suite | **456 pass, 1 skip, 0 fail** (457 tests, 65 files, 8,088 assertions) |
| TypeScript (`tsc --noEmit -p tsconfig.app.json`) | exit 0 |
| ESLint on every touched source file and the harness | exit 0 |
| Production build (`vite build`, isolated env) | exit 0, entry 1,142.70 kB / 319.34 kB gzip |

The browser run is two independent Chromium contexts with two disposable
accounts, signed in through the real dialog. Every delivery claim is observed in
the *other* browser's DOM, never inferred from a database write.

## What was wrong and what changed

### 1. The badge froze because filtered Realtime delivered nothing

Measured on the isolated stack: a `postgres_changes` subscription with a
`user_id=eq.…` filter delivered **0 of 3** inserts, while the same inserts on an
unfiltered channel delivered all 3, on both UUID and text columns. The old
notification channel used a filter and therefore never fired, so the badge kept
whatever the first read returned — the reported "3 unread, badge says 2".

The same build delivered a foreign account's notification row on an unfiltered
channel, and private channels returned `CHANNEL_ERROR`. Streaming private
notification bodies is therefore not a safe substitute.

Notifications now reconcile **the server counter** (the same number the panel
shows): a 15-second poll while visible, plus visibility/focus/online events, plus
event hints from chat and social subscriptions. `refreshNotificationsNow()` is
called when a message or relationship event arrives. Marking read re-reads the
server count instead of decrementing a local number, so a message that lands
mid-operation cannot be swallowed.

### 2. Signed-in presence showed a dash, and a socket hiccup showed a grey dot

Two ordering bugs in `useSocialPresence`:

- the first heartbeat ran **after** the join retry loop, so a slow or absent
  Realtime service showed a dash for up to ~33 s even though the count is
  server-verified and needs no socket;
- a `CHANNEL_ERROR`/`CLOSED` called `unavailable()` immediately, wiping a count
  that was still inside its liveness window.

The heartbeat now runs before joining, a socket failure keeps the last verified
count inside `STALE_MS` and re-verifies, and only a failed heartbeat marks
presence unavailable. A newly accepted friendship calls `refreshPresenceNow()`
so the friend turns green immediately instead of after the next 40-second beat.

### 3. Messages and requests that landed during subscribe were lost

Chat and social channels read once, then subscribed. Anything inserted between
those two steps was invisible until an unrelated event. Both channels now
reconcile on `SUBSCRIBED`, including after a reconnect.

### 4. A bottom-row message menu was clipped

The menu always opened downward. At the bottom of the thread it was clipped by
the scroll surface and composer. It measures at open time and opens upward when
there is more room above (observed: `placement=up`, inside the viewport).

### 5. Managers could remove a message but not see the panel or the audit entry

The moderation panel was gated to `moderator` only; the queue/history RPCs
authorized only the older chat-moderator role. Managers now open the panel
(`moderator || manager`) and the read functions accept either role. **Action
buttons remain moderator-only**; managers use their own removal path and must
not inherit mute/dismiss. The required reason is recorded and displayed
(observed in the history: `remove_message · … — abusive content - run10b`).

### 6. Removed messages left their content in derived rows

Author unsend deleted saved entries, pins and reactions; moderator removal did
not. Notification rows kept a 280-character preview in `body`, and migration
0020 grants the owner SELECT on that table for Realtime, so the text stayed
readable through the Data API after removal. Migration 0026 adds one purge path
(a trigger on the transition to `unsent_at`/`moderated_at`) used by every
removal route, revokes direct execution, and backfills rows removed earlier.

### 7. Public chat uploads

Public uploads were already disabled in both layers and remain so: the attach
control is not rendered when `selected.kind === 'public'`, and
`geegle_chat_send_image` raises `images_not_allowed` for the public room before
touching storage. The browser run calls the RPC directly and receives 400.

## Verification

Commands were run from `.run10b` against the isolated stack
`geegle-run8-qa` (Kong `http://127.0.0.1:58321`, Postgres `:58322`); the app was
served at `http://127.0.0.1:4319`.

```
node scripts/qa/run10b-social.mjs http://127.0.0.1:4319   # 54/54, exit 0
bun test tests/presence-identity.test.mjs                 # 6/6, exit 0
bun test tests                                            # 456 pass, 1 skip, 0 fail
npx tsc --noEmit -p tsconfig.app.json                     # exit 0
npx eslint <touched files> scripts/qa/run10b-social.mjs   # exit 0
vite build --outDir dist-qa                               # exit 0
docker exec -i supabase_db_geegle-run8-qa psql … < scripts/qa/run10b-purge-probe.sql
```

The browser suite covers, in order: both accounts authenticate; real-dialog
sign-in in two contexts; empty notification baseline; live presence (no grey dot
or dash) and a real visitor count; friend search → request → accept → online
indicator; public send and live delivery; public upload refusal; own-right /
other-left geometry; live reply; DM open; reload session recovery; three DM
sends; badge = header = server unread; one mark-read decrements both; deep link
to the named conversation; conversation read clears only its notifications;
Seen receipt; live edit and edited marker; unsend removes the text; live typing;
live reaction; delete-for-me isolation; saved and pinned lists; reply original
text; **removed original exposes nothing through reply, saved or pinned
surfaces**; group create and invite accept; ordinary account refused manager
RPC; block unfriends and refuses new contact; explicit manager grant; live
manager removal with reason; moderation history retains the reason; account
switch leaves no messages, notifications or conversations from the previous
account; 1366×768, 1024×600 and 390×844 layouts keep header/composer visible
with internal scrolling; the last message menu opens upward inside the viewport;
no uncaught page errors and no failed API calls.

Evidence:

| File | Contents |
| --- | --- |
| `docs/run10/B/browser-acceptance.log` | 54/54 PASS, exit 0, 2026-12-03 22:10 UTC |
| `docs/run10/B/presence-suites.log` | 6/6 PASS, exit 0 |
| `docs/run10/B/derivative-purge.log` | normal edit keeps rows; author unsend purges; moderator removal purges; cleanup |
| `docs/evidence/run10b/chat-desktop.png` | chat at 1366×768 |
| `docs/evidence/run10b/chat-mobile.png` | chat at 390×844 |
| `scripts/qa/run10b-social.mjs` | the 54-check harness |
| `scripts/qa/run10b-purge-probe.sql` | disposable SQL probe for migration 0026 |

The only ignored console noise is five 401s on the same pre-existing URL,
`/rest/v1/rpc/geegle_game_rating_summary`; the harness deduplicates them, and any
other 4xx/5xx fails the run.

## Requirement status

| Requirement | Status | Evidence |
| --- | --- | --- |
| Public chat is the first chat surface | VERIFIED | Sending without choosing a conversation reaches the public thread and the second browser live |
| Own messages right, others' left | VERIFIED | Measured against the thread midpoint in both browsers |
| Fixed-height panel with internal scrolling; header and composer always visible | VERIFIED | 1366×768, 1024×600, 390×844: `composer=true`, `title=true`, `pageOverflow=0`, `innerScroll=true` |
| Message menus stay inside the viewport | VERIFIED | Bottom message: `placement=up`, y=183, h=294 |
| No placeholder for an unsent message | VERIFIED | Recipient's text is gone from the DOM; the client renders no unsent bubble (only a moderator placeholder for moderated rows, as intended) |
| No content leak through replies | VERIFIED | Reply to a message that is then unsent shows `data-reply-to="unavailable"` and no original text or identity |
| No content leak through saved/pinned lists | VERIFIED | Server lists no longer return the removed message; the 0026 probe confirms the rows are deleted |
| No content leak through forwards | IMPLEMENTED BUT UNVERIFIED | A forward is a deliberate copy; when its original is removed the embed reports `Original message is no longer available`, and the client drops identity/body even from a malformed server payload. This exact path was not exercised end-to-end |
| Unread count agrees across panel, header, tab badge and server | VERIFIED | `header=4 badge=4 server=4`; marking one read → `header=3 badge=3`; conversation read clears only its rows (`badge=1`, `messageUnread=0`) |
| No previous account's data after switching | VERIFIED | `messages=0 leaked=0`, `conversations=1` for the switched-to account |
| Signed-in account shows live presence, not a grey dot or dash | VERIFIED | `dot=live`; visitor count ≥ 2 with both accounts signed in |
| Six previously skipped presence suites | VERIFIED | `tests/presence-identity.test.mjs` 6/6 |
| Public chat uploads stay disabled | VERIFIED | UI omits the attach control; direct RPC returns 400 `images_not_allowed` |
| Manager moderation UI and audit history | VERIFIED | Manager opens the panel, removes a public message live, and the history retains the required reason; ordinary account gets 400 |
| Chat/message features: reply, edit, unsend, typing, reaction, delete-for-me, save, pin, groups, block | VERIFIED | Each observed in the other browser or in the server list during the 54-check run |
| Migration 0026 applied and probed | VERIFIED on the isolated stack only | Applied with `ON_ERROR_STOP=1`; probe passes; manifest probes exist |
| Migration 0026 applied to production | BLOCKED | Not authorized; production untouched |
| Private Realtime payload isolation | BLOCKED | Filtered events = 0; unfiltered stream delivered a foreign row; private channels returned `CHANNEL_ERROR`. Notifications no longer depend on Realtime; chat/social events are invalidation hints and displayed data is re-read through RLS-scoped RPCs. Production isolation is unverified |
| Appearance settings (worker D) | NOT CHANGED | This branch adds no appearance code; chat continues to use the shared CSS variables. Coordinate the final visual pass with worker D |

## Migration 0026 — coordination with worker A

File: `supabase/migrations/0026_geegle_run10_social_integrity.sql`.
Number `0026` was free on the recovered base (highest existing was `0025`).

- Requires `0025`; manifest entry is in `scripts/qa/migration-manifest.json`
  with owner `Run 10B` and three probes (trigger, purge function, moderation
  reader function).
- Idempotent: `create or replace`, `drop trigger if exists`, backfill deletes.
- Adds `geegle_notifications_message_idx`, `geegle_purge_message_derivatives`,
  its trigger `geegle_messages_derivative_purge`, and redefines
  `geegle_mod_queue`, `geegle_mod_history` and `geegle_require_moderation_reader`
  to accept moderator or manager.
- The backfill permanently deletes saved, pinned, reaction and notification rows
  that point at already-removed messages. That is the intended repair, not a
  reversible step.
- **Renumbering:** if another branch has already pushed a `0026` by the time this
  is merged, rename this file and its version to the next free number, update its
  `version` and `file` fields in the manifest, and keep the owner. Do not edit
  any migration already applied in production.
- The manifest test no longer pins the newest migration to Run 10B: it requires
  every entry to name an owner and requires Run 10B's entry to remain present,
  so the next run only appends a row.

Apply locally after `0025`:

```sh
docker exec -i supabase_db_geegle-run8-qa psql -U postgres -d postgres \
  -v ON_ERROR_STOP=1 < supabase/migrations/0026_geegle_run10_social_integrity.sql
```

## Integration for worker A

1. Merge `run10/social-completion` into the shared base; do not squash away the
   two code checkpoints, and do not overwrite other workers' files.
2. No dependency, lockfile or build-config changes are included.
3. Apply migration `0026` after `0025` (renumber first if needed; see above),
   then run the three manifest probes.
4. Rebuild with the deployment environment and run:
   `bun test tests`, `npx tsc --noEmit -p tsconfig.app.json`, ESLint, and the
   two-account harness against a fresh build. The harness refuses production
   and needs `.env.qa.local` with the isolated stack keys.
5. Keep public chat text-only. Do not re-enable the public attach control.
6. Do not auto-merge this branch. Open the consolidated release PR for review.

## Reproduce

```sh
cd .run10b
bun install
bun test tests                                   # 456 pass, 1 skip, 0 fail
npx tsc --noEmit -p tsconfig.app.json
npx eslint src/App.tsx src/components/Chat.tsx src/components/Friends.tsx \
  src/components/Notifications.tsx src/hooks/useSocialPresence.ts \
  src/lib/chat.ts src/lib/friends.ts src/lib/notifications.ts \
  scripts/qa/run10b-social.mjs
VITE_SUPABASE_URL=http://127.0.0.1:58321 \
VITE_SUPABASE_ANON_KEY=<isolated anon key> \
  npx vite build --outDir dist-qa --emptyOutDir
npx vite preview --outDir dist-qa --host 127.0.0.1 --port 4319
node scripts/qa/run10b-social.mjs http://127.0.0.1:4319
bun test tests/presence-identity.test.mjs
docker exec -i supabase_db_geegle-run8-qa psql -U postgres -d postgres \
  -v ON_ERROR_STOP=1 -q < scripts/qa/run10b-purge-probe.sql
```

The harness creates disposable accounts `<label><timestamp>@users.geegle.internal`
in the isolated QA stack only and refuses any URL containing the production
project ref.

## Limitations and blocked work

- **Private Realtime isolation is not verified, and the local stack failed it.**
  Filtered `postgres_changes` delivered zero events; an unfiltered channel
  delivered another account's row; private channels returned `CHANNEL_ERROR`.
  This is a stack limitation, not a claim that production leaks. Notifications
  were deliberately moved off Realtime; chat and social channels are used as
  refresh hints and all displayed content comes from RLS-scoped RPCs. Production
  behaviour needs the hosted environment to confirm.
- **Production was not touched.** Migration 0026 is not applied to
  `oizdbkxnzwatytxcrvoo`; the production schema is pre-0009 and needs the full
  approved chain, not just 0026.
- **Forwarded copies are copies.** A forward keeps its own body; removing the
  original updates the embed to "Original message is no longer available" but
  does not retract an already-sent copy. That is normal chat semantics and is
  called out rather than hidden.
- **Public uploads are intentionally unavailable**, so no upload path is tested.
- The QA stack accumulates disposable test accounts; visitor counts include
  them. The harness only requires the count to be a real number ≥ 2 and both
  test accounts to count.
- Screenshots were captured at the code checkpoint; the harness and report
  changed afterwards, but no application source did.
