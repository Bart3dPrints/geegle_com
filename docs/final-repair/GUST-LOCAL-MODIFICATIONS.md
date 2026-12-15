# Local modifications to the bundled GUST builds

The twelve vendored pages in this directory are GUST Browser v4.0 builds,
licensed under the **GNU Affero General Public License v3.0** (see
`LICENSE-GUST.txt`; the bundled acorn is MIT, see `LICENSE-ACORN-MIT.txt`).
The owner of this repository authorized modifying them for Run 12.4, so the
pages are now **modified versions**, not byte-identical upstream copies.

## What changed

The original four (`GUST.html`, `everythingle.html`, `krillion.html` and
`krillion-backup.html`) each have one added block, immediately after
`const frame = $('frame');`:

```js
const __geegleCatalogueBase = '<the page's own website>';
function __geegleWireCatalogueClicks() {
  const doc = frame.contentDocument;
  const win = frame.contentWindow;
  ... // attach `onCardClick` to `win` in capture phase, then to `doc`
  // On a click on `a[data-gust-href]` it prevents the page's own
  // handling and dispatches the launcher's own navigation message:
  window.dispatchEvent(new MessageEvent('message',
    { data: { t: 'n', u: resolved }, source: frame.contentWindow }));
}
frame.addEventListener('load', __geegleWireCatalogueClicks);
```

Why: the proxied page's clicked card reaches the page, but its own click
router never posts the launcher's navigation message, and the launcher's
message handler rejects messages without a `source`. The frame is a
same-origin `blob:` document, so the launcher can read the card and forward
the destination itself, with the source the handler requires. No sandbox
flag, isolation header or access rule is changed.

## Fifth revision (Run 12.8.1, opaque-sandbox navigation)

`everythingle.html` gained one more block, immediately before the final page is
serialised into its blob (`const finalHtml = ...`):

```js
const __geegleForward = doc.createElement('script');
__geegleForward.setAttribute('data-geegle-click-forward', '1');
__geegleForward.textContent = '(function(){ ... window.addEventListener("click", go, true) ... })()';
doc.documentElement.appendChild(__geegleForward);
```

Why: the player mounts bundled pages with an opaque origin and deliberately
without `allow-same-origin`, so the launcher cannot read the proxied blob
document (`frame.contentDocument` is null) and the Run 12.4 click block cannot
run. The injected script runs *inside* that document, resolves each same-origin
anchor against the page's own URL, and posts the launcher's own navigation
message (`{t:'n',u}`) with the blob window as its source. The launcher's message
handler performs the navigation; no sandbox flag, isolation header, allowlist or
access rule changed. Measured: the real catalogue opened
`https://everythingle.com/games/krillion/` and reached `PROMPT 1 OF 7` with the
opaque sandbox and no second origin.

## Sixth revision (Run 12.8.1, opaque-storage boot)

`everythingle.html` gained a `<script data-geegle-opaque-storage>` block in its
shell, before the launcher boots. It is not part of the proxied page and never
touches Geegle's storage:

```js
for (const name of ['localStorage', 'sessionStorage']) {
  try { void window[name].getItem('__geegle_storage_probe__'); }
  catch (e) { define(name, memoryStore()); }
}
if (window.indexedDB) { /* a fake open() that resolves an empty database */ }
```

Why: in the player's opaque sandbox (no `allow-same-origin`) the GUST shell
reads `localStorage` and calls `indexedDB.open()` while booting, **before** the
proxied document's own blob shim exists. The read throws a `SecurityError` and
`indexedDB.open` throws synchronously, so boot stops at “Initializing…”. The
fallback installs only when native access throws; a top-level GUST page keeps
its real storage, and the sandbox still cannot read the parent's storage,
cookies or session. Measured: the real catalogue boots with 60 cards and 72
painted images and a card launches a playable game. This is a compatibility
shim, not a relaxation of the sandbox; no flag or access rule changed.

## Seventh revision (Run 12.8.2, nested game frames)

`everythingle.html`'s nested-iframe pass no longer assigns a `blob:` URL to a
child frame. The player's frame is sandboxed **without** `allow-same-origin`, so
the shell has an opaque origin; Chrome refuses to navigate a nested frame to a
blob URL minted by that origin (`Not allowed to load local resource:
blob:null/…`). Doomscrillion's `play.html` therefore stayed blank.

The child HTML already fetched through WISP is now loaded with `srcdoc`. Before
serialising it, the pass fetches each parser-inserted `<script src>` and
stylesheet through the same `queueFetch` path and inlines the bytes (scripts as
`data:` URLs, CSS as `<style>`), so the shell's CSP — which deliberately does
not allow `everythingle.com` — is not bypassed and no direct fetch is made.
The nested document still carries GUST's injected runtime and its `<base>` URL,
so its own dynamic resources route through WISP exactly as before. The inline
pass uses the same `shouldSkip`/adblock decision, caps at 24 scripts, 12
stylesheets and 4 MB per resource, and applies a 10 s per-resource timeout.

Verified: Doomscrillion reached `PROMPT 1 OF 7`, accepted a typed answer and
advanced; Scale of Things accepted **Lock it in** and scored a round. The
sandbox, frame policy, isolation headers, allowlist and CSP are unchanged.

## Eighth revision (Run 15, rewritten scripts outside the page)

`everythingle.html` only. `rewriteLocationRefs` now prepends a small guard to a
script it actually rewrote. The guard defines `__gustLoc`, `__gustSafe` and the
`__gustLoc$` accessor only when they are missing, and does nothing in a normal
proxied page, where the document runtime already provides them.

The guard is inserted after the directive prologue and after a leading `#!`
line, so `"use strict"` stays the first statement of the script.

Why: a rewritten script can run outside the page document — a Web Worker (the
Chess engine is one), a service worker, or a frame the page creates itself.
Those scopes carry no document runtime, so the rewritten names threw
`__gustLoc is not defined` and that part of the game stopped silently. Measured
on Chess through the real player: the page error was present before the change
and absent after it, while the page still launched, played, returned and
reopened. No sandbox flag, isolation header, allowlist or CSP changed.

A second case needed the same names. The Worker shim builds each worker from
rewritten function source, so the per-script guard never reaches that worker.
Farflung Unlimited did not start because its MapLibre map worker threw
`ReferenceError: __gustLoc is not defined at t.F.receive`. The shim now defines
`__gustLoc`, `__gustSafe` and `__gustLoc$` at the top of every worker it builds,
only when they are missing. Measured through the real player: before the
change Farflung reported that error; after it, the same probe reported no page
error and the map worker reported
`typeof __gustLoc === "object"`. A full 60-card error scan then opened every
catalogue game with zero page errors (`HITS []`).

## Ninth revision (Run 15, seven fixed-destination launchers)

Seven launchers were added for the owner's other games: `eraly-unlimited.html`,
`clueffy.html`, `stranded.html`, `cosmillion.html`, `hopdown.html`,
`anthropeum.html` and `minecraft-krillion.html`. Each is a copy of the hardened
`krillion.html` build with these edits:

- `GUST_LAUNCH_URL`, the page title and the launcher label are replaced with the
  game's own play or embed address. The launcher calls `go(GUST_LAUNCH_URL)` on
  load, so it is a fixed-destination GUST session, not a general browser.
- The shell carries the `data-geegle-opaque-storage` fallback that Everythingle
  uses, because the player's opaque sandbox cannot read `localStorage` while the
  shell boots.
- `const parent = window.parent;` makes the proxied page's nested game frame
  target the launcher. `window.top` is Geegle's own window and cannot hold the
  game document.
- Hydrated scripts keep their authored URL in `data-authored-src` and
  `getAttribute('src')` returns it, while `.src` resolves normally, so Turbopack
  does not re-execute a proxied script from a replaced URL.
- `stranded.html` also rewrites the site's Functions host to
  `https://us-central1-last-minute-productions.cloudfunctions.net/` (the site
  derives it from `location.hostname`, which is empty in an opaque frame) and
  routes detached `new Image()` preloads through the proxy, because those never
  enter the DOM for the MutationObserver.

The CSP, sandbox flags, isolation headers and allowlist are identical to
`krillion.html`; no general proxy was added and no access rule changed.
Measured through the real player: all seven cards opened their destination and
painted their game screen; Stranded answered its run API and showed question
`01 / 06`.

Additional Run 15 fixes in this set:

- All seven launchers stop a native submit on a form **without** an `action`
  (`preventDefault()` and return). The runtime form interceptor otherwise posts
  a navigation to `blob:null/…?` before the game's own submit/key handler sees
  the event, which blanks the game frame. Eraly reproduced it: Enter in the
  Year field replaced the game with `about:blank`. After the change, Enter in
  Eraly scored `1900` as +10, stayed on the blob URL, and sent no `form: 1`
  navigation. In the real player, Enter then produced the game's own answer
  response on Eraly (`1900` +10), Stranded (`"1900" … try another`), Minecraft
  (`caves` +10), Clueffy (`The beam can't lock on to that`) and Hopdown
  (`"1900" isn't on the list`), all on the same blob URL with zero frame
  navigations. The guard covers `eraly-unlimited`, `clueffy`, `stranded`,
  `cosmillion`, `hopdown`, `anthropeum` and `minecraft-krillion`; Minecraft's
  earlier return-only guard is now also `preventDefault()`. Cosmillion stayed
  on a Cloudflare `Checking your Browser…` interstitial during this pass, and
  Anthropeum's map/timeline screen has no text form; neither was exercised for
  Enter.
- `cosmillion.html` clicks the site's own **Launch** button after hydration.
  Cosmillion publishes no embed or play route; its Launch control opens the
  full-window game screen, so the card shows the game and not the marketing
  page.
- Every launcher skips non-JS/402 script bodies (`Payment required`,
  `Page not found`, HTML/JSON error pages) instead of inlining them as
  `data:` JavaScript. The same guard is in all seven copies for classic scripts;
  Stranded and
  Hopdown both hit the advertising variant during the seven-card pass.

## Tenth revision (Run 15, Everythingle interaction fixes)

`everythingle.html` gained three changes needed to make catalogue games play,
not just open:

- The Worker shim resolves and **inlines** every `importScripts()` target
  through the page proxy. A worker's own network access bypasses WISP, and the
  page CSP does not allow `everythingle.com` directly, so Chess's
  `engine.js`, `bots.js` and `brain.js` failed to load. The shim also queues
  messages posted before the real worker is ready; Chess sends its first
  position immediately and those messages were dropped.
- `jsBufToDataUrl` and the dynamic `qjs` path skip error-page bodies before
  creating a `data:` module, so an ad script that answers "Page not found"
  cannot raise `Unexpected identifier`.
- Measured through the real player: Chess accepted `e4`, the Club bot replied
  `d5` (Scandinavian Defense) and the clock returned to "Your turn"; Farflung
  accepted a dropped pin, returned an answer result and Next prompt reached
  `PROMPT 2 OF 5`.

## Eleventh revision (Run 15, Minellion launcher)

`minellion.html` is the eighth fixed-destination launcher. It is a copy of
`minecraft-krillion.html` with the title, launcher name and pinned address
changed to the official Minellion site, `https://minellion.io/`, plus the
`heads.js` filter exemption described below. Minellion is a
daily Minecraft trivia game with the same seven-prompt format as Minecraft
Krillion; its home page is the game's own start screen, and the site publishes
no separate play or embed route. The launcher keeps the actionless-form guard,
the opaque-storage shell fallback and the non-JS script skip that the other
seven launchers carry. No CSP, sandbox flag, isolation header, allowlist or
access rule changed.

The first load exposed one more launcher bug, now fixed in this copy. The
network filter matches every skip-list entry as a substring of the whole URL.
The game module `heads.js` contains the substring `ads.js`, so the filter
blocked it. The module graph then could not start: the page document and title
appeared, but every screen stayed hidden and the game never booted. This copy
ignores only the built-in `ads.` rule for the exact host and path
`minellion.io/heads.js`; every other rule and every custom filter still
applies, so the site's ad and tracking scripts stay blocked. The exemption is
scoped to this fixed-destination launcher.

Measured through the real player on 2026-12-15: after the exemption, the
launcher mapped `heads.js` and the rest of the module graph to local blobs, and
the Minellion title screen appeared. Its own **Start today's dig** control
opened the first prompt. Typing `creeper` showed the game's correction; Enter
then sent it. The result showed **Creeper Head** and scored **+25 blocks** in
the local check; the deployed web service returned **+24 blocks** for the same
answer. On prompt 2 a trusted click on the game's own **Mine** button
(`type="submit"`, actionless form) sent `tnt`, scored **TNT +8 blocks**, and
also stayed on the same document. Both paths reported zero frame navigations.
The start screen also supplies the card artwork.

Deployed on the live web service
(`https://blocked-goguardian-com.onrender.com/`, branch `web-service-release`),
the card opened the Minellion title screen. **Start today's dig** showed prompt
1; `creeper` became **Creeper Head** and scored **Mythic +24 blocks**; prompt
2's `tnt`, sent with the game's **Mine** button, scored **Uncommon TNT +8
blocks**. Both answers stayed on the same `blob:` document with zero
navigations. The same deployment brought the actionless-form guard to the
seven earlier launchers: Eraly `1900` stayed on its page and scored +10,
Hopdown `phone` scored +205 m, and Minecraft Krillion advanced to prompt 2
after the game's own correction. The live service is on Render's free plan;
the first request after spin-down can take time to wake, and a cold start was
not measured.

Known limitations: the page still asks directly for `ads.js`, `analytics.js`,
its favicon and a font preload. The player CSP blocks those direct requests.
They do not affect play: the game's text font is already embedded as a data
URL, the canvas and HUD render, and both answer paths score normally. The
blocked requests are expected under the fixed-destination CSP and should not
be treated as new faults.

## Corresponding source

The pages themselves are the complete corresponding source of these builds
(HTML, inline scripts, vendored acorn). This repository ships the modified
pages under `public/apps/gust/` and publishes them as static assets, which
satisfies AGPL-3.0 source availability for the deployed version.

## Integrity

`SHA256SUMS.txt` is regenerated with the modified files' digests and still
verifies with `shasum -a 256 -c`. `THIRD-PARTY-NOTICES.txt` records the
modifications. Upstream version: GUST Browser v4.0 (`GUST.html`, 3,745,812
bytes upstream). Everythingle's local changes: the Run 12.4 click block, the
Run 12.8.1 in-document forwarder, the Run 12.8.1 opaque-storage shell shim, the
Run 12.8.2 nested-frame `srcdoc`/inlining pass and the Run 15 rewritten-script
guard and worker-shim guard, no other edits. The eight Run 15 launchers carry
the changes listed above, no other edits.

## Third revision (Run 12.4, honesty pass)

- The block only forwards catalogue destinations (`/games/` in the card's
  `data-gust-href`); every other anchor is left to the page, so the generic
  GUST Browser no longer swallows in-page links.
- The fallback base for a frame without an http(s) page URL is the
  Everythingle catalogue, not DuckDuckGo.
- `SHA256SUMS.txt` lists the shipped files as repo-relative lines
  (portable), and `tests/run10c3-gust-integration.test.mjs` takes the
  digests from that one manifest instead of a second copy.

## Fourth revision (Run 12.5 verification)

- `everythingle.html` now forwards **same-origin** link clicks, not only
  `/games/` cards. The proxy rewrites every anchor to
  `javascript:void(0)`, so category tiles (`/categories/…`), the Everythingle
  home link and search results had no navigation left; a real click on
  “Quick Play” stayed on the catalogue. The handler resolves the destination
  against the page being shown and forwards it only when its origin matches
  that page, so external links keep the page's own handling.
- No sandbox flag, isolation header, allowlist or access rule changed.
  `SHA256SUMS.txt` regenerated; `tests/run125-gust-wiring.test.mjs` asserts the
  same-origin rule and that the `/games/` restriction is gone from this page.
- The live category page was verified through the player: title
  “Quick Games to Play Online, Free & Unlimited | Everythingle”, 30 cards and
  its intro, equal to the original at the same moment.
