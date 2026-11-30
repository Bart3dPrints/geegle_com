# Run 4.1 verification: chat corrections and site-wide themes

Branch: `feature/geegle-run4-chat-theme-corrections` (from `main` `b33ede9`).
Pull request: [#20](https://github.com/Bart3dPrints/geegle_com/pull/20) (merged as `6428de0`).
Follow-up corrections: branch `feature/geegle-run4-1-final-corrections`.
Local preview: `http://127.0.0.1:5173/` (`npm run dev -- --mode qa --port 5173`).
Isolated project: `wkdlsaydqyymynoipmhl`. Production project: `oizdbkxnzwatytxcrvoo`.

Status vocabulary: **VERIFIED** (with environment), **IMPLEMENTED, UNVERIFIED**,
**PARTIAL**, **BLOCKED**.

## 1. P0 corrections

| Requirement | Status | Evidence |
| --- | --- | --- |
| Visitor counter counts signed-in accounts | VERIFIED (isolated stack + browser) | `useSocialPresence` leaves the old channel with a bounded await before joining, so the second join can no longer close the first. `run41-browser-check.mjs`: guest `3`, signed in `3`, after sign-out `3`; WebSocket frames show the `u…` presence key. |
| Friends empty state hidden when friends exist and never on a failed read | VERIFIED (browser) | `Friends.tsx` `Section showEmpty`; `friends.ts` distinguishes a failed read from an empty list. Browser check shows the real surface with no empty card. |
| Invisible mode removed, old preference harmless | VERIFIED (browser) | No `hidden` preference remains in `useSocialPresence`; `presenceKeyFor(userId)` takes one argument. Old client state is ignored. |

## 2. Chat

| Requirement | Status | Evidence |
| --- | --- | --- |
| Incoming bubbles left/gray, outgoing right/blue | VERIFIED (browser, computed styles) | `data-bubble=in|out`; outgoing `rgb(37, 99, 235)`, incoming `rgb(233, 236, 241)`; both capped at 75% of the column. |
| Three-dot menu 4–8px from the bubble, no layout shift | VERIFIED (browser) | Menu is 6px from the bubble on both sides (`data-message-menu`); hovering does not move the bubble. |
| No “Loading messages” flicker; stable empty state | VERIFIED (browser) | Thread state machine with `loadedId` + generation ticket; 12/12 samples showed only “No messages yet.” |
| Public unread dot, private/group numeric badge capped 99+ | VERIFIED (unit + browser) | `tests/theme-unread.test.mjs`; `data-unread-dot` vs `data-unread="2"`. |
| Public chat always first; pins below it and persisted | VERIFIED (browser, survives reload) | `data-conversation` order `[public, dm]`, `data-pinned="true"` after reload. |
| Per-account conversation pins | VERIFIED (isolated Supabase) | `geegle_conversation_pins` + `geegle_chat_set_pinned`. |
| DM background: presets, custom colour, overlay, reset | VERIFIED (browser) | Renders and persists per conversation; private bucket and signed links in `0008`. |
| DM background: real image upload | BLOCKED locally | The local stack has no storage API (`/storage/v1/version` → 503), so the browser check skips the upload step. The code path validates, resizes, re-encodes, overlays and stores per account; it is unchanged from Run 4 where it was verified against the hosted isolated project. |

## 3. Forwarding and moderation

| Requirement | Status | Evidence |
| --- | --- | --- |
| Forwarding stores a reference, not a copy | VERIFIED (isolated Supabase) | `0009` purges copied bodies; concurrency check asserts `0 forwards with copied bodies`. |
| Authorization resolved for the reader; revoked membership withholds; unsent/moderated hides | VERIFIED (isolated Supabase) | `geegle_chat_forward` + read-time resolution; `run41-concurrency.mjs` and `run41-moderation.mjs`. |
| Forwards cannot be edited | VERIFIED (isolated Supabase) | `geegle_chat_edit` refuses forwarded rows. |
| Moderator grants enforced server-side, no default admin | VERIFIED (isolated Supabase) | `geegle_moderators` written only by the service role; ordinary account gets `42501`; concurrency check shows no seeded administrator beyond explicit grants. |
| Public removal, temporary mute, report queue/resolve/dismiss, audit | VERIFIED (isolated Supabase) | `run41-moderation.mjs`: queue with body, removal clears body, report `resolution=removed`, audit rows, mute refused posting, DM stays closed. |

## 4. Themes and appearance

| Requirement | Status | Evidence |
| --- | --- | --- |
| 22 presets, each a complete palette | VERIFIED (unit + 44 screenshots) | `THEME_PRESETS`; every preset supplies header, background, card, elevated, border, text, muted, accent, chat, field, both bubbles. |
| Every preset visually distinct; Gray ≠ White; White bright; Black dark | VERIFIED (unit + screenshots) | GRAY, WHITE and BLACK now carry their own surface tones: light `bg` 87 / 98.5 / 99, dark `bg` 12 / 7 / 2, so gray shows a tinted page under lighter cards while white stays near-white. Distinctness and brightness are asserted in `theme-unread.test.mjs` and inspected in `docs/evidence/run41/presets/`. |
| Individual component colours (header, background, cards, search field, search text, primary text, secondary text, accents, chat sidebar, incoming and outgoing bubbles) with picker, hex, live preview and per-row reset | VERIFIED (browser) | `run41-theme-custom.mjs`: field override applies alone, survives reload, header override leaves the field alone, per-row reset returns only that element to the preset. |
| Custom colours persist for signed-in accounts across devices | IMPLEMENTED, UNVERIFIED | Stored in `settings->appearance` through `saveAppearanceSettings` (same path as the preset). Cross-device sync is not exercised in this run; the local path is verified. |
| Search field and every text input follow the theme | VERIFIED (44 preset/mode checks) | `--geegle-field` / `--geegle-field-text`; `.geegle-field` and `.input` use them; placeholders derive from the field ink. Audit: all 44 combinations pass 4.5:1, and dark pages never get a light field. |
| Header edge fade 8–20px | VERIFIED (screens) | 14px gradient under the sticky header. |
| Ambient lighting continuous, no bands, extends across the page | VERIFIED (pixel measurement + screenshots) | The previous layer covered only a top strip (pixel column returned to the plain background at y≈400). It is now five overlapping blobs plus a base tint on a blurred, oversized layer: the sampled column stays tinted for the full height with no step other than the header edge. |
| Theme/conversation-derived ambient, cached palettes, 250–400ms transitions | VERIFIED (browser) | `useConversationAmbient` caches by palette; `AmbientLayer`/`ChatAmbient` cross-fade the previous field out over 340ms. |
| Conversation background lights the surface around the conversation | VERIFIED (browser, two accounts, DM) | The glow previously lived inside the chat card, which clips its children, so a conversation colour could never reach the page. It is now rendered behind the panel (`Chat.tsx` section, layer spans 1024×654 around a 620px card). `run41-chat-ambient.mjs`: warm slate and teal DM backgrounds produce different palettes, the change fades (layers at opacity 0.10 → 0.60), settles to one layer, and stays blurred (36px) with no band. Screenshots `chat-ambient-solid-{warm,cool}.jpg`. |
| Ambient toggle persisted; off removes lighting only | VERIFIED (browser) | `run41-theme-custom.mjs`: layer `1 → 0`, custom colours untouched. |
| Reduced motion respected | VERIFIED (code + CSS) | Transitions collapse under `prefers-reduced-motion`. |
| Games and external apps unchanged | VERIFIED (inspection) | Theme variables are applied to the app root only; game iframes and external players are untouched. |

## 5. Database and concurrency

| Item | Status | Evidence |
| --- | --- | --- |
| `0009_geegle_chat_corrections.sql` | APPLIED AND VERIFIED on `wkdlsaydqyymynoipmhl` | Pins, moderation tables, report resolution, message moderation columns, reference-only forwarding, relaxed body constraint. Re-running it is safe: the body constraint is dropped before it is re-added. |
| `0010_geegle_pair_locks.sql` | APPLIED AND VERIFIED on `wkdlsaydqyymynoipmhl` | Advisory pair lock; locked accept/block; friendship guard now only applies while a friendship is active. |
| Concurrency behaviour | VERIFIED (isolated Supabase, 4 consecutive runs) | `run41-concurrency.mjs`: duplicate requests, reciprocal requests, block-versus-accept, edit-versus-unsend, 40/60 rate limit, no self-granted moderator, forwarding stores no copy. |
| Production migrations | BLOCKED — owner approval required | Neither 0009 nor 0010 has been applied to `oizdbkxnzwatytxcrvoo`. Both are additive and versioned after the deployed `0008`; no deployed migration was edited. |
| Rollback | VERIFIED (executed on the isolated stack) | `supabase/rollback/0010_geegle_pair_locks_rollback.sql` (7 statements) then `0009_geegle_chat_corrections_rollback.sql` (21 statements) both ran without error against the real schema and removed every object 0009/0010 add. The isolated stack was then restored by re-applying 0009 and 0010, and all suites below were re-run afterwards. Only disposable test data was touched; production was not involved. |

## 6. Commands actually run

| Command | Result |
| --- | --- |
| `npm run typecheck` | 0 errors |
| `npm run lint` | 0 errors, 2 pre-existing `react-refresh` warnings |
| `npm run build` | exit 0 |
| `bun test tests` | 192 pass, 0 fail |
| `bun scripts/qa/run41-browser-check.mjs` | ALL CHECKS PASSED (upload step SKIP: no local storage API) |
| `bun scripts/qa/run41-concurrency.mjs` | ALL CONCURRENCY CHECKS PASSED |
| `bun scripts/qa/run41-moderation.mjs` | ALL MODERATION CHECKS PASSED |
| `bun scripts/qa/run41-theme-audit.mjs` | 44/44 preset × mode combinations pass contrast and field checks |
| `bun scripts/qa/run41-theme-custom.mjs` | ALL CUSTOMISATION CHECKS PASSED |
| `bun scripts/qa/run41-chat-ambient.mjs` | ALL CONVERSATION AMBIENT CHECKS PASSED |
| `bun scripts/qa/run41-capture.mjs` | 11 screenshots, six viewports |

## 7. Evidence files

- `docs/evidence/run41/presets/light-*.jpg`, `dark-*.jpg` — every preset in both modes.
- `docs/evidence/run41/library-{blue-light,purple-light,green-dark,rose-light}-1440.jpg`.
- `docs/evidence/run41/chat-bubbles-menu-1440.jpg` and `chat-{1024x600,1280x720,1366x768,1920x1080,390x844}.jpg`.
- `docs/evidence/run41/custom-colours-ambient-off.jpg`.
- `docs/evidence/run41/chat-ambient-solid-warm.jpg`, `chat-ambient-solid-cool.jpg` — the conversation glow for two solid DM backgrounds.

## 8. Not verified here

- Production UI: nothing is deployed from this branch, so no production claim is made.
- Uploaded DM background in the local browser (storage unavailable) and image-derived ambient from an uploaded picture: the code path exists; local verification is blocked by the missing storage container.
- Cross-device sync of individual colour overrides.
- Moderator UI with a granted account: the server rules are verified through RPC; the panel is exercised only as an ordinary account (no tools shown).

## 9. Owner actions

1. Review PR #20 and approve merging. Do not merge before review.
2. Apply `supabase/migrations/0009_geegle_chat_corrections.sql` and then `0010_geegle_pair_locks.sql` to production `oizdbkxnzwatytxcrvoo` (backup first; both are additive).
3. No moderator is appointed. Moderator privileges stay unassigned and the
   ordinary interface shows no moderation tools (verified: `ordinary accounts
   see no moderation tools`). Reporting and blocking remain available.
4. Apply `0011_geegle_forward_privacy.sql` and `0012_geegle_presence.sql` after
   0009/0010, then deploy the matching client.
5. After deploy, re-run the browser journey against production; the local stack
   cannot verify hosted storage or Realtime.

## 10. Follow-up corrections (branch `feature/geegle-run4-1-final-corrections`)

| Item | Status | Evidence |
| --- | --- | --- |
| Production project identifier | CORRECTED | This document said `oizdbkxnzwytxcrvoo`; the verified production ref (`.env.prod.local`, `docs/RUN4_VERIFICATION.md`, Render history) is `oizdbkxnzwatytxcrvoo`. All three references corrected. |
| Forwarded-preview metadata leak | FIXED AND VERIFIED (isolated stack) | `0011`: when the source is unavailable the forwarded object is now `{"available":false}` only — no source message id, conversation id, original author or original timestamp. `scripts/qa/run41b-forward-privacy.mjs` covers authorised read, unsend, delete-for-me, leaving the source group, and a direct table read (column grant narrowed, pointer unreadable). 14 checks pass. |
| Presence identity | FIXED AND VERIFIED (isolated stack) | `0012`: authenticated visitors are counted from `geegle_presence`, written by a security-definer RPC from `auth.uid()`. A client cannot insert a row for another account or invent authenticated visitors; tabs and devices collapse to one row; stale rows expire. `tests/presence-identity.test.mjs` 5 pass, plus the full browser journey (visitor count still correct after sign-out). |
| Rollback architecture | REWRITTEN AND EXECUTED | The old scripts dropped tables that live functions still read. `supabase/rollback/README.md` documents the forward-fix policy, the irreversible data transformations (emptied forward copies) and the backup requirement. All four guards execute cleanly and leave chat, friends and presence working. |
| Moderator requirement | REMOVED | No moderator is created or appointed; setup instructions are gone from this document and the PR body. Reporting and blocking are unchanged. |
| Real DM image upload | BLOCKED (environment) | The hosted isolated project `wkdlsaydqyymynoipmhl` no longer has the social/chat schema — `geegle_list_social`, `geegle_chat_overview` and `geegle_presence_ping` are all absent, so it cannot host this test, and only anonymous credentials are available locally. The local stack has no Storage service and its Kong has no `/storage/v1` route. `scripts/qa/run41c-upload-ambient.mjs` is written and will run unchanged against any project with Storage plus the 0008+ schema; it has not been executed successfully, so the upload path remains **IMPLEMENTED, UNVERIFIED**. |
| Image-derived ambient | IMPLEMENTED, UNVERIFIED | Same blocker as the upload: no image can be stored in this environment. Solid-colour conversation ambient is verified (`run41-chat-ambient.mjs`). |
| Cross-device appearance sync | IMPLEMENTED, UNVERIFIED | The settings path is shared with the preset; two-context synchronisation is not exercised in this environment. |

## Run 4 final status (2026-11-29)

See `docs/RUN4_FINAL_COMPLETION.md` for the current matrix and evidence.
Presence now uses server-authorized `geegle_presence_ping` (0013) and the
forwarding Realtime publication/refresh is fixed by 0014. Verified this run:
20/20 Realtime forwarding checks, 18/18 real upload/ambient checks, 34/34
theme/star/category/cross-device checks, 204/204 unit tests, typecheck, lint and
build. Presence failure/recovery across live browsers, group-leave/block
forwarding, message-text contrast over images and reduced-motion emulation
remain unverified. Production 0009–0014 requires owner approval.
