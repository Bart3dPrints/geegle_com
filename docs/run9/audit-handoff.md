# Run 9 — independent audit handoff

Audit the branch in this worktree. Do not modify production, do not deploy, and
do not merge. The implementer cannot certify their own work; this document is the
test contract for an independent auditor.

## Candidate

- Repository: `https://github.com/Bart3dPrints/geegle_com`
- Branch: `run9/complete`
- Base: `origin/main` `f931e6925c576532ea5817095da7693e9caaf4ec`
- Code checkpoints: `0807736` (PR #40) and upstream `d1a31cc` (PR #42), merged into this branch
- Audit history: first audit at `a4fe74503c1aa34e613bf4138204a1781cc0f4bc`
  (fixes `709d30d`); second audit at
  `fd78cc8b6f08becbc24a788d2b1c59475cc4260b` (fixes `60d3eb5`); third audit at
  `60d3eb5` reproduced no blocking defect. Remaining gates are authenticated
  two-account acceptance and owner-authorized deployment.
- Exact audited code HEAD: `60d3eb5a4e1bad6adb2e4d621f163d5da658d8f5`
  (final candidate). This handoff file is committed on top of that candidate in
  a docs-only commit; a commit cannot contain its own SHA.
- Post-audit fixes: background resume after the player closes, browser Back
  closing only the player, Static drawing no continuous frames, dead hidden
  icon and unused fullscreen helper removed, history entry consumption on exit,
  automatic still frame on weak hardware, Sandstone proxy shells quarantined
  (excluded + files removed), GUST evidence corrected, and documentation
  corrections (Krillion exit corner, card counts, wallpaper precedence,
  bundled-game isolation claim)
- Worktree: `.run9` (do not use the older root checkout)
- Production is **not** running this branch. Production currently serves
  V1.5.0. Do not describe localhost results as production verification.

## Setup

```bash
cd .run9
bun install                # or npm ci; the lockfile is committed
npm run typecheck
npm run lint
bun test tests
npm run build
npm run build:offline
```

Expected: typecheck 0, lint 0 errors (3 pre-existing warnings), 447 tests with
441 pass/6 skip/0 fail, both builds exit 0. The 6 skips are presence tests that
need two isolated authenticated accounts; do not mark them passed. PR #42 also
ships `scripts/qa/run9-apps-verify.mjs` for the three real browsers.

For browser work, Playwright is available at the workspace-level
`node_modules/playwright/index.mjs`; Chromium is installed. Start a server on
loopback only:

```bash
npm run dev -- --host 127.0.0.1 --port 4319
```

The existing preview may be on 4318; confirm it is the Run 9 worktree before
using it. `node scripts/qa/run9-player-history.mjs [baseUrl]` rechecks the
post-audit player-history and background-lifecycle fixes (15 assertions).

## What to verify by observation

1. **Player contract.** At 1366x768 and 390x844, open a native game from the
   library. The iframe must fill the viewport. Only EXIT (top-left; external
   apps bottom-left) and FULLSCREEN (top-right) are Geegle controls. Exit must
   restore the previous search, filter and scroll. Fullscreen must use the
   browser API, change icon, survive Escape correctly, and not leave a hidden
   game running. Reopen twice and confirm one iframe/one launch effect.
2. **External apps.** Independently open Everythingle, Krillion and Krillion
   Backup. An iframe or HTTP 200 is not enough. Use a visible control, launch a
   representative game, make an observable score/progress change, toggle
   fullscreen, exit, reopen. Record console/network failures. GUST must remain
   BLOCKED; confirm the card reason is user-facing and no invented endpoint was
   added.
3. **Startup.** Default on for a fresh guest, off skips the overlay, reduced
   motion skips it, preference survives reload. Do not test signed-in sync
   without a disposable account.
4. **Backgrounds.** Six presets in light/dark. Enable, choose, preview, change
   colours/intensity/speed/density/cursor/opacity, reset, reload persistence.
   Confirm canvas is behind content, pointer-transparent, pauses when hidden and
   during a game, and respects reduced motion. Re-measure task time with and
   without the background; do not accept a claim without a fresh measurement.
5. **`file://`.** Open the built `Geegle-offline.html` from disk with the sibling
   `public/` folder present. Confirm the library renders, a local game launches
   at `./public/games/cl1.html`, exit restores the library, and no page/JS errors
   occur. The legacy `/js/main.js` 404 is known; decide whether it matters.
6. **Production read-only.** Do not write. Recheck the counts and function
   classification in `production-rollout.md` if credentials are available.
   Confirm no migration or function deployment occurred.

## Security attack cases

- Player iframe permissions: remote external apps are on their own origins and
  cannot read Geegle storage; do not add `allow-same-origin` to untrusted remote
  frames. Bundled game files are same-origin by architecture and can read
  non-auth Geegle `localStorage` and the parent DOM; the storage guard masks only
  auth keys. Full origin isolation for bundled games is an owner gate, not a
  completed control (see Known limitations).
- External URL handling: no `javascript:`/`data:`/`file:` injection into an
  iframe; destination shown in the information menu must match the actual URL.
- Share payloads: malformed/foreign shared cards must not open an unintended
  game or player; separators in titles must not forge fields.
- Supabase: signed-out calls rejected; RLS/owner checks not weakened by the
  new info-menu save actions; no service-role key in the client or built assets.
- Attachment/release function: no client can claim an object was deleted when
  it still exists; managers cannot list private images; public chat uploads stay
  disabled.
- GUST: do not run its token client or copy a Wisp relay credential into the
  repository. Confirm no GUST bundle or token code was committed.
- XSS: user-provided nicknames, notes, chat text and shared titles are rendered
  as text, not HTML.
- Secrets: scan the diff for keys, `.env` contents, service tokens and signed
  storage URLs.

## False-pass detection

Reject these as evidence: an iframe element alone; an HTTP 200; a page with many
characters; a visible button that was clicked but produced no state change; a
screenshot that only shows a loading screen; a unit test that mocks the player
shell; or a localhost result presented as deployed production. For gameplay,
record the exact observable state before/after (score, tiles, distance, answer
feedback). For migrations, require a real isolated PostgreSQL run and a
before/after row dump, not a plan.

## Known limitations the auditor must preserve

- No signed-in accounts: Realtime, chat, presence, moderation, ratings,
  collections, notes, cross-device startup and cloud-save restore are **not**
  verified in Run 9. Do not invent results.
- No physical Chromebook: performance is headless desktop Chromium only.
- Production database is shared with an unrelated client-site app; no full
  project restore, role drop, or `supabase db reset`.
- Production writes and deployment require explicit owner authorization.
- GUST cannot be integrated from the supplied truncated/relay-dependent files;
  document it as BLOCKED if rechecked, not as a failed UI.
- Bundled games run same-origin. The storage guard hides auth keys, but a
  malicious bundled game can read other Geegle localStorage and the parent DOM.
  A separate game origin, or a sandbox plus a storage bridge, is required for a
  full fix; do not apply a quick sandbox patch that breaks the save shims.

## Deliverable

Report findings with reproduction steps and severity. Separate blocking defects
from polish. Do not change files. The implementer will apply fixes and request a
second audit, naming what changed.
