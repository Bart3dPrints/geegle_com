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

## Corresponding source

The pages themselves are the complete corresponding source of these builds
(HTML, inline scripts, vendored acorn). This repository ships the modified
pages under `public/apps/gust/` and publishes them as static assets, which
satisfies AGPL-3.0 source availability for the deployed version.

## Integrity

`SHA256SUMS.txt` is regenerated with the modified files' digests and still
verifies with `shasum -a 256 -c`. `THIRD-PARTY-NOTICES.txt` records the
modification. Upstream version: GUST Browser v4.0 (`GUST.html`, 3,745,812
bytes upstream). Local changes: the block above, no other edits.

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
