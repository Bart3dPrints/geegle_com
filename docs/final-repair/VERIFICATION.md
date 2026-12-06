# Verification — what was actually run

Branch `run12/complete-repair`, based on `origin/main` @
`2abf42a17a1983f85d8656e2ab75f41c1c96ad24`.

## Commands

| Command | Result |
|---------|--------|
| `npm ci` | exit 0 |
| `npm run typecheck` | exit 0 |
| `npm test` | 506 pass, 6 skip, 0 fail (73 files) |
| `npm run build` | exit 0 (`dist/index.html` 2,343 B, `assets/index-BO5mBQiA.js` 1,125.43 kB / 315.53 kB gzip) |
| `VITE_GUST_APP_ORIGIN=http://127.0.0.1:5003 npx vite build --outDir dist-gust` | exit 0 (production-shaped build with the second origin) |

The new tests are in `tests/external-url.test.mjs`: a loopback origin keeps
its http scheme, the GUST builds move to the configured second origin only,
without a second origin the bundled path is untouched, and the frame policy
alone says whether a bundled GUST page can boot (`canBoot`) — the player no
longer re-derives that decision from the URL.

## Browser checks

Environment: Chromium via Playwright (headless), this Mac, no throttling.

- `scripts/qa/run12-inspect.mjs` — the GUST frame's own state at each step.
  Before: `crossOriginIsolated: false`, `SharedArrayBuffer: undefined`,
  `SecurityError` on `localStorage`, `IDBFactory.open` denied, overlay stuck
  at "Initializing…". After the second origin: overlay hidden, destination
  mounted, WISP socket opened (`wss://wisp.freewisp.org/`).
- `scripts/qa/run12-apps.mjs` — four cards, guest path, four viewports for
  Everythingle and Krillion, 1440×900 for Krillion Backup and GUST Browser.
  Destination text and control counts recorded in
  `docs/final-repair/APPLICATION-PERFORMANCE.md`; exit and "Back to library"
  verified on every launch.
- `curl` against the production-shaped servers: `/`, `/apps/gust/*.html` and
  the three isolation headers on 5001/5002/5003, then the same checks after the
  headers were removed: no `Cross-Origin-*` response, `/` and
  `/apps/gust/*.html` still 200.
- `scripts/qa/run12-remote.mjs`: an injected `https://helios-browser.vercel.app/`
  frame loads from the shell (`loaded: true`, no failed request). With the
  isolation headers in place it failed with `net::ERR_BLOCKED_BY_RESPONSE` —
  that regression is what a first independent audit found and this branch
  reverted.

## Not verified in this pass

- Production `https://bartisawesome.livops.app`: it serves an older build
  (`assets/index-BKhAMtQy.js`) with no isolation headers. Nothing was deployed.
- Cloud-save gameplay: no real game save, upload, reload and restore cycle was
  run against an authenticated account in this pass.
- Friends, chat, notifications, account switching: not re-run in this pass.
- Everythingle's blank tiles and the vendored launcher's `engine&` text: not
  diagnosed yet.
- A full Krillion round, an Everythingle puzzle or any form submission inside
  the applications: not exercised.
- Production Supabase: no read or write was performed.
