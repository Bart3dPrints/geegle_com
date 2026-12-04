# Run 10C.3 — Application integration only (historical)

> **Superseded by `docs/run10c4/REPORT.md`.** DeepAI's commit `d9708b9` replaced the
> direct cards and disabled GUST proxy described below. The current branch now launches
> Everythingle, Krillion and Krillion Backup through `/apps/gust/`, with GUST Browser as a
> fourth card. This file is retained only as the pre-recovery record; do not use its launch
> table as current state.

Branch: `run10/player-cloud-saves` · Base commit: `a2523855` · Site under test: production build served from `127.0.0.1:4187`

This run touched **application integration and catalog presentation only**. No cloud-save, chat,
notification, account, emulator, appearance or database code was modified, and no migration was added.

## 1. What the four cards are now

| Card (exact label) | Where it lives | Launch method (honest description) |
| --- | --- | --- |
| `Everythingle` | Apps tab, curated entry `everythingle` (`src/data/external.ts`) | **Direct remote iframe** to `https://everythingle.com/`. Not an HTML bundle. |
| `Krillion` | Games tab + Apps tab, curated entry `clkrillion` | **Bundled official wrapper** `/games/krillion.html` (first-party `krillion.cc` embed page) rendered inside a sandboxed wrapper iframe; that wrapper embeds `https://krillion.cc/embed/?mode=daily` (Daily) / `?mode=unlimited` (Unlimited). |
| `Krillion Backup` | Apps tab + Games tab, curated entry `clkrillion-backup` | **Direct remote iframe** to `https://krillionunlimited.org/`. Third-party fan site, not an official Krillion property. |
| `GUST` | Proxies tab, proxy card (`src/data/proxies.ts`) | **Disabled. No launch path.** `Open` is `disabled` and the card states why. |

Nothing here is the requested HTML-based GUST architecture. Everythingle, Krillion and Krillion Backup
are direct integrations that existed before this run; this run only fixed presentation, removed a
duplicate row and added authentic artwork. See `docs/run10c/gust-assessment.md` for why GUST stays blocked.

## 2. Changes in this run

```
 M scripts/artwork/captured.json     add the Everythingle artwork asset record
 M src/data/artwork.ts               regenerated from captured.json (bun scripts/map-artwork.mjs)
 M src/data/artworkIndex.ts          regenerated index (bun scripts/generate-artwork-index.mjs)
 M src/data/catalog.ts               exclude the file-derived krillion.html row; correct the Backup title
 M src/data/external.ts              exact card names + Everythingle artwork URL
?? public/artwork/everythingle.webp  new authentic Everythingle key art
```

* `EXCLUDED_IDS` now contains `'krillion.html'`. The file-derived row rendered "Krillion" at the same
  `/games/krillion.html` path the curated `clkrillion` card already serves, so the grid showed the game
  twice. The curated card supersedes it (already verified working — see section 4) and the deprecated
  row is now hidden; the file is still shipped and still reachable as an iframe source.
* `TITLE_FIXES` maps `clkrillion-backup` to `Krillion Backup`, and the curated title is `Krillion Backup`.
  The previous value was `Krillion (Backup)`, which is not one of the four required labels.
* `EVERYTHINGLE.thumb` now points at `/artwork/everythingle.webp` instead of the old
  `everythingle.jpg` collage (that file stays on disk because `tests/run42-catalog.test.mjs` asserts it).

## 3. Artwork provenance

| Card | File | Source | Notes |
| --- | --- | --- | --- |
| Everythingle | `public/artwork/everythingle.webp` (640×336, VP8, 26,860 B, sha256 `daf1db313f5ce5b32296b33712d28444bdfc7c633796d00aead5d8ff3be00782`) | `https://everythingle.com/og-image.png` — the official Everythingle wordmark/tile key art | Resized proportionally only (same 1200×630 ratio). Registered in `captured.json` as `type: official-og`, `reviewStatus: verified`. |
| Krillion | `public/artwork/clkrillion.webp` | `krillion.cc` OG image | Pre-existing, distinct, matches the Krillion wordmark/mascot. |
| Krillion Backup | `public/artwork/clkrillion-backup.webp` | `krillionunlimited.org` OG image | Pre-existing, distinct fan-site art, not a copy of the Krillion card. |
| GUST | `public/artwork/gust.jpg` | GUST Patcher screen | Pre-existing. |

No generic proxy icon, no fabricated logo, no reuse of one image across cards.

## 4. Browser acceptance (production build, Chromium via Playwright)

```
typecheck: exit 0
lint:      exit 0 (4 pre-existing react-refresh warnings in theme components)
tests:     475 run, 469 pass, 6 skip, 0 fail
build:     exit 0, dist/artwork/{everythingle,clkrillion,clkrillion-backup}.webp + gust.jpg present
```

**Card presence** — no duplicate ids in the Apps grid; 1 card each for `everythingle`, `clkrillion`,
`clkrillion-backup`; 1 GUST card in Proxies; searching "krillion" in Games returns exactly
`Krillion` + `Krillion Backup` and no `krillion.html` row. All four artwork images load
(`naturalWidth > 0`, `data-loaded="true"`), `object-fit: contain`, no 4xx/5xx or failed requests.

**Everythingle** — card click opened `https://everythingle.com/` in a `data-frame-kind="remote"`
iframe. Navigating to Wordle Unlimited, typing `C R A N E` moved all five tiles to `t x` (grey,
"not in word"), the on-screen keyboard greys the same keys, and the page reports "Not in word list":
a real guess was evaluated, not just a loading screen.

**Krillion** — card click opened the bundled wrapper, which embedded
`https://krillion.cc/embed/?mode=daily`. Daily: `PROMPT 1 OF 7` → typed `acorn` → `DIVE` →
`+10 PTS · sink 100m` ("PLANKTON / COMMON"), `NEXT ▸` advanced the counter through 1→2→3→4→5 of 7
with depth and score carrying over; an unanswered round correctly resolved to `+0 PTS · sink 0m`
("the clock beat you to it"). Unlimited: the wrapper's `Unlimited` button swapped the embed to
`?mode=unlimited` and restarted at `PROMPT 1 OF 7`; `acorn` → `+10 PTS`, `NEXT ▸`, prompt 2
("Name an Apple product") → `iphone` → `+15 PTS`, depth 200 m, prompt 2 of 7. A wrong answer
(`crab`) is rejected in-run with "`crab`: no echo. try again" instead of scoring.

**Krillion Backup** — card click opened `https://krillionunlimited.org/`; `DIVE IN ▼` started
`DAILY DIVE #94`, typed `tashkent` for "Name a city in Central Asia" → `+10 PTS`, SCORE 0 → 10, then
`DESCEND ▼` moved to `PROMPT 2/7` ("Name a plant that grows in the Arctic or high mountains") at
depth 100 m with the score retained.

**GUST** — the Proxies card renders with its explicit reason and a disabled `Open`; a forced click
launches nothing (iframe count stays 0, URL unchanged, no network requests).

**Player chrome** (measured inside the running player) — iframe fills the viewport (0,0,1280×900);
Exit is the left-most control at (12,12,36×36); Fullscreen is top-right at (1232,12,36×36); no
player title bar, no heading, no source bar, no duplicated controls. Fullscreen toggles
`document.fullscreenElement` on and off with the label flipping between "Fullscreen" and
"Exit fullscreen". Exit unloads the iframe (0 frames) and returns to the Apps grid with
`history.state.geegleView === 'library'`. Reopening restores a single remote frame and the Exit
control. Browser Back from a reopened player leaves the player (0 iframes, library state) instead of
trapping the user. No page errors or failed requests in any run.

## 5. Remaining blockers

1. **GUST is not integrated.** The supplied `GUST.html` / `*-gust.html` shells are GUST Browser v4.0
   builds that route traffic through public third-party WISP relays (`wss://wisp.freewisp.org/`,
   `wss://mages.io/wisp/`, and a large unaffiliated relay pool). Shipping them would add a
   network-filter bypass that depends on infrastructure nobody in this project controls, so they are
   not bundled or privatised in the repo and the card stays disabled. This is unchanged by Run 10C.3.
2. Krillion Backup is a third-party fan site (`krillionunlimited.org`), not an official Krillion
   property. Its availability is outside our control, and it loads Google ad/recaptcha frames.
3. Everythingle and Krillion Backup are cross-origin iframes; the player cannot observe or intercept
   their gameplay, it only renders them sandboxed without `allow-top-navigation`.

## 6. Instructions for worker A

* The working definitions of "one card per game" are `EXCLUDED_IDS` (hide a superseded file-derived
  row), `TITLE_FIXES` (correct a display title) and `ALIASES` (extra search terms) in
  `src/data/catalog.ts`. Do not introduce a second curated entry for an id that already exists in
  `src/data/proxies.ts` — a duplicate GUST app entry was tried in this run and removed for that reason.
* If you add or change artwork, edit `scripts/artwork/captured.json`, run
  `bun scripts/map-artwork.mjs` and `bun scripts/generate-artwork-index.mjs`, and commit the two
  generated files together with the record. `GameArt` only reads `ARTWORK_INDEX[id]` — it does not
  consult the `thumb` field of curated entries.
* `scripts/artwork/everythingle.webp` is the source copy of the new asset; the served file is
  `public/artwork/everythingle.webp`.
* `bun run build` runs `prebuild`, which regenerates `src/data/changelog.json` from merged PRs. If the
  build leaves that file dirty, `git checkout -- src/data/changelog.json` before committing so the
  diff stays scoped.
* Re-run the acceptance harnesses by dismissing the "Got it" navigation reminder first; a modal with
  `.fixed.inset-0.z-50` otherwise intercepts clicks on the nav tabs.
* Do not merge PR #43 or deploy production without a separate instruction.
