# Geegle

Browser gaming platform. Vite + React + TypeScript + Tailwind frontend with a
Supabase (free tier) backend for accounts and data sync.

The home page provides web search and independent appearance settings. Use
Games or the existing library search alias to reach the entry gate. Appearance
changes stay on this browser unless you opt in to syncing with your Geegle account.

## Local development

```bash
npm ci
npm run dev
```

### Full local app testing (Everythingle and official Krillion)

```bash
npm run qa:apps
```

Builds the bridge bundle and serves the shell at **http://127.0.0.1:5006/** with
the isolated GUST origin at `http://127.0.0.1:5007/`. Open Apps → Everythingle or
Apps → Krillion. This local server unlocks the entry gate for testing (start it
with `npm run qa:apps -- --no-unlock` to test the real gate); accounts need the
Supabase variables below in `.env.local`. Dismiss the one-time library notice,
and choose **Continue as guest** if an app shows the sign-in reminder. Stop both
servers with Ctrl+C.
See `docs/final-repair/RUN127.md` for details.

The entry gate and account features require these environment variables
(`.env.local` for local development):

```
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon key>
```

## Backend setup (Supabase)

1. Apply `supabase/migrations/` in order in an isolated Supabase project. The
   migrations install the `public.geegle_*` tables, owner-only RLS policies,
   the entry RPC, and the cloud-save revision column and trigger.
2. Configure Supabase Auth to disable email confirmation: accounts use
   synthetic `@users.geegle.internal` addresses that cannot receive mail.
3. Set the frontend environment variables above. Without them the entry gate
   remains locked; it does not fall back to local-only access.

The gate is a convenience screen, not access control: the password is public,
its unlocked state is stored in the browser, and static game files are public.
The function's rate limit uses a client-supplied device identifier, not a
verified IP address. Protect private data with authentication and RLS rather
than relying on this gate. The separate `verify-entry-password` Edge Function
is not used by the current frontend; do not deploy it as a substitute for the
RPC without updating and testing the client and schema together.

## Deployment

- Live Web Service: `https://blocked-goguardian-com.onrender.com/`
  (Render Web Service `srv-dce6durncjis73b82a0g`, branch `web-service-release`).
  It serves the library and the GUST launchers, including `/gust-assets`.
  The service name `blocked.goguardian.com` is only a label: the public
  `blocked.goguardian.com` domain points to GoGuardian, not this app. The live
  service is on Render's free plan, so the first request after spin-down can
  take time to wake. The older static site
  `https://g8gkdg9rh3509290f2ljdfhvu4g5fuikwlf34590.onrender.com/`
  (`srv-dc8ttmgm7kps73e9i3c0`) is not the Web Service and cannot serve
  `/gust-assets`.
- The Web Service runs as a **Node Web Service**, not a static site:
  - Build: `npm ci && npm run build`
  - Start: `npm start` (`node scripts/serve-production.mjs`)
  - Environment: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`
  - `render.yaml` describes a separate `geegle-web` starter Blueprint; the live
    service is managed in the Render dashboard on the free plan.
- Static text and JS are gzipped (`everythingle.html`: 3.76 MB raw → 1.23 MB
  compressed). `/gust-assets/*` is proxied only to the fixed upstream `everythingle.com`;
  Everythingle's GUST build boots in the opaque player without a second origin.
  GUST Browser and Krillion Backup still need one and remain behind their
  notice. See `docs/final-repair/DEPLOYMENT.md`.
- Confirm the required Geegle migrations are applied before publishing a build
  that uses cloud-save revisions. Production migration and rollout require approval.

## Running from disk (`file://`)

A copy opened by double-clicking `index.html` cannot load ES modules, so the
normal build does not run from disk. `npm run build:local` writes `dist-local/`
with relative asset paths, one classic script and no service worker; open
`dist-local/index.html` directly in a browser. The deployed build is unchanged.

## Layout

- `src/data/raw/*.txt` — pipe-delimited game catalog data (id|title|categories)
- `src/data/raw/path-exceptions.txt` — launch paths that differ from `/games/{id}.html`
- `src/data/catalog.ts` — parses the raw data into the runtime catalog
- `src/components/GameArt.tsx` — reuse-cleared artwork with a neutral fallback
- `supabase/` — database schema and edge functions

Build identifier: `overhaul-2026-11-25.2`
