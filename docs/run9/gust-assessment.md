# GUST supplied-bundle assessment

Date: 2 December 2026. Sources supplied in the Run 9 chat:
`GUST.html`, `everythingle-gust.html`, `krillion-gust.html`,
`krillion-backup-gust.html`.

## What the files actually are

All four supplied files begin with the same GUST-generated single-file HTML
template (the first 4 KB hash is identical). The title and destination differ.

| File | Title | Raw size (bytes) | Chat extract | Literal `</html>` in extract |
|---|---|---:|---|---|
| `everythingle-gust.html` | Everythingle | 1,003,193 | first 1,000,000 chars | no |
| `GUST.html` | GUST Browser | 1,003,613 | first 1,000,000 chars | one, inside an escaped template at ~626k, not the document end |
| `krillion-backup-gust.html` | Krillion Unlimited | 1,003,193 | first 1,000,000 chars | no |
| `krillion-gust.html` | Krillion | 1,003,193 | first 1,000,000 chars | no |

The extractor caps every supplied file at 1,000,000 characters, so the raw byte
counts are larger than the text inspected in the chat. The raw `GUST.html` was
also inspected directly (9,311 lines) and may close; the three retitled raw
files are 8,027 lines each and differ only in title and glue. That does not
change the conclusion: three copies are truncated proxy shells, and even a
complete `GUST.html` is not a working build of Everythingle, Krillion or
Krillion Backup. Treating any of them as the named application would be a false
integration.

## Runtime design

The GUST browser bundle is not a static site and not a thin iframe wrapper. It
includes:

- a WebAssembly TLS/Wisp client (Epoxy `2.1.19-1`, loaded from jsDelivr);
- public Wisp relay probing, including `wss://wisp.mercurywork.shop/`,
  `wss://wisp.terbiumon.top/wisp/`, and a `fallback.example.com` placeholder;
- a bundled “Discord Anywhere” client with its own UI and a user-token input;
- code that warns a Discord user token is a selfbot and violates Discord's
  Terms, then stores the token in `localStorage` and sends it through the relay;
- a service-worker/relay model designed to make the document work from
  `file://` by tunnelling requests.

The GUST Patcher address (`https://gust-browser.vercel.app/`) now serves the
builder, not a hosted browser. The GUST upstream project is AGPL-3.0 (as noted in
the repository's existing GUST documentation); hosting a generated bundle would
make Geegle the operator of a forwarding service.

## Why it is not integrated

1. **No complete artifact.** Three supplied extracts are truncated at the
   1,000,000-character cap; even the raw `GUST.html` depends on remote WASM and
   relay endpoints that were not supplied. There is no reproducible build hash
   or pinned relay controlled by the owner.
2. **No authorized relay.** The bundle probes public Wisp relays. Geegle does
   not operate or have authorization to depend on those relays. The presence of
   a placeholder fallback confirms this is not a production-ready destination.
3. **Credential and policy hazard.** The embedded Discord client asks a visitor
   for a user token (obtained from DevTools), stores it in localStorage and sends
   it through the proxy. Integrating this would put a credential-stealing-shaped
   surface and a Terms-violating selfbot client behind a Geegle card. Geegle must
   not collect, relay or persist another service's user token.
4. **Origin isolation.** A same-origin `file://`/single-file proxy cannot be
   safely isolated from the Geegle origin. A sandboxed iframe with a separate
   origin would still require a trustworthy relay and a complete build. None is
   present.
5. **No license/authorization evidence for the destination content.** The
   Everythingle/Krillion bundles are generated wrappers, not source or
   permission grants from those services.

## Decision

GUST stays **BLOCKED**, not “working”. The catalogue card remains disabled with
a user-facing explanation; it does not claim a browser is available. No endpoint
was invented, no relay was embedded, no token client was copied, and Bull-33 was
not restored.

Everythingle, Krillion and Krillion Backup remain available through their
supported, already-verified destinations rather than through these generated
GUST wrappers.
