# Run 9 — implementation and verification report

Run 9 continues from `origin/main` (`f931e69`, PR #41 merged), integrates the
outstanding security work from PR #40, and replaces the remaining heavy player
chrome with one minimal interface. Nothing was merged, deployed or written to
production.

## 1. Integration state

- `9152195` — Run 9 minimal player, startup setting, six backgrounds, offline
  build and save-management relocation. This checkpoint was cut from current
  `origin/main`, not the old root checkout.
- `0807736` — merge of `fix/run8-production-repair` (PR #40), preserving
  migrations `0023`–`0025`, `release-attachment`, chat safety and Run 8/8.1/8.2
  evidence. Only the changelog notes and generated JSON conflicted; both
  histories were kept.
- final integration — merge of `origin/main` `d1a31cc` (PR #42), preserving the
  three-engine external-app verification and its two real fixes: the invalid
  `pointer-lock` permission was removed from both players, and the Krillion
  wrapper fallback no longer leaves a permanent loading line when Firefox does
  not deliver the embed's `ready` message.
- PR #25 and #27 remain open/conflicting, but their functional history is already
  on main (`6a94ef3`, `e779378`, `03dc871`, `a5a4987`); no unique source change
  was discarded or blindly merged.
- PR #40's old production gate ("30 differing bodies, unreviewed") is now
  resolved by the read-only body review in `docs/run9/production-rollout.md`.

## 2. Player

One active player at a time. Native games and external applications use the same
two-control contract: an icon-only EXIT and FULLSCREEN control, no Geegle header,
address bar, duplicate launch button, save toolbar or repeated title.

Measurements at 1366x768:

| Surface | Player | EXIT | FULLSCREEN |
|---|---|---|---|
| Native `1 (Classic)` | 1366x768 iframe | top-left, 12,12, 36x36 desktop | top-right, 1318,12 |
| Everythingle | 1366x768 iframe | bottom-left, 12,720, 36x36 | top-right |
| Krillion (bundled wrapper) | 1366x768 iframe | top-left, 12,12 | top-right |
| Krillion Backup (external) | 1366x768 iframe | bottom-left, 12,720 | top-right |

- Touch targets are 44 px at mobile sizes.
- Exit returns to the exact library view: search text, filters and card count are
  preserved. Reopening the same card works. Browser Back closes only the player,
  keeps the searched/filtered library, and Forward cannot resurrect a closed
  player; exit normalizes the history entry.
- Fullscreen uses the browser API, changes icon when active, reports rejection
  and exits on explicit Escape. The Escape key does not close the player.
- Closing disposes the iframe and stops audio/game execution. One launch effect
  and one iframe are created per open.
- Save, export/import, reset, favorite and sharing actions live in the card
  information menu or settings, not in the player.
- `data-game-player` / `data-external-player` markers make the two shells
  distinguishable without duplicating the control implementation.

Screenshots: `../evidence/run9/player-game.png`,
`player-gameplay.png`, `player-fullscreen.png`,
`player-everythingle*.png`, `player-krillion*.png`,
`player-krillion-backup*.png`.

## 3. External applications

Each was opened from the actual local library, not by pasting a URL.

| Application | Result | What was actually observed |
|---|---|---|
| Everythingle | **PASS (local)** | Real catalogue inside the full-viewport iframe; interactive controls used; exit lower-left; no console errors or failed requests; cleanup verified |
| Krillion | **PASS (local)** | Official wrapper `/games/krillion.html`; Daily/Unlimited UI; typed and submitted “swan lake”; score increased by 10 PTS and distance advanced 100 m; fullscreen/exit verified |
| Krillion Backup | **PASS (local interaction)** | `https://krillionunlimited.org/` loaded; DIVE IN and typed input worked; a deliberately wrong answer for the cliff prompt was rejected with “no sonar return, try again” (correct rejection, not a false success claim) |
| GUST | **BLOCKED** | Supplied GUST bundles are not a safe integrable library. See `gust-assessment.md`. Card remains disabled with a user-facing reason; no endpoint invented; Bull-33 remains withdrawn |

These are local-browser results against the Run 9 branch. They are corroborated
by PR #42's independent harness (`scripts/qa/run9-apps-verify.mjs`), which
records 3 PASS / 1 BLOCKED in Chromium, Firefox and WebKit and adds the
Chromium/Firefox/WebKit evidence directories under `../evidence/run9/`. That
harness still does not complete a Wordle guess; the board, keyboard and rules
render, while guess advancement is proven in both Krillion applications. The
production site still serves V1.5.0 and does not contain this player, so
deployed Run 9 behaviour is unverified until an authorized deployment.

### 3.1 Sandstone catalogue quarantine

The second audit found that two entries (`clsandstone`, `clsandstone-1`) are not
the puzzle game their card and artwork imply. Both files are 1.9 MB single-file
WISP proxy shells (`U.ProxyFrame`, public relay endpoints) served same-origin;
the card opened a Sandstone-branded browser, not a game. This is the same
filtering-bypass class as GUST, so the entries are quarantined: the IDs are
added to the catalog exclusion list, the two HTML files are removed from
`public/`, and a regression test asserts both facts. Raw catalogue rows are
kept for provenance; no other game is affected and no artwork was deleted.

## 4. Startup animation

The existing handwritten wordmark remains the startup sequence. Settings >
Preferences exposes “Play Geegle startup animation”.

- Default: on. The overlay is present at load (`#3a3a3a`) and clears after the
  wordmark. The number of rendered cards then depends on virtualization: 45
  `[data-card-id]` cards at 1366x768 in the audit pass, while the `file://`
  document showed 63.
- Off: no overlay, library opens immediately (45 rendered cards in the same
  1366x768 viewport), reload keeps it off.
- Reduced motion: no overlay.
- Guest persistence: `geegle-startup-animation` in local storage.
- Signed-in cross-device sync uses the existing settings path, but no account
  was available to exercise it in this run.

Screenshots: `startup-wordmark.png`, `startup-disabled.png`.

## 5. Interactive backgrounds

Six original procedural presets, one shared canvas, no graphics dependency:
Particle Network, Aurora, Contour Waves, Interactive Grid, Starfield, Static.

Appearance settings provide enable, preset selection, live preview, colours,
intensity, speed, density, cursor interaction, opacity and reset. Guest choices
persist; the default is disabled so a visitor's existing wallpaper/appearance is
never overwritten. The feature is opt-in.

Behaviour:

- canvas is `fixed inset-0 -z-30`, pointer-transparent, behind readable cards;
- device pixel ratio capped, particle/star counts bounded, 30 fps target;
- no React state update per frame; one animation frame and one set of pointer
  listeners;
- pauses when hidden and when a game is open; resumes when the player closes;
  stops when disabled;
- reduced motion renders a still frame (`data-interactive-still="true"`);
- Static declares itself non-animated: one frame is drawn, then no frame is
  scheduled (`data-interactive-still="true"`, 0 canvas arcs over 2 seconds);
- static fallback is the Static preset / disabled canvas.

Visual evidence: `background-settings.png` and all twelve
`background-*-{light,dark}.png` files.

Headless desktop Chromium measurement over 4 seconds: off 4–7 ms main-thread
task; on 156–177 ms (~4% of the window); paused during game ~1 ms; no long tasks;
JS heap 11–13 MB. These are desktop headless figures, not a physical Chromebook
claim. Chromebook-specific quality adaptation and static fallback remain in the
code path but were not measured on a Chromebook.

### 5.1 Fixes from the first independent audit

The first independent audit reproduced three user-visible defects; all are
fixed on this branch and re-checked in Chromium at 1366x768 (the browser script
now runs 15 checks including the second-audit fixes):

- the background frame loop now resumes after the player closes (1710 arc/s
  idle, 0 during the game, 1710 after exit);
- Browser Back closes the player and keeps the library and its search, instead
  of returning to the landing page; Forward normalizes its stale entry;
- Static is treated as a still preset: 11,130 arcs on the initial frame, then 0
  arcs over the next 2 seconds.

The audit's documentation corrections are also applied: Krillion's bundled
wrapper exits top-left (only the external players exit bottom-left), rendered
card counts are virtualization-dependent, the wallpaper precedence is described
accurately, and the same-origin bundled-game isolation claim is corrected.

### 5.2 Fixes from the second independent audit

- **History growth.** Exiting a player now consumes its history entry with a
  Back traversal instead of replacing it in place. The length settles at
  base + 1 after the first launch and no longer grows across three
  launch/exit cycles; the handoff's browser check asserts this.
- **Sandstone quarantine.** Both proxy-shell entries are excluded from the
  catalog and their files removed from `public/` (section 3.1).
- **Weak hardware.** A device reporting two cores or 2 GB or less now draws a
  single still frame automatically, in addition to reduced motion and the manual
  low-end setting (`data-interactive-weak="true"`, `data-interactive-still="true"`).
- **GUST evidence.** The assessment now states that all four supplied extracts
  are capped at 1,000,000 characters, that the GUST extract ends mid-base64 and
  contains no terminal `</html>`, and that earlier line counts refer to these
  same extracts. The BLOCKED decision is unchanged.

### 5.3 Final audit

The third independent audit at `60d3eb5` reproduced no blocking defect: the
player, exit/fullscreen, Back/Forward history (length `4,4,4` across three
cycles; a second Back reaches the landing page), weak-hardware still mode,
Sandstone absence, Krillion and Everythingle loads, and the `file://` boot and
game launch all passed its own checks. Its remaining items are not defects in
this slice: signed-in cloud save, Realtime, chat and presence acceptance needs
two disposable accounts, and production remains V1.5.0 pending explicit
deployment authorization. Its design notes (`App.tsx` size, duplicated player
shells, dead external branch) are recorded as follow-up work, not release
blockers.

## 6. `file://`

`npm run build:offline` creates `Geegle-offline.html` by inlining the app JS/CSS
and rewriting root-relative asset requests to `./public/`. It opens from a real
`file:///.../Geegle-offline.html` URL in Chromium:

- title `Geegle`, protocol `file:`;
- the full guest catalog rendered (visible card count depends on
  virtualization);
- `1 (Classic)` launched in the player with iframe
  `./public/games/cl1.html`;
- game rendered at full viewport; exit restored the library and its search;
- no page errors or JavaScript console errors.

One expected failed request remains: the legacy `cl1.html` wrapper requests
`/js/main.js`, which never existed. The real engine loads from its CDN and the
game is playable. The offline document must stay next to `public/`; copying only
the HTML file will lose artwork and local games. Offline runs as a guest, so
accounts and cloud saves are unavailable and the app warns about that.

## 7. Production database — read-only findings

Project `oizdbkxnzwatytxcrvoo` is shared with an unrelated client-site app:

- 40 public tables: 18 `geegle_*` + 22 unrelated;
- 45 public functions: 37 Geegle + 8 unrelated;
- 68 public policies: 26 Geegle + 42 unrelated;
- 2 storage buckets: `geegle-chat-backgrounds`, `site-assets`;
- six legacy migration-history rows, none of the repository's `0001`–`0025`;
- 30 Geegle auth accounts, 5 unrelated accounts;
- rows: 33 messages, 30 saves, 30 profiles, 5 conversations, 6 favourites,
  3 friendships;
- one forwarded message still has a copied body (0009 will purge that one).

Geegle schema is still pre-0009: `geegle_messages` has no `kind`,
`moderated_at`, `reply_to` or attachment columns; `geegle_managers`,
`geegle_attachment_releases` and `geegle_moderation_actions` are absent.

Function review:

- 37 Geegle signatures; 7 bodies byte-identical to repository `0001`–`0008`,
  30 differ.
- 17 of the 30 are redefined by `0009`–`0025` and are intentionally superseded.
- 20 are last defined in `0001`–`0008`; all 20 production bodies were read.
  Nineteen are semantically equal to the repository (some only differ by
  formatting/comments), and `geegle_verify_entry_password` uses production's
  equivalent `extensions.digest`/`extensions.crypt` qualification where the
  repository uses migration `0003`'s restricted `pg_catalog, extensions`
  search path. The repository version also adds the 24-hour attempt cleanup.
- 8 production-only functions belong to the unrelated application
  (`client_sites`, leads, billing, launch codes, domains). They must not be
  touched.

No unpublished Geegle hotfix was found. The full chain rehearses 25/25 on both
the production-shaped fixture and an empty database; unrelated objects are
unchanged. Production remains untouched. Exact rollout, backup and rollback
steps are in `production-rollout.md`.

## 8. Verification actually run

| Check | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | exit 0 |
| Lint | `npm run lint` | 0 errors, 3 pre-existing react-refresh warnings |
| Unit/integration | `bun test tests` | 447 tests: 441 pass, 6 skip, 0 fail, 8088 assertions |
| Production build | `npm run build` | exit 0; entry ~1,137 kB / **~317 kB gzip** |
| Offline build | `npm run build:offline` | exit 0; 1.44 MB single HTML |
| Migration rehearsal | `bash scripts/qa/run82-rehearsal.sh` | 25/25 both shapes; unrelated unchanged; exit 0 |
| `file://` boot | Playwright `file://` URL | full guest library, local game, exit, no JS errors |
| Production read-only | Supabase integration | 18/22 table split, 37/8 function split, 6 legacy rows, counts above |
| Production site reachable | `curl -I` + Playwright | HTTP 200, title Geegle, V1.5.0; Run 9 not deployed |

## 9. Not verified / remaining gates

- No signed-in, second-account, Realtime, presence, chat, moderation, ratings,
  notes, collections or cloud-save restoration tests in this run. The six
  presence tests remain skipped and are not claimed as passing.
- No physical Chromebook. No mobile/Chromebook hardware performance claim.
- No production migration, function deployment, merge or site deploy.
- GUST cannot be integrated from the supplied files; this is a hard blocker,
  not a missing implementation detail.
- Bundled games run same-origin with Geegle. The storage guard hides auth keys,
  but a malicious bundled game can read non-auth `localStorage` and the parent
  DOM. A separate game origin (or sandbox plus a storage bridge) is required for
  a full fix; this is an owner gate, not a completed control.
- The current production build is V1.5.0; screenshots of the new player are from
  the local Run 9 branch. Do not describe production as running Run 9.
- One legacy `cl1` request fails; gameplay still renders and is playable.

## 10. Delivery

Recommended release PR: this branch (`run9/complete`), after owner review of the
production migration gate. Do not merge or deploy automatically. Final audited
code candidate: `60d3eb5a4e1bad6adb2e4d621f163d5da658d8f5`; the documentation
commit sits on top of it. The handoff file cannot contain the SHA of the commit
that contains it.


## 11. Run 9.2 completion (3 December 2026)

### 11.1 Xylora removal

Xylora is canceled and gone, not hidden. Removed from `src/data/proxies.ts`,
`generated-catalog.ts`, `saveCoverage.ts`, `serviceArtwork.ts`,
`scripts/catalog-overrides.json`, `public/games/xylora.html` and
`public/artwork/services/xylora.webp`. `scripts/restore-catalog.mjs` keeps
`xylora` in its exclusion set so a catalog regeneration cannot resurrect it.
Browser verification: the Proxies view contains no Xylora card, a library search
for "xylora" renders **0 cards**, and `/games/xylora.html` serves the Geegle SPA
(title Geegle), not the removed wrapper. Bull-33 and the Sandstone proxy shells
were not restored.

### 11.2 Production domain

Active references now use `https://bartisawesome.livops.app` in the QA scripts
and the auth/cloud-save/rollout documents. Historical Render URLs remain only as
history. The new domain answers HTTP 200 and serves an **older** bundle
(`index-D-neWgvk.js`, 1,097,347 bytes) that still contains Xylora and lacks the
Run 9 player/background markers. It is not running this branch; deployment is
owner-gated.

### 11.3 Authenticated fixtures

The isolated local Supabase stack (`geegle-run8-qa`, Kong `:58321`, Postgres
`:58322`, 23 migrations) is configured in `.env.qa.local` (gitignored). Accounts
are created through the real signup form with random disposable passwords; no
production account or real credential is used. Presence tests now run instead of
skipping: **6/6**.

### 11.4 Defects fixed

- Friend presence waited for the 40-second heartbeat. `useSocialPresence` now
  re-reads `geegle_presence_online` on channel sync plus one delayed refresh, and
  scopes the in-flight guard by generation so an account switch cannot suppress
  the new account's refresh or let a failed call throttle the retry.
- Seen stayed "Delivered" when a message arrived in an already-open thread.
  Receipt effects now key on the newest message id, not `messages.length`, so
  hiding one row while another arrives still triggers acknowledgement.
- The header badge derived its count from a capped list and could disagree with
  the tab (the reported 3-vs-2). Both now read the shared notification store; a
  source guard covers it. The list page is 50, matching what the panel renders.

### 11.5 Verification actually run (3 December 2026)

| Check | Result |
|---|---|
| Typecheck | exit 0 |
| Lint | 0 errors, 3 pre-existing warnings |
| Unit/integration | **449 pass, 0 skip, 0 fail**, 8,088 assertions |
| Production build | exit 0; 1,137.37 kB / **317.30 kB gzip** entry |
| Offline build | exit 0; 1.44 MB `Geegle-offline.html` |
| Presence (live DB) | 6/6 |
| Realtime, two accounts | 15/15 (presence, message without refresh, typing, Seen, notification, reconnect, isolation) |
| Messaging UI, two accounts | 30/30 |
| Player history / backgrounds | 15/15 |
| Moderation (DB/RPC) | all pass; required reason, audit row, restriction, non-manager refusal |
| Forward privacy | all pass (unsent, delete-for-me, lost membership; no metadata leak) |
| Attachments/release queue | **98/98** (private upload, unsend, moderator removal, object proof, backoff, requeue, traversal refusal) |
| Notification DB | **37/37** (mark one/all, scoping, isolation, Realtime channel reachable) |
| Cloud-save gameplay | **37/37, 1 honest skip** |
| EmulatorJS runtime probe | boots 4.2.3, 13,832-byte state, account-scoped `/data/saves` |

### 11.6 Cloud-save evidence (fresh contexts)

- Spacebar Clicker: counter 13 → cloud revision → sign-out, new browser,
  sign-in → counter **13**; a second account started at **0**.
- Quantum Clicker: money 18 → cloud revision → new browser → money **18**;
  account B started at **0**.
- 2048 loads its scripts from a CDN and stores no progress; the round trip is
  skipped with that reason, not passed.
- Automatic sync captured a direct storage change; export produced
  `cl2048-save.json` with `gameId=cl2048` and `manualProgress`; an invalid file
  and another game's file were refused; a valid import persisted a new revision;
  an offline change did not alter the stored revision and reconnected upload
  did. The player exposes only Exit and Fullscreen; save controls are in the
  card information menu.

### 11.7 Remaining gates

- EmulatorJS battery-save and save-state **reload** are not verified; only the
  runtime/state/storage probe above.
- Manager moderation was exercised at the RPC/DB level, not clicked through in
  a browser.
- Ratings/collections/notes PATCH/406/500, full appearance/tutorial re-audit,
  origin isolation, and physical Chromebook performance remain open.
- Production migration and deployment are not authorized or performed. The new
  domain still serves the older bundle.
