# Run 4.3A verification

Branch `feature/geegle-run4-3a`, based on `origin/main` (`cf95827`, PR #23
merged). Nothing here is merged or deployed. Commands below were run on the
local recovery stack (Supabase at 55431–55434, app at 5176) on 2026-11-28/29.

## Automated gates (current tree)

| Check | Command | Result |
|---|---|---|
| Unit/integration suite | `bun test tests` | 226 pass, 0 fail (33 files) |
| Types | `bun run typecheck` | pass |
| Lint | `bun run lint` | 0 errors; 2 pre-existing `react-refresh` warnings in `src/theme/Ambient.tsx` |
| Landing isolation | `bun scripts/qa/run43a-landing-isolation.mjs` | 16/16 pass |
| Chat + settings | `bun scripts/qa/run43a-chat-settings.mjs` | 18/18 pass |
| Profiles | `bun scripts/qa/run43a-profiles.mjs` | 25/25 pass |

Browser evidence: `docs/evidence/run43a/` (`landing-*`, `chat-full-1440.png`,
`chat-full-390.png`, `settings-blocked-1440.png`, `settings-profile-1440.png`).

## Requirement status

| # | Requirement | Status | Evidence / remaining |
|---|---|---|---|
| 2 | Independent landing appearance | **VERIFIED** | `src/landing/appearance.ts` palette; landing CSS contains no `--geegle-*`; `App.tsx` marks `data-geegle-surface`; 16 browser checks prove presets, wallpaper, dark/light and reload cannot repaint the landing. |
| 3 | GUST reference review | **VERIFIED (decision)** | `docs/run4_3a/GUST_REVIEW.md`: not hosted locally (Discord client token, ToS-violating selfbot, public WISP relays, unclear licence); the existing external proxy entry is kept. |
| 4 | Migration reconciliation / runbook | **VERIFIED (document)** / production apply BLOCKED | `docs/run4_3a/MIGRATION_RECONCILIATION.md`. Production is at 0008; 0009–0014 are genuinely absent; isolated hosted project only has base tables. No production writes made; owner approval + backup required. |
| 4b | Cloudflare Pages/Workers failure | **BLOCKED** | No Cloudflare configuration in the repo (Render `Procfile` only) and no deployment logs/credentials available. |
| 5 | Account switching | **NOT STARTED** | Needs a designed session store; would expose refresh tokens to the page if done naively. |
| 6 | Profiles | **PARTIAL — core verified** | Alias, bio and private avatar implemented (migration 0015, `ProfileSettings`, `src/lib/profile.ts`). Verified: owner save, stranger refusal, friend read, alias search, 1 MB private bucket, cross-account upload refusal, signed URL, UI save/reload/upload. **Username change intentionally not offered**: usernames map to synthetic auth emails, so it needs a server-side auth migration. Alias/avatar are not yet rendered in chat message lists. |
| 7 | Sessions list + new-session notice | **BLOCKED** | Supabase auth session listing requires a privileged server route; absent from this client-only project. |
| 8 | Protected management | **PARTIAL / BLOCKED** | Moderation RPCs and audit trail exist (0009). No owner authorization or Bart/Bart1 UUIDs were provided, so no privilege was granted. |
| 9 | Blocking improvements | **VERIFIED (local)** | Settings lists every blocked account and unblocks through `geegle_list_social`/`geegle_unblock_user`; browser + server checks in `run43a-chat-settings.mjs`. |
| 10 | Full-screen chat + resizable sidebar | **VERIFIED** | Flex layout fills the viewport under any banner; footer hidden on chat; divider drag 256→346 px, persisted in `geegle_user_settings.settings.chatSidebarWidth`, survives reload, cached locally. |
| 11 | Chat ambient / PM backgrounds | **PARTIAL** | Existing background editor untouched. Uploads, readability, reduced motion and palette cache were **not** re-verified this run. |
| 12 | Replies/reactions/saved/mentions/typing/read-unread/filter | **NOT STARTED** | Copy and forward already exist (forward verified by existing code/tests). |
| 13 | One-to-one receipts | **NOT STARTED** | Needs per-member delivery/read timestamps (new migration). |
| 14 | Edit within one hour + unsend | **IMPLEMENTED, UNVERIFIED this run** | 0009 enforces the window; UI shows `edited`/`Message unsent` in the existing public thread. A dedicated multi-account test was not run in 4.3A. |
| 15 | 72-hour public retention | **NOT STARTED** | Would delete data; needs owner-approved migration and a scheduled job. |
| 16 | Date/time separators | **VERIFIED** | 30-minute inactivity rule; real 45-minute-old message produced a `10:55 PM` separator in the browser; 7 unit tests. |
| 17 | Group icons / member search / invitations | **NOT STARTED** | Invite RPC exists (0008); acceptance UI and icons do not. |
| 18 | Notification centre | **NOT STARTED** | |
| 19 | Feedback rename + reports | **PARTIAL** | App entry renamed to “Feedback” with id/path/aliases preserved (test). Existing chat report/moderation paths untouched; no new server-report centre. |
| 20 | Deleted tab + 30-day recovery | **NOT STARTED** | |
| 21 | Theme coverage for new surfaces | **PARTIAL** | New profile/blocked/chat surfaces use theme variables; dark-mode screenshot review not repeated for every surface. |
| 22 | Tutorial registration | **NOT STARTED** | New surfaces carry `data-tutorial` hooks (`chat-panel`, `settings-blocked`) for Run 4.3C. |
| 23 | Outstanding Run 4 gaps | **NOT STARTED** | |
| 24 | Full evidence | **PARTIAL** | Gates and browser scripts above pass; build not run separately, screenshots exist for landing/chat/blocked/profile only. |

## Database changes in this branch

- `supabase/migrations/0015_geegle_profile_fields.sql` — additive columns
  `alias`, `bio`, `avatar_path`; `geegle_update_profile`, `geegle_set_avatar`,
  `geegle_profile`, updated `geegle_search_users`; private `geegle-avatars`
  bucket with owner-folder policies. Applied **locally only**.
- Production still has none of 0009–0015.

## How to resume

1. `bun test tests`, `bun run typecheck`, `bun run lint`.
2. Start the local stack and app on 5176, then run the three `scripts/qa/run43a-*.mjs` harnesses.
3. Continue with the NOT STARTED rows above, one migration + UI + browser test at a time.
4. Production apply of 0009–0015 remains blocked on owner approval and a verified backup.
