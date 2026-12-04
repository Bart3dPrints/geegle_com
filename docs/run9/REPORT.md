# Run 9 — the four external applications, inspected and verified

Scope: Everythingle, Krillion (official embed), Krillion (Backup) and GUST.
Nothing else was changed.

## How this was verified

The check is `scripts/qa/run9-apps-verify.mjs`: it opens each application from
its real catalogue card in a production build, then requires evidence that the
destination's *own* interface is live and responds to input. It never calls a
frame a pass.

```
node scripts/qa/run9-apps-verify.mjs [baseUrl]
GEEGLE_ENGINE=firefox|webkit node scripts/qa/run9-apps-verify.mjs [baseUrl]
```

Run against the live deployment (`https://geegle-com-av2k.onrender.com`) and
against the production build of this branch, in Chromium 159, Firefox and
WebKit 27.2. Screenshots are in `docs/evidence/run9/<engine>/`.

Deployment note: the current production website is
**`https://bartisawesome.livops.app`** (HTTP 200, `server: cloudflare`). The
older `https://bartisawesome.onrender.com` address — named in the original\xa0Run 9
notes — returns **HTTP 503 "This service has been suspended by its owner"**, and
`geegle-com-av2k.onrender.com` is a historical Render deployment. Results in
this document were captured before the domain move and are labelled with the
address actually used.

Correction added in Run 9.1 (2026-12-02): the current production website is
`https://bartisawesome.livops.app`. Both Render services named in this historical
report are suspended and must not be treated as current production.

## Result

| Application | Verdict | Evidence |
|---|---|---|
| Everythingle | **PASS** | Catalogue renders (7,173 chars); a tile opens `everythingle.com/games/wordle/`; the Wordle board, keyboard and rules render; the player closes cleanly. |
| Krillion (official) | **PASS** | `krillion.cc/embed/?mode=daily` loads inside the bundled page; the round shows its prompt and answer field; a submitted guess advances the round; Unlimited reloads the embed with `mode=unlimited`. |
| Krillion (Backup) | **PASS** | `krillionunlimited.org` renders its own game (7,5xx chars); DIVE IN starts a round; a submitted guess changes the round state. |
| GUST | **BLOCKED** | The card still cannot launch, and should not: see below. |

All three passing applications passed in all three engines. After the fixes
below, the harness records **0 console errors from Geegle's own document**.

## What the four attached files actually are

All four are the same thing: the **GUST browser-in-a-browser** — one static
HTML file with acorn 8.14.0 + acorn-walk 8.3.4 vendored inline (MIT) for an AST
location rewriter, and `libcurl.js` 0.7.4 (LGPL v3) compiled from Emscripten as
its HTTP engine over the WISP WebSocket protocol. `GUST.html` is 9,311 lines in
the supplied 1,000,000-character extract; the other three are 8,027 lines each
and differ from one another by **two lines only** — the `<title>`
("Everythingle", "Krillion", "Krillion Unlimited") and the libcurl glue line —
plus the trailing newline. All four extracts are capped, so none is a complete
document. Dependencies
at runtime: `cdn.jsdelivr.net/npm/iso-639-1@2.1.11`, Font Awesome 6.7.2,
Google Fonts, and a WISP relay (`wss://wisp.mercurywork.shop/`,
`wss://anura.pro/`, `wss://wisp.terbiumon.top/wisp/`).

So the three retitled copies are not Everythingle, Krillion or Krillion Backup.
Serving them under those names would hand a user a proxy shell whose omnibox
happens to be blank, not the application the card promises.

## Why GUST stays blocked

1. **The configured address is not a browser.** `gust-browser.vercel.app`
   now serves `<title>GUST Patcher</title>`, a build tool for producing GUST
   files. It is not the browser the entry names.
2. **Licence.** GUST is released by Nautilus Labs under **AGPL-3.0**
   (`github.com/nautilus-os/GUST`, `LICENSE`). §13's network clause means that
   hosting or framing a modified copy obliges us to offer the Corresponding
   Source to every user. Bundling it into Geegle would put that obligation on
   this repository, which ships under no such licence.
3. **It is a filtering bypass by design**, and its own README says so: it
   exists to defeat school and workplace blocklists, and it hides destination
   domains inside a single WISP WebSocket. The assignment for this run
   explicitly forbids bypassing administrator policies or network filtering,
   so Geegle must not host or embed it.
4. **It carries an account-token client.** The supplied file includes a Discord
   client with a `BAKED_TOKEN` constant and `dtoken` localStorage persistence
   over an Epoxy tunnel. Embedding that in Geegle's origin, or inviting users
   to paste an account token into a page Geegle hosts, is exactly the account
   storage exposure this run forbids.
5. **Its network access depends on third-party relays** whose availability and
   policy Geegle does not control, so even a compliant copy could not be
   verified as working.

The existing card already states 1 and 3 and refuses to launch. That state is
kept, and Run 9 adds no GUST artifact, bundle or vendored copy — asserted by
`tests/run7b-external.test.mjs`.

## Defects fixed

1. **The player requested an invalid permissions feature.** Both players set
   `allow="autoplay; fullscreen; gamepad; pointer-lock"`. `pointer-lock` is not
   a Permissions-Policy feature name, so Chromium logs
   `Unrecognized feature: 'pointer-lock'` on Geegle's own document. Pointer lock
   is granted by the `allow-pointer-lock` sandbox token, which both players
   already carry. Removed from `ExternalAppPlayer` and `GamePlayer`.
2. **Krillion's status line could stay on "Loading Krillion…" forever.** The
   bundled wrapper only updated `#status` from the embed's `postMessage`
   `ready`/`start` messages, and the embed does not always send them — observed
   in Firefox while the game itself was fully playable underneath. The wrapper
   now falls back to the frame's own `load` event and shows "Krillion loaded",
   so a working round can never read as a stuck load.

## Tests

- `bun run typecheck` — exit 0
- `bun run build` — exit 0
- `bun test tests` — **450 pass, 0 skip, 0 fail (450 tests, 64 files)** on the
  Run 9.2 candidate. The earlier 439/441-pass counts were PR #42/Run 9 baselines
  with six presence tests skipped; the isolated QA stack now runs them.
- `scripts/qa/run9-apps-verify.mjs` — Chromium/Firefox/WebKit: 3 PASS, 1 BLOCKED
- New assertions in `tests/run7b-external.test.mjs` cover both fixes;
  `tests/changelog.test.mjs` now records the merged #41 release.

## Not verified

- A completed Wordle guess. The board, keyboard and rules render and the tile
  click path works, but the harness could not drive a full guess through the
  game's own keyboard rows; the guess path in both Krillion applications was
  driven successfully instead.
- Anything on the suspended `bartisawesome.onrender.com` deployment.
