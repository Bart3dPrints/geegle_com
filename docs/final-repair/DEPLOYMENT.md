# Deployment

## What production is today (measured 2026-12-06, Run 12.8)

- `https://g8gkdg9rh3509290f2ljdfhvu4g5fuikwlf34590.onrender.com/` is a Render
  **Static Site** (`srv-dc8ttmgm7kps73e9i3c0`) on `main`, built with
  `npm install && npm run build`, publishing `dist`. Its live commit is
  `7660769` (PR #43); it does **not** contain the Run 12.8 repair.
- It has no second origin, no `/gust-assets` route and only the two Supabase
  build variables. The old Livops host and the older Render services are not
  production.
- Its static host sends no COOP, COEP, CORP, CSP or framing header. HTML is
  cached for 0 s at the browser and 300 s at the edge; hashed assets keep the
  normal immutable Vite cache.
- Everythingle's bundled GUST launch cannot boot on this single origin. Run
  12.8 makes the unconfigured build open `https://everythingle.com/` directly;
  see `RUN128.md`. The second origin is now only needed for the bundled GUST
  Browser, Krillion Backup and the old GUST paths.

## What this branch gives the deployment

The bundled **GUST Browser** and **Krillion Backup** (and the old bundled GUST
paths) need a **second origin** that serves the same `dist/apps/gust/*.html`
files. Set `VITE_GUST_APP_ORIGIN` to that origin's URL at build time; the player
then loads those applications from it in a frame that may carry
`allow-same-origin` without exposing any Geegle storage, because that origin
holds none. Everythingle no longer depends on this origin: an unconfigured
build opens its official site directly.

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

- Merge the one Run 12.8 PR. Render auto-deploys the Static Site from `main`.
- Everythingle no longer needs a second origin. To enable **GUST Browser** and
  **Krillion Backup** in production, create one static origin that serves
  `dist/` and set `VITE_GUST_APP_ORIGIN` to it in the main site's build
  environment, then redeploy. A second Render Static Site from the same
  repository is enough; publishing directory `dist`, build command
  `npm install && npm run build`. Never point it at the main site's own URL.
- Apply the missing Supabase migrations with a backup and owner approval. The
  production project currently has only 3 of the 48 frontend RPCs and is
  missing the `0020`–`0030` features plus earlier objects; this is separate
  from the Static Site configuration. See `RUN128.md`.
- Without the optional second origin, GUST Browser and Krillion Backup keep
  their honest notice and **Try anyway**; they do not pretend to work.

## Not done here

- Nothing was deployed, merged or published from this branch.
- No production Supabase migration was applied.
- No hosting configuration was changed on Livops, Render, Firebase or Cloudflare.
