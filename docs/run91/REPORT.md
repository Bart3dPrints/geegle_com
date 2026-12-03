# Run 9.1 — external applications, player and local-file repair

Statuses follow the production-verification vocabulary: **VERIFIED** (environment
named), **IMPLEMENTED BUT UNVERIFIED**, **BLOCKED**, **NOT STARTED**.

- Repository: `Bart3dPrints/geegle_com`
- Base: `main` at `d1a31cc` (PR #42 merged)
- Candidate: the production build of this branch (`bun run build`, served at
  `http://127.0.0.1:4174`), not a deployed environment
- Production site named by the owner: `https://bartisawesome.livops.app`
  (the Render services are suspended and are not treated as production)
- Test date: 2026-12-02/03, Chromium 159, Firefox, WebKit 27.2 (Playwright)

## 1. The four supplied files

All four attachments are the **GUST web proxy**, not the applications in their
names. Measured with `diff -a`:

| comparison | changed lines | hunks |
| --- | --- | --- |
| `GUST.html` vs `everythingle-gust.html` | 1394 | 14 |
| `GUST.html` vs `krillion-gust.html` | 1394 | 14 |
| `everythingle-gust.html` vs `krillion-gust.html` | 4 | 2 |

The three retitled files differ from `GUST.html` only by `<title>`, an added CSP
meta tag, and removal of the embedded Discord client. None contains Everythingle
or Krillion code, and none loads either destination.

Each copy is also **truncated**: 1,003,193–1,003,613 bytes of the 3,919,793-byte
upstream document, ending inside the base64 WebAssembly payload. The supplied
files are inert on `file://` **and** on `http://` (splash never clears,
`typeof libcurl === "undefined"`, `#go` has no handler). A complete upstream
build runs from `file://`, which isolates truncation as the cause.

Details, licence inventory and screenshots: `docs/run91/gust-analysis.md` and
`docs/run91/gust-file/`.

## 2. GUST — BLOCKED

An authorized standalone deployment is not possible within this application:

1. **Licence.** GUST is AGPL-3.0; `@mercuryworkshop/epoxy-tls` is AGPL-3.0-only.
   Serving the retitled/edited copies without publishing their modified source
   does not satisfy AGPL-3.0 §13.
2. **Purpose.** Upstream states the goal is to defeat school/administrator
   filtering and to run with "no domain to block". Shipping it would mean
   configuring Geegle to circumvent administrator-imposed restrictions.
3. **Credentials.** The document ships a Discord user-token client ("selfbotting")
   that accepts a pasted user token and stores it in `localStorage['dtoken']`.
   That credential class must not be collected or proxied by Geegle.
4. **The supplied copies do not run at all**, on any scheme, because they are
   truncated.

No GUST card, wrapper, relay configuration or credential path was added.

## 3. Everythingle — VERIFIED (local candidate, three engines)

The supplied `everythingle-gust.html` is not Everythingle, so the integration
remains the official site in the external-app player. The catalog entry is
unchanged in name, aliases and artwork (`/artwork/everythingle.jpg`).

Chromium, through the real card (landing search → library search → card):

| check | evidence |
| --- | --- |
| destination | `https://everythingle.com/`, its own catalogue rendered |
| game selection | Wordle Unlimited tile opened `https://everythingle.com/games/wordle/` |
| Wordle initialisation | board, six rows, on-screen keyboard rendered |
| **completed guess** | typed `SLATE`, Enter → all five tiles evaluated (`t g` / `t x`; one green on the recorded run). The word rotates per round, so the proof is the evaluation, not a fixed colour pattern |
| navigation between games | back to catalogue → Globle Unlimited opened (`/games/globle/`) |
| fullscreen | entered, label changed to "Exit fullscreen", exited |
| exit / reopen | card visible again with search kept; reopened to the catalogue |
| browser Back | closes the player onto the library, card and search kept |
| frames | one player frame; zero after exit |

Firefox and WebKit: the catalogue, player chrome, fullscreen toggle, exit,
reopen and Back all passed; the typed guess was run in Chromium only.

## 4. Krillion (official embed) — VERIFIED (local candidate)

Destination `https://krillion.cc/embed/` through the bundled wrapper
`/games/krillion.html`, which is the documented embed.

| check | Daily | Unlimited |
| --- | --- | --- |
| mode selection | wrapper `Daily` pressed | wrapper `Unlimited` pressed |
| initialisation | `PROMPT 1 OF 7`, depth 0 m | `PROMPT 1 OF 7`, depth 0 m |
| guess submission | "Black Swan" → `+10 PTS · sink 100m` | same |
| round progression | `NEXT` → `PROMPT 2 OF 7` | `NEXT` → `PROMPT 2 OF 7` |
| fullscreen | entered/exited | entered/exited |
| exit / reopen / Back | passed | passed |

No indefinite loading: the wrapper's load fallback has already replaced the
stale "Loading…" line; the embed's own interface is what the harness waited for.

## 5. Krillion Backup — VERIFIED (local candidate)

Independent fan-made site, still titled **Krillion (Backup)** and using
`/artwork/clkrillion-backup.webp`; it is not presented as the official game.

- destination `https://krillionunlimited.org/` (Dive #93, 2026-12-02)
- `DIVE IN ▼` started the round: `PROMPT 1/7`, geography prompt
- answer "El Capitan" → scored `+30 PTS`, rarity table `ONE IN A KRILLION 100 ·
  DEEP CUT 85 · RARE 60 · SCHOOLER 30 · PLANKTON 10`, depth 300 m
- `DESCEND ▼` → `PROMPT 2/7`
- fullscreen, exit, reopen and Back all passed

Searching `xylora` in the library renders no Xylora card (the browser check
asserts no card carries that id or title; unrelated fuzzy matches are allowed).

Screenshots: `docs/run91/apps/`.

## 6. Xylora — removed

Removed from `proxies.ts`, the generated catalogue, artwork mapping, save
coverage, the raw restore row, catalog overrides, the artwork report, the Run 2
QA scripts, the wrapper and its art, and `RELEASE_BACKLOG.md`. The restore
exclusion stays so a future import cannot resurrect it. A negative test
(`tests/run42-catalog.test.mjs`) asserts that no source, catalogue, override or
asset mentions it; the built bundles contain no occurrence. Bull-33 was not
restored, and no replacement service was added. Historical changelog entries are
untouched.

## 7. Minimal player — implemented and verified

`ExternalAppPlayer` and `GamePlayer` both render the destination edge to edge
with exactly two persistent controls:

- **EXIT** top-left (`aria-label="Back to library"`), returning to the library
  with its search/filter state intact
- **FULLSCREEN** top-right, toggling real `document.fullscreenElement` and
  swapping to "Exit fullscreen"; the player container is the fullscreen element,
  so EXIT stays reachable

Favourite, reload, new tab and the save controls live in a bottom-right
cluster that opens from a small corner tools target. The dock's layout box is
exactly that 28px target — the cluster is positioned beside it — so the rest of
the destination receives its own clicks; hovering the destination no longer
paints Geegle buttons over it. Hover opens the cluster on a mouse, keyboard
focus opens it, and a tap opens it on touch; moving away, focusing the
destination (window blur) or tapping outside closes it. The trigger is
invisible until hovered or focused on a hover-capable pointer, and visible on a
no-hover screen, where save management must stay reachable. The harness parks
the pointer over the middle of the destination, asserts the cluster's computed
`opacity`/`pointer-events` and that the only visible buttons are EXIT and
FULLSCREEN, then opens the cluster through the corner target and checks it
closes again. A separate touch-emulated context checks the trigger is visible,
a tap opens (`aria-expanded="true"`) and a tap in the destination closes it.
The title/host bar, Shield icon, source URL, duplicate fullscreen button and
launch screens were removed. The destination address and the source
attribution are rendered in the library information menu (`Destination:` plus
`Source:`, with `Bundled with Geegle` for a bundled file and `In-app view` for
an embedded view such as YouTube). A proxy has no information menu, so its
safety notice carries the exact server `Destination:` before it opens, and the
proxy cards themselves keep the plain `Server N` labels.

Player cleanup evidence: one frame while open, zero after exit, no duplicate
frames, Back closes the player onto the library, search kept, and EXIT steps off
the history marker it pushed, so no stale player step stays current. When the
destination had navigated its own iframe, the browser's joint history holds
those pages in front of the library; Back walks them first, as it would for any
embedded site, instead of landing on a dead player entry.

## 8. `file://` build — implemented and verified

`bun run build:local` produces `dist-local/` with relative asset URLs, one
classic (non-module) script at the end of `<body>`, no modulepreload and no code
splitting, then `scripts/build-local.mjs` rewrites the entry tag. The deployed
build is unchanged.

| engine | landing | cards | launched game | frame file exists | shell console errors |
| --- | --- | --- | --- | --- | --- |
| Chromium | yes | 63 | `./games/cl1.html` | yes | 0 |
| Firefox | yes | 63 | `./games/cl1.html` | yes | 0 |
| WebKit | yes | 63 | `./games/cl1.html` | yes | 0 |

The only post-launch errors come from the "1" game's own missing `/js/main.js`,
which is absent from the repository and 404s over http as well; they are recorded
separately from shell errors. The launched game still renders and plays.

Service-worker registration is skipped on `file:`. The Supabase session lock
waits for the Web Locks lock with a 10s bound instead of rejecting the SDK's
zero-timeout refresh tick (which Firefox reports as an uncaught page error),
and runs directly after the bound or on disk, where there is no second tab to
coordinate with. No unhandled lock error appears in any engine.

## 9. Checks

| command | result |
| --- | --- |
| `bun run typecheck` | PASS (exit 0) |
| `bun run lint` | PASS (exit 0, 0 errors, 3 pre-existing fast-refresh warnings) |
| `bun test tests` | 441 pass, 6 skip, 0 fail (447 tests, 64 files) |
| `bun run build` | PASS |
| `bun run build:local` | PASS |
| `node scripts/qa/run91-apps-verify.mjs <url> chromium` | PASS: apps, strict chrome, tools hover/leave, touch emulation, provenance, proxy destination, history marker, Xylora search, 0 shell errors |
| `node scripts/qa/run91-apps-verify.mjs <url> firefox` | PASS: apps and chrome checks, 0 shell errors |
| `node scripts/qa/run91-apps-verify.mjs <url> webkit` | PASS: apps and chrome checks, 0 shell errors |
| `node scripts/qa/run91-file-check.mjs` | PASS in all three engines |

The six skipped tests are the presence tests that need a live Supabase project;
they are skipped, not failed.

Cloudflare Pages/Workers checks were not investigated: no dashboard access is
available in this environment, and the failure predates this branch.

## 10. Deployment, merge and limitations

- **Not deployed.** All results are from the local production build. The
  deployed `https://bartisawesome.livops.app` was not modified.
- **No production database change** and no migration was touched, so the
  outstanding database work in PR #40 is preserved as-is.
- **Not merged.** The branch is proposed as one PR for owner review.
- Deployment requirements: the ordinary Vite build output; Supabase public
  `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` at build time for accounts and
  saves. `build:local` is optional and only for opening the copy from disk.
- Not verified: touch input on physical hardware, audible audio cut-off when
  closing, and the deployed site's behaviour after a future rollout. Touch is
exercised in a touch-emulated Chromium context (visible trigger, tap opens, tap
  in the destination closes), not on a physical device; the harness checks frame
  teardown, not sound.
- External destinations are third-party sites; their own prompts rotate daily,
  so the harness records whether its answer scored on the day rather than
  assuming a particular prompt.
