# Run 10B — chat, notifications, friends, accounts and moderation

Branch: `run10/social-completion` (worktree `.run10b`)
Base: `4777493` — the recovered local head that merges `main` (Run 9.1 / PR #44)
into the Run 9 branch. `run10/shared-base` did not exist on the remote, so this
branch starts from that recovered head; PR #44 and the Run 9 work are preserved.

Checkpoints:

| Commit | Contents |
| --- | --- |
| `5151db7` | Chat delivery, presence and notification count fixes |
| `5e1ec3d` | Migration 0026 (derivative purge, manager moderation reads), manifest and migration test |
| `d34ff0a` | Two-account harness, purge probe, logs, screenshots and report |
| audit-fix commit | Live removal reconciliation, receipt deadlock fix, heartbeat retry, stricter evidence; exact head is given in the delivery message |

Status vocabulary: **VERIFIED**, **IMPLEMENTED BUT UNVERIFIED**, **BLOCKED**,
**FAILED**. Production (`oizdbkxnzwatytxcrvoo`) was not modified, deployed to or
re-verified. No merge was performed.

## Result

| Check | Result |
| --- | --- |
| Two-account browser acceptance (`scripts/qa/run10b-social.mjs`) | **66/66 PASS, exit 0** |
| Six previously skipped presence suites | **6/6 PASS, exit 0** |
| Migration 0026 derivative-purge probe | **3/3 PASS + cleanup, exit 0** |
| Unit suite | **461 pass, 1 skip, 0 fail** (462 tests, 66 files, 8,088 assertions) |
| TypeScript (`tsc --noEmit -p tsconfig.app.json`) | exit 0 |
| ESLint on every touched source file and the harness | exit 0 |
| Production build (`vite build`, isolated env) | exit 0, entry ~1.14 MB / 319 kB gzip |

The browser run uses two primary independent Chromium contexts plus a third for
the isolated manager, and four disposable accounts (two participants, a manager,
and a fresh account for the switch test). Both participants sign in through the
real dialog; every delivery claim is observed in the *other* browser's DOM,
never inferred from a database write.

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
called only for message/relationship events, not typing or receipts. Marking
read re-reads the server count instead of decrementing a local number, so a
message that lands mid-operation cannot be swallowed.

The notification list is now **server-authoritative**. It used to union the new
page into the loaded rows, which kept a purged message's preview on screen and
left the badge disagreeing with the list in the other direction. A row that
arrives during a request is picked up by the next event or the 15-second
reconciliation. Overlapping refreshes carry a ticket, so a slower earlier
response cannot overwrite a newer list or reset its unread marker.

### 2. Signed-in presence showed a dash, and a socket hiccup showed a grey dot

Two ordering bugs in `useSocialPresence`:

- the first heartbeat ran **after** the join retry loop, so a slow or absent
  Realtime service showed a dash for up to ~33 s even though the count is
  server-verified and needs no socket;
- a `CHANNEL_ERROR`/`CLOSED` called `unavailable()` immediately, wiping a count
  that was still inside its liveness window.

The heartbeat now runs before joining; a socket failure keeps the last verified
count inside `STALE_MS` and re-verifies; a single failed REST ping keeps the
verified count and retries in 2.5 s (up to three quick attempts) instead of
flashing a dash; only an expired window or repeated failure marks presence
unavailable. A newly accepted friendship calls `refreshPresenceNow()` so the
friend turns green immediately instead of after the next 40-second beat.

### 3. Messages and requests that landed during subscribe were lost

Chat and social channels read once, then subscribed. Anything inserted between
those two steps was invisible until an unrelated event. Both channels now
reconcile on `SUBSCRIBED`, including after a reconnect.

### 4. Removed text survived on already-loaded surfaces

This was the privacy hole the first audit caught. A message removed while the
reader was scrolled up, or while a saved/pinned/notification panel was open,
stayed readable because those surfaces only re-read when they opened (the chat
only loaded at the bottom; the saved/pinned pickers loaded once; the
notification list unioned old rows).

Removal now reconciles every loaded surface on message events, with a
10-second backstop while the chat is actually visible:

- the chat patches the removed row and every reply/forward embed that pointed at
  it, then also re-reads the open thread from the server on message events,
  preserving the reader's scroll position and every already-loaded older page;
- a **10-second backstop** re-reads the open thread, saved picker and pinned
  picker while chat is visible, because a row that becomes unsent can disappear
  from the subscriber's visible set and its event never arrives. It pauses when
  the document is hidden or the thread has no layout box, and a selection that
  is no longer readable or listed is dropped instead of polled;
- saved and pinned pickers refresh on message changes and on that backstop;
- the notification panel replaces its list from the server instead of merging.

The browser run now proves this **without a reload**: the recipient is scrolled
up when the author unsends; the text and the quoted reply both disappear, an
open saved list drops the row, and an open notification centre drops the preview.
Migration 0026 deletes the underlying rows as well.

### 5. Concurrent DM acknowledgements deadlocked

The new reconciliation exposed a real concurrency bug in
`geegle_chat_acknowledge`: when both members opened the thread, two
`INSERT … ON CONFLICT` statements locked the same receipt rows in different
orders and Postgres aborted one with `40P01` (HTTP 500). Migration 0026 now
serializes acknowledgements per conversation with a transaction-scoped advisory
lock and inserts in message-id order; different conversations still run in
parallel. The harness fires 16 concurrent acknowledgements from both accounts and
requires all 200s.

### 6. A bottom-row message menu was clipped

The menu always opened downward. At the bottom of the thread it was clipped by
the scroll surface and composer. It measures at open time and opens upward when
there is more room above; the threshold (320 px) is now above the measured menu
height (~294 px), which the old 288 px threshold was not. Observed:
`placement=up`, inside the viewport.

### 7. Managers could remove a message but not see the panel or the audit entry

The moderation panel was gated to `moderator` only; the queue/history RPCs
authorized only the older chat-moderator role. Managers now open the panel
(`moderator || manager`) and the read functions accept either role. **Action
buttons remain moderator-only**; managers use their own removal path and must
not inherit mute/dismiss. The required reason is recorded and displayed
(observed in the history: `remove_message · … — abusive content - run10b`).

### 8. Removed messages left their content in derived rows

Author unsend deleted saved entries, pins and reactions; moderator removal did
not. Notification rows kept a 280-character preview in `body`, and migration
0020 grants the owner SELECT on that table for Realtime, so the text stayed
readable through the Data API after removal. Migration 0026 adds one purge path
(a trigger on the transition to `unsent_at`/`moderated_at`) used by every
removal route, revokes direct execution, and backfills rows removed earlier.

### 9. Public chat uploads

Public uploads were already disabled in both layers and remain so: the attach
control is not rendered when `selected.kind === 'public'`, and
`geegle_chat_send_image` raises `images_not_allowed` for the public room before
touching storage. The browser run calls the RPC directly and receives 400.

### 10. Loaded history was reconciled as if it were the newest page

The first reconciliation pass replaced the thread with the newest 30 rows, so a
reader who had loaded earlier pages silently lost them on the next backstop. The
second audit caught this; the browser run now measures it.

Reconciliation now fetches the newest page, then walks older pages until it
covers the oldest row the reader already holds; the page bound scales with the
loaded row count instead of a fixed five-page cap. The
merge is windowed: rows older than a **partial** fetched window are kept, rows
inside it that the server no longer returns are dropped, and when the server
returns its final short page the whole loaded range is authoritative, so even a
removed oldest row cannot survive outside the window. Scroll position is
restored after the merge. Every background path now takes this full-range path
once more than one page is loaded, including a message event or backstop while
the reader is following at the bottom; only a short thread uses the cheap
newest-page refresh. Boundary comparisons use the same `(created_at, id)` tuple
as server pagination, so an equal-timestamp row on the older side is not lost.

Two related guards prevent background noise from a chat the reader cannot see:
the 10-second poll skips hidden documents and unlaid-out threads, and a selected
conversation missing from a non-empty conversation list, or one the server
reports as `conversation_not_found`/`not_member`, is cleared with one
conversation refresh instead of being retried.

## Verification

Commands were run from `.run10b` against the isolated stack
`geegle-run8-qa` (Kong `http://127.0.0.1:58321`, Postgres `:58322`); the app was
served at `http://127.0.0.1:4319`.

```
node scripts/qa/run10b-social.mjs http://127.0.0.1:4319   # 66/66, exit 0
bun test tests/presence-identity.test.mjs                 # 6/6, exit 0
bun test tests                                            # 461 pass, 1 skip, 0 fail
npx tsc --noEmit -p tsconfig.app.json                     # exit 0
npx eslint <touched files> scripts/qa/run10b-social.mjs   # exit 0
vite build --outDir dist-qa                               # exit 0
docker exec -i supabase_db_geegle-run8-qa psql … < scripts/qa/run10b-purge-probe.sql
```

The browser suite covers, in order: both accounts authenticate; real-dialog
sign-in in independent contexts; empty notification baseline; live presence (no
grey dot or dash) with both test accounts present in `geegle_presence`; friend
search → request → accept → online indicator; public send and live delivery;
public upload refusal; own-right / other-left geometry; live reply; DM open;
reload session recovery; three DM sends; badge = header = server unread; 16
concurrent acknowledgements all succeed; one mark-read decrements both; deep link
to the named conversation; conversation read clears only its notifications; Seen
receipt; live edit and edited marker; unsend removes the text; live typing; live
reaction; delete-for-me isolation; saved and pinned lists; reply original text
asserted *inside* the embed; **removed original disappears live while the reader
is scrolled up, its reply embed loses text and identity, an open saved list drops
it, and an open notification centre drops its preview, all without a reload**;
group create and invite accept; ordinary account refused manager RPC; block
unfriends and refuses new contact; explicit manager grant; live manager removal
with reason; moderation history retains the reason; account switch leaves no
messages, notifications or conversations from the previous account; 1366×768,
1024×600 and 390×844 layouts keep header/composer visible with internal
scrolling; the last message menu opens upward inside the viewport; no uncaught
page errors and no failed API calls. The final section loads 32 messages, waits
out two reconciliation backstops, confirms the earlier page and scroll position
survive, then unsends the oldest loaded row and requires it to disappear from
that loaded history without a reload. It then scrolls back to the bottom and
removes the next-oldest loaded row, proving the bottom-follow path reconciles
loaded history too.

Evidence:

| File | Contents |
| --- | --- |
| `docs/run10/B/browser-acceptance.log` | 66/66 PASS, exit 0, 2026-12-03 23:30 UTC |
| `docs/run10/B/presence-suites.log` | 6/6 PASS, exit 0 |
| `docs/run10/B/derivative-purge.log` | normal edit keeps rows; author unsend purges; moderator removal purges; cleanup |
| `docs/evidence/run10b/chat-desktop.png` | chat at 1366×768 |
| `docs/evidence/run10b/chat-mobile.png` | chat at 390×844 |
| `scripts/qa/run10b-social.mjs` | the 66-check harness |
| `scripts/qa/run10b-purge-probe.sql` | disposable SQL probe for migration 0026 |

The only ignored console noise is the pre-existing 401 on
`/rest/v1/rpc/geegle_game_rating_summary` (one deduplicated URL, non-social);
any other 4xx/5xx fails the run.

## Requirement status

| Requirement | Status | Evidence |
| --- | --- | --- |
| Public chat is the first chat surface | VERIFIED | Sending without choosing a conversation reaches the public thread and the second browser live |
| Own messages right, others' left | VERIFIED | Measured against the thread midpoint in both browsers |
| Fixed-height panel with internal scrolling; header and composer always visible | VERIFIED | 1366×768, 1024×600, 390×844: `composer=true`, `title=true`, `pageOverflow=0`, `innerScroll=true` |
| Message menus stay inside the viewport | VERIFIED | Bottom message: `placement=up`, y=183, h=294 |
| No placeholder for an unsent message | VERIFIED | Recipient's text and row are gone live; the client renders no unsent bubble (only a moderator placeholder for moderated rows, as intended) |
| No content leak through replies | VERIFIED | Live with the reader scrolled up: original gone, `data-reply-to="unavailable"`, no text or identity in the embed |
| No content leak through saved/pinned lists | VERIFIED | An open saved list and an open pinned list each drop a removed row live; server lists no longer return it; 0026 probe confirms the rows are deleted |
| No content leak through notifications | VERIFIED | An open notification centre drops the preview live; badge equals the server afterward |
| No content leak through forwards | IMPLEMENTED BUT UNVERIFIED | A forward is a deliberate copy; when its original is removed the embed reports `Original message is no longer available`, and the client drops identity/body even from a malformed server payload. This exact path was not exercised end-to-end |
| Unread count agrees across panel, header, tab badge and server | VERIFIED | `header=4 badge=4 server=4`; marking one read → `header=3 badge=3`; conversation read clears only its rows (`badge=1`, `messageUnread=0`) |
| No previous account's data after switching | VERIFIED | `messages=0 leaked=0`, `conversations=1` for the switched-to account |
| Signed-in account shows live presence, not a grey dot or dash | VERIFIED | `dot=live`; both test accounts are rows in `geegle_presence` |
| Six previously skipped presence suites | VERIFIED | `tests/presence-identity.test.mjs` 6/6 |
| Public chat uploads stay disabled | VERIFIED | UI omits the attach control; direct RPC returns 400 `images_not_allowed` |
| Manager moderation UI and audit history | VERIFIED | Manager opens the panel, removes a public message live, history retains the required reason; ordinary account gets 400 |
| Loaded history survives reconciliation | VERIFIED | 30 new messages sent, one earlier page loaded (32 rows), two backstops waited out: still 32 rows and the same scroll offset |
| A removed row older than the newest page leaves loaded history | VERIFIED | The oldest of 32 loaded rows is unsent; the next backstop drops it without a reload (complete-history merge) |
| A removed older message leaves loaded history at the bottom | VERIFIED | Scrolls back to the bottom and unsends the next-oldest loaded row; the backstop drops it without a reload |
| Chat/message features: reply, edit, unsend, typing, reaction, delete-for-me, save, pin, groups, block | VERIFIED | Each observed in the other browser or in the server list during the 66-check run |
| Concurrent DM acknowledgements | VERIFIED | 16 simultaneous acks from both accounts, all 200; serialized per conversation in 0026 |
| Migration 0026 applied and probed | VERIFIED on the isolated stack only | Applied with `ON_ERROR_STOP=1`; four manifest probes; purge probe passes |
| Migration 0026 applied to production | BLOCKED | Not authorized; production untouched |
| Private Realtime payload isolation | BLOCKED | Filtered events = 0; unfiltered stream delivered a foreign row; private channels returned `CHANNEL_ERROR`. Notifications no longer depend on Realtime; chat/social events are refresh hints and displayed data is re-read through RLS-scoped RPCs. Production isolation is unverified |
| Appearance settings (worker D) | NOT CHANGED | This branch adds no appearance code; chat continues to use the shared CSS variables. Coordinate the final visual pass with worker D |

## Migration 0026 — coordination with worker A

File: `supabase/migrations/0026_geegle_run10_social_integrity.sql`.
Number `0026` was free on the recovered base (highest existing was `0025`).

It adds:

- `geegle_notifications_message_idx`;
- `geegle_purge_message_derivatives`, its trigger
  `geegle_messages_derivative_purge`, and a backfill for rows removed earlier;
- moderator-or-manager readers (`geegle_require_moderation_reader`,
  `geegle_mod_queue`, `geegle_mod_history`);
- a redefinition of `geegle_chat_acknowledge` that serializes acknowledgements
  per conversation (advisory lock) and inserts receipts in message-id order, to
  remove the observed deadlock.

Manifest: `scripts/qa/migration-manifest.json`, owner `Run 10B`, requires
`0025`, four probes (trigger, purge function, moderation reader, advisory lock).
Idempotent: `create or replace`, `drop trigger if exists`, backfill deletes.

The backfill permanently deletes saved, pinned, reaction and notification rows
that point at already-removed messages. That is the intended repair, not a
reversible step.

**Renumbering:** if another branch has already pushed a `0026` by the time this
is merged, rename this file and its version to the next free number, update its
`version` and `file` fields in the manifest, and keep the owner. Do not edit a
migration already applied in production. The manifest test requires every entry
to name an owner and requires Run 10B's entry to remain present; it no longer
pins the newest migration to Run 10B, so the next run only appends a row.

Apply locally after `0025`:

```sh
docker exec -i supabase_db_geegle-run8-qa psql -U postgres -d postgres \
  -v ON_ERROR_STOP=1 < supabase/migrations/0026_geegle_run10_social_integrity.sql
```

## Integration for worker A

1. Merge `run10/social-completion` into the shared base; do not squash away the
   code checkpoints, and do not overwrite other workers' files.
2. No dependency, lockfile or build-config changes are included.
3. Apply migration `0026` after `0025` (renumber first if needed; see above),
   then run its manifest probes.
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
bun test tests                                   # 461 pass, 1 skip, 0 fail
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
  were deliberately moved off Realtime; chat and social events are refresh hints
  and all displayed content comes from RLS-scoped RPCs. Removals also have the
  10-second reconciliation backstop because their events can be hidden.
  Production behaviour needs the hosted environment to confirm.
- **Production was not touched.** Migration 0026 is not applied to
  `oizdbkxnzwatytxcrvoo`; the production schema is pre-0009 and needs the full
  approved chain, not just 0026.
- **Forwarded copies are copies.** A forward keeps its own body; removing the
  original updates the embed to "Original message is no longer available" but
  does not retract an already-sent copy. That is normal chat semantics and is
  called out rather than hidden.
- **Public uploads are intentionally unavailable**, so no upload path is tested.
- **The stale-selection guard is not separately browser-verified.** The history
  section returns to chat with a fresh mount so the run contains no expected
  `conversation_not_found` refusal burst. The guard that drops an unreadable or
  unlisted selection is implemented and type/lint checked, but a dedicated
  no-reload assertion for it is not in the suite.
- The SQL purge probe runs as `postgres`, so it proves trigger semantics, not
  client permissions. The browser run covers the authenticated author and
  manager paths (including the ordinary-account 400).
- The QA stack accumulates disposable test accounts; visitor counts include
  them. The harness now proves both test accounts are present rather than
  relying on a count alone.
- Screenshots are captured at 1366×768 and 390×844 in the layout section.
