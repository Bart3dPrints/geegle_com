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

1. `public/serve.json` is copied into `dist/` by the build. The `Procfile`
   already runs `npx serve dist`, and `serve` applies `serve.json` from the
   directory it serves, so production starts sending:

   ```
   Cross-Origin-Opener-Policy: same-origin
   Cross-Origin-Embedder-Policy: credentialless
   Cross-Origin-Resource-Policy: cross-origin
   ```

   `cleanUrls: false` keeps production's current paths (`/apps/gust/x.html`
   stays 200 instead of redirecting to `/apps/gust/x`).

   Verified locally with the same command (`npx serve dist --listen 5001`):
   every response carries the three headers, `/` and
   `/apps/gust/everythingle.html` both return 200, and the shell reports
   `crossOriginIsolated: true`.

2. `firebase.json` sends the same three headers for a Firebase Hosting deploy.

3. The four GUST builds need a **second origin** that serves the same
   `dist/apps/gust/*.html` files. Set `VITE_GUST_APP_ORIGIN` to that origin's
   URL at build time; the player then loads the applications from it in a frame
   that can have `allow-same-origin` without exposing any Geegle storage,
   because that origin holds none.

   Verified with a production-shaped build: `npx serve dist-gust --listen 5002`
   (built with `VITE_GUST_APP_ORIGIN=http://127.0.0.1:5003`) and
   `npx serve dist --listen 5003` as the second origin. See
   `docs/final-repair/APPLICATION-PERFORMANCE.md`.

## What the owner still has to do (infrastructure, not code)

- Merge PR #43 and deploy it. Until then production is unchanged.
- Create one static origin that serves `dist/` (any static host works), and set
  `VITE_GUST_APP_ORIGIN` to it in the build environment. A second Render
  static site from the same repository, or a second Firebase Hosting site, is
  enough; nothing in Geegle's own configuration has to change.
- Without that second origin the bundled GUST pages keep an opaque origin, and
  the player now says so immediately instead of spinning forever. It does not
  pretend the application works.

## Not done here

- Nothing was deployed, merged or published from this branch.
- No production Supabase migration was applied.
- No hosting configuration was changed on Livops, Render, Firebase or Cloudflare.
