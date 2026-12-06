# Rollback

The whole repair is one branch (`run12/complete-repair`) with no migration and
no schema change, so rolling back is a revert of ordinary source files.

## If it is deployed and something breaks

1. In the host's dashboard, redeploy the previous commit on `main`
   (`2abf42a17a1983f85d8656e2ab75f41c1c96ad24`). That build has no isolation
   headers and the old player, so the site returns to its previous behaviour.
2. If only the headers are a problem, delete `dist/serve.json` and redeploy: the
   `Procfile` (`npx serve dist`) then serves without them, and every page
   behaves as before.
3. If only the GUST second origin is a problem, unset `VITE_GUST_APP_ORIGIN` and
   rebuild. The player falls back to the bundled path and its notice; nothing
   else changes.

## What must never be part of a rollback

- Do not re-enable `allow-same-origin` for the bundled GUST pages.
- Do not restore the GUST Patcher proxy entry.
- Do not restore automatic inactivity deletion.

## Data

There is no database change in this branch, so no data rollback is needed.
