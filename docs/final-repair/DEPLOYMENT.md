# Deployment

Measured 2026-12-07, Run 12.8.2. No deployment, merge or production change was
performed from this branch.

## What production is today

- `https://g8gkdg9rh3509290f2ljdfhvu4g5fuikwlf34590.onrender.com/` is the old
  Render **Static Site** `srv-dc8ttmgm7kps73e9i3c0` on `main`, publishing
  `dist`. Its live commit predates the repair.
- A static host cannot answer `/gust-assets/*`. The bundled Everythingle build
  asks its parent origin for catalogue artwork and fonts; without that route
  the catalogue is empty blue cards.
- The old site also predates the opaque-origin storage shim, so its Everythingle
  build stops at "Initializing...".
- The official Krillion card (`https://krillion.cc/embed/`) used the direct
  embed before this branch and still does. Nothing here changes it.

## What the candidate needs

The candidate is a **Node Web Service**, not a static site:

| Setting | Value |
| --- | --- |
| Build | `npm ci && npm run build` |
| Start | `npm start` → `node scripts/serve-production.mjs` |
| Publish root | `dist` (served by the script; no publish directory setting) |
| Health check | `/` |
| Runtime variables | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` |
| Optional | `HOST`, `PORT` (Render supplies `PORT`; default bind is `0.0.0.0`) |

`scripts/serve-production.mjs` does three things:

1. Serves `dist/` with SPA fallback for extensionless client routes.
2. Proxies **only** `/gust-assets/*` to the fixed upstream `everythingle.com`.
   The upstream host is a constant; it is not a general fetch proxy and it
   forwards no cookies or authorization. HTML/XHTML/JavaScript responses are
   rejected with **415**, so remote pages cannot execute on Geegle's origin and
   read its session; every proxied response also carries
   `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`
   as a second layer for SVG.
3. Sends `x-content-type-options: nosniff`, a referrer policy and cache headers.
   Text, JavaScript, JSON, SVG and the 3.7 MB Everythingle shell are gzipped
   when the client accepts it (the shell is 1.23 MB compressed). It sends
   **no** COOP, COEP, CORP or CSP; those were measured to break remote
   destinations and are not needed for the opaque sandbox.

The bundled Everythingle page is served from Geegle's own origin and mounted in
the player's opaque sandbox. Its in-document click forwarder navigates the GUST
launcher, and its shell-side storage shim keeps the launcher booting when the
sandbox denies storage. A second origin is **not** required for Everythingle.

**GUST Browser** and **Krillion Backup** remain `canBoot: false`: their upstream
build needs real browser storage and Geegle will not grant a page it hosts that
access. They show their honest notice and are out of scope here. Setting
`VITE_GUST_APP_ORIGIN` is not needed for Everythingle or official Krillion.

## Owner actions (infrastructure authorization required)

1. In Render, create a **Web Service** from `Bart3dPrints/geegle_com` (or apply
   `render.yaml` as a Blueprint). Use the build/start settings above. The
   blueprint requests the `starter` plan so the service does not spin down;
   a free instance adds a cold-start delay outside these measurements.
2. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to that service. Keep
   the existing values; do not put secrets in the repository.
3. Deploy the branch/PR, then test the **service's own URL**:
   - `/` loads the library.
   - Everythingle opens with its real catalogue, artwork and search.
   - A catalogue card launches its game and Back to library returns.
   - Official Krillion still begins a round.
4. Only after that passes, point the production URL or custom domain at the new
   service. Keep the old Static Site until the owner has verified the switch.
5. The separate production Supabase migration (48 RPCs, missing tables) is
   still outstanding and is not changed by this deployment.

## Local verification

```bash
npm ci
npm run build
PORT=5092 HOST=127.0.0.1 npm start
```

Then open `http://127.0.0.1:5092/`. `node scripts/qa/run1281-catalogue.mjs`
enumerates the live catalogue through the real player; `node
scripts/qa/run1281-acceptance.mjs` checks parity, search, Krillion and timings.
Both start their own production-shaped server.

## Not done here

- Nothing was deployed, merged or published from this branch.
- No Render service, domain, DNS record or production Supabase object was
  changed.
- The owner's authorization is required for every item in "Owner actions".
