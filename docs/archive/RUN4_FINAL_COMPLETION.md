# Run 4 final completion: verification report

Branch: `feature/geegle-run4-final-completion` (from `main` `dc4a309`).
Draft pull request: [#23](https://github.com/Bart3dPrints/geegle_com/pull/23).
Environment: local recovery stack on `127.0.0.1:5176` (`vite --mode qa`) with
Postgres `55432`, Realtime through Kong `55431`, storage-api `55433` and a
test-only proxy `55434` that supplies CORS and routes `/storage/v1`.
Production: `https://bartisawesome.onrender.com/`, project `oizdbkxnzwatytxcrvoo`.
Isolated hosted project: `wkdlsaydqyymynoipmhl`.

Status vocabulary: **VERIFIED**, **IMPLEMENTED, UNVERIFIED**, **PARTIAL**,
**BLOCKED**.

## Verification gates (run on this branch at `348ec05` + changelog fix)

| Gate | Result |
| --- | --- |
| `npm run typecheck` | pass (exit 0) |
| `npm run lint` | pass, 0 errors, 2 pre-existing `react-refresh` warnings in `src/theme/Ambient.tsx` |
| `npm run build` | pass (`vite build`, 4.61 s; existing >500 kB chunk warning) |
| `bun test tests` | **204 pass, 0 fail** across 29 files |
| Realtime forwarding | **20/20 checks** (`run43-realtime-forward.mjs`) |
| DM upload + ambient | **18/18 checks** (`run41c-upload-ambient.mjs`) |
| UI + cross-device appearance | **34/34 checks** (`run44-ui-corrections.mjs`) |
| Run 4.2 catalog/browser | **12/12 checks** (`run42-live-check.mjs`) |

Screenshots: `docs/evidence/run41/` (warm, cool, ambient off),
`docs/evidence/run44/` (expanded/collapsed categories at 1440, 1366 and 390,
star dark/bright, custom appearance, second device), `docs/evidence/run42/`
(Everythingle player, GUST player, proxy catalog).

## Requirement matrix

### Run 4.1

| Requirement | Status | Evidence / limitation |
| --- | --- | --- |
| Restore a working test environment | VERIFIED locally; hosted blocked | Local recovery stack has schema through 0014, private bucket `geegle-chat-backgrounds`, storage policies and Realtime. Storage-api was pointed at the wrong database and lacked the ES256 JWKS; both were corrected. The hosted isolated project still only has 0001–0006 and cannot be restored without credentials or an owner-run migration. |
| Server-authorized friend presence | VERIFIED (DB + tests) | Migration 0013; `geegle_presence_ping` only reports accepted friends and derives identity from `auth.uid()`. `tests/presence-identity.test.mjs`, `tests/friends.test.mjs`: 13/13 pass. |
| Presence lifecycle (tabs, devices, offline, channel failure) | PARTIAL | Listener/timer ownership and stale-green clearing are implemented and unit-tested; not re-exercised across two live browsers or a forced network drop this run. |
| Anonymous visitor count estimate | VERIFIED (existing tests) | Unchanged this run; documented as an estimate. |
| Invisible mode removed | VERIFIED (inspection + tests) | No preference path remains. |
| Forwarding metadata privacy (RPC/table) | VERIFIED | Migration 0014 plus `run43`; placeholder carries no body, source id, author, timestamp or conversation id. |
| Forwarding after edit / unsend / hide | VERIFIED (Realtime) | 20/20, including a live destination conversation refresh. |
| Forwarding after leaving a group / block / concurrent membership change | IMPLEMENTED, UNVERIFIED | Not exercised in this run. |
| Real DM image upload journey | VERIFIED | 18/18: real file input, compression, preview, save, cover sizing, reload, sign-out/in, second context, replacement, reset, signed-URL renewal, private object denial for another account, conversation and account isolation, invalid-file rejection. |
| Readable message text over an image | PARTIAL | Overlay is stored and screenshots captured, but the tested DM had no message text; contrast with real messages was not measured. |
| Image-derived ambient lighting | VERIFIED (visual + DOM) | Warm and cool fixtures produce different palettes; layer is blurred (`blur(36px)`), extends beyond the panel, fades smoothly, and off removes lighting only. |
| Solid/default/bright/dark/reduced-motion ambient | PARTIAL | Solid and theme behavior existed in earlier scripts but were not rerun against this branch; reduced motion was not emulated. |
| Palette extraction cached | IMPLEMENTED, UNVERIFIED | Cache exists in `imagePalette.ts`; no measurement this run. |
| Cross-device per-field appearance sync | VERIFIED | 34/34, including preset, mode, header, background, card, field, field text, primary/secondary text, chat, both bubbles, ambient and system mode. |
| Conversation pins / account switching / guest transition | PARTIAL | Pins were verified in earlier runs, not this one; account switching and guest→account sync were not retested. |
| Theme-aware star button | VERIFIED | Dark card `rgb(14,14,14)` with readable outline `rgb(168,168,168)`; favorited fill `rgb(251,191,36)`; bright card `rgb(255,255,255)` with dark outline. Hover was not separately measured. |
| Collapsible category selector | VERIFIED | 219→139 px, controls removed from layout, active category retained, persisted across reload, reachable at 390 px. |
| Reduced-motion for collapse | IMPLEMENTED | Motion duration is zero under `prefers-reduced-motion`; not emulated in the browser run. |
| Theme corrections preserved | VERIFIED | 22 presets; white/gray/black backgrounds `rgb(251,251,251) / rgb(222,222,222) / rgb(5,5,5)`; overrides independent; search field never white in the dark test. |
| Moderators | NOT REQUIRED | No moderator account, grant or tooling added. |

### Run 4.2

| Requirement | Status | Evidence / limitation |
| --- | --- | --- |
| Exactly one Everythingle card | VERIFIED | Search returns exactly one `Play Everythingle`. |
| Opens the real website automatically, no browser chrome | VERIFIED | Frame URL `https://everythingle.com/`, 1440×900, screenshot shows the real catalogue. |
| Everythingle from catalog / search / favorites / recently played / fresh session / reopened player | PARTIAL | Catalog+search verified; favorites, recently played and reopened-player paths not rerun. |
| Five Everythingle games played | IMPLEMENTED, UNVERIFIED | Site loads; individual game interaction not exercised. |
| Exactly one GUST card with normal interface | VERIFIED | One `GUST` proxy card, one server option, default `0`, frame `https://gust-browser.vercel.app/` with visible content and its own tour. |
| GUST failure handling / isolation / cleanup | PARTIAL | Geegle exit control present and frame is cross-origin; cleanup and failure paths not separately measured. |
| Existing providers and server selectors preserved | VERIFIED | 9/9 proxy selectors have options and a non-empty default; Helios and the others remain. |
| Meaningless `combobox.count() >= 0` removed | VERIFIED | Replaced with per-selector option/default checks. |

### Database and production

| Requirement | Status | Evidence |
| --- | --- | --- |
| Production migration state | **BLOCKED (owner approval)** | Production still tracks only 0002/0005/0006 plus preview migrations; `geegle_conversation_pins`, `geegle_presence` and `geegle_moderators` are absent, and `geegle_messages` lacks the moderation columns. Chat functions stop at the 0007/0008 set. The hosted frontend therefore cannot use the newer chat/presence features until 0009–0014 are applied by the owner. Migration history was not rewritten. |
| Forward-fix recovery policy | PRESERVED | Destructive rollbacks remain replaced by the documented forward-fix policy in `supabase/README` and existing recovery docs. No production recovery was attempted. |
| New corrective migrations | PREPARED | 0013 (presence) and 0014 (forwarding publication/refresh) are applied and tested locally only. |

## Regression audit

Preserved and covered by the 204-test suite: auth/password, friends/blocking,
visitor count, public chat, DMs, groups, edit/unsend/delete-for-me, forwarding,
unread, pins, themes/appearance/ambient, catalog, proxies, favorites, recents,
cloud saves, homepage, settings, changelog, Time & Date, Krillion, Krillion
Backup, YouTube. New work touched only the star surface, the category row, the
upload test fixtures, and the two new migrations.

## Remaining blockers and owner actions

1. **Production migrations 0009–0014** require explicit owner approval and a
   backup. They must be applied in order before the merged chat/presence UI can
   work in production. No production write was performed.
2. **Isolated hosted project** lacks the social/chat schema and cannot be
   restored through the available integration without DB credentials or an
   owner-run `supabase db push`. Local verification is complete; hosted
   re-verification remains blocked.
3. Run 4.2's Everythingle integration is a direct iframe, not GUST-backed; it is
   documented as such and was not misrepresented.
4. Not verified this run: group-leave/block forwarding, live multi-device
   presence failure/recovery, message-text contrast over images, reduced-motion
   emulation, palette-cache hit counting, Everythingle favorites/recents/reopen
   paths and five-game gameplay.

No merge, moderator appointment, purchase, onboarding walkthrough or Run 5 work
was performed.
