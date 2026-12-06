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

- Opening a game from that grid **does not work**: a real mouse click on the
  "Krillion Unlimited" tile leaves the page at four frames and creates no
  destination (measured at both viewports). The page asks its parent to open a
  tab and the player does not answer that part of the protocol yet. This is
  FAILED, not claimed.
## R16 — the tile-open protocol, measured (Run 12.2)

The grid's tiles are plain `<a class="tile" href="/games/krillion/">` links in the
vendor page (`grid.js` adds no tile click handler). The GUST browser rewrites
each one to `data-gust-href="https://everythingle.com/games/krillion/"` plus
`href="javascript:void(0)"`, and its injected page script posts
`parent.postMessage({ t: 'n', u: dest }, '*')` on click (and `{ t: 'hint' }` on
mousedown). The browser shell is the parent that must handle `t: 'n'` and open
a tab. A real mouse click on "Krillion Unlimited" in the built player produced
no console error, no dialog, no new destination document and no `t: 'n'` message
reaching the page's parent as recorded from the page, so the failure is in the
browser shell's handling of that request, not in the page. This remains
**FAILED** and is not claimed fixed.

The Everythingle vendor page (`https://everythingle.com/`, `grid.js?v=30`) is
plain HTML: its tiles work by native link navigation in a normal browser, which
the GUST browser deliberately replaces with the message protocol above.

### R16 refined (Run 12.2, live probe of the built player)

- The shell **does** handle the request: its message listener has
  `if (d.t === "n") { … go(d.u, …) }`, and `createTab()` exists.
- The grid page carries the injected proxy scripts (`data-gust-injected`, one
  of 143 KB), its tile is `<a class="tile" href="javascript:void(0)"
  data-gust-href="https://everythingle.com/games/krillion/">`.
- A real mouse click on that tile, with `window.parent.postMessage` patched
  in the grid document to record calls, recorded **zero calls**, produced no
  console message, page error, failed request, new tab or changed `#frame`
  source. So the page's click never posts the `{t:'n'}` request to the shell.
- The page and the shell are `blob:http://127.0.0.1:5005/…` and
  `http://127.0.0.1:5005/apps/gust/everythingle.html` (same origin), and the
  patch installed (`patched: true`), so this is not a cross-origin rejection.
- Next worker: find why the injected click handler does not run for this page
  (it may be gated on the page's own `gust://` internal URL or replaced by
  the vendor page's own handler), then make a tile emit `{t:'n'}` with the
  destination and verify a game renders, plays and returns to the grid.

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

## R16 instrumented (Run 12.3): the click arrives, the handlers never reply

In the built player (two plain static origins, no isolation headers,
`/gust-assets/*` proxied), the application document after opening
Everythingle has:

- two injected `data-gust-injected` scripts, including the 1,760-byte click
  router that posts `parent.postMessage({t:'n',u:dest},'*')`;
- an `a.tile` with `href="javascript:void(0)"` and
  `data-gust-href="https://everythingle.com/games/krillion/"`;
- `frameElement.sandbox="allow-same-origin allow-scripts allow-forms
  allow-popups allow-modals allow-pointer-lock allow-downloads"`, so this is not
  a sandbox or cross-origin rejection.

With instrumentation installed before any page script, a real Playwright click
on the tile **does reach the application document**: trusted `pointerdown`,
`mousedown`, `mouseup` and `click` events arrive, the target's closest anchor
resolves to `https://everythingle.com/games/krillion/`, and
`defaultPrevented` is false. What never happens is the response:
`window.parent.postMessage` records **zero calls**, and re-running the injected
1,760-byte click router (`new Function(script)()`) and clicking again still
posts **zero**. CSP is not blocking it (the app page is only
`frame-src blob: data: about:`; the shell allows inline/eval/blob and
`new Function` runs), and the click delivery, the `data-gust-href` destination
and the sandbox are all fine. The failure is inside the injected click handling
(the 143 KB proxy script also registers a click handler, earlier) — not in click
delivery, not in the proxy, and not in the allowlist. An earlier version of this
entry said the click never reached the listeners; that was wrong and is corrected
here.

R16 remains **FAILED**: no representative game launched, no input, no return to
the catalog. The next step is inside the vendor page's own event dispatch (or a
supported integration seam that does not depend on it); Geegle's proxy, asset
path and allowlist are not the blocker for this step.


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

## R16 instrumented again (Run 12.3): the click never reaches the page listeners

In the built player (two plain static origins, no isolation headers,
`/gust-assets/*` proxied), the application document after opening
Everythingle has:

- two injected `data-gust-injected` scripts, including the 1,760-byte click
  router that posts `parent.postMessage({t:'n',u:dest},'*')`;
- an `a.tile` with `href="javascript:void(0)"` and
  `data-gust-href="https://everythingle.com/games/krillion/"`;
- `frameElement.sandbox="allow-same-origin allow-scripts allow-forms
  allow-popups allow-modals allow-pointer-lock allow-downloads"`, so this is not
  a sandbox or cross-origin rejection.

A capture-phase click listener registered in the page immediately before a real
mouse click on the tile recorded **no event at all**, and a patched
`window.parent.postMessage` recorded **zero calls**. The click therefore does
not reach the application document's listeners, so the 1,760-byte click router
never runs. The vendor page is 38,732 bytes of plain HTML whose tiles are real
links (`grid.js?v=30` has no tile click handler), and the vendor browser's
injected click router is what turns those links into the parent message.

R16 remains **FAILED**: no representative game launched, no input, no return to
the catalog. The next step is inside the vendor page's own event dispatch (or a
supported integration seam that does not depend on it); Geegle's proxy, asset
path and allowlist are not the blocker for this step.
