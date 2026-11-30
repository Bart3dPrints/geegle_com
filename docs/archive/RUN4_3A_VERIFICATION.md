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
| Unit/integration suite | `bun test tests` | **238 pass, 0 fail** (35 files) |
| Types | `bun run typecheck` | **pass** |
| Lint | `bun run lint` | **0 errors**; 2 pre-existing `react-refresh` warnings in `src/theme/Ambient.tsx` |
| Production build | `bun run build` | **pass** (2123 modules, built in 4.97 s) |
| Landing isolation | `bun scripts/qa/run43a-landing-isolation.mjs` | 16/16 (earlier checkpoint, rerun in that session) |
| Chat layout + blocked list | `bun scripts/qa/run43a-chat-settings.mjs` | 18/18 (earlier checkpoint) |
| Profiles | `bun scripts/qa/run43a-profiles.mjs` | 25/25 (earlier checkpoint) |
| Messaging / notifications / accounts | `bun scripts/qa/run43a-messaging-ui.mjs` | **30/30 pass**, two independent browser contexts |
| Database features | `docker exec -i supabase_db_geegle-recovery-dev psql ... < scripts/qa/run43a-db-features.sql` | **ALL RUN 4.3A DATABASE CHECKS PASSED** (12 transactional sections) |
| Public background + shared game cards | `bun scripts/qa/run43a-public-background-share.mjs` | **15/15 pass**, two accounts; public, DM and group |
| Migration chain (isolated) | fresh `geegle_chain_verify` database + `0001`–`0016`, then coordinated `0017`/`0018` | **all applied**; 44 public tables; expected RPCs present |
| Realtime transport | anonymous `postgres_changes` probe against `realtime-dev` | **SUBSCRIBED**; typing and presence verified in the browser, message INSERT delivery not |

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
| 8 | Chat ambient | **VERIFIED (local browser + DB)** | Existing `ChatAmbient`/`useConversationAmbient` covers the whole chat surface. Public rooms accept a personal background keyed by user; browser run saved `#3b0764` in the public room, saw the exact computed `rgb(59, 7, 100)`, saw it survive a reload, and saw the second account with no background layer at all. Screenshots `public-background-owner-1440.png`, `public-background-other-1440.png`; DB section 12 proves isolation. |
| 9 | Messaging completion | **VERIFIED (including game cards)** | Replies/previews/navigation, reactions, pins, saved, copy, mentions, mention notifications, typing, jump-to-latest, read/unread, unread filter and mute are browser-tested. Shared game cards use Run 4.3B's exact contract (`src/lib/gameShare.ts`: `geegle-game:<id>|<title>`), render as cards with real artwork in public, DM and group threads, and open the exact game (`/games/clslope.html?…&geegle_game=clslope`). 15/15 browser checks. |
| 10 | Receipts | **VERIFIED** | Genuine Sending/Sent/Delivered/Seen/failed-retry; no timers create states. DB rows are written by recipient acknowledgement; browser proves Seen appears only after the recipient views the thread. The earlier server refresh remains as a fallback for stacks without Realtime. |
| 11 | Edit/unsend | **VERIFIED (server + unit/browser code paths)** | Unsend removes the row from the thread (no "Message unsent" placeholder), body destroyed, replies/previews invalidated; one-hour window server-enforced; Edited indicator. Database sections 2–3. |
| 12 | Retention + pagination | **VERIFIED (server + client code/tests)** | 72-hour public filter, purge function, saved/pin/reply refusal for expired rows; latest page then older pages on scroll with scroll-position preservation; 30-minute separators in DM/group only. |
| 13 | Groups | **VERIFIED** | Group icons uploads, member search, explicit invitation card with Accept/Decline, no membership before acceptance, repeated/declined/revoked/expired handling, membership permissions. Browser accept + database sections 7–8. |
| 14 | Notification centre | **VERIFIED** | Tab left of Chat; message/friend/invite/mention/login/update/feedback/report statuses; navigation, read state, categories/filter, mark all, conversation/category mute, DND, previews; DND does not change presence or stop delivery. Browser + DB section 4. |
| 15 | Feedback + server reports | **VERIFIED (local)** | Feedback rename retained; server report form records service/server/account/reason/time/status with rate limit; manager review/resolve; no routing change. `ReportsPanel.tsx`, DB section 10. |
| 16 | Deleted recovery | **IMPLEMENTED + SERVER-VERIFIED; restore UI browser-checked** | Deleted tab, 30-day expiry, type/name/dates, Restore/Permanent delete, purge; ownership and withdrawal checks. Appearance resets record a recoverable item and restoration reapplies it. Browser saw the tab and item architecture; expiration is asserted in SQL with controlled timestamps. Uploaded-asset and game-save restoration contracts remain coordinated with Runs 4.3B/5. |
| 17 | External applications | **PRESERVED (decision)** | GUST review retained; unreviewed HTML not executed in the authenticated origin; Discord selfbot/client-token paths absent; Everythingle, both Krillion entries, standalone GUST and server-selection controls preserved. Xylora configuration remains owner-input dependent. |
| 18 | Outstanding Run 4 gaps | **PARTIAL** | Multi-tab presence collapse and presence recovery after a real network interruption are now verified. Uploaded-background readability could not run because the recovery stack has no storage service (Kong returns 503 for `/storage/v1`), palette-cache effectiveness and external-player failure handling were not re-run, and forwarding-after-departure is covered only by the earlier Run 4 suite. |
| 19 | Database/deployment | **LOCAL + CHAIN VERIFIED; production BLOCKED** | `0016` applied locally. The complete `0001`–`0016` chain now applies to an empty isolated database, and the coordinated continuations (`0017` Run 5, `0018` Run 4.3B) apply on top. Collision resolution and post-checks are in `MIGRATION_RECONCILIATION.md`. Production still needs explicit owner approval and a verified backup; Cloudflare logs/config remain unavailable. |
| 20 | Theme + tutorials | **PARTIAL** | New surfaces use theme variables and modal backdrops. Stable `data-tutorial` hooks added for notifications, profile, accounts, deleted, server reports, chat panel/conversations/resizer/composer, saved/pinned, background and group members. Full tutorial engine is Run 4.3C and was not built here. |
| 21 | Final verification | **PARTIAL** | Fresh 238 tests, typecheck, lint, build, 12-section database suite, 30-check messaging suite and 15-check background/share suite pass. Realtime transport is verified for subscription, typing and presence, but authenticated message INSERT delivery hit the ES256/JWKS gap and the container was OOM-killed; production grants, Cloudflare and the Run 4 gaps above remain. |

## Known limitations / blockers

- **Realtime is only partly verified.** The recovery stack had no Realtime
  container; one was started from the already-installed image and the upstream
  route recovered. Anonymous `postgres_changes` reached `SUBSCRIBED`, and typing
  and presence were observed live in two browsers. Authenticated message INSERT
  delivery still logged `JwtSignerError` because this self-hosted build reads
  only an HS256 `API_JWT_SECRET` while auth issues ES256 tokens with a `kid`;
  the tenant JWKS workaround is recorded in `docs/run4_3a/REALTIME_SETUP.md`,
  but the container was then OOM-killed. Docker has 2 GB total for every
  container, so it must not be treated as a stable test service. Receipts keep
  their server refresh fallback.
- **No management grant in production.** Bart/Bart1 UUIDs are not confirmed and
  no production privilege was assigned.
- **Production migrations 0009–0016 not applied.** Owner approval + verified
  backup required; no blind `supabase db push` was run.
- **Cloudflare deployment failure** cannot be investigated without config/logs.
- **Game-card payload sharing** depends on the Run 4.3B contract and is not
  implemented.
- Local Docker disk was at 96% during the run; only processes/logs were
  cleaned, no database volume was deleted.

## Privilege audit (2026-11-29, read-only)

Queried against the local recovery database after `0016` was applied. No account
was banned, deleted or reset for this audit, and only disposable test accounts
were used elsewhere.

| Check | Result |
|---|---|
| Public tables without RLS | **none** (`relrowsecurity` is true on every table in `public`) |
| `security definer` functions without an explicit `search_path` | **none** |
| Functions executable by `anon` | `geegle_confirm_synthetic_email`, `geegle_handle_new_user`, `geegle_revision_game_save`, `geegle_tg_friendship_requires_no_block`, `geegle_tg_request_requires_no_block` (triggers, not client RPCs); `geegle_require_moderator` (raises); `geegle_presence_window` and `geegle_visitor_count` (aggregate counts) |
| Manager functions | Reachable by `authenticated`, but each derives the caller from `auth.uid()` and checks `geegle_managers`; database sections 10–11 prove a manager succeeds and an ordinary account is refused |
| Receipts | `geegle_message_receipts` grants author-only `SELECT`; recipients cannot read another account's receipts |
| Recovery | Deleted rows are owner-scoped, 30-day bounded, and purge is a definer function |
| Username change | `geegle_change_username` updates `auth.users` and the profile in one transaction and refuses an address already used by another account |

Residual risks, unchanged by this run: production grants do not exist yet, so
the manager table is empty there by design; storage-object policies could not be
exercised because the recovery stack has no storage service; and any production
private-content investigation still requires explicit owner authorization,
narrow scope and an audit trail.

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
bun scripts/qa/run43a-public-background-share.mjs
```

Start the app with `npx vite --mode qa --port 5176 --host 127.0.0.1`. The QA
env must point at the reachable Kong gateway (`http://127.0.0.1:55431`); the old
55434 forwarder no longer exists.

The Realtime suite (`scripts/qa/run43a-realtime.mjs`) needs the `realtime-dev`
container described in `docs/run4_3a/REALTIME_SETUP.md` and a Docker VM with
more than 2 GB. Run it only after the tenant JWKS step; otherwise authenticated
channels return `CHANNEL_ERROR`.

Then continue with the blocked items only after owner authorization: production
migration, manager UUID grants, Cloudflare logs and a stable Realtime host.
