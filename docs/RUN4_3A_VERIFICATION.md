# Run 4.3A verification

Branch `feature/geegle-run4-3a`, PR #25 (never merged). Checkpoint before this
continuation: `f66c9cd`. All work below is on the existing branch; no replacement
branch or PR was created.

Environment: local recovery stack (`supabase_db_geegle-recovery-dev`, API
55431–55434, app `http://127.0.0.1:5176`) on 2026-11-29. Production was not
written to, no paid service was used and no production privilege was granted.

## Automated gates (current tree)

| Check | Command | Result |
|---|---|---|
| Unit/integration suite | `bun test tests` | **233 pass, 0 fail** (34 files) |
| Types | `bun run typecheck` | **pass** |
| Lint | `bun run lint` | **0 errors**; 2 pre-existing `react-refresh` warnings in `src/theme/Ambient.tsx` |
| Production build | `bun run build` | **pass** (2123 modules, built in 4.97 s) |
| Landing isolation | `bun scripts/qa/run43a-landing-isolation.mjs` | 16/16 (earlier checkpoint, rerun in that session) |
| Chat layout + blocked list | `bun scripts/qa/run43a-chat-settings.mjs` | 18/18 (earlier checkpoint) |
| Profiles | `bun scripts/qa/run43a-profiles.mjs` | 25/25 (earlier checkpoint) |
| Messaging / notifications / accounts | `bun scripts/qa/run43a-messaging-ui.mjs` | **30/30 pass**, two independent browser contexts |
| Database features | `docker exec -i supabase_db_geegle-recovery-dev psql ... < scripts/qa/run43a-db-features.sql` | **ALL RUN 4.3A DATABASE CHECKS PASSED** (12 transactional sections) |

Browser evidence (new this continuation): `docs/evidence/run43a/`
`chat-features-1440.png`, `chat-group-invite-1440.png`,
`notifications-1440.png`, `profile-screen-1440.png`,
`settings-accounts-1440.png`, `settings-deleted-1440.png`.

### What the two-account browser run actually exercised

Real signups through the local Auth API, a real friendship, a real DM, a real
group invitation, and two isolated Chromium contexts:

- message render; reply composer with authorised preview; reaction with count;
  pin flag; private saved-message list; copy to the real clipboard; mention
  suggestions from conversation members;
- group invitation card in the DM; accepting it creates membership and the
  group appears; before acceptance the recipient cannot read the group
  (enforced server-side in the database suite);
- typing indicator seen by the other account;
- receipts: sender sees **Seen** only after the recipient's page acknowledged
  the open, visible thread (server rows written by `geegle_chat_acknowledge`);
- notifications tab: 6 real notifications, category markers, category filter,
  navigation to the destination, Mark all as read;
- individual profile screen with canonical handle and Message control;
- Switch accounts directory with the active account and the active session;
- Deleted tab;
- username change: new handle signs in, old handle is refused, same UUID and
  password preserved.

The run failed twice for genuine reasons and was fixed rather than skipped: the
newest thread row was an invitation card (so the text message had to be
targeted), and the Settings dialog opened from a valid account notification.
No assertion was weakened.

## Database suite coverage (12 sections)

1. DM, reply, receipts, reactions, saved, pin, typing.
2. Unsend destroys body and dependent previews.
3. One-hour edit window enforced; edited flag.
4. Mentions, notification categories, DND suppression without blocking message
   delivery.
5. Blocked-message display preference in public chat.
6. 72-hour public retention, save refusal for expired rows, purge function.
7. Group invite creates invitation + card; membership waits for acceptance;
   group messages inaccessible before acceptance.
8. Invitation decline/repeat/revoke/expiry and membership permissions.
9. Alias/avatar fields in social listing; group icons.
10. Management RPCs gated by `geegle_managers`, account search, temporary social
    restriction enforced server-side, audit rows, restriction cleared.
11. Ordinary accounts are refused management functions.
12. Group blocked-message preference hides/reveals messages; personal public
    background colours are isolated per account; group backgrounds are refused.

Every assertion runs inside one transaction that is rolled back, with
`ON_ERROR_STOP=1`; the database is unchanged afterwards.

## Requirement status

| # | Requirement | Status | Evidence / remaining |
|---|---|---|---|
| 2 | Preserve completed work | **VERIFIED** | Landing isolation 16/16, full-screen chat/resizer/separators 18/18, blocked list, profile fields/avatars, Feedback rename and migration docs retained; unit tests rerun. |
| 3 | Complete profiles | **VERIFIED** | `ProfileView.tsx`, `Avatar.tsx`, alias-or-username in chat authors/DM titles/friends/search (`Friends.tsx` search shows `alias @username`), profile Message control, server-side `geegle_change_username` updates auth email + profile in one transaction preserving UUID. Browser: profile screen, search formatting, name change + subsequent login, old handle refused, UUID preserved. |
| 4 | Account switching | **VERIFIED (local browser)** | `src/lib/accounts.ts` stores refresh-token sessions only (never passwords) in the same trust boundary as Supabase's own session; Add another account uses `?addAccount=1`; switching reloads the whole page, so caches, subscriptions, pending state, presence and cloud saves are rebuilt for the new account. Active account and saved accounts shown under Preferences above Sign out. Browser check passed. |
| 5 | Active sessions + login notifications | **VERIFIED (local browser + DB)** | `geegle_active_sessions` returns only the caller's sessions (browser/device/last seen); AccountPanel lists them; login trigger writes a `login` notification. Browser saw the session and 6 notifications. Remote sign-out is intentionally absent. |
| 6 | Management dashboard | **IMPLEMENTED + SERVER-VERIFIED; production grants BLOCKED** | Search, restriction (temporary/indefinite), clear, friendship removal, account deletion confirmation, reports/feedback review and audit trail. Database section 10 proves gating, enforcement and audit. Production grants require owner-confirmed Bart/Bart1 UUIDs. No "Admin"/"Moderator" wording in ordinary UI. |
| 7 | Blocking | **VERIFIED** | Independent public and group display preferences (`geegle_chat_prefs`, AccountPanel); blocked senders refused friend requests/DMs server-side; both directions tested in database suite; unblock restores. |
| 8 | Chat ambient | **IMPLEMENTED; public colour browser check pending** | Existing `ChatAmbient`/`useConversationAmbient` covers the whole chat surface; private background editor preserved. Public rooms now accept a personal background (SQL + client) keyed by user, so it cannot repaint another account; DB section 12 proves isolation. Uploads/readability/reduced-motion were verified in earlier runs; the new public-colour UI itself was not re-photographed this session. |
| 9 | Messaging completion | **VERIFIED (except game cards)** | Replies/previews/navigation, reactions, pins, saved, copy, mentions, mention notifications, typing, jump-to-latest, read/unread, unread filter, mute all implemented and browser-tested. Conversation search restricted to DM/group in SQL. Game-card payload sharing remains coordinated with Run 4.3B and is **not implemented** here. |
| 10 | Receipts | **VERIFIED** | Genuine Sending/Sent/Delivered/Seen/failed-retry; no timers create states. DB rows written by recipient acknowledgement; browser proves Seen appears only after recipient view. Local stack has no Realtime container, so the open thread also refreshes from the server while an outgoing message is unacknowledged. |
| 11 | Edit/unsend | **VERIFIED (server + unit/browser code paths)** | Unsend removes the row from the thread (no "Message unsent" placeholder), body destroyed, replies/previews invalidated; one-hour window server-enforced; Edited indicator. Database sections 2–3. |
| 12 | Retention + pagination | **VERIFIED (server + client code/tests)** | 72-hour public filter, purge function, saved/pin/reply refusal for expired rows; latest page then older pages on scroll with scroll-position preservation; 30-minute separators in DM/group only. |
| 13 | Groups | **VERIFIED** | Group icons uploads, member search, explicit invitation card with Accept/Decline, no membership before acceptance, repeated/declined/revoked/expired handling, membership permissions. Browser accept + database sections 7–8. |
| 14 | Notification centre | **VERIFIED** | Tab left of Chat; message/friend/invite/mention/login/update/feedback/report statuses; navigation, read state, categories/filter, mark all, conversation/category mute, DND, previews; DND does not change presence or stop delivery. Browser + DB section 4. |
| 15 | Feedback + server reports | **VERIFIED (local)** | Feedback rename retained; server report form records service/server/account/reason/time/status with rate limit; manager review/resolve; no routing change. `ReportsPanel.tsx`, DB section 10. |
| 16 | Deleted recovery | **IMPLEMENTED + SERVER-VERIFIED; restore UI browser-checked** | Deleted tab, 30-day expiry, type/name/dates, Restore/Permanent delete, purge; ownership and withdrawal checks. Appearance resets record a recoverable item and restoration reapplies it. Browser saw the tab and item architecture; expiration is asserted in SQL with controlled timestamps. Uploaded-asset and game-save restoration contracts remain coordinated with Runs 4.3B/5. |
| 17 | External applications | **PRESERVED (decision)** | GUST review retained; unreviewed HTML not executed in the authenticated origin; Discord selfbot/client-token paths absent; Everythingle, both Krillion entries, standalone GUST and server-selection controls preserved. Xylora configuration remains owner-input dependent. |
| 18 | Outstanding Run 4 gaps | **PARTIAL** | Forwarding-after-departure/block, concurrent membership, presence and application reopen paths are covered by the earlier Run 4 suite; multi-device presence/presence recovery, uploaded-background readability, palette-cache effectiveness and external-player failure handling were **not** re-run in this session and are not claimed. |
| 19 | Database/deployment | **LOCAL VERIFIED; production BLOCKED** | `0016_geegle_run43a_social.sql` applied and idempotent locally; 0009–0016 reconciliation/runbook updated. Production apply still needs explicit owner approval and a verified backup. Cloudflare logs/config remain unavailable; exact missing information is recorded. |
| 20 | Theme + tutorials | **PARTIAL** | New surfaces use theme variables and modal backdrops. Stable `data-tutorial` hooks added for notifications, profile, accounts, deleted, server reports, chat panel/conversations/resizer/composer, saved/pinned, background and group members. Full tutorial engine is Run 4.3C and was not built here. |
| 21 | Final verification | **PARTIAL** | Fresh 233 tests, typecheck, lint, build, database suite and 30-check two-account browser suite pass. Realtime transport tests could not run (no Realtime service in the local stack); game cards, production grants, Cloudflare and several Run 4 gaps remain as listed. |

## Known limitations / blockers

- **Realtime service absent locally.** `docker ps` contains no Realtime
  container for the recovery stack, so `postgres_changes` cannot be subscribed.
  Receipts therefore have a server refresh fallback for the open, visible
  thread. Presence/typing live delivery was not re-proven this session.
- **No management grant in production.** Bart/Bart1 UUIDs are not confirmed and
  no production privilege was assigned.
- **Production migrations 0009–0016 not applied.** Owner approval + verified
  backup required; no blind `supabase db push` was run.
- **Cloudflare deployment failure** cannot be investigated without config/logs.
- **Game-card payload sharing** depends on the Run 4.3B contract and is not
  implemented.
- Local Docker disk was at 96% during the run; only processes/logs were
  cleaned, no database volume was deleted.

## Migration 0016 summary

Additive, idempotent: profile cards/username change; message replies, kinds and
payloads; unsend hiding; 1-hour edits; 72-hour public retention + purge;
reactions, saved messages, pins; per-recipient receipts (with author-only read
access for Realtime); typing; notifications/preferences/triggers; active
sessions; group icons bucket/policies; avatar friend-read policy; group
invitations; server reports; 30-day recovery; managers/restrictions/account
deletion/audit; muted conversations; social listing aliases/avatars; personal
public-chat backgrounds.

## How to resume

```bash
bun test tests && bun run typecheck && bun run lint && bun run build
docker exec -i supabase_db_geegle-recovery-dev psql -U postgres -d postgres \
  -v ON_ERROR_STOP=1 -q < scripts/qa/run43a-db-features.sql
bun scripts/qa/run43a-messaging-ui.mjs
```

Then continue with the blocked items only after owner authorization: production
migration, manager UUID grants, Cloudflare logs, Run 4.3B game-card contract and
a Realtime-enabled environment for live transport tests.
