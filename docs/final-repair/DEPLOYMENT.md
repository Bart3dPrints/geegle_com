# Deployment

Measured 2026-12-07, Run 12.8.3. No deployment, merge or production change was
performed from this branch.

## Production stays on the existing Static Site

`https://g8gkdg9rh3509290f2ljdfhvu4g5fuikwlf34590.onrender.com/` is the Render
**Static Site** `srv-dc8ttmgm7kps73e9i3c0` on `main`, publishing `dist`. It
predates the repair, so its live Everythingle is still broken. Deploying this
branch to the existing service fixes it in place; no new service, URL, Node
process or hosting cost is required.

Static settings, unchanged:

| Setting | Value |
| --- | --- |
| Build | `npm install && npm run build` |
| Publish directory | `dist` |
| Runtime | static; no start command |
| Environment | existing `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` |

## Why a static host can work now

A static host cannot proxy `/gust-assets/*` at request time. Run 12.8.3 makes
that path static:

- The real player run captured every inert asset it requested through
  `/gust-assets`: **234 files, 5.4 MB** (SVG/PNG/WebP/GIF/MP4). They are
  committed under `public/gust-assets` and copied to `dist` by Vite.
- `scripts/gust-assets.json` is the captured manifest; `npm run
  sync:gust-assets` refreshes the mirror if Everythingle adds artwork.
- Only `image/*`, `font/*`, `audio/*` and `video/*` are mirrored. HTML and
  JavaScript are not: a same-origin document there could read Geegle's session.
- `public/_headers` applies to `/gust-assets/*` on Render:
  `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`,
  plus `nosniff` and a referrer policy.

The bundled Everythingle page is still served from Geegle's origin in the
opaque sandbox. Its storage shim, in-document click forwarder, `/gust-assets`
paths and nested-frame compatibility are unchanged. Official Krillion remains
the publisher's `https://krillion.cc/embed/` iframe.

## Owner action

Merge/deploy this branch to the existing Render Static Site. Its current build
and publish settings do not change. Then verify:

1. `/` loads the library.
2. Everythingle shows its real 60-card catalogue and artwork.
3. Doomscrillion and Scale of Things accept input.
4. Official Krillion begins a round.
5. A card returns to the catalogue and reopens.

The live site is **not** fixed until that deployment happens. The separate
production Supabase migration remains outstanding owner-approved work.

## Verification performed

The actual static build was served with `python3 -m http.server --directory
dist` at `http://127.0.0.1:5094` — no Vite proxy, no Node server:

- catalogue: 60 tiles, 72/73 images painted;
- Doomscrillion: launched, **1.89 s** to usable, returned, reopened;
- Scale of Things: launched, **1.56 s** to usable, **Lock it in**, returned, reopened;
- missing `/gust-assets/*` returns a real 404, not the app shell;
- official Krillion is unchanged and previously verified.

This is a targeted static smoke, not a full 60-game static enumeration. The
mirror itself was captured from the full 60-game real-player run; the full
catalogue artifact remains proxy-backed and is not presented as static.

`scripts/serve-production.mjs` remains only an optional local QA proxy; it is
not part of production and `npm start` was removed. The old Web Service
blueprint was deleted.

## Not done here

- Nothing was deployed, merged or published from this branch.
- No Render service, domain, DNS record or production Supabase object was
  changed.
- GUST Browser and Krillion Backup remain `canBoot: false` and out of scope.
