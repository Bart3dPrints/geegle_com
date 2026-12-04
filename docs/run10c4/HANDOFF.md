# Run 10C.4 handoff

## Branch and commits

* Branch: `run10/player-cloud-saves`
* Starting remote commit: `d9708b96ca057db45a0376388154e458034335cb`
* GUST integration commit: `e93b7ea7b9c7820c483dd55925e77eb69cfa6bf4`
* GUST launch performance commit: `2003db96d8196dcc9c15ddcbb5c1acc22b458a4b`
* Final documentation head: see `git log -1` after this commit.
* PR #43 integration branch: `run9/complete`, last verified head
  `65ce54e2e7469e8af3040d2ef72ed9730acc47c8` — **not merged by this session**.

## What is ready

* Four cards, one per game, four distinct images, all launching through GUST:
  `gust-browser`, `everythingle`, `clkrillion`, `clkrillion-backup`.
* Every card resolves to `/apps/gust/` and renders in the sandboxed
  `ExternalAppPlayer`; no direct Everythingle/Krillion iframe remains in the catalogue.
* Browser evidence in `docs/run10c4/gust-integration.json` and `docs/run10c4/shots/`:
  4/4 destinations rendered, opaque origin, no parent storage or top navigation.
* Checks: typecheck 0, lint 0 errors, full suite 477 pass / 6 skip / 0 fail,
  production build 0, focused Node GUST test 7 pass.
* Launch timing on 4× CPU / Fast 3G: player shell 44–70 ms (was 329 ms), application
  request 44–70 ms (was 251 ms), GUST shell body 658–659 ms warm. See
  `PERFORMANCE.md` and `load-timing.json`; WISP and destination latency remain external.

## What is not ready

Read section 5 of `REPORT.md` before calling Run 10C complete. These remain open:

1. real battery-backed save from actual gameplay;
2. authenticated emulator-state upload/restore in a fresh context with account isolation;
3. a game-written IndexedDB save;
4. save-management browser acceptance and migration 0018 coordination;
5. Firefox and WebKit application runs;
6. a fresh local static-build browser check;
7. a genuinely separate game origin;
8. external WISP relay availability.

Do not substitute a synthetic save, empty storage directory or emulator save state for a
real battery save. Do not treat a database write as proof of in-game restoration.

## Commands

```bash
bun run typecheck
bun run lint
bun test tests
bun run build
git checkout -- src/data/changelog.json
node scripts/qa/run10c3-gust-integration.mjs
GEEGLE_QA_USER=... GEEGLE_QA_PASSWORD=... GEEGLE_PERF_RUNS=2 node scripts/qa/run10c4-load-timing.mjs
```

The browser harness needs the isolated QA Supabase credentials in the local, untracked
`.env.local` and the production build served at `http://127.0.0.1:4174`.

## Integration instructions for worker A

1. Fetch and inspect `run10/player-cloud-saves`.
2. Re-run the commands above on the final head.
3. Integrate this branch into the single PR #43 (`run9/complete`).
4. Do not merge PR #43 into `main`, do not deploy production and do not alter production
   Supabase.
5. Do not create another migration; migration 0018 is worker A's.
6. Carry forward only the verified GUST/catalogue work; the eight gaps above are not done.
