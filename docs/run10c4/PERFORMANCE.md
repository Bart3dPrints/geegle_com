# Run 10C.4 — GUST launch performance

Branch: `run10/player-cloud-saves`
Code commit: `2003db96d8196dcc9c15ddcbb5c1acc22b458a4b`
Measurement environment: production build at `http://127.0.0.1:4174`, Chromium through
Playwright, 4× CPU throttling, Fast 3G (150 ms latency, 200 kbit/s down, 100 kbit/s up).

## Root causes

1. **The lazy player chunk was fetched after the card click.** `ExternalAppPlayer` is a
   separate React chunk, so the player shell could not paint until that chunk arrived and
   was parsed. On 4× CPU the gap before the shell appeared was 259 ms of the 329 ms
   observed total.
2. **Every bundled launch issued a second uncached request for the same document.** The
   player sent a `HEAD` with `cache: 'no-store'` to `/apps/gust/…` before mounting the
   iframe. The bundled file is already hash-tested and the server sends
   `Cache-Control: no-cache`, so this added no useful failure signal for a local page while
   duplicating the 3.6 MB document request.
3. **A short remote probe failure could outlive a successful load.** A destination that
   answered after the probe's 12-second window stayed behind the error card even when the
   iframe later loaded.

## Changes

* Removed the `HEAD` probe for bundled `/apps/gust/` pages. Remote destinations keep the
  cross-origin probe, now bounded to 4 seconds instead of 12, and still show the honest
  fallback when the probe fails.
* Prefetched only the small `ExternalAppPlayer` chunk 350 ms after the library paints.
  Applications themselves are still never preloaded.
* A real iframe `load` clears a transient probe failure, so a slow destination that
  eventually answers is not left showing an error.
* No change to sandboxing, card IDs, artwork, WISP relay selection, licences or cloud saves.

## Measured results

`docs/run10c4/load-timing.json` contains the raw four measurements. Times are from the
card click.

| Run | Cache | Player shell | App request | GUST shell body |
|---|---|---|---|---|
| Before | cold | **329 ms** | **251 ms** | **1,050 ms** |
| 1 | cold | 70 ms | 70 ms | 1,093 ms |
| 1 | warm reopen | **46 ms** | **46 ms** | **658 ms** |
| 2 | cold | 67 ms | 67 ms | 826 ms |
| 2 | warm reopen | **44 ms** | **44 ms** | **659 ms** |

Targets:

| Target | Result |
| --- | --- |
| Player interface visible within 300 ms | **44–70 ms**, pass |
| Application request started within 500 ms | **44–70 ms**, pass |
| Warm launch within 2 s | **658–659 ms GUST shell body**, pass |
| First meaningful content within 3 s where external services permit | **826–1,093 ms cold GUST shell body**, pass for the shell; the proxied destination is still external |
| Zero duplicate frames | one player iframe per launch in the measured runs |
| Zero unnecessary persistent background processes | none added; only a one-shot chunk fetch |

The before/after figures are single-run cold baselines versus two cold and two warm repeats;
the measured differences are far outside the observed run-to-run spread. They measure the
GUST shell body, not the WISP-proxied destination's game content.

## Remaining bottlenecks

* GUST's WISP relay and the external application remain third-party network dependencies.
  A relay that is slow or unavailable can still exceed the 3-second target; the player keeps
  the honest loading/error fallback.
* Each GUST document is 3.6 MB and the preview server sends `Cache-Control: no-cache` for
  HTML. The warm 658 ms shell still includes document revalidation and parse time. A
  versioned immutable cache was not attempted because the asset URLs are stable and the
  measured body time is already below target.
* No WISP preconnect was added: its effect was not measured, and unmeasured preconnects are
  not kept.
* The first meaningful *game* content also depends on the destination page's own network and
  JavaScript after GUST proxies it; that was not measured here.

## Reproduce

```bash
bun run build
GEEGLE_QA_USER=... GEEGLE_QA_PASSWORD=... GEEGLE_PERF_RUNS=2 \
  node scripts/qa/run10c4-load-timing.mjs
```

The script never stores credentials. It records one cold and one same-context warm reopen per
run. It needs the isolated QA account and the local preview server.

## Integration

Worker A can merge this commit with the existing Run 10C.4 branch. No migration, database,
production Supabase, PR #43 or deployment change is involved. The only prerequisites are the
same preview server and isolated QA login used by the earlier GUST browser harness.
