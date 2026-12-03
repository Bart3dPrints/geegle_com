# Release backlog

Last updated: 3 December 2026, Run 9.2
(`run9/complete`, based on PR #41 and PR #40).

## Run 10A status (3 December 2026)

The integration branch contains a conflict-free merge of `origin/main` (PR #44,
then PR #45/46 hosting), the owner's save-menu work, and the published
`run10/player-cloud-saves` branch (`6be63a5`, 911 EmulatorJS wrappers set to
`save-state-location: browser`). It was published as `run10/shared-base` at
`cc2a1d8`. PR #43 is mergeable. The two other worker branches were never
published.

Run 10 added migration `0026`, which removes the implicit `PUBLIC`/`anon`
`EXECUTE` the chain had left on 21 Geegle functions while **preserving each
function's real authenticated privilege**. A first draft granted authenticated
everywhere and was caught by audit: it would have re-opened the expiry purges to
any signed-in account. The fixed migration is verified by a cross-account purge
attempt that is now refused, and the audit is 15/15.

The production reconciliation was re-verified read-only: 36 of 37 signatures
match the chain, 15 bodies are intentionally replaced, one differs only by
comments, one is the documented entry-gate hotfix, and the old two-argument
`geegle_chat_send` is dropped by `0016`.

Geegle-scoped backup, restore and rollback are implemented. The rehearsal passes
**15/15** on 26 migrations, including rollback after a committed defect that
writes its migration ledger row (the ledger is now restored). Storage bytes
round-trip **8/8**. Attachment queue semantics pass **10/10** using the real
unsend and manager-removal RPCs. Typecheck 0, lint 0 errors, **469 tests pass**,
build 319.35 kB gzip.

The frontend compatibility gate fails against today's production catalog (45
names absent plus the three-argument `geegle_chat_send`, so 46 incompatible
dependencies) and passes against the upgraded catalog, so the schema must be
applied before the frontend is deployed. The gate checks names and literal
argument counts, not columns. Cloudflare Pages is a pre-existing failing check
on `main` and this branch; it is reported as FAILED with a dashboard owner
action. No production migration or deployment was performed.

See `docs/run10/run10-report.md`, `docs/run10/database-reconciliation.md` and
`docs/run10/backup-restore.md`.

## Run 9 status (2 December 2026)

Run 9 replaces the player chrome with a full-viewport surface and two icon
controls (EXIT top-left, or bottom-left for external apps; FULLSCREEN top-right),
returns to the exact library view on exit, moves save management into the card
information menu, adds the startup on/off preference, and adds six opt-in
procedural backgrounds with Appearance controls and pause/reduced-motion/DPR
limits. It also builds `Geegle-offline.html`, which opens from a real `file://`
URL and launches a local game while keeping its sibling `public/` assets.

Run 9.2 removed Xylora completely, moved active production references to
`https://bartisawesome.livops.app`, provisioned an isolated local Supabase QA
stack with two disposable accounts, and closed the authenticated gaps. Verified
locally: typecheck 0, lint 0 errors, **450 tests (450 pass, 0 skip, 0 fail)**, a
317.29 kB gzip entry (no regression from 317.22), and a 1.44 MB offline build. Player,
startup, backgrounds, Everythingle, Krillion and Krillion Backup have screenshots
and observable interaction evidence in `docs/evidence/run9/`. GUST remains
**BLOCKED**: the supplied GUST bundles are truncated, require public WISP relays
and include a Discord user-token client; no endpoint was invented.

Run 9.2 two-account evidence: Realtime 15/15 (presence, typing, Seen without
refresh, reconnect, isolation), messaging UI 30/30, player history 15/15,
moderation all pass, forward privacy all pass, attachments **98/98**,
notifications **37/37**, and presence **6/6**. Cloud saves now prove actual
restoration: Spacebar Clicker 13→13 and Quantum Clicker 18→18 in a brand-new
browser context, with a second account starting at 0; automatic sync,
export/import validation and offline recovery pass **37/37 with one honest
skip** (2048 loads from a CDN and stores nothing). EmulatorJS boots on its pinned
runtime and produces a 13.8 KB state in the account-scoped `/data/saves`
database; a full save-state reload is still unverified.

The Run 9 audit is complete (three passes, final at `60d3eb5`). The Run 9.2
candidate has its own independent audit; the previous audit does not cover the
new fixes. Authenticated two-account acceptance is now complete in the isolated
environment. The owner-authorized production deployment remains open.

The Run 8.2 production body gate is now reviewed: 37 Geegle functions, 30 body
differences, 17 superseded by 0009–0025 and 20 last-defined bodies read. No
unpublished Geegle hotfix was found; the full 25-file chain rehearses 25/25 on
the production-shaped fixture and an empty database. Production is still
untouched and still serves V1.5.0. See `docs/run9/production-rollout.md`.

Not verified in Run 9.2: EmulatorJS battery-save/save-state reload, browser-only
manager moderation and account deletion, ratings/collections/notes 406/500 in
the browser, full appearance/tutorial re-audits, origin isolation for bundled
games, physical Chromebook performance, and any deployed Run 9 behavior. The new
domain currently serves an older bundle that still contains Xylora; production
migrations and the frontend deployment require explicit owner authorization.

See `docs/run9/task-manifest.md`, `docs/run9/run9-report.md`,
`docs/run9/gust-assessment.md`, `docs/run9/production-rollout.md` and
`docs/run9/audit-handoff.md`.

## Run 8.2 status (2 December 2026)

Attachment release is now verified rather than asserted. Migration `0025` makes
the release authorization queue-backed (a live message can never be released),
replaces client-claimed completion with a read of `storage.objects`, adds bounded
exponential backoff with a manager-only backlog and requeue, and records manager
removals in the moderation history. The release edge function requires a queued
row, checks the conversation prefix, re-checks storage instead of trusting a
`released` row, and fails closed on listing errors. The moderator unsend control
is wired into the message menu for accounts the database names as managers.
Attachments + moderation **98/98**, notifications 37/37, unit tests 444 (438
pass, 6 skip, 0 fail), typecheck 0, lint 0 errors, build 306.32 kB gzip entry.

The production rehearsal was rebuilt from read-only introspection instead of the
two-function fixture: 18 exact tables, 45 real function signatures/owners/ACLs,
77 policies, both buckets, the realtime set, the six legacy history rows and
synthetic data at production counts. The full chain now applies **25/25** to the
production-shaped database and to an empty one, with unrelated client-site
objects unchanged and Geegle row counts preserved.

**New release blocker:** production records no repository migration and 30 of the
37 shared function bodies differ from the repository's 0001-0008 definitions, so
replaying those files would silently replace live behaviour. Rollout is gated on
per-function review (`docs/run82/production-rollout.md`). **Run 9 completed that
review** — see `docs/run9/production-rollout.md`; there is no unreviewed Geegle
hotfix. Production is still untouched and needs owner authorization.

Not verified in this run: actual gameplay cloud saves, two-client Realtime and
presence, browser review of the moderator dialog and responsive layouts,
ratings/library/settings passes, catalog integrity, GUST gameplay, and any
performance measurement.

See `docs/run82/run82-report.md`, `docs/run82/task-manifest.md` and
`docs/run82/audit-handoff.md`.

## Run 8.1 status (1 December 2026)

Attachment release is now complete rather than uploader-dependent. Migration
`0024` adds a durable release queue (owner, state, attempts, last error), the
missing moderation entry point `geegle_manager_unsend_message`, and the RPCs a
client needs to queue, enumerate and complete a release; the `release-attachment`
edge function performs the privileged delete with a key the browser never sees.
Deletion is proven against the object (service-role HEAD returns 400 after) and
against a previously minted signed link, not against metadata. Attachments
77/77, notifications 37/37, unit tests 438 pass / 6 skip / 0 fail.

The production schema was finally inspected read-only through the Supabase
integration: **18 tables, 37 functions, 6 recorded migrations**, sharing `public`
with an unrelated client-site app. A production-equivalent fixture was built and
the whole 24-file chain was replayed against it: **24/24 clean**, 18→45 tables,
2→134 functions, and the result matches a clean install on 789 normalized schema
lines. Data survives (only 0009's documented forward-text purge and regenerated
save revisions differ), and a dump/restore reproduces the data fingerprint
exactly. Production is still untouched and needs owner authorization.

See `docs/run81/run81-report.md` and `docs/run81/audit-handoff.md`.

## Run 8 status (1 December 2026)

Run 7 was merged and deployed (`82320bf`, live at
`geegle-com-av2k.onrender.com`), but **production runs a Run 6-era database**.
A read-only probe found 18 of 44 tables and 3 of 129 functions; notifications,
ratings, notes, collections, queue, presence and receipts do not exist there.
That single mismatch is why the owner saw broken notifications, ratings and
game information. Nothing in Run 8 makes production work; only an approved
migration does.

Repaired and verified on an isolated stack this run: unsending a picture now
releases the stored object through the Storage API instead of only deleting its
metadata row (the false proof this backlog must never accept again), the
information menu can no longer open above the viewport, Bull-33 is withdrawn
from every surface, and a signed-out visitor no longer calls a manager RPC.

Evidence: notifications 37/37, attachments 49/49, guest browser audit 15/15,
authenticated browser audit 10/10 (two accounts, real rating writes, real DM
delivery), unit tests 437 pass / 7 skip / 0 fail, typecheck and build clean.
See `docs/run8/repair-report.md` and `docs/run8/task-manifest.md`.

Still blocked: the owner must supply read-only production database access and
authorize the reconciliation; the seven old source PRs stay open until an
independent audit of this candidate passes.

Nothing here is cancelled. Each item keeps the workstream that owns it, what is
actually missing, how to reproduce the gap, what it depends on, and what would
count as verification. Status vocabulary: **NOT STARTED**, **IN PROGRESS**,
**IMPLEMENTED BUT UNVERIFIED**, **VERIFIED**, **BLOCKED**.

---

## Run 7G status (1 December 2026)

Runs 7A–7F are integrated into one branch and every source PR is still open.
The full evidence table, the continuation instructions and the migration runbook
live in `docs/run7/7G.md`; the per-item status is in
`docs/run7/7G-task-manifest.md`.

What Run 7G verified on the production build: typecheck, lint, 431 tests (0
failures), the build, catalog integrity (2,684 rows, 0 duplicate paths, 0
duplicate builds), and five browser audits — interface consolidation (one dock,
one Queue, one Collections, no overflow at 390 px), catalog and search (BTD5
ranks first), external applications (Everythingle, official Krillion, Krillion
Backup; GUST correctly disabled), appearance (three palettes, automatic
day/night, DST) and tutorials.

What Run 7G repaired: two integration defects found by typecheck, a database
privilege outage (`0017` revoked `EXECUTE` on `geegle_are_friends` from
`authenticated` and never restored it, breaking the avatar storage policy —
repaired in migration `0022` and now guarded by `tests/migration-acl.test.mjs`),
a false pass in the Run 7B browser audit, the attachment harness's bodyless
`Content-Type`, and two missing entries in the migration manifest.

What is still open is almost entirely infrastructure: the Docker VM disk is
100 % full, so no migration chain, live Realtime, attachment or authenticated
cloud-save check can run. See `docs/run7/7G.md` §4 for the exact owner action.
The performance timings also need an idle-host re-measure; only the structural
guarantees are proven.

---

## A. Blocking verification for this release

| # | Item | Status | Owner | How to reproduce / what is missing |
| --- | --- | --- | --- | --- |
| A1 | Live Supabase suites (presence, auth, cloud save) | BLOCKED | 4.3A / Run 5 | `bun test tests` skips 6 suites because `.env.qa.local` does not exist. Needs an isolated project fixture (authoring reference: `wkdlsaydqyymynoipmhl`), then re-run with real, disposable accounts. |
| A2 | In-app startup sequence end-to-end | PARTIALLY VERIFIED | 4.3C / Run 6.1 | Run 6.1 re-ran the entry in Chromium against a production build: typing `games` then pressing the landing search button reached `openLibrary` (history state `geegle-view: library`, library DOM present), so the unlock path works. The finished wordmark was rendered on its own and reads G‑e‑e‑g‑l‑e. Still not observed frame-by-frame in the running app: the stroke pacing, hold, fade, staggered cards and popup gating. Unit tests cover the wiring and total timing. |
| A3 | Startup Animation toggle in the running app | IMPLEMENTED BUT UNVERIFIED | Run 6 | Settings → Preferences → Startup Animation. Toggling off should open the library with no overlay; toggling on should play it on the next entry; signing in on a second device should show the same value. Unit-tested persistence only (`saveStartupAnimation`/`loadStartupAnimation`); the setting still gates the sequence in `App.tsx`. |
| A4 | Migrations `0015`–`0018` | NOT STARTED | 4.3A / 4.3B / Run 5 | Apply the chain to an empty database, then to a copy of the production schema level. Check RLS, grants, `SECURITY DEFINER`, `search_path`, recovery expiry, scheduled cleanup. No Postgres fixture was available in this environment. |
| A5 | `vite dev` renders a blank page | NOT STARTED | Run 6 | `npx vite --host 127.0.0.1 --port 57123` loads every module with 200 but `#root` stays empty; `vite preview` of the production build renders fine. Needs triage of `installStorageGuard()` and the module graph in dev mode. |

## B. Run 4.3A — social, accounts, chat

| # | Item | Status | Notes |
| --- | --- | --- | --- |
| B1 | Authenticated Realtime delivery | BLOCKED | Requires a properly signed JWT against the hosted project; authentication must not be weakened to make it pass. |
| B2 | Storage-backed chat backgrounds | IMPLEMENTED BUT UNVERIFIED | Custom colour, upload, replace, remove, cross-device sync and authorization on the storage object were not exercised without a live project. |
| B3 | Image-derived ambient lighting | IMPLEMENTED BUT UNVERIFIED | Needs a real uploaded image; check readabilty and that no stripes or rectangular boundaries appear, and that Performance settings can disable it. |
| B4 | Palette caching | NOT STARTED | No cache was added; palettes are recomputed. Low priority. |
| B5 | Forwarding concurrency | IMPLEMENTED BUT UNVERIFIED | Two simultaneous forwards of the same message were not tested. |
| B6 | Recovery flows after network interruption | IMPLEMENTED BUT UNVERIFIED | Presence recovery, reconnect and concurrent membership change during blocking or group departure. |
| B7 | One-hour edit window and unsend | IMPLEMENTED BUT UNVERIFIED | Server-enforced window; unsent messages must leave no placeholder and leak nothing through replies, pins, forwards or saved messages. |
| B8 | Management UUIDs for Bart / Bart1 | BLOCKED | Must be confirmed through authorized account information, never guessed. No production privilege was granted. |

## C. Run 4.3B — customization, collections, layouts

| # | Item | Status | Notes |
| --- | --- | --- | --- |
| C1 | Collections end-to-end | IMPLEMENTED BUT UNVERIFIED | Create, rename, add/remove, delete, restore, share with an accepted friend, contributor permissions, cross-account isolation. Previously reported as "created but not appearing"; needs a browser pass. |
| C2 | Private notes 500 / Settings PATCH 406 | NOT STARTED | Reported HTTP errors were never reproduced against a live project; cannot be fixed blind. |
| C3 | Queue drag reordering | IMPLEMENTED BUT UNVERIFIED | Order, persistence, sync and launching from the queue. |
| C4 | Sharing clipboard + destination | IMPLEMENTED BUT UNVERIFIED | One sharing contract across 4.3A/4.3B; verify the card carries name, artwork, stable id and opens the exact game in public, private and group chat. |
| C5 | Layout editor matrix | IMPLEMENTED BUT UNVERIFIED | Create/save/load/rename/duplicate/delete/restore, undo/redo, lock, reorder, hide, desktop vs mobile, overwrite confirmation, one dock. |
| C6 | Day/night scheduling | IMPLEMENTED BUT UNVERIFIED | Manhasset, New York, `America/New_York`, DST boundaries, independent day/night themes and wallpapers, manual override, midnight crossing, reload. Verify with a controlled clock. |
| C7 | 22 theme presets × surfaces | IMPLEMENTED BUT UNVERIFIED | Presets are intact (`neutral`…`black`, 22 total). Every surface list in the run brief (header, cards, chat, dialogs, player, collections…) still needs a visual pass in White/Gray/Black and one colour theme. |
| C8 | YouTube keepouts | BLOCKED | Restricted API key unavailable; keyword search must keep its explicit unavailable state. URL playback is preserved. |

## D. Run 4.3C / Run 6 — tutorials, startup, accessibility

| # | Item | Status | Notes |
| --- | --- | --- | --- |
| D1 | 2 pending tutorial steps | NOT STARTED | `src/tutorials/registry.ts` still has 2 `status: 'pending'` steps whose features/targets do not exist yet. Activate only with a real target. |
| D2 | Tutorial accessibility matrix | IMPLEMENTED BUT UNVERIFIED | Keyboard navigation, focus restoration, missing-target fallback, compact card inside the viewport, mobile positioning, dim+blur with a sharp target. |
| D3 | Section and full replay | IMPLEMENTED BUT UNVERIFIED | Progress tracking and cross-device sync require an account. |
| D4 | Startup recording | NOT DONE | A full entry-to-reveal recording was not captured this session; only static frames of the wordmark harness exist. |
| D5 | Wordmark timing polish | VERIFIED (geometry) | Writing is 2640 ms with per-stroke easing; if the owner wants the `g` descender or the final `e` to read more distinctly, that is a design iteration, not a defect. |

## E. Run 4.4 — catalogue research and search

| # | Item | Status | Notes |
| --- | --- | --- | --- |
| E1 | Unresearched games | IN PROGRESS | 2,146 unresearched at checkpoint `346a488`, reduced by the later batches merged in (405 + 270 recorded in the merged commits). The exact remainder must be recomputed from the metadata coverage report before the next research pass. |
| E2 | Derived-only research slice bias | NOT STARTED | The slice generator over-selects entries that only have derived aliases; needs a provenance-weighted selection rule. |
| E3 | Incomplete gameplay metadata | IN PROGRESS | Unknown metadata is explicitly included in filters rather than fabricated. Keep it that way. |
| E4 | 26 shared-build groups | NOT STARTED | Groups reported as sharing one build; each needs a decision (keep, split, or mark) with source evidence. |
| E5 | 122 placeholder asset references | NOT STARTED | Placeholder artwork references; replace with real art where licensing allows. |
| E6 | 5 missing game files | NOT STARTED | `tests/reset-capability.test.mjs` pins the current missing-file manifest; the five missing sources stay documented rather than silently reassigned. |
| E7 | BTD5 and short-query relevance | IMPLEMENTED BUT UNVERIFIED | Verify in a browser that "btd5" ranks Bloons TD 5 first and that short unrelated queries do not return thousands of rows. |
| E8 | Grid/list doesn't reset search or filters | IMPLEMENTED BUT UNVERIFIED | Needs one interaction check. |

## F. Run 5 — player and cloud saves

| # | Item | Status | Notes |
| --- | --- | --- | --- |
| F1 | Per-game gameplay verification | PARTIAL — 2 games verified | Spacebar Clicker (13→13) and Quantum Clicker (18→18) restored their own values in fresh browser contexts on the local QA stack; every other title is mechanism-compatible, not verified. |
| F2 | 914 EmulatorJS wrappers | PARTIAL | One shared adapter is tested per architecture; a real 4.2.3 runtime probe boots `cl1942nes` with a 13.8 KB state and account-scoped storage. No 900-wrapper playthrough. |
| F3 | Emulator battery saves and save states | PARTIAL — runtime only | Runtime/state/storage probe passes; a full battery-save or save-state reload is still unverified and must not be claimed. |
| F4 | Spacebar Clicker initialisation failure | RESOLVED in the shimmed player | Spacebar initialised, accepted input, wrote its key and restored counter 13 in a fresh context. No initialisation failure observed on 3 December 2026. |
| F5 | Reset isolation | IMPLEMENTED BUT UNVERIFIED | Resetting one game must not erase another game's saves; account switching must not carry progress over. |
| F6 | Legitimate external loading failures | DOCUMENTED | Some embeds fail for network/permission reasons; they must keep accurate error text rather than a fake success. |

## G. Cross-cutting

| # | Item | Status | Notes |
| --- | --- | --- | --- |
| G1 | Memory and network profiling | NOT STARTED | No detailed profile was taken; only the build size is known (JS 2.9 MB, CSS 55 kB). |
| G2 | Performance settings actually reducing work | IMPLEMENTED BUT UNVERIFIED | Verify that reduced animation/blur/ambient/wallpaper settings change rendering, and that leaving a game cleans up. |
| G3 | Xylora configuration | RESOLVED — removed | Xylora was canceled and removed from catalog, proxy, artwork, wrapper, coverage and overrides; a restore exclusion and absence test prevent resurrection. |
| G4 | Cloudflare deployment failures | BLOCKED | Historical deploy failures; no deploy was attempted in this run. |
| G5 | Changelog contiguity | RESOLVED BY DESIGN | #28/#29 merged out of order, so PR numbers can never be contiguous again. The guard now requires the 1–23 series to be complete and no repeats. Recorded so this is not "fixed" later by deleting entries. |
| G6 | Production migration rollout | NOT STARTED | See `docs/RUN61_CHAT_REPAIR.md` and `docs/MIGRATION_SEQUENCE.md`. Requires owner authorization, a verified backup and `SUPABASE_DB_URL`; the ordered 0009–0019 runner is `scripts/qa/apply-run61-migrations.sh`. |
| G7 | Remaining integration and security review | IN PROGRESS | RLS, grant and auth review of `0015`–`0018` is pending a database. |

---

## Run 9.2 continuation (3 December 2026)

PR #43 was CONFLICTING, not because of a defect, but because a parallel
**PR #44 (Run 9.1)** merged into `main` while this branch was in review. #44
shipped the same three headline items independently: minimal player, Xylora
removal and a file:// build. The branch now merges `main` (`6e175ef`) and
GitHub reports PR #43 **MERGEABLE**. Vercel's preview passes. Two checks from
Cloudflare are not green: `Cloudflare Pages` fails identically on `main`, and
`Workers Builds: geeglecom` fails on **every** pull-request branch head while
succeeding on `main`, which points at the Cloudflare project's branch
configuration rather than at this work. It is unresolved and needs the build
log; no repository cause was found (see `docs/run9/production-rollout.md`).

Fork resolution: the player, catalog, artwork, changelog, `vite.config.ts` and
`main.tsx` take main's merged implementation, because it is the one that
shipped and carries the newer player work. The Run 9.2 work is layered on top —
presence/receipt/unread-badge fixes, migrations `0023`–`0025` with the release
function, the cloud-save evidence harness, and information-menu save controls.
Three parallel modules the fork left dead (`PlayerControls`, `lib/offline`,
`hooks/usePlayerFullscreen`) are removed rather than left to rot.

New in this continuation:

- **Save management in the card information menu.** A signed-in player can now
  Save now, Restore from cloud, Export, Import and Reset without opening the
  game or restoring a player toolbar. Thirteen behavioural tests drive the new
  paths through the real PostgREST call shape: account isolation, a reset
  tombstone that must not be overwritten and must not clear this device, a
  newer revision that must not be clobbered, an offline save that says so, and
  refusals that leave the device's progress intact.
- **The offline build actually works again.** The merge dropped the
  `.offline-build` outDir, so `build:offline` wrote into `dist/` and then
  assembled `Geegle-offline.html` from the *previous* run's HTML. It also left
  asset paths at `./games/…`, which is wrong for a document that keeps its
  assets in a sibling `public/`. Both are fixed, and a path test now pins the
  two `file://` layouts. Chromium over a real `file://` URL: app mounts, landing
  search opens 63 cards, `1 (Classic)` launches from `./public/games/cl1.html`,
  exit returns to the library, no page script throws.
- **`/js/main.js` investigated.** Fifteen wrappers request it; no file has ever
  satisfied it under `file://` or http. Every game's real scripts load from its
  own source, so the reference is inert scaffolding. It is documented rather
  than edited out of fifteen third-party-derived files.

Verified in this continuation: typecheck 0, lint 0 errors (3 pre-existing
warnings), **466 tests — 466 pass / 0 skip / 0 fail in the QA worktree and 459
pass / 7 skip / 0 fail in a clean checkout**, production build exit 0,
`build:local` exit 0, offline build exit 0 at 1.56 MB, entry **311.86 kB gzip**
(Node zlib; 310.71 before the merge, so +0.37% while absorbing #44).

**A data-loss defect was found by audit and fixed.** `saveCloudNow` originally
wrote straight to the row using the revision it had just read, which only
protects the read→write window: a device holding stale progress would read the
current revision and overwrite another device's newer progress with no conflict
and no backup. It now runs the same save session the player uses, so the
device checkpoint, reset epoch and conflict rules have one owner. Two tests
model a stale checkpoint and a device with no sync history; both fail against
the old code (red-green verified) and pass on the fix. A second audit then found
that adopting a reset tombstone from a button labelled "Save now" would delete
this device's progress silently, and that `importCloudSave` could resurrect
reset progress; both are refused now, with tests that fail against the previous
implementation. A third audit then showed that **Import** still replaced newer
cloud progress with no prompt: it now refuses unless the caller has confirmed,
and the menu asks first. It cannot yet keep a recovery copy of the replaced row,
because migration 0018 constrains snapshot `reason` to `('reset')`; that needs a
small schema migration and is recorded as a limitation, not worked around.

The branch also carries Run 10 work committed by a concurrent session (`ddd3172`:
migration `0026`, `docs/run10/*`, `scripts/run10/*`). It is preserved rather than
reverted, so the branch has 26 migrations while the Run 9 documents describe the
`0001`–`0025` chain. Freeze a commit and review `docs/run10/*` separately before
any production decision.

**Not re-run in this continuation:** the two-account Realtime, messaging,
presence, moderation, attachment, notification and cloud-save browser suites.
They passed earlier in Run 9.2 against the isolated local stack, but this
session did not start that stack, so their status here is *previously verified,
not re-verified*. EmulatorJS save-state reload, browser manager moderation, the
ratings/collections 406/500 investigation, full theme/tutorial re-audit, origin
isolation, physical Chromebook testing and any deployed Run 9 behaviour remain
as they were: open.
