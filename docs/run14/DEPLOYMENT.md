# Run 14 deployment instructions (owner action)

## Current status (15 December 2026)

The Web Service is deployed and live at
`https://blocked-goguardian-com.onrender.com/` (Render Web Service
`srv-dce6durncjis73b82a0g`, branch `web-service-release`). It runs the Node
service in `scripts/serve-production.mjs` with the fixed `/gust-assets/*`
proxy and serves the eight fixed-destination GUST launchers, including
Minellion. The service is on Render's free plan, so the first request after
spin-down can take time to wake.

The service name `blocked.goguardian.com` is only a label. The public
`blocked.goguardian.com` domain points to GoGuardian, not to Geegle. Use the
`onrender.com` address until a real custom domain is connected. The sections
below are the Run 14 instructions and predate this deployment.

The selected architecture is the **Render Web Service**. PR #51 is now merged
into `main`, but its static-only path is not the deployment target. This branch
merged `main` and keeps `npm start`, `render.yaml`, `Procfile` and the fixed
`/gust-assets/*` proxy.

## What is in the candidate

- Everythingle and its 60 playable games through the bundled GUST player.
- Official Krillion through the publisher's `https://krillion.cc/embed/` iframe.
  It is never described as GUST.
- The six interactive backgrounds with primary/secondary colours.
- The owner announcement.
- No database migration and no production write.

## Local production-shaped test

```bash
npm ci
npm run build
PORT=5091 HOST=127.0.0.1 npm start
# open http://127.0.0.1:5091/
```

`npm start` serves `dist` and proxies only `/gust-assets/*` to
`https://everythingle.com/`. It binds `0.0.0.0` when `HOST` is not set, which is
what Render needs.

## Render Web Service

1. Create (or keep) the Web Service from this repository.
2. Branch: the merged `main` after the owner merges the Run 14 PR.
3. Build command: `npm ci && npm run build`
4. Start command: `npm start`
5. Health check path: `/`
6. Node version: `20.18.1` (from `render.yaml`).
7. Environment variables (Render dashboard, never in git):
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   These are read at build time by Vite. Rebuild after changing them.
8. Confirm the Web Service answers `/` and that a broken `/gust-assets/...`
   path returns a proxy error rather than the app shell.

## Order of operations

1. **Database first.** Apply `supabase/migrations/0001…0030` per
   `docs/run14/PRODUCTION_DB.md`. Production currently has 18 tables,
   37 functions and 6 migrations; the app needs 45/180/30.
2. **Then deploy the Web Service.** The frontend calls functions that do not
   exist in the old schema.
3. **Keep the old static site** until the Web Service is verified, then point
   the production URL or custom domain at the Web Service. Do not delete the
   old site in the same step.
4. **Rollback:** point the domain back to the old static site and restore the
   database dump. Do not roll back only one of the two.

## PR #51 disposition

PR #51 (`run12.8/production-repair`, head `d9d5c64`) is the static-site attempt.
It removed `render.yaml` and `npm start`, and added a 234-file `/gust-assets`
mirror plus `public/_headers`. It was accidentally merged into `main`
(`9bef0b2`). This branch merged that main and restored the Web Service files.
The mirror and `_headers` stay in the tree, but they are not the production
path; the request-time proxy already serves `/gust-assets/*`, and `_headers` is
inert on Render Web Services. The update did not create another PR, merge,
deploy or write to production.

## Known production limits

- Cloud saves, chat and notifications only work after the database migration.
- Run 14 itself was verified locally; the web-service deployment now live is recorded under "Current status" above.
- The old static site cannot serve `/gust-assets/*`; do not point the domain
  back to it after the Web Service is live unless the static mirror is applied.
