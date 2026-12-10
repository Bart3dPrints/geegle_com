# Local modifications to the bundled GUST builds

The four vendored pages in this directory are GUST Browser v4.0 builds,
licensed under the **GNU Affero General Public License v3.0** (see
`LICENSE-GUST.txt`; the bundled acorn is MIT, see `LICENSE-ACORN-MIT.txt`).
The owner of this repository authorized modifying them for Run 12.4, so the
pages are now **modified versions**, not byte-identical upstream copies.

## What changed

Each of `GUST.html`, `everythingle.html`, `krillion.html` and
`krillion-backup.html` has one added block, immediately after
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
Run 12.8.1 in-document forwarder, the Run 12.8.1 opaque-storage shell shim and
the Run 12.8.2 nested-frame `srcdoc`/inlining pass, no other edits.

## Third revision (Run 12.4, honesty pass)

- The block only forwards catalogue destinations (`/games/` in the card's
  `data-gust-href`); every other anchor is left to the page, so the generic
  GUST Browser no longer swallows in-page links.
- The fallback base for a frame without an http(s) page URL is the
  Everythingle catalogue, not DuckDuckGo.
- `SHA256SUMS.txt` lists the four shipped files as repo-relative lines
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
