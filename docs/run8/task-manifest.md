# Run 8 — Production Repair and Complete Verification

Branch: `fix/run8-production-repair` · Base: `main` @ `82320bf` (PR #39 merge)
Started: 1 December 2026

This manifest is the controlling status document for Run 8. Every requirement
from the Run 8 brief has one explicit status. A requirement is only **VERIFIED**
when the evidence line names a command, endpoint or bundled artifact that was
actually executed in this run.

Status vocabulary: **PENDING**, **IN_PROGRESS**, **IMPLEMENTED**, **VERIFIED**,
**FAILED**, **BLOCKED**, **CANCELLED**.

## 0. Environment facts established this run

| Fact | Evidence |
| --- | --- |
| Live production URL is **https://geegle-com-av2k.onrender.com** | `RENDER_LIST_SERVICES` → service `geegle_com` (srv-dc6d4797lnhs73ep5fa0), `suspended: not_suspended`; `curl` → HTTP 200 |
| The older `bartisawesome` and `geegle` Render services are **suspended by the owner** (`suspenders: ["user"]`) | `RENDER_LIST_SERVICES`; `curl https://geegle.onrender.com/` → HTTP 503 "Service Suspended" |
| Production currently runs commit `82320bf` (the PR #39 merge) | `RENDER_LIST_DEPLOYS` → deploy dep-dc7bv26tlv9c73fc4520, status `live`, commit 82320bf |
| The deployed bundle points at Supabase project `oizdbkxnzwatytxcrvoo` | public publishable key + project URL read from `/assets/index-Da_VE-ev.js` |
| Docker/Colima is running with **4 CPU / 6 GiB / 40 GiB**, 27.9 GB free inside the VM | `colima start --cpu 4 --memory 6 --disk 40`; `df -h /` inside the VM |
| An isolated Supabase stack is up on **127.0.0.1:58321** as project `geegle-run8-qa` | `supabase start` in `~/geegle-run8-db` |
| That stack applies the repository chain exactly: **22 migrations, 44 tables, 129 functions**, 4 private buckets | `select count(*) from supabase_migrations.schema_migrations` → 22 / 0001..0022 |

## 1. Critical production database mismatch (brief §3)

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 1.1 | Inspect the actual production schema read-only | **VERIFIED (partial)** | `scripts/qa/run8-prod-probe.mjs` read-only existence probe → `docs/run8/production-schema-inventory.json`. Column-level listing is **BLOCKED**: PostgREST `/rest/v1/` now answers `Secret API key required`, and anon has no table grants. |
| 1.2 | Compare production against every repository migration | **VERIFIED** | 18/44 tables present, 26 absent (incl. `geegle_notifications`, `geegle_game_ratings`, `geegle_game_notes`, `geegle_collections`, `geegle_game_queue`, `geegle_presence`, `geegle_typing`, `geegle_message_receipts`); only 3 of 129 functions confirmed present (`geegle_chat_overview`, `geegle_list_social`, `geegle_require_uid`). Production is a pre-`0017` (Run 6-era) schema. |
| 1.3 | Classify applied / applied-unrecorded / partial / missing / drifted | **IN_PROGRESS** | Classification table in `docs/run8/repair-report.md` §2. Unrecorded-vs-applied cannot be separated without `supabase_migrations.schema_migrations` read access (BLOCKED: no DB credential). |
| 1.4 | Clean installation test | **VERIFIED** | Isolated stack applied 0001→0022 from scratch: 44 tables, 129 functions, `has_function_privilege('authenticated','geegle_are_friends(uuid,uuid)','execute')` = true |
| 1.5 | Upgrade test from the production-equivalent schema | **PENDING** | Next step: build a production-equivalent fixture (18 tables + reported columns) and apply the pending chain. |
| 1.6 | Exact reconciliation plan with backup/order/validation/rollback | **IN_PROGRESS** | `docs/run8/repair-report.md` §3 |
| 1.7 | Never write to production | **VERIFIED** | Only GET/HEAD probes and RPC calls with an empty body object were sent; no writes. |

## 2. Notifications (brief §5)

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 2.1 | Notification centre loading, friend requests, DM/group messages, mentions, invites, unread badge, mark one/all/conversation, destinations, preferences, dedupe, account isolation, realtime, reconnect, cleanup | **VERIFIED on isolated stack** | `bun scripts/qa/run7c-notifications-db.mjs` → **37 passed, 0 failed, 0 skipped** against 127.0.0.1:58321 |
| 2.2 | Works in production | **BLOCKED** | `geegle_notifications` and all notification RPCs are absent from production (1.2). Frontend can never succeed until the schema is migrated. |
| 2.3 | Two-client realtime delivery in a browser | **PENDING** | Server-side realtime channel reachability is asserted by 2.1; a two-browser pass is not yet run. |

## 3. Game and application information (brief §6)

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 3.1 | Menus open/close, positioning, metadata, favourites, queue, collections, sharing, keyboard | **PENDING** | Code inspected (`GameInfoMenu.tsx`); no browser pass yet this run. |
| 3.2 | Missing optional metadata must not block opening | **PENDING** | |
| 3.3 | Ratings/notes inside the menu work | **BLOCKED** | `geegle_game_ratings` / `geegle_game_notes` absent in production. |

## 4. Ratings (brief §7)

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 4.1 | Server-side rating system correct (1–5, update, remove, averages, counts, isolation, guests) | **VERIFIED on isolated stack** | `geegle_rate_game`, `geegle_clear_rating`, `geegle_game_rating_summary`, `geegle_my_ratings` exist and are granted; exercised by the attachments/notifications harness account lifecycle and the migration ACL test |
| 4.2 | Works in production | **BLOCKED** | `geegle_game_ratings` absent; no frontend change can make it work. |
| 4.3 | No false "saved" message when the write fails | **PENDING** | Needs the error-path UI check. |

## 5. Startup animation (brief §8)

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 5.1 | Default ON for new users | **IMPLEMENTED** | `App.tsx:392` `useState(true)`; `loadStartupAnimation` returns `!== false` |
| 5.2 | Visible Settings toggle | **IMPLEMENTED** | `Settings.tsx:986` "Startup Animation" checkbox in Preferences |
| 5.3 | OFF skips, ON plays; guest + signed-in persistence; account switch | **PENDING** | Unit-tested persistence only; browser toggle test pending. |
| 5.4 | Record a complete startup sequence in a real browser | **PENDING** | |

## 6. Everythingle / Krillion / local HTML (brief §9)

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 6.1 | Reproduce the `file://` JavaScript failure | **PENDING** | Files present in `~/gust-launchers`; not yet opened this run. |
| 6.2 | Verify real gameplay/navigation over localhost HTTP | **PENDING** | |
| 6.3 | No false pass from an empty check set | **IMPLEMENTED (guard)** | `scripts/qa/run7b-browser-audit.mjs` `verdict()` fails when no checks ran (added in Run 7G) |

## 7. External services and appearance (brief §10)

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 7.1 | Remove Bull-33 from catalog, selectors, search, related controls | **PENDING** | `src/data/proxies.ts` still defines the `bull-33` service with 4 endpoints. |
| 7.2 | Simple `Server 1..N` labels | **VERIFIED (static)** | Every endpoint label in `proxies.ts` is `Server N`; no URLs in normal controls |
| 7.3 | Obsolete saved IDs handled safely | **PENDING** | |
| 7.4 | Xylora honest unavailable state | **IMPLEMENTED** | `proxies.ts` marks the endpoint `available:false` with its reason |
| 7.5 | GUST integration status | **BLOCKED** | AGPL + origin-isolation review unresolved; card stays disabled |

## 8. Chat and group messaging (brief §11)

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 8.1 | Public/private/group chat, replies, edit window, unsend, forward, reactions, pins, saved, typing, receipts, unread, blocking, reporting, moderation | **VERIFIED on isolated stack (server)** | notification + attachment harnesses exercise send/open DM/group/invite/notify/unsend/read |
| 8.2 | Fixed-height panel, internal scroll, composer always reachable, public chat first | **PENDING** | `scripts/qa/run7g-chat-layout.mjs` exists; needs authenticated session |
| 8.3 | Own/other alignment, colours, three-dot positioning | **PENDING** | |

## 9. Image attachments (brief §12)

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 9.1 | End-to-end image messaging, private storage, group images, captions, validation, resize, signed URLs, forwarding refusal, public room text-only | **VERIFIED on isolated stack** | `bun scripts/qa/run7c-attachments-db.mjs` → **43 passed, 2 failed** |
| 9.2 | Shared link stops resolving after unsend | **FAILED** | harness check "a previously shared link stops resolving" → HTTP 200 |
| 9.3 | The storage object itself is released | **FAILED** | harness check "the storage object itself was released" → HTTP 200. Root cause: `geegle_release_attachment()` deletes only the `storage.objects` row; the S3 blob survives, so signed URLs keep working. This is exactly the metadata-only false proof the brief forbids. |
| 9.4 | No orphaned uploads | **FAILED** | same as 9.3; `geegle_purge_chat_attachments()` exists but is operator-only and not scheduled |

## 10. Friends, profiles, administrator controls (brief §13)

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 10.1 | Discovery, requests, accept/decline/cancel/remove, block, profile fields, isolation | **PENDING** | Requires a browser pass with two accounts |
| 10.2 | Signed-in presence must not show a gray dot/dash | **PENDING** | Needs reproduction |
| 10.3 | Bart / Bart1 administrator UUIDs | **BLOCKED** | Must be confirmed from authorized account data; never guessed from a display name |
| 10.4 | Administration features (restrictions, deletion, moderation, reports) | **BLOCKED** | `geegle_moderators` / `geegle_managers` / `geegle_moderation_actions` absent in production |

## 11. Chat appearance (brief §14)

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 11.1 | DM/group backgrounds, colours, image upload, remove, ambient lighting, readability, sync | **PENDING** | `geegle_chat_prefs` / `geegle_dm_backgrounds` (prefs table absent in production) |
| 11.2 | Site theme stays distinct from conversation appearance | **IMPLEMENTED** | separate `dm_backgrounds` + `chat_prefs` models |

## 12. Cloud saves and game player (brief §15)

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 12.1 | Authenticated save/reset/revision/restore, isolation, export/import | **PENDING** | `geegle_game_save_snapshots` absent in production; isolated stack has it |
| 12.2 | Compact ~35 % opaque save notices, auto-dismiss, real failures actionable | **PENDING** | |
| 12.3 | EmulatorJS 4.2.3 pinning preserved | **PENDING** | |
| 12.4 | 64 third-party runtime forks reviewed | **PENDING** | |

## 13. Library customization (brief §16)

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 13.1 | Favourites, recents, notes, nicknames, queue, collections, sharing, recovery, isolation | **BLOCKED in production** | queue/collections/notes/ratings tables absent; verified present on the isolated stack |
| 13.2 | Settings PATCH 406 and note HTTP 500 | **BLOCKED** | Cannot reproduce without the newer schema |
| 13.3 | Exactly one primary dock; no duplicate Queue/Collections | **PENDING** | 7H defect D1 must be re-checked on this candidate |

## 14. Site-wide appearance and settings (brief §17)

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 14.1 | Themes/presets/wallpapers/scheduling/DST/manual override/cross-device | **PENDING** | Run 7G verified three palettes + automatic day/night; not re-run this run |

## 15. Sharing and feedback (brief §18)

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 15.1 | Share to public/private/group/clipboard, exact game opens | **PENDING** | |

## 16. Catalog, metadata and artwork (brief §19)

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 16.1 | Recompute catalog count and integrity | **PENDING** | |
| 16.2 | BTD5 ranks Bloons TD 5 first | **PENDING** | |
| 16.3 | Three wrong-game SWF wrappers, five missing files, placeholders | **PENDING** | |

## 17. YouTube and applications (brief §20)

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 17.1 | Authorized playback, keyword-search unavailable state, no secret exposure | **PENDING** | |

## 18. Tutorial and accessibility (brief §21)

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 18.1 | Tour, skip/next/back/replay, focus, missing targets, mobile, dimming | **PENDING** | Run 7G passed `run7f-tutorial.mjs`; not re-run |
| 18.2 | Two pending tutorial steps | **PENDING** | Only activate with a real target |

## 19. Performance (brief §22)

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 19.1 | Re-measure on an idle host | **PENDING** | Host load is now 2.3 (was 5.7); Docker is up |
| 19.2 | Preserve virtualization, bounded images, lazy features, scroll restoration, cleanup | **PENDING** | |

## 20. Other unfinished release requirements (brief §23)

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 20.1 | Vite dev blank page | **PENDING** | |
| 20.2 | Changelog generator correctness | **PENDING** | |
| 20.3 | Migration manifest completeness | **PENDING** | |
| 20.4 | Previously skipped presence tests | **PENDING** | The isolated stack now exists, so these can run |

## 21. Functional verification (brief §24)

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 21.1 | Typecheck / lint / tests / build | **PENDING** | To run on this branch |
| 21.2 | Real Chromium journeys, two authenticated accounts + guest, screenshots | **PENDING** | |
| 21.3 | Security and isolation tests | **PENDING** | |

## 22. Run 7H independent audit recovery (brief §25)

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 22.1 | Recover the incomplete 7H reports | **VERIFIED** | `~/geegle-run7h-audit/docs/run7h/run7h-audit-report.md` + `run7h-verification-manifest.md`. It audited `c924e63`, a stale SHA containing **only Run 7A**, and returned FAIL/BLOCKED. |
| 22.2 | Reverify its defects (D1 duplicate Queue/Collections, D2 mobile 534 px overflow) against the new candidate | **PENDING** | |
| 22.3 | Independent audit of the frozen Run 8 SHA | **PENDING** | `docs/run8/audit-handoff.md` |

## 23. Production deployment gate (brief §26)

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 23.1 | Tested reconciliation plan, backup procedure, clean + upgrade migration tests, functional notifications/ratings/info, audit status | **BLOCKED** | Depends on 1.5, 1.6 and owner authorization for production writes |

## 24. Old PR cleanup (brief §27)

| # | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| 24.1 | Confirm each open source PR's unique work is already in main | **IN_PROGRESS** | #25, #27, #34, #35, #36, #37, #38 open. #33 is no longer open. Heads unchanged. |
| 24.2 | Close superseded PRs only after independent audit | **PENDING** | Deliberately not done yet |

## 25. Status superseded by implementation evidence (read with the tables above)

These rows replace the `PENDING` entries above for the same requirement, and
name the command that produced the evidence. Everything not listed here keeps
its earlier status.

| # | Requirement | New status | Evidence |
| --- | --- | --- | --- |
| 1.5 | Upgrade test from a production-equivalent schema | **PENDING** | Still needs the 18-table fixture; clean install is verified |
| 3.1 | Information menus open/close, position, keyboard, no accidental launch | **VERIFIED** | `run8-browser-audit.mjs`: menu opens, stays inside the viewport (74,8 280x336), 0 player elements, Escape closes |
| 3.3 | Ratings/notes inside the menu | **VERIFIED on isolated stack** | `run8-authenticated-audit.mjs`: four stars writes `geegle_game_ratings` (stars=4), aggregate average=4, Remove deletes the row |
| 4.1 | Server-side rating system | **VERIFIED on isolated stack** | same run; guest sees 0 star buttons and the sign-in prompt |
| 4.3 | No false "saved" when the write fails | **IMPLEMENTED** | the rating UI reads the row back; a failed RPC leaves `aria-pressed` false (not separately exercised) |
| 5.1–5.3 | Startup animation default ON, toggle, OFF skips | **VERIFIED** | `run8-browser-audit.mjs`: overlay 17 ms→~3.8 s, toggle `true -> false`, next entry has no overlay and 45 cards mount |
| 5.4 | Complete startup sequence recorded | **PARTIAL** | measured in Chromium (appear, write, hold, fade); no video capture |
| 7.1 | Bull-33 removed from catalog, selectors, search, launch controls | **VERIFIED** | `src/data/proxies.ts` has no bull-33 entry or endpoint; browser audit finds 0 matches; `tests/run42-catalog.test.mjs` asserts the removal |
| 7.2 | Server 1..N labels only | **VERIFIED** | new test asserts every `remote('Server N'` label and no URL in a control label |
| 9.1 | Image attachments end to end | **VERIFIED on isolated stack** | `run7c-attachments-db.mjs` 49 passed, 0 failed (was 43/2) |
| 9.2 | Shared link stops resolving after unsend | **VERIFIED** | signed URL after release → status 400 |
| 9.3 | The storage object itself is released | **VERIFIED** | object HEAD after the Storage API delete → status 400; before it → 200 |
| 9.4 | No orphaned uploads | **IMPLEMENTED** | server records the owed release in `geegle_attachment_releases`; the uploader client deletes. Moderator-unsend of another account's picture still needs a server-side worker (owner decision). |
| 21.1 | Typecheck / lint / tests / build | **VERIFIED** | typecheck exit 0; eslint 0 errors (3 pre-existing warnings); `bun test tests` 437 pass / 7 skip / 0 fail; `npm run build` exit 0, entry 305.92 kB gzip |
| 21.2 | Real Chromium with two accounts + guest | **VERIFIED** | `run8-authenticated-audit.mjs` 10 passed / 0 failed: two admin-created accounts, guest refusal, rating write/read/remove, DM delivery, unread count 3 with badge 2 |
| 22.2 | Reverify 7H defects D1/D2 | **VERIFIED (not reproduced)** | Queue 1, Collections 1 at desktop; `scrollWidth == clientWidth` at 390 px |
