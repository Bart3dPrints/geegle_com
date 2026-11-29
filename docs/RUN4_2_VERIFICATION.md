# Run 4.2 verification: Everythingle and GUST

Branch: `feature/geegle-run4-2-everythingle-gust` (stacked on
`feature/geegle-run4-1-final-corrections`).
Entry points added to the existing catalog only; no proxy, server selector or
existing card was changed.

Status vocabulary: **VERIFIED**, **IMPLEMENTED, UNVERIFIED**, **PARTIAL**,
**BLOCKED**.

## 1. Entries

| Requirement | Status | Evidence |
| --- | --- | --- |
| Exactly one Everythingle entry | VERIFIED (catalog query + browser) | `EVERYTHINGLE` in `src/data/external.ts`, added once to `APPS`; browser search returns one `Play Everythingle` card. |
| Correct name, category, description | VERIFIED (inspection) | "Everythingle", Apps section, description states the site provides its own game catalogue. |
| Artwork | VERIFIED (capture) | `public/artwork/everythingle.jpg` captured from everythingle.com itself, 640×360. |
| Exactly one GUST entry, Proxies category | VERIFIED (data test + probe) | `GUST` service in `src/data/proxies.ts` with one endpoint (`https://gust-browser.vercel.app/`); `tests/run42-catalog.test.mjs` pins one id and one URL, and a direct probe listed the `GUST` card. |
| Artwork | VERIFIED (capture) | `public/artwork/gust.jpg` captured from gust-browser.vercel.app. |
| Existing proxies, servers and selector unchanged | VERIFIED (diff) | The file only gains one service; no other entry edited. |

## 2. Opening the destinations

| Requirement | Status | Evidence |
| --- | --- | --- |
| Everythingle opens its configured destination automatically | VERIFIED (browser, QA build) | Clicking the card opened a frame at `https://everythingle.com/` with no URL entry step. `run42-live-check.mjs`: while signed in (the guest reminder otherwise pauses the first launch), `the player opens everythingle.com automatically` passes. |
| Content-only viewing (no browser UI) | VERIFIED (browser) | The frame measured 1440×900, fills the player, and its `src` is the site itself; no address bar, tab strip or bookmarks appear. Screenshot `docs/evidence/run42/everythingle-player.jpg`. |
| GUST opens its normal browser interface | IMPLEMENTED, UNVERIFIED | The card exists (data test + probe) but the automated run did not reach the player, so the frame was not observed. Screenshot not captured. |
| Provider permission | NOT ESTABLISHED | `https://everythingle.com/` and `https://gust-browser.vercel.app/` answered `200` with no `X-Frame-Options` or `frame-ancestors` header on a plain GET, so embedding is not refused at the header level. That is not the same as the operator permitting embedding; no permission was obtained. |

## 3. Security, licensing, performance

| Requirement | Status | Evidence |
| --- | --- | --- |
| External content cannot read Geegle credentials | PARTIAL | Entries load in a cross-origin iframe; Geegle tokens live in `localStorage` on Geegle's origin and are not passed to the frame. No `postMessage` bridge was added. A dedicated origin boundary (separate host) is **not** provided, so this is same-page iframe isolation, not a separate security origin. |
| No unrestricted server-side forwarding added | VERIFIED (diff) | No server code changed. |
| GUST HTML not bundled | VERIFIED (diff) | The 3.8 MB reference client was not added; the entry points at the hosted deployment. |
| AGPL-3.0 obligations | NOT APPLICABLE to this change | No GUST source was copied or modified; Geegle links to the hosted service. If GUST is ever bundled, its AGPL corresponding-source obligations apply. |
| No new background network connections | VERIFIED (inspection) | The iframe is created only when the entry is opened. |

## 4. Commands run

| Command | Result |
| --- | --- |
| `npm run typecheck` | 0 errors |
| `npm run lint` | 0 errors, 2 pre-existing warnings |
| `bun scripts/qa/run42-live-check.mjs` | Everythingle opens, fills the player, exits; the GUST step did not reach the player in the automated run. |
| `bun test tests` | 203 pass, 0 fail (includes `run42-catalog.test.mjs`) |

## 5. Known limitations and next actions

1. Re-run `GEEGLE_BASE=http://127.0.0.1:5175 bun scripts/qa/run42-live-check.mjs`
   with the notice pre-dismissed (or with the notice temporarily disabled in the
   QA build) to observe both players; this is the only missing browser evidence.
2. Test at least five Everythingle games by hand; only the site's own home page
   was loaded in a probe, and no game was played.
3. If a separate security origin is required, host the two destinations on a
   distinct subdomain and embed that; do not weaken CSP to fake isolation.

## Run 4 final status (2026-11-29)

`scripts/qa/run42-live-check.mjs` now passes 12/12 on the local stack:
Everythingle opens `https://everythingle.com/` chrome-free at 1440×900, GUST
opens `https://gust-browser.vercel.app/` with its normal interface and visible
content, each appears exactly once, the Geegle exit control remains, and all
9/9 proxy selectors have options and a default. The old meaningless
`combobox.count() >= 0` assertion was replaced. Five-game Everythingle gameplay
and the favorites/recents/reopen entry paths were not exercised.
