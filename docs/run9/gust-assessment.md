# GUST supplied-bundle assessment

Date: 2 December 2026. Sources supplied in the Run 9 chat:
`GUST.html`, `everythingle-gust.html`, `krillion-gust.html`,
`krillion-backup-gust.html`.

## What the files actually are

All four extracted texts begin with the same GUST-generated single-file HTML
template (the first 4 KB hash is identical). The title and destination differ:

| File | Title | Extracted size | `</html>` present |
|---|---|---:|---|
| `everythingle-gust.html` | Everythingle | 1,003,193 chars/cap | no |
| `GUST.html` | GUST Browser | 1,003,613 chars | 1 |
| `krillion-backup-gust.html` | Krillion Unlimited | 1,003,193 chars/cap | no |
| `krillion-gust.html` | Krillion | 1,003,193 chars/cap | no |

Three are truncated at the 1,000,000-character extraction limit. A truncated
WASM/HTML document cannot be installed or validated as a working build; treating
it as complete would be a false integration.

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

1. **No complete artifact.** Three supplied documents are truncated; a fourth
   closes but still depends on remote WASM and relay endpoints that were not
   supplied. There is no reproducible build hash or pinned relay controlled by
   the owner.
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
