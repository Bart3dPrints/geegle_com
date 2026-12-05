# Bug log — final repair

Every entry is something that was reproduced in a browser, not only read in
code. Evidence paths are under `/tmp/geegle-run12/` and were produced on
2026-12-05 with Chromium (Playwright) at 1440×900, 1366×768, 1024×600 and
390×844.

| # | Area | Symptom | Root cause (proven) | Fix | State |
|---|------|---------|---------------------|-----|-------|
| 1 | GUST apps (Everythingle, Krillion, Krillion Backup, GUST Browser) | All four cards stayed on *"Initializing… / Loading … / Starting GUST's proxy engine"* forever; no WISP socket was ever opened | The player mounts the bundled pages in a sandboxed frame **without `allow-same-origin`**, so the document has an opaque origin. It has no browser storage (`localStorage` throws `SecurityError`, `IDBFactory.open` is denied) and is not cross-origin isolated (`crossOriginIsolated: false`, `SharedArrayBuffer: undefined`). GUST's proxy engine needs both; its boot stopped at the storage error before reaching libcurl | Shell sends `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Embedder-Policy: credentialless` and `Cross-Origin-Resource-Policy: cross-origin`; the four builds can be served from a **second origin** (`VITE_GUST_APP_ORIGIN`) where `allow-same-origin` exposes nothing of Geegle's; the bundled copy now shows an immediate honest notice instead of an endless spinner | VERIFIED in development and in a production-shaped build (`npx serve dist`): destination usable in 0.85–1.61 s, 119/126/70 controls, exit + return to library |
| 2 | GamePlayer (cloud-save games) | Every launch paid a blocking round trip to a same-origin `HEAD` before the game frame was mounted | `sourceExists()` (a `HEAD`, `cache: 'no-store'`) was awaited before `setRestoreReady`. The audited missing-file manifest already answers it synchronously for known-missing files | Mount as soon as storage is ready; the missing-file probe runs concurrently and only replaces the frame when it proves absence | Need re-measure of a cloud-save launch |
| 3 | External player | The bundled GUST copy rendered the GUST chrome and then never finished | Same as #1 (kept the frame mounted and spun forever) | Replaced by the honest notice when the GUST page cannot be isolated on this origin | VERIFIED |

## Remaining

- Production (`https://bartisawesome.livops.app`) serves a build from
  **2026-12-04 03:05** without any of the isolation headers; the second
  origin does not exist yet. Until it is deployed, production still shows the
  old behaviour.
- GUST Browser detection gap in the probe: its start page is
  `about:srcdoc`, not `blob:`; the probe counted it unusable while the
  screenshot showed "Welcome to GUST" (71 controls). The probe now counts
  both frames.
- The vendored launcher overlay prints `Starting GUST's proxy engine&` (a
  trailing `&`); the vendored 3.75 MB builds are checksummed and are not
  edited.
- Everythingle's grid tiles do not load: inside the destination the tile
  `<img>`s end up `complete` with `naturalWidth: 0`, and
  `performance.getEntriesByType('resource').length` is 0 — the browser never
  even requests them. GUST mounts the destination as a `blob:` document, where
  its own service worker does not intercept image requests, so the absolute
  `https://everythingle.com/...` images are never proxied. This is the vendored
  application's own architecture; the player cannot fix it, and the vendored
  build is not edited. Krillion is unaffected (its UI is drawn, its screenshot
  renders fully).
