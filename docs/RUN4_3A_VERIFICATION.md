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
| Migration chain (isolated, final allocation) | fresh `geegle_chain_final` + `scripts/qa/run43a-integration-bootstrap.sql`, then `0001`–`0016`, **0017 Run 4.3B**, **0018 Run 5**, `0019` | **all applied**; 44 public tables; recovery integration passes |
| Realtime transport | anonymous `postgres_changes` probe against `realtime-dev` | **SUBSCRIBED**; typing and presence verified in the browser; authenticated INSERT delivery **BLOCKED (environment)** |
| Tenant JWKS (ES256) | `_realtime.tenants.jwt_jwks` as `supabase_admin` | **object, 1 key, alg ES256** — the `JwtSignerError` cause is fixed |
| Storage + uploaded DM backgrounds | `bun scripts/qa/run43a-storage-backgrounds.mjs` | **15/15 pass**; signed URL 200 `image/jpeg`; replacement/Reset leave zero objects |
| Palette cache | `getImageData` counter inside that suite | **1 pixel read per picture, unchanged after a re-render** |
| Scheduled cleanup | `pg_cron` jobs + temporary one-minute self-test | **2 real runs recorded**, backdated public message and expired Deleted row removed |
| Recovery integration (4.3B + Run 5) | `scripts/qa/run43a-recovery-integration.sql` on the final chain | **ALL CHECKS PASSED**; 30-day expiry, restore, permanent delete, cross-account refusal |
| Forwarding after departure / blocking | `bun scripts/qa/run41b-forward-privacy.mjs` | **14/14 pass** |
| Concurrent membership | `bun scripts/qa/run41-concurrency.mjs` | **13/13 pass**, including simultaneous invitations and accept-vs-leave |

Browser evidence (new this continuation): `docs/evidence/run43a/`
`chat-features-1440.png`, `chat-group-invite-1440.png`,
`notifications-1440.png`, `profile-screen-1440.png`,
`settings-accounts-1440.png`, `settings-deleted-1440.png`,
`dm-background-image-1440.png`, `dm-background-other-1440.png`,
`dm-background-reset-1440.png`, `realtime-presence-1440.png`.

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
| 16 | Deleted recovery | **IMPLEMENTED + SERVER-VERIFIED; restore UI browser-checked** | Deleted tab, 30-day expiry, type/name/dates, Restore/Permanent delete, purge; ownership and withdrawal checks. Appearance resets record a recoverable item and restoration reapplies it. Browser saw the tab and item architecture; expiration is asserted in SQL with controlled timestamps. The Deleted tab now also lists Run 4.3B's soft-deleted notes, layouts and collections and restores or permanently deletes them through the same RPCs (integration suite on the final chain). |
| 17 | External applications | **PRESERVED (decision)** | GUST review retained; unreviewed HTML not executed in the authenticated origin; Discord selfbot/client-token paths absent; Everythingle, both Krillion entries, standalone GUST and server-selection controls preserved. Xylora configuration remains owner-input dependent. |
| 18 | Outstanding Run 4 gaps | **PARTIAL** | Presence collapse/recovery, uploaded-background readability (15/15 storage suite), palette cache (measured 1 pixel read per URL) and forwarding after departure/blocking (14/14) are now verified. External-player failure handling could not be observed: an unreachable destination fires the iframe `load` event, so the fallback (which relies on `load` never firing) is unreachable in this environment. |
| 19 | Database/deployment | **LOCAL + CHAIN VERIFIED; production BLOCKED** | Final allocation verified on `geegle_chain_final`: `0001`–`0016` (Run 4.3A), **0017 Run 4.3B**, **0018 Run 5 (`98154cd`)**, `0019` cleanup. Migration issuance is fixed and must not be renumbered again. Production still needs owner approval, a verified backup and `pg_cron` enabled; Cloudflare logs/config remain unavailable. |
| 20 | Theme + tutorials | **PARTIAL** | New surfaces use theme variables and modal backdrops. Stable `data-tutorial` hooks added for notifications, profile, accounts, deleted, server reports, chat panel/conversations/resizer/composer, saved/pinned, background and group members. Full tutorial engine is Run 4.3C and was not built here. |
| 21 | Final verification | **PARTIAL** | Fresh 238 tests, typecheck, lint, build, database, storage 15/15, forward privacy 15/15 and recovery integration pass, plus a final-chain migration run. Messaging 30/30, background/share 15/15 and concurrency 13/13 were verified earlier on this branch; the re-run is blocked because Realtime is OOM-killed and the shared host causes GoTrue 504s and PostgREST timeouts. Realtime ES256 JWKS is fixed; external-player failure handling and production grants/Cloudflare remain owner/environment dependent. |

## Independent re-verification (2026-11-30)

This pass re-ran every gate from its own worktree and its own dev server. Three
environment facts changed the result:

- **Port 5176 is no longer this run's server.** Another FreeBuff workspace
  (`.hotfix-star`, cloud-projects) took 5176 and serves an app with no accounts
  configured, so early browser attempts hit "Accounts are not configured". This
  run started its own `vite --mode qa --port 5188 --strictPort` and the suites
  took `GEEGLE_BASE=http://127.0.0.1:5188`. The other session's server was left
  untouched.
- **Realtime is still OOM-blocked** (see `docs/run4_3a/REALTIME_SETUP.md`). With
  no Realtime service the app's sends still reach the server — Kong logs
  `POST /rest/v1/rpc/geegle_chat_send 200` and the row is committed — but the
  page's promise can stay unsettled, so a reply keeps its "Sending…" bubble and
  the first send-dependent UI checks fail. This is an environmental dependency,
  not a regression: the same suites passed 30/30 and 15/15 earlier on this
  branch while the Realtime container was alive.
- **Shared-host contention.** The 1.9 GB Docker VM and the host run three
  FreeBuff stacks. A burst of `57014 canceling statement due to statement
  timeout` from PostgREST and a `504` from GoTrue signup were observed; direct
  psql and curl calls of the same SQL/RPC took 1–30 ms at the same time.

### Gate results from this pass

| Gate | Result |
|---|---|
| `bun test tests` | **238/238 pass** |
| `bun run typecheck` | pass |
| `bun run lint` | 0 errors, 2 pre-existing warnings |
| `bun run build` | pass |
| Database suite | **ALL RUN 4.3A DATABASE CHECKS PASSED** |
| Recovery integration on final chain | pass (`geegle_chain_final`, 0017 4.3B, 0018 Run 5, 0019) |
| Scheduled cleanup jobs | active (`geegle-purge-expired-public` hourly :17, `geegle-purge-expired-deleted` daily 03:47) |
| Storage suite (own server) | **15/15 pass** |
| Forward privacy | **15/15 pass** |
| Messaging UI | 6 checks then a send-dependent reply stalls without Realtime (previously 30/30) |
| Public background + shared card | 9–11 checks; send-dependent cases stall without Realtime (previously 15/15) |
| Concurrency | blocked by GoTrue `504` on signup under host load (previously 13/13) |

### Harness fixes found during this pass

- The first-visit "Please wait…" notice and the guest "Save your progress"
  reminder share the overlay classes. The old dismiss helper fell back to the
  overlay's **last** button, which on the guest reminder is **Sign in**, opening
  the auth dialog and blocking the page. Dismissal now clicks only a known safe
  button (`Got it`, `Continue as guest`, `Close`, `Dismiss`, `Later`,
  `No thanks`) and never guesses.
- Conversation rows and notification/session panels load asynchronously; the
  suites now wait for the element instead of a fixed 1.2 s and retry a click
  after dismissing an overlay.
- `tests/changelog.test.mjs` assumed merged PR numbers are contiguous. PR 28
  merged while 24–27 stayed open, so it now asserts uniqueness, a positive PR
  number, a real merge time and newest-first order, and looks up the historical
  PRs by number instead of by position.

## Integration notes for Run 6 (final checkpoint)

`origin/main` is 8 commits ahead (PRs 24–28 merged). This branch is **6 commits
ahead** and has not been rebased or merged into main, so PR #25 reports
`mergeable_state: dirty`. The conflict surface is small and contains **no
migrations**:

```
scripts/changelog-notes.json
src/App.tsx
src/components/Chat.tsx
src/components/Settings.tsx
src/data/changelog.json
tests/changelog.test.mjs
tests/personalization.test.mjs
```

Every migration file merged cleanly in a dry-run merge, and `0015`–`0019` exist
only here plus the other run's branches, numbered as agreed. Integration order
that keeps this branch's evidence valid:

1. Merge main into `feature/geegle-run4-3a` (or rebase onto it) and resolve the
   seven files above, keeping Run 4.3C's onboarding/spotlight code in `App.tsx`
   and `Settings.tsx` alongside the Run 4.3A surfaces described in this file.
2. Run `bun test tests`, `bun run typecheck`, `bun run lint`, `bun run build`,
   then `scripts/qa/run43a-db-features.sql` and
   `scripts/qa/run43a-recovery-integration.sql` on a fresh chain database.
3. Re-run the browser suites with `GEEGLE_BASE` pointed at your own dev server
   (5176 can be owned by another workspace) and, if a Realtime host with ≥ 4 GB
   is available, `scripts/qa/run43a-realtime.mjs`.
4. Nothing in this branch writes production. Migrations `0009`–`0019` still
   await owner approval, a verified backup and `pg_cron`.

No local-only work is required for the checkpoint: the working tree is clean
apart from `src/data/changelog.json`, which is another run's in-flight
generated data and was deliberately not committed.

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
| Service tables | `public.tenants` (Realtime, holds the tenant signing secret) had RLS off and was readable by `anon`; `0019` enables RLS and revokes client grants, re-tested `401` |
| Username change | `geegle_change_username` updates `auth.users` and the profile in one transaction and refuses an address already used by another account |

Residual risks after this review: production grants do not exist yet, so the
manager table is empty there by design (`MANAGEMENT_GRANTS.md` is the prepared,
unapplied procedure); `public.tenants` shipped by Realtime was readable by
`anon` and is now RLS-enabled with client grants revoked in `0019`; and any
production private-content investigation still requires explicit owner
authorization, narrow scope and an audit trail. Storage policies are exercised
by the 15/15 storage suite. Full details: `docs/run4_3a/SECURITY_REVIEW.md`.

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
container described in `docs/run4_3a/REALTIME_SETUP.md` and a Docker VM with at
least 4 GB free. The tenant JWKS fix is **already applied** (ES256 object), so
the remaining failure is memory: the node is OOM-killed while two other runs'
stacks share the 1.9 GB VM.

Then continue with the blocked items only after owner authorization: production
migration, manager UUID grants, Cloudflare logs and a stable Realtime host.
