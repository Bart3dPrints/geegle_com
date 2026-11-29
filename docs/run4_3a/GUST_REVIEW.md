# GUST reference artifact review

Reviewed: `GUST.html` (owner-supplied reference, 1,003,613 bytes, 9,312 lines of
extracted text). The artifact itself is **not** committed to this repository:
it is a third-party bundle whose component licences are partly unclear, so it
must not be redistributed from Geegle's public assets without the owner's
explicit distribution decision.

## What the file actually is

A single-file build of **GUST Browser** (`<title>GUST Browser</title>`, meta
description "A service worker -less web browser-in-a-browser"), by ading2210 &
contributors, with a bundled **Discord Anywhere** client inside it.

It is not a game and not a content-only application. It is a browser shell with
a proxy transport and its own UI.

## Licensing evidence

| Component | Evidence | Status |
|---|---|---|
| acorn 8.14.0 / acorn-walk 8.3.4 | Header comment, lines 5–8, "MIT" | Permissive, attribution required |
| libcurl.js 0.7.4 (WASM, inline) | Lines 9298–9304: "Copyright (C) 2024 ading2210 … GNU LGPL v3 … github.com/ading2210/libcurl.js" | LGPL-3.0; relinking/source obligations apply to redistribution |
| GUST itself | No license header in the artifact; © ading2210 & contributors listed in the About panel | **Unclear from the artifact.** Hosting it wholesale needs the upstream licence confirmed |
| Font Awesome 6.7.2, Google Fonts (Space Grotesk, JetBrains Mono) | `cdnjs.cloudflare.com` and `fonts.googleapis.com` stylesheet links, lines 29–34 | Third-party CDN terms and availability |

The LGPL component alone means a locally hosted copy is not a simple static
asset: it carries source/relinking obligations, and the artifact does not state
GUST's own licence.

## Dependencies and network requirements

- Loads Font Awesome and Google Fonts from third-party CDNs.
- Tunnels page traffic through **public WISP relays**, with defaults baked in
  (`wss://wisp.mercurywork.shop/`, `wss://anura.pro/`,
  `wss://wisp.terbiumon.top/wisp/`), configurable plus a fallback relay.
- Uses libcurl.js via WISP (`EpoxyClient`) for TLS-over-WebSocket, i.e. every
  proxied request is handled by a volunteer-run relay, not by Geegle.
- The embedded Discord client talks to `discord.com/api/v9`,
  `cdn.discordapp.com`, `media.discordapp.net` and the Discord gateway through
  those same relays.

Geegle's network policy does not authorize an unrestricted forwarding service,
and adding one to satisfy this artifact would itself violate the Run 4.3A
constraints ("Do not introduce an unrestricted forwarding service or circumvent
access controls"). WISP availability is outside Geegle's control.

## Storage and credential behaviour (decisive)

The embedded Discord Anywhere client:

1. Asks the visitor to paste a **Discord user token** (line 8109), explains how
   to copy it from DevTools (line 8113), and stores it in `localStorage` under
   `dtoken` (lines 8153, 9142).
2. Its own copy states that scripting Discord with a user token ("selfbotting")
   **violates Discord's Terms and can get the account terminated** (line 8108).
3. Shims `localStorage`/`sessionStorage` so a sandboxed frame's writes are
   mirrored into the shell's real storage (lines 8119–8135).
4. Uses an iframe with `sandbox="allow-same-origin allow-scripts allow-forms
   allow-popups allow-modals allow-pointer-lock allow-downloads"` (line 7805),
   which is the combination that lets framed script keep the embedding origin's
   privileges when the frame is same-origin.

That combination is incompatible with hosting inside Geegle's authenticated
origin. A pasted token, Geegle's Supabase session, cloud saves and private
messages would share one origin and one storage surface. Run 4.3A explicitly
forbids exposing credentials, session tokens, private messages or saves to
external content, and forbids executing unreviewed third-party code in the
authenticated origin.

## Compatibility with the existing player

`GamePlayer`/proxy entries open external services in a sandboxed iframe. GUST
also needs WebSocket access to arbitrary relay hosts, a persistent IndexedDB and
`allow-same-origin` script execution. Geegle's proxy frames do not grant that
combination, and granting it would break the isolation the rest of the app
relies on.

## Decision

**Not supported for an authorized, isolated, locally hosted integration.**

- Do not serve `GUST.html` from Geegle assets.
- Do not add a relay, forwarding service or credential bridge to make it work.
- Keep the existing GUST proxy entry as the ordinary external service it is;
  its normal interface remains available through the proxy player and its server
  selection controls are unchanged.
- Everythingle remains exactly one application entry, pointing at
  `https://everythingle.com/` in the content-only player.
- The two Krillion entries are untouched.

A future locally hosted integration would require, at minimum: a confirmed
GUST distribution licence, removal of the Discord token client, a dedicated
origin (not Geegle's), a reviewed relay policy, and no access to Geegle storage.
