# Deployment

## What production is today (measured 2026-12-05)

- `https://bartisawesome.livops.app` answers 200 behind Caddy (`via: 1.1
  Caddy`). Its `index.html` (2,343 B) loads `assets/index-BKhAMtQy.js`; this
  branch's build produces `assets/index-BO5mBQiA.js`. Production therefore does
  **not** contain this repair.
- Production sends **no** `Cross-Origin-Opener-Policy`, `Cross-Origin-Embedder-Policy`
  or `Cross-Origin-Resource-Policy` on `/` or on `/apps/gust/everythingle.html`.
- `https://geegle-com-av2k.onrender.com` and `https://bartisawesome.onrender.com`
  both answer 503, so the Render default hostname is not a second origin today.
- `www.bartisawesome.livops.app` and `geegle.bartisawesome.livops.app` do not
  resolve.

## What this branch gives the deployment

The four GUST builds need a **second origin** that serves the same
`dist/apps/gust/*.html` files. Set `VITE_GUST_APP_ORIGIN` to that origin's URL
at build time; the player then loads the applications from it in a frame that
may carry `allow-same-origin` without exposing any Geegle storage, because that
origin holds none.

No response headers are required. Measured: with the shell and the GUST origin
both sending no `Cross-Origin-*` header at all, GUST still boots and mounts its
destination — the requirement is browser storage, not cross-origin isolation.
Adding isolation headers was tried and reverted: they made the shell refuse
every remote destination (`ERR_BLOCKED_BY_RESPONSE`), because a third-party
site does not send `Cross-Origin-Resource-Policy`. With the headers gone, an
`https://helios-browser.vercel.app/` frame loads again.

Verified with production-shaped static servers: `npx serve dist-gust --listen
5002` (built with `VITE_GUST_APP_ORIGIN=http://127.0.0.1:5003`) and `npx serve
dist --listen 5003` as the second origin. See
`docs/final-repair/APPLICATION-PERFORMANCE.md`.

## What the owner still has to do (infrastructure, not code)

- Merge PR #43 and deploy it. Until then production is unchanged.
- Create one static origin that serves `dist/` (any static host works), and set
  `VITE_GUST_APP_ORIGIN` to it in the build environment. A second Render
  static site from the same repository, or a second Firebase Hosting site, is
  enough; nothing in Geegle's own configuration has to change. Smallest path
  on Render: **New → Static Site**, same repository and branch, publish
  directory `dist`, build command `npm ci && npm run build`; then set
  `VITE_GUST_APP_ORIGIN` on the **main** site to that new site's URL and
  redeploy the main site.
- Without that second origin the player explains why at once and still offers
  **Try anyway**, which mounts the bundled page exactly as before (measured:
  notice at 27 ms with no iframe; after Try anyway the bundled frame mounts
  with its opaque sandbox and the page says "Initializing…"). It does not
  pretend the application works, and it no longer removes the interface the
  previous build showed.

## Not done here

- Nothing was deployed, merged or published from this branch.
- No production Supabase migration was applied.
- No hosting configuration was changed on Livops, Render, Firebase or Cloudflare.
