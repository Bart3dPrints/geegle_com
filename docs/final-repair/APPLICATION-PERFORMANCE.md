# Application performance — measured

Chromium (Playwright), headless, one card per app, guest path, local machine.
"Usable" means the destination document inside the player has real text and
controls — not that an iframe exists and not that a `load` event fired.

## Before (main @ 2abf42a, dev server)

| App | Player visible | Destination request | Usable |
|-----|----------------|---------------------|--------|
| Everythingle | 106–326 ms | — (never sent) | **never** (40 s+, then 100 s fail) |
| Krillion | 108–485 ms | — | **never** |
| Krillion Backup | — | — | **never** |
| GUST Browser | — | — | **never** |

Everythingle and Krillion never produced a WISP socket at all; every card stayed
on "Initializing… / Starting GUST's proxy engine".

## After (production-shaped): `npx serve dist` with a second origin

Built with `VITE_GUST_APP_ORIGIN=http://127.0.0.1:5003`, shell served by
`npx serve` on 5002 and the second origin on 5003 — the same static serving the
`Procfile` runs in production.

| App | Viewport | Player visible | Destination request | Usable | Overlay gone | Controls | Exit |
|-----|----------|---------------|---------------------|--------|--------------|----------|------|
| Everythingle | 1440×900 | 314 ms | 296 ms | 1068 ms | 1575 ms | 119 | yes |
| Everythingle | 1366×768 | 274 ms | 268 ms | 1029 ms | 1284 ms | 119 | yes |
| Everythingle | 1024×600 | 326 ms | 307 ms | 1083 ms | 1336 ms | 119 | yes |
| Everythingle | 390×844 | 304 ms | 292 ms | 1059 ms | 1311 ms | 119 | yes |
| Krillion | 1440×900 | 274 ms | 270 ms | 1030 ms | 1285 ms | 126 | yes |
| Krillion | 1366×768 | 285 ms | 268 ms | 1040 ms | 1546 ms | 126 | yes |
| Krillion | 1024×600 | 295 ms | 276 ms | 813 ms | 1320 ms | 126 | yes |
| Krillion | 390×844 | 320 ms | 303 ms | 1081 ms | 1339 ms | 126 | yes |
| Krillion Backup | 1440×900 | 276 ms | 270 ms | 1047 ms | 1558 ms | 70 | yes |

Krillion's production screenshot renders its whole interface (header, category
row, daily panel, sound controls) inside the 1024×600 player with Exit on the
left and Fullscreen on the right.

## After (development)

Dev server pair (shell on 5173, second origin for the GUST builds on 5174),
`node scripts/qa/run12-apps.mjs`:

| App | Viewport | Player visible | Destination request | Usable | Controls | Exit |
|-----|----------|---------------|---------------------|--------|----------|------|
| Everythingle | 1440×900 | 345 ms | 308 ms | 1101 ms | 119 | yes |
| Everythingle | 1366×768 | 350 ms | 310 ms | 1606 ms | 119 | yes |
| Everythingle | 1024×600 | 317 ms | 282 ms | 1072 ms | 119 | yes |
| Everythingle | 390×844 | 338 ms | 302 ms | 1092 ms | 119 | yes |
| Krillion | 1440×900 | 311 ms | 275 ms | 850 ms | 126 | yes |
| Krillion | 1366×768 | 310 ms | 277 ms | 1066 ms | 126 | yes |
| Krillion | 1024×600 | 347 ms | 311 ms | 849 ms | 126 | yes |
| Krillion | 390×844 | 352 ms | 314 ms | 860 ms | 126 | yes |
| Krillion Backup | 1440×900 | 348 ms | 314 ms | 853 ms | 70 | yes |
| GUST Browser | 1440×900 | 323 ms | 279 ms | see note | 71 (welcome tour) | yes |

Notes:

- Player visible: 310–352 ms (target ≤ 300 ms — close, not met). Destination
  request: 275–314 ms (target ≤ 500 ms — met). Warm library start is unchanged.
- GUST Browser's start page is `about:srcdoc`, so the first probe version
  reported `usableMs: -1` while the screenshot showed "Welcome to GUST". The
  probe now accepts both `blob:` and `about:srcdoc`.
- Exit and "Back to library" returned true on every launch; no duplicate frames
  stayed mounted (`brokenImages` 0 on all launches).
- First-run screenshots still caught GUST's own launch overlay fading
  ("Loading … / Starting GUST's proxy engine&"), so the images are not a clean
  view of the destinations; the probe now waits for `#overlay.hidden` before it
  captures.
- Real form submission, a full Krillion round and cloud-save gameplay are not
  re-verified in this pass (see VERIFICATION.md).

## Production-shaped re-measurement, no isolation headers (2026-12-05)

Two plain static servers from the same build, nothing between them: the shell
on one origin and the four GUST builds on a second (`VITE_GUST_APP_ORIGIN`).
No COOP/COEP/CORP anywhere. Cold context per viewport, Chromium.

| App | 1440×900 | 1366×768 | 1024×600 | 390×844 | Controls |
|---|---|---|---|---|---|
| Everythingle | 1.07 s | 1.04 s | 1.08 s | 1.33 s | 119 |
| Krillion | 0.84 s | 1.03 s | 0.91 s | 1.02 s | 126 |
| Krillion Backup | 1.07 s | — | — | — | 70 |
| GUST Browser | renders "Welcome to GUST" (tour) | — | — | — | 71 |

Exit and Back to library returned true on every launch. The remote frame
probe (`https://helios-browser.vercel.app/`) still loads with no failed
requests, which the reverted isolation headers used to break.

## Everythingle's tiles: the missing bridge, measured

In the **built player** on two plain static origins with no isolation headers
and the shell proxy serving `/gust-assets/*`: **213 bridge requests, 213
answered with real bytes** from the application’s own host, none timing out.
The page then carries 342 controls (the earlier 119 was a different, older
tree).

Even with every request answered, the page still shows "Loading.." and its 22
tiles paint no artwork — one `<img>`, the logo, is the only painted image.
The remaining failure is inside the vendored application’s own `blob:`
rendering; it is **not** fixed and **not** claimed fixed.

Even with every request answered, the page still shows "Loading.." and
every tile `<img>` ends `complete` with `naturalWidth: 0` while
`performance.getEntriesByType('resource')` stays empty. The remaining
failure is inside the vendored application's own `blob:` rendering; it is
**not** fixed and **not** claimed fixed.
