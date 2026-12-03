# GUST and the four supplied HTML files — evidence

Investigation for Run 9.1. Everything below was executed on this machine on 2026-12-02.

Working copies were made from the chat attachments:

| file | sha256 | bytes |
|---|---|---|
| `GUST.html` | `a83d5729cd13bc7e9383c13e713569ba46a9c541e8fa97ced4ba2a113df40577` | 1,003,613 |
| `everythingle-gust.html` | `e27be750331ad9e6ae980f21281946be4579538957a6a2730291dfea2b88f017` | 1,003,193 |
| `krillion-gust.html` | `3cbf904ddd0859206b4f7946e0159ae76db164d4f2ae8a6ad1907e692d60886d` | 1,003,193 |
| `krillion-backup-gust.html` | `b63d71d6349681f354b61086ecf646f2069d466142503c28eca5cfbc64e100c2` | 1,003,193 |

## 1. What the four files are, and how they differ

All four are the **GUST web proxy** (`<title>GUST Browser</title>` in `GUST.html`; the others only
change that title). The description meta is present in every copy:

```
<meta name="description" content="GUST: A service worker -less web browser-in-a-browser" />
```

Measured with `diff -a -u` (plain `diff` calls them binary because of very long minified lines):

| comparison | changed lines | hunks |
|---|---|---|
| `GUST.html` vs `everythingle-gust.html` | 1394 | 14 |
| `GUST.html` vs `krillion-gust.html` | 1394 | 14 |
| `GUST.html` vs `krillion-backup-gust.html` | 1394 | 14 |
| `everythingle-gust.html` vs `krillion-gust.html` | 4 | 2 |
| `krillion-gust.html` vs `krillion-backup-gust.html` | 4 | 2 |

So the earlier note that the three differ from `GUST.html` by "2 lines" is **wrong**. The real
difference set, from the hunk headers, is:

| hunk | change |
|---|---|
| `-23,8 +23,9` | adds `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; …">` |
| `-32,10 +33,6` | removes the `iso-639-1@2.1.11` CDN `<script>` |
| `-3513,7 +3510,6` | one blank CSS line |
| `-3848,10 +3844,25` | AI panel: `flex-wrap`, new `.ai-controls-row` / `.ai-rate-status` rules |
| `-5710,6 +5721,13` | further AI-panel CSS |
| `-5750,6 +5768,32` | AI panel markup |
| `-5939`, `-5956` | label/attribute edits |
| `-6309`, `-6587` | AI settings markup |
| `-7659,12 +7722,12` | settings text |
| **`-7805,1360 +7868,10`** | the embedded **Discord client** template (~1360 lines) is deleted and replaced by 10 lines |
| `-9274,6 +7987,9` | script tail |
| `-9309,4 +8025,4` | final emscripten line |

Among the three retitled files the only differences are the `<title>` (`Everythingle`,
`Krillion`, `Krillion Unlimited`) and one emscripten line.

Conclusion: `everythingle-gust.html`, `krillion-gust.html` and `krillion-backup-gust.html` are the
same GUST proxy shell, retitled, with the Discord section cut out. None of them contains any
Everythingle or Krillion code, and none loads everythingle.com or krillion.cc. Presenting them as
those applications would be presenting a proxy UI under a borrowed name.

## 2. Functionality that is actually present, and the transport

Present in the first megabyte: the browser chrome (tabs `#newTab`, omnibox `#url` defaulting to
`gust://newtab`, `#go`), recent-history panel, adblock panel, and a large settings dialog covering
WISP server, WISP pool, fallback WISP, retry counts, render limits and an AI sidebar.

Transport, exactly as shipped:

- `libcurl.js` **0.7.4**, vendored inline, header at line 9303:
  `Licensed under the GNU LGPL v3. See https://github.com/ading2210/libcurl.js`
- WISP (WebSocket) relays. The main browser has **no default**: `#settingsWispInput` is
  `value=""` with placeholder `wss://...` (line 6455), so nothing can be proxied until a relay is
  entered.
- The embedded Discord client hardcodes three relays (line 8150):
  `wss://wisp.mercurywork.shop/`, `wss://anura.pro/`, `wss://wisp.terbiumon.top/wisp/`
- `@mercuryworkshop/epoxy-tls@2.1.19-1` is imported from jsDelivr (line 8140) by that Discord
  client only.
- `acorn 8.14.0` + `acorn-walk 8.3.4` (MIT) are vendored for an AST location rewriter.

Reachability today (`curl`, 2026-12-02): `wisp.mercurywork.shop` 200, `anura.pro` 200,
`wisp.terbiumon.top/wisp/` 200, `gust-browser.vercel.app` 200, the epoxy bundle on jsDelivr 200.

## 3. Credentials

No secret is shipped. The Discord template defines an empty constant and takes the token from the
page or `localStorage` (lines 8142–8153):

```js
/* ============ paste your token between the quotes to bake it in ============ */
const BAKED_TOKEN = "";
const API='https://discord.com/api/v9';
const GATEWAY='wss://gateway.discord.gg/?v=9&encoding=json';
const WISPS=["wss://wisp.mercurywork.shop/","wss://anura.pro/","wss://wisp.terbiumon.top/wisp/"];
let token = BAKED_TOKEN || localStorage.getItem('dtoken') || '';
```

and persists a pasted token under `dtoken` (line 9142: `if(!BAKED_TOKEN) localStorage.setItem('dtoken',token);`).
The file's own warning, line 8108:

> Scripting Discord with a user token ("selfbotting") violates Discord's Terms and can get your
> account terminated.

So the supplied copy does **not** leak a token, but it ships a client designed to authenticate as a
**user account** with a pasted user token — a credential class Geegle must not collect or proxy.
(Upstream `index.html` also contains `BAKED_TOKEN`, so this is upstream code, not something added
to these copies.)

## 4. Licensing

| component | version | licence |
|---|---|---|
| GUST itself (repo `nautilus-os/GUST`) | main @ 2026-12-02 | **AGPL-3.0** (GitHub API) |
| libcurl.js | 0.7.4 | LGPL-3.0-or-later |
| acorn | 8.14.0 | MIT |
| acorn-walk | 8.3.4 | MIT |
| @mercuryworkshop/epoxy-tls | 2.1.19-1 | **AGPL-3.0-only** |
| iso-639-1 | 2.1.11 | MIT |
| Font Awesome Free | 6.7.2 (CDN) | CC BY 4.0 / SIL OFL / MIT |
| Google Fonts (Space Grotesk, JetBrains Mono) | CDN | SIL OFL |

The file carries no AGPL notice of its own; the only licence headers inside it are the acorn and
libcurl ones.

AGPL-3.0 §13 obliges anyone who lets users interact with a modified version over a network to offer
those users the Corresponding Source of the version actually running. Serving the **unmodified**
upstream build satisfies §13 by pointing users at the upstream repository, provided the served bytes
are genuinely upstream and unmodified. That condition fails for these copies: they are retitled,
they carry an added CSP, and three of them are edited (Discord section removed). Distributing those
edits requires publishing the modified source under AGPL-3.0. Hosting the *unmodified* file would be
licence-compliant; hosting these retitled edits without publishing their source would not.

Separately, epoxy-tls being AGPL-3.0-only means the Discord client's dependency is stronger copyleft
than GUST's own, which reinforces the same obligation.

## 5. `file://` — the actual root cause

The premise "JavaScript won't work for local files" is **not** caused by `file://`. It is caused by
the supplied files being **truncated**.

Evidence from the files themselves (all four):

```
GUST.html                  bytes=1003613  </html>=1  </script>=4  tail="ABQQFBARBjAkACQCAAKA"
everythingle-gust.html     bytes=1003193  </html>=0  </script>=2  tail="BSDQAgChBpRQ0AIAY1Aj"
krillion-gust.html         bytes=1003193  </html>=0  </script>=2  tail="AgChBpRQ0AIAY1AjwhDA"
krillion-backup-gust.html  bytes=1003193  </html>=0  </script>=2  tail="KQNIQgBSDQAgChBpRQ0A"
```

Every copy ends **inside** the base64 WebAssembly payload of the last `<script>` opened at line
9297 (`const libcurl = (function() {`), with no closing `})();`, no `</script>`, no `</body>`,
no `</html>`. The parser therefore never finishes that script, so `libcurl` is never defined and
none of the application code that follows it exists in the file at all.

Upstream comparison (fetched 2026-12-02):

```
repos/nautilus-os/GUST/contents/index.html  size=3919793  sha=00bd3589485fb1847d0dcc996ec1d3866b21fdf7
our GUST.html                                size=1003613
```

The supplied copies are roughly **the first 26 %** of the 3.9 MB document.

### Differential test (Chromium and Firefox, same file over `file://` and over `http://127.0.0.1`)

| | `file://` | `http://127.0.0.1:8781` |
|---|---|---|
| rendered title | `GUST Browser` | `GUST Browser` |
| `#overlay.splash` visible at 1 s | yes | yes |
| `#overlay.splash` visible at 6 s | **yes (never clears)** | **yes (never clears)** |
| `typeof libcurl` | `undefined` | `undefined` |
| `#go` has an `onclick` handler | **false** | **false** |
| after typing `https://example.com/` and clicking Go | `#frame` src stays `null`, 1 tab | `#frame` src stays `null`, 1 tab |
| clicking `#newTab` | tab count stays 1 | tab count stays 1 |
| console | only `An iframe which has both allow-scripts and allow-same-origin …` | same |

Identical over both schemes, so `file://` is not the differentiator: the UI is inert everywhere.
`SharedArrayBuffer` is `undefined` and `crossOriginIsolated` is `false` on `file://`, but that is not
the blocker — libcurl.js 0.7.4 does not need cross-origin isolation here.

### Reproduction of the exact symptom from a known-good file

| file | overlay visible | `typeof libcurl` | `#go` handler |
|---|---|---|---|
| upstream `index.html` (3.9 MB), `file://` | **false** | **object** | **true** |
| upstream `index.html` truncated to 1,003,613 bytes, `file://` | **true** | `undefined` | `false` |

Truncating the complete upstream file to the size of the supplied copies reproduces the dead UI
exactly. Conversely the complete file runs from `file://` with `crossOriginIsolated: false` and no
`SharedArrayBuffer`: the overlay clears, `libcurl` initialises, and `#go` is wired.

So a complete GUST build **can** run from `file://`. These copies cannot run at all, on any scheme,
because they are incomplete. Screenshots:
`docs/run91/gust-file/supplied-GUST-stuck-splash.png`,
`docs/run91/gust-file/upstream-GUST-working-file-protocol.png`,
`docs/run91/gust-file/supplied-krillion-shell.png`,
`docs/run91/gust-file/supplied-everythingle-shell.png`.

## 6. Policy

This is a general-purpose network proxy whose stated purpose is reaching blocked sites, and it is
explicitly built to be un-blockable. Upstream README (fetched 2026-12-02):

> GUST is a full-featured web proxy that lives entirely inside a single HTML file … to put an end
> to school blocked proxies once and for all.

> ## Why schools can't block it … School network filters, admin installed extensions (think
> Securly, Lightspeed Systems, … Blocksi, etc.) and admin-controlled browsers (like Chromebook MDM
> policies) are very good at exactly this.

> ✅ **It can run as a local file** (`file://`), with no server and no domain to block

The repo description adds: "with no reliance on serviceworkers, GUST can be used without the need to
host it on an admin-blockable website." The file's own settings include an option described as
preventing sites from "bypass[ing] the WISP tunnel", i.e. the tunnel is the intended path for all
traffic.

Hosting it inside Geegle would therefore mean shipping a tool whose function is to defeat
administrator filtering, and the Discord section additionally solicits a user account token.

## Verdicts

| question | verdict |
|---|---|
| Do the four files implement Everythingle / Krillion / Krillion Backup? | **NO.** All four are the GUST proxy; three differ only in `<title>` plus removal of the Discord block. |
| Standalone hosting possible? | **NO, not as supplied** — every copy is truncated at ~1.0 MB of a 3.9 MB document and has no working engine. A complete upstream build would run, but see the licence and policy rows. |
| Credential-safe? | **NO** for the delivered product: it ships a Discord user-token/selfbot client (`BAKED_TOKEN`, `dtoken`). The copies themselves carry no baked secret. |
| Licence-compliant? | **Only if served unmodified** with upstream source offered (AGPL-3.0 §13). Serving these retitled/edited copies without publishing their modified source is **not** compliant; epoxy-tls is additionally AGPL-3.0-only. |
| Usable from `file://`? | **Yes, when the file is complete** — verified with the 3.9 MB upstream build in Chromium and Firefox. The supplied copies fail on `file://` **and** on `http://` because they are truncated, not because of the scheme. |
| Network-filter circumvention? | **Yes, by design** — upstream states the goal is to end school-blocked proxies and to run with "no domain to block". |

Untested: whether arbitrary sites render correctly through a live WISP relay, because that requires
using a public relay to route traffic, which this investigation deliberately did not do.
