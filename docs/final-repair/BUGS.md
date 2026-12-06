# Bug log — final repair

Every entry is something that was reproduced in a browser, not only read in
code. Evidence paths are under `/tmp/geegle-run12/` and were produced on
2026-12-05 with Chromium (Playwright) at 1440×900, 1366×768, 1024×600 and
390×844.

| # | Area | Symptom | Root cause (proven) | Fix | State |
|---|------|---------|---------------------|-----|-------|
| 1 | GUST apps (Everythingle, Krillion, Krillion Backup, GUST Browser) | All four cards stayed on *"Initializing… / Loading … / Starting GUST's proxy engine"* forever; no WISP socket was ever opened | The player mounts the bundled pages in a sandboxed frame **without `allow-same-origin`**, so the document has an opaque origin. It has no browser storage (`localStorage` throws `SecurityError`, `IDBFactory.open` is denied) and is not cross-origin isolated (`crossOriginIsolated: false`, `SharedArrayBuffer: undefined`). GUST's proxy engine needs both; its boot stopped at the storage error before reaching libcurl | The four builds are served from a **second origin** (`VITE_GUST_APP_ORIGIN`) where `allow-same-origin` exposes nothing of Geegle's; the bundled copy shows an immediate honest notice instead of an endless spinner. **Isolation headers were tried and reverted**: COOP/COEP/CORP were measured unnecessary for GUST's boot and made every remote destination fail with `ERR_BLOCKED_BY_RESPONSE`, so none remain (`grep -rn "Cross-Origin" firebase.json vite.config.ts src` → 0) | VERIFIED in development and in a production-shaped build (`npx serve dist`): destination usable in 0.85–1.61 s, 119/126/70 controls, exit + return to library |
| 2 | GamePlayer (cloud-save games) | Every launch paid a blocking round trip to a same-origin `HEAD` before the game frame was mounted | `sourceExists()` (a `HEAD`, `cache: 'no-store'`) was awaited before `setRestoreReady`. The audited missing-file manifest already answers it synchronously for known-missing files | Mount as soon as storage is ready; the missing-file probe runs concurrently and only replaces the frame when it proves absence | Need re-measure of a cloud-save launch |
| 3 | External player | The bundled GUST copy rendered the GUST chrome and then never finished | Same as #1 (kept the frame mounted and spun forever) | The notice explains why and keeps a way through: `externalFramePolicy` returns `canBoot`, the notice renders from it, and **Try anyway** mounts the page as before | VERIFIED (notice 27 ms, 0 iframes, no spinner; Try anyway mounts `/apps/gust/everythingle.html` with its opaque sandbox, then "Initializing…") |

## Remaining

- Everythingle’s grid **renders**. The earlier "22 tiles, nothing painted"
  reading was a false negative: it measured the outer shell frame
  (`/apps/gust/everythingle.html`), which keeps its own "Loading.." overlay and
  one image. The document that draws the grid is the application’s own `blob:`
  document. Measured there in the built player (two plain static origins, no
  isolation headers, `/gust-assets/*` proxied): **71 images, 70 painted, 128
  tiles** at 1440×900 and 390×844, with **142 bridge requests, 142 answered**
  and no timeout. Screenshot: `/tmp/g121/everythingle-1440x900.png`.

- Opening a game from that grid **works** (Run 12.4): a real mouse click on
  a card opens the game, verified for Krillion Unlimited, Perceptle Unlimited
  and Merrillion, and a real Krillion dive advanced from prompt 1 to prompt 2
  with real answer feedback.
## GUST Browser reclassified to Proxies (Run 12.3, verified in the built app)

Measured at 1440×900 on a static build of the branch:

- Applications tab: **0 GUST Browser cards**; Everythingle, Krillion and Krillion
  Backup remain (8 cards in that grid).
- Proxies tab: **exactly 1 GUST Browser card**, artwork `/artwork/gust.jpg`
  painted (`naturalWidth > 0`), one `Server 1` endpoint
  `/apps/gust/GUST.html`. Proxies now list Helios, Arctic, Cherry, Soluos,
  Achroma, Backup Proxies and GUST Browser.
- Open shows the external-destination notice naming `/apps/gust/GUST.html`
  before anything mounts, so the bundled third-party page gets no Geegle
  storage, session or account data.
- The obsolete `gust-browser.vercel.app` address (the GUST Patcher, a build
  tool) is not referenced anywhere in the source any more.

Screenshots: `/tmp/g123/apps.png`, `/tmp/g123/proxies.png`,
`/tmp/g123/gust-open.png`. Tests: `tests/run42-catalog.test.mjs`,
`tests/run7b-external.test.mjs`, `tests/run10c3-gust-integration.test.mjs`
(525 tests, 519 pass, 6 skip, 0 fail).

## GUST Browser reclassified to Proxies (Run 12.3, verified in the built app)

Measured at 1440x900 on a static build of the branch:

- Applications tab: **0 GUST Browser cards**; Everythingle, Krillion and Krillion
  Backup remain (8 cards in that grid).
- Proxies tab: **exactly 1 GUST Browser card**, artwork `/artwork/gust.jpg`
  painted (`naturalWidth > 0`), one `Server 1` endpoint
  `/apps/gust/GUST.html`. Proxies list Helios, Arctic, Cherry, Soluos, Achroma,
  Backup Proxies and GUST Browser.
- Open shows the external-destination notice naming `/apps/gust/GUST.html`
  before anything mounts, so the bundled third-party page gets no Geegle
  storage, session or account data.
- The obsolete `gust-browser.vercel.app` address (the GUST Patcher, a build
  tool) appears nowhere in the source any more.

Screenshots: `/tmp/g123/apps.png`, `/tmp/g123/proxies.png`,
`/tmp/g123/gust-open.png`. Tests: `tests/run42-catalog.test.mjs`,
`tests/run7b-external.test.mjs`, `tests/run10c3-gust-integration.test.mjs`
(525 tests, 519 pass, 6 skip, 0 fail).

## R16 — opening a game from Everythingle's grid (repaired in Run 12.4)

A real mouse click on a card now opens the actual game. Verified through
the bundled launcher in the production-shaped build (two plain static
origins, no isolation headers, `/gust-assets/*` proxied, 1440x900):

| Card | Result | Latency |
| --- | --- | --- |
| Krillion Unlimited | opens `https://everythingle.com/games/krillion/` | 541 ms |
| Perceptle Unlimited | opens `https://everythingle.com/games/perceptle/` | 536 ms |
| Merrillion | opens `https://everythingle.com/games/merrillion/` | 58 ms |

Cause (measured): the card click reaches the page, but the launcher's
`message` handler starts with `if (ev.source == null) return;` and the
proxy runtime registered its click router after another capture listener
that stops the event, so no `{t:'n'}` message ever arrives.

Fix (owner-authorized, AGPL-3.0 source modification, see
`docs/final-repair/GUST-LOCAL-MODIFICATIONS.md`): the launcher attaches one
capture-phase `click` listener to the frame's **window** — before every
document listener the proxied page registers — and forwards the card's
`data-gust-href` as the launcher's own navigation message with
`source: frame.contentWindow`, which the handler requires. The sandbox,
the allowlist and the network restrictions are unchanged.

Evidence: `npm run acceptance:124` (14/14 real assertions, five games),
`scripts/qa/run124-krillion-app.mjs` (krillion.cc + milestones),
`scripts/qa/run124-krillion-play.mjs` (a real dive: prompt 1→2, real
answer feedback), screenshots `/tmp/g124/shots/`.

## GUST Browser reclassified to Proxies (Run 12.3, verified in the built app)

Measured at 1440×900 on a static build of the branch:

- Applications tab: **0 GUST Browser cards**; Everythingle, Krillion and Krillion
  Backup remain (8 cards in that grid).
- Proxies tab: **exactly 1 GUST Browser card**, artwork `/artwork/gust.jpg`
  painted (`naturalWidth > 0`), one `Server 1` endpoint
  `/apps/gust/GUST.html`. Proxies now list Helios, Arctic, Cherry, Soluos,
  Achroma, Backup Proxies and GUST Browser.
- Open shows the external-destination notice naming `/apps/gust/GUST.html`
  before anything mounts, so the bundled third-party page gets no Geegle
  storage, session or account data.
- The obsolete `gust-browser.vercel.app` address (the GUST Patcher, a build
  tool) is not referenced anywhere in the source any more.

Screenshots: `/tmp/g123/apps.png`, `/tmp/g123/proxies.png`,
`/tmp/g123/gust-open.png`. Tests: `tests/run42-catalog.test.mjs`,
`tests/run7b-external.test.mjs`, `tests/run10c3-gust-integration.test.mjs`
(525 tests, 519 pass, 6 skip, 0 fail).

## GUST Browser reclassified to Proxies (Run 12.3, verified in the built app)

Measured at 1440x900 on a static build of the branch:

- Applications tab: **0 GUST Browser cards**; Everythingle, Krillion and Krillion
  Backup remain (8 cards in that grid).
- Proxies tab: **exactly 1 GUST Browser card**, artwork `/artwork/gust.jpg`
  painted (`naturalWidth > 0`), one `Server 1` endpoint
  `/apps/gust/GUST.html`. Proxies list Helios, Arctic, Cherry, Soluos, Achroma,
  Backup Proxies and GUST Browser.
- Open shows the external-destination notice naming `/apps/gust/GUST.html`
  before anything mounts, so the bundled third-party page gets no Geegle
  storage, session or account data.
- The obsolete `gust-browser.vercel.app` address (the GUST Patcher, a build
  tool) appears nowhere in the source any more.

Screenshots: `/tmp/g123/apps.png`, `/tmp/g123/proxies.png`,
`/tmp/g123/gust-open.png`. Tests: `tests/run42-catalog.test.mjs`,
`tests/run7b-external.test.mjs`, `tests/run10c3-gust-integration.test.mjs`
(525 tests, 519 pass, 6 skip, 0 fail).

## R16 — opening a game from Everythingle's grid (measured 2026-12-05)

The grid's tiles are plain `<a class="tile" href="/games/krillion/">` links
in the vendor page (`https://everythingle.com/`, `grid.js?v=30` registers no
tile click handler; in a normal browser the link navigates natively). The GUST
browser rewrites each one to
`data-gust-href="https://everythingle.com/games/krillion/"` and
`href="javascript:void(0)"`, and injects two scripts into the fetched page:
the 143,074-byte proxy script and the 1,760-byte click router. Both register
capture-phase click handlers that should post `{ t: 'n', u: <destination> }` to
`parent` (the proxy script's handler uses
`a._gustHref || data-gust-href || href`); the shell is the parent that handles
`{t:'n'}` and opens a tab.

Measured with instrumentation installed before any page script, at both
1440x900 and 390x844, on two plain static origins with no isolation headers
and `/gust-assets/*` proxied:

- A real Playwright click **does reach the application document**: trusted
  `pointerdown`, `mousedown`, `mouseup` and `click` events arrive, the
  target's closest anchor resolves to
  `https://everythingle.com/games/krillion/`, and `defaultPrevented` is false.
- The reply never happens: `parent.postMessage` records **zero calls**, no
  console error, no page error, no failed request, no new frame or tab, no
  changed `#frame` source.
- Re-running the injected 1,760-byte router and clicking again also posts
  nothing; CSP is not the blocker (the app page is only
  `frame-src blob: data: about:`; the shell allows inline/eval/blob), and the
  destination, the timeout and the sandbox are otherwise correct.

So the failure is inside the injected click handling, not in click delivery,
the proxy, the asset path or the allowlist. R16 remains **FAILED**: no
representative game launched, no input, no return to the catalog. The next step
is to name the first of the three handlers registered by the 143 KB script and
what it does with the destination; if it discards the click, the only honest
options are an owner-authorized patch to the bundled vendor file (with its
`SHA256SUMS.txt` entry) or accepting R16 as an external blocker.
