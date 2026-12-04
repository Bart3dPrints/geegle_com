# Run 10B.1 — remaining requirements

Requirement manifest for the work that Run 10B had not demonstrated. Each row is
either **VERIFIED** (observed in the isolated QA browser/API run), **IMPLEMENTED
BUT UNVERIFIED** (code exists, no end-to-end evidence here), **NOT SUPPORTED**
(the product has no such feature), **BLOCKED** (needs production or an external
owner), or **FAILED**.

Environment: isolated QA stack `geegle-run8-qa` (API `127.0.0.1:58321`, Postgres
`:58322`), production build served at `127.0.0.1:4319`, disposable accounts only.
Production Supabase `oizdbkxnzwatytxcrvoo` was not touched.

## 3. Private Realtime security

| Requirement | Status | Evidence |
| --- | --- | --- |
| Root cause of the old filtered/unfiltered behaviour investigated | VERIFIED | Realtime 2.177.1 enforces RLS per row; filtered `postgres_changes` still delivered nothing while an unfiltered channel delivered a foreign notification row. Documented in the README and `realtime-probe-before.log`. |
| No `geegle_%` table remains in `supabase_realtime` | VERIFIED | `0028` applied; probe asserts `pg_publication_tables` has zero `geegle_%` rows; `grants.log` `published geegle tables=0`. |
| Client no longer subscribes to `postgres_changes` | VERIFIED | `src/lib/chat.ts` and `src/lib/friends.ts` contain no `postgres_changes`; only private hint channels. |
| Three independent accounts; C is not a participant | VERIFIED | Probe A/B/C/D accounts, C refused/denied on every private surface. |
| Message creation, edit, unsend, moderation, membership, reactions, typing, receipts | VERIFIED | 42/42 raw-frame checks; zero Geegle table frames; zero foreign rows; a published control table produces a real table frame first. |
| Friend requests, friendships, notifications | VERIFIED | Topic joins/refusals and direct reads covered; C received no relationship metadata. |
| Account switching / reconnect / expired session | VERIFIED | Probe reconnects with a fresh session, repeats refusals; expired token cannot join. |
| Malicious direct subscriptions, forged topic naming another user | VERIFIED | Join refused; a unique topic name is not authorization. |
| No client-side filtering relied on for privacy | VERIFIED | No private row is published at all; displayed data is re-read through RLS RPCs. |
| RLS not weakened to make Realtime work | VERIFIED | `grants.log`; direct reads remain denied/empty for C. |
| Hosted/production transport isolation | **BLOCKED** | Only the isolated stack was tested. Re-run the probe against the target project. |

## 4. Forward removal

| Requirement | Status | Evidence |
| --- | --- | --- |
| Forward created through the actual interface | VERIFIED | Privacy suite uses the UI, not an RPC shortcut. |
| Author unsend removes the original reference without reload | VERIFIED | `forwarded.available=false`, no body/identity in the DOM or server response. |
| Manager removal removes the original reference without reload | VERIFIED | Same, through the manager path. |
| A forwarded copy is distinguished from a reference | VERIFIED | Copied text remains; only the reference is unbound. Documented approved semantics. |
| No new content-retention behaviour introduced | VERIFIED | No schema or trigger change to forwarding; `0027` only purges removed derivatives. |

## 5. Stale conversation selection

| Requirement | Status | Evidence |
| --- | --- | --- |
| Removed group member loses the open conversation | VERIFIED | Privacy 21/21: selection clears with 0 further loads, no reload. |
| Inaccessible conversation / revoked membership | VERIFIED | `not_a_member`/`conversation_not_found` clears selection with one list refresh. |
| Selected conversation disappears from the authorized list | VERIFIED | Guard drops it; unrelated conversations remain. |
| Account switch while selected | VERIFIED | Edges 23/23; no previous account's rows. |
| Pending/delayed response cannot restore the old selection | VERIFIED | Edges delayed-response test: last selection wins, no public leak in the thread. |
| No repeated unauthorized request loop | VERIFIED | Privacy run counts zero continued thread loads after clearing. |

## 6. Private attachments

| Requirement | Status | Evidence |
| --- | --- | --- |
| DM image selection, upload and recipient rendering | VERIFIED | Attachments 21/21 (`naturalWidth`/`naturalHeight` > 0). |
| Group image upload and rendering | VERIFIED | Same. |
| Authorized private access | VERIFIED | Signed URL works for participants. |
| Upload failure / oversize handling | VERIFIED | Refused with a visible error; no row created. |
| Cancellation | VERIFIED | Cancel clears the pending selection. |
| Author unsend | VERIFIED | Image row and storage object released. |
| Manager removal and safe release | VERIFIED | Manager removes the picture without reading the private conversation; object released. |
| Unauthorized account cannot retrieve the image | VERIFIED | Signed URL returns 400 for C. |
| Public chat stays text-only | VERIFIED | No attach control; direct RPC `images_not_allowed`. |

## 7. Account and profile

| Requirement | Status | Evidence |
| --- | --- | --- |
| Profile viewing | VERIFIED | Friend card shows alias, bio, @username, avatar; no private controls. |
| Alias, bio, avatar upload and removal | VERIFIED | Accounts 19/19; survives reload; avatar element removed. |
| Username display and change | VERIFIED | Old sign-in address stops resolving; new one resolves. |
| Account switching and session recovery | VERIFIED | Switch leaves no previous data; reload restores the session. |
| Preference isolation (DND) | VERIFIED | A's DND true, B's false. |
| Another account cannot modify private profile settings | VERIFIED | Cross-account PATCH cannot change A's alias. |
| Login notifications / session information | VERIFIED | Session list returns 2 active sessions; login notification path covered by the notification suite/probe. |
| Account recovery | **NOT SUPPORTED** | No recovery flow exists in the product; not invented here. |
| Blocking preferences | VERIFIED | Block/unblock through the friends surface; friendship removed and restored contact after unblock. |

## 8. Chat and social edges

| Requirement | Status | Evidence |
| --- | --- | --- |
| Server-enforced one-hour edit limit | VERIFIED | Recent edit 200; two-hour-old message 400 `edit_window_expired`. |
| Group membership removal | VERIFIED | Owner-only RPC + inline confirm; removed member loses access. |
| Invitation refusal | VERIFIED | Invite 200, refuse 200 `declined`, not a member. |
| Invitation cancellation | **NOT SUPPORTED** | No product control or RPC; recorded as a limitation. |
| Friend refusal and cancellation | VERIFIED | Request 200, refuse 200; sender cancel 200. |
| Unblocking | VERIFIED | UI unblock clears the block; contact request possible again. |
| Message reporting | VERIFIED | Report accepted; manager queue shows the reason; ordinary account refused. |
| Notification preferences / muted category | VERIFIED | Muting `mention` suppresses the second mention notification. |
| Mention notifications | VERIFIED | `0 -> 1` mention category row after an actual send. |
| Delivery and read-receipt transitions | VERIFIED | 66 suite: Seen receipt, concurrent acknowledgements, mark-read. |
| Offline/reconnect recovery | VERIFIED | Offline recipient receives the message after reconnect. |
| Messages arriving during subscription setup | IMPLEMENTED BUT UNVERIFIED | The reconnect test covers a message sent while offline, not an insert between the initial read and the hint join. |
| Simultaneous sends | VERIFIED | Both participants see both messages. |
| Switching conversations during pending requests | VERIFIED | Delayed-response test; last selection wins. |

## 9. Moderation

| Requirement | Status | Evidence |
| --- | --- | --- |
| Manager panel and required reason history | VERIFIED | 66 suite; history retains the reason. |
| Manager permissions | VERIFIED | Manager removes messages, reads the queue, restricts an account; cannot mute/dismiss. |
| Chat moderator permissions | VERIFIED | Reads queue, mutes; cannot use manager-only removal/report list. |
| Ordinary account refused both surfaces | VERIFIED | 403/400 on queue, report list, manager RPCs. |
| Reports restricted to authorized readers | VERIFIED | `geegle_mod_queue` 200 for moderator/manager, 403 ordinary; `geegle_manager_reports` restricted. |
| Server-enforced restrictions | VERIFIED | Restricted account send 400; mute send 400. |
| Deletion requires confirmation | VERIFIED | Inline confirm in UI; no one-click removal. |
| No inferred administrator UUIDs | VERIFIED | Grants inserted explicitly in the isolated stack; no username guessing. |
| No inactivity-based deletion restored | VERIFIED | Not present in migrations or code. |

## 10. Migration ordering

| Requirement | Status | Evidence |
| --- | --- | --- |
| Worker A's `0026` preserved | VERIFIED | Present unchanged. |
| Social integrity allocated `0027` | VERIFIED | `0027_geegle_run10_social_integrity.sql`, requires `0026`. |
| Realtime privacy allocated `0028` | VERIFIED | Requires `0027`. |
| Manifest/dependencies/tests/docs updated | VERIFIED | `scripts/qa/migration-manifest.json`; 63/63 probes. |
| Clean apply order on the isolated stack | VERIFIED | `0024`–`0028` applied with `ON_ERROR_STOP=1`. |
| No duplicate ledger version | VERIFIED | 28 rows, 28 distinct, max `0028`. |
| Functions do not reintroduce PUBLIC execute | VERIFIED | `grants.log` `public execute functions=0`. |
| Anon/auth/moderator/manager/service rechecked | VERIFIED | `grants.log`; rating-summary anon grant restored intentionally. |
| Production history untouched | **BLOCKED** | Not authorized; production not modified. |

## 11. Performance

| Requirement | Status | Evidence |
| --- | --- | --- |
| Long history does not grow request loops | VERIFIED | 150-row history: 2 s beat reads one newest page; 6 s beat reconciles the loaded window only. |
| Several conversations | IMPLEMENTED BUT UNVERIFIED | The list/overview beat is measured with the public room and one DM open, but no second thread was opened in the measurement. |
| Multiple sessions | VERIFIED | Per-session cost bounded; hidden sessions issue zero requests. |
| Rapid activity | VERIFIED | 10 sends → 6 thread reads/8 s, 10 unread reads, no storm. |
| Hidden tab / background | VERIFIED | 0 thread/list/unread reads in 20 s hidden. |
| Coalesced stale requests | VERIFIED | Overview coalescing and receipt tickets; last response wins. |
| Measured latency documented | VERIFIED | p50 1601 ms / p95 1630 ms; explicitly not instant delivery. |
| Weak-device settings | IMPLEMENTED BUT UNVERIFIED | No separate low-power code path beyond the hidden-document pause; not measured on throttled hardware. |

## 12. Appearance coordination

| Requirement | Status | Evidence |
| --- | --- | --- |
| Shared theme variables / own-other colours / backgrounds / contrast | VERIFIED | 66 suite layout and contrast checks unchanged; no appearance code added. |
| Chat-specific appearance controls | NOT CHANGED | Owned by worker D; not redesigned here. |

## 13. Final verification

| Requirement | Status | Evidence |
| --- | --- | --- |
| Typecheck, lint, unit, build | VERIFIED | `verification.md` |
| 66-check suite | VERIFIED | `browser-acceptance.log` |
| Six presence suites | VERIFIED | `presence-suites.log` |
| Purge probes | VERIFIED | `derivative-purge.log` |
| New privacy/attachment/account/edge suites | VERIFIED | 21/21, 21/21, 19/19, 23/23 |
| Realtime transport probe | VERIFIED | 37/37 SECURE |
| Skipped tests recorded | VERIFIED | One unit skip (pre-existing); group invitation cancellation marked NOT SUPPORTED. |
| Previously ignored rating-summary 401 | VERIFIED FIXED | `0026` had revoked anon execute; `0027` restores only that public aggregate function; 66 suite no longer logs it. |
| Production verification | **BLOCKED** | Not deployed, not authorized. |
