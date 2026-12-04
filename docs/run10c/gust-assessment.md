# GUST assessment for Run 10C

## What the owner supplied this time

`~/Downloads/freebuff-gust-kriion-everythingle` holds **complete** documents,
unlike the ~1 MB extracts earlier runs examined:

| file | bytes | sha256 | `</html>` |
| --- | --- | --- | --- |
| `GUST.html` | 3,793,840 | `386ebf86…` | yes |
| `everythingle-gust.html` | 3,751,041 | `fdef4074…` | yes |
| `krillion-gust.html` | 3,751,015 | `052e4a31…` | yes |
| `krillion-backup-gust.html` | 3,751,075 | `15cbb5e8…` | yes |

The three launchers' SHA-256 values match `gust-launchers/SHA256SUMS`
exactly. The chat attachments are 1,003,193–1,003,613-byte text extracts and
are **not** the files tested here.

## What they are

Still GUST Browser v4.0 (AGPL-3.0): a client-side web proxy that loads a
destination through libcurl.js over a WISP WebSocket relay and renders it in a
sandboxed `blob:` iframe. Unlike `GUST.html`, the three launchers add a
fixed-destination auto-launch bootstrap and a CSP, and they **remove** the
embedded Discord Anywhere client and the direct-script fallbacks.

There is no Everythingle, Krillion or Krillion Backup code inside them. The
destination is supplied by the launcher's own `DEST` constant
(`https://everythingle.com/`, `https://krillion.cc/`,
`https://krillionunlimited.org/`).

## Credential handling — clean

`BAKED_TOKEN`, `'dtoken'`, `discord.com/api` and `gateway.discord` do not occur
in any launcher. The supplied build does not collect a Discord user token.

## Licensing

- GUST: AGPL-3.0. The modified source is the HTML file itself, and
  `LICENSE-GUST` + `NOTICE.md` are supplied, so serving these exact files with
  their source and notices satisfies §13. Editing or retitling them without
  publishing the modified source would not.
- libcurl.js 0.7.4: LGPL-3.0, vendored inside GUST.
- Acorn: MIT, vendored for script rewriting.
- WISP relays: external third-party services; the distribution operates none.

## Network path and policy — the blocker

The launcher's default relay is `wss://wisp.freewisp.org/` with a multi-relay
pool (`freewisp.org`, `wisp.mercurywork.shop`, `anura.pro`, …), and its CSP
therefore allows `wss:`/`ws:`. GUST's upstream README states the goal is to
"put an end to school blocked proxies" and to run with "no domain to block".

Integrating it into Geegle would make Geegle configure a network-filter bypass
and depend on unaffiliated public forwarding relays. The owner's rules forbid
configuring a network-filtering bypass or overriding managed browser
restrictions, and require authorization for third-party forwarding. That makes
the **GUST-based launch architecture BLOCKED**, not implemented. No GUST card,
wrapper, relay setting or credential path was added to the application, and the
existing direct embeddings were **not** counted as evidence for it.

## What was actually proved, standalone

`scripts/qa/run10c-gust-verify.mjs`, Chromium, real `file://` URLs
(`docs/run10c/apps/gust-verify.json`):

| launcher | launch | rendered frame | interaction |
| --- | --- | --- | --- |
| Everythingle | overlay cleared in **2 s** | `blob:` iframe, title `Everythingle – Unlimited Wordle, Globle, Worldle & More`, rect `(0,0,1280,800)` | Wordle Unlimited opened with its six rows |
| Krillion | overlay cleared in 2 s | `blob:` iframe, title `Krillion – The Free Rare-Answer Trivia Game \| Daily Dive` | start control pressed; content only, its Next.js client does not hydrate (documented, upstream limitation) |
| Krillion Backup | overlay cleared in 2 s | `blob:` iframe, title `Krillion Unlimited … Dive #94` | `DIVE IN` started: `PROMPT 1/7` |

At 1280×800 the frame filled the viewport exactly, the GUST titlebar and
navbar were hidden, and the shell had hidden overflow. The only direct
destination requests were Krillion's own first-party fonts/icon/preloads, which
the launcher's CSP blocks by design (the same reason Krillion's client does not
hydrate); Everythingle made none.

Failure path: with every DNS name resolving to `NOTFOUND`, the launcher showed
its own error — "The proxy did not produce a page within 100 seconds… No direct
fallback was used." — made no destination request and never navigated away.

## Owner action required to unblock an in-app architecture

1. Authorize, in writing, the use of named WISP relays (or host one), and
   confirm that routing Geegle destinations through it is permitted on every
   target network.
2. Accept distributing GUST under AGPL-3.0 with its complete source, licence
   and notices.
3. Or choose the authorized alternative: keep the existing direct embeddings
   (Everythingle, official Krillion wrapper/embed, Krillion Backup, YouTube
   privacy-enhanced embed) and describe them as direct integrations, not as a
   GUST proxy.
