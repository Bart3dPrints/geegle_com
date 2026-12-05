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

- The player answers it (`src/lib/gustBridge.ts`). Measured in the built
  player, the sender is the application’s own blob document, not the top
  frame, so acceptance is the destination’s own origin and the reply goes
  back to the exact window that asked; only `everythingle.com` is ever
  fetched, so the bridge cannot proxy anything else. **213 requests, 213
  answered with real bytes**, no 45 s timeout, 342 controls. The page still
  says "Loading.." and its 22 tiles paint no artwork (only the logo), so the
  remaining failure is inside the vendored `blob:` rendering.