# Run 9.2 — independent audit handoff

Audit the branch in this worktree. Do not modify production, deploy or merge.
The implementer cannot certify their own work; this is the test contract.

## Candidate

- Repository: `https://github.com/Bart3dPrints/geegle_com`
- Branch: `run9/complete`
- Previous audited candidate: `60d3eb5a4e1bad6adb2e4d621f163d5da658d8f5`
  (Run 9, three passes, no blocking defect at that SHA)
- Run 9.2 code checkpoint: `a25c6f9` (Xylora removal, domain references,
  presence/receipt/badge fixes, QA harness corrections). Audit-fix commits sit
  on top; the exact final candidate SHA is the PR head and is also given in the
  delivery message. A commit cannot contain its own SHA.
- **Continuation candidate:** `cc2a1d8` (PR #43 head, branch `run9/complete`).
  PR #44 — a parallel Run 9.1 — merged into `main` while this branch was in
  review, so PR #43 was CONFLICTING until `4777493` merged `main` in. The branch
  now contains `6e175ef` and GitHub reports **MERGEABLE**. Sixteen files
  conflicted; the player/catalog/artwork/changelog take main's merged
  implementation and the Run 9.2 work is layered on top.
- Worktree: `.run9` (not the older root checkout)
- Production: **not running this branch**. `https://bartisawesome.livops.app`
  serves the older `assets/index-D-neWgvk.js`, which still contains Xylora and
  lacks the Run 9 player/background markers. Do not describe localhost as
  production verification.

## Setup

```bash
cd .run9
bun install
npm run typecheck
npm run lint
bun test tests
npm run build
npm run build:offline
```

Expected: typecheck 0; lint 0 errors (3 pre-existing react-refresh warnings);
**466 tests: 466 pass, 0 skip, 0 fail in this worktree**, whose gitignored
`.env.qa.local` enables the seven live-Supabase suites; a clean checkout without
that file is **459 pass / 7 skip / 0 fail**. Entry **311.86 kB gzip** (Node zlib
on `dist/assets/index-*.js`; Vite's own reporter prints a different figure for
the same file, so compare like with like); single-file offline **1.56 MB**.
The branch also carries Run 10 work committed by a concurrent session (`ddd3172`,
migration `0026`), so it holds 26 migrations while these Run 9 documents describe
the `0001`–`0025` chain. Freeze a commit and review `docs/run10/*` separately. `npm run build:local`
and `npm run build:offline` both exit 0. The presence tests are no longer
skipped: `.env.qa.local` points at the isolated local Supabase stack
(`geegle-run8-qa`, Kong `127.0.0.1:58321`, Postgres `:58322`). It is gitignored;
never commit it or print its key.

Browser server (loopback only):

```bash
npm run dev -- --host 127.0.0.1 --port 4318
```

Two-account suites, with the local stack running:

```bash
GEEGLE_BASE=http://127.0.0.1:4318 GEEGLE_DB_URL=postgres://postgres:postgres@127.0.0.1:58322/postgres bun scripts/qa/run43a-realtime.mjs
GEEGLE_BASE=http://127.0.0.1:4318 GEEGLE_DB_URL=postgres://postgres:postgres@127.0.0.1:58322/postgres bun scripts/qa/run43a-messaging-ui.mjs
node scripts/qa/run9-player-history.mjs http://127.0.0.1:4318
```

Cloud saves and the DB suites need the local anon key plus a locally signed
service token for the storage checks (see `scripts/qa/run7c-attachments-db.mjs`
and `production-cloud-saves.mjs`). Expected fresh-context restoration:
Spacebar Clicker 13→13 and Quantum Clicker 18→18, account B at 0. The 2048 round
trip is an honest skip because that build stores nothing; do not count it as a
pass.

## What to verify by observation

1. **Xylora is gone.** Search "xylora": 0 cards; no Xylora in Proxies; the old
   `/games/xylora.html` serves the Geegle SPA, not a wrapper. Confirm Bull-33 and
   the Sandstone shells were not restored. `restore-catalog.mjs` must keep
   `xylora` excluded.
2. **The three behavior fixes.** Two accounts: a friend's dot changes without
   the 40-second heartbeat; Seen appears in an already-open thread without a
   refresh; the header and tab unread counts match after mark-one, mark-all and
   account switch. Check the in-flight friend refresh is scoped to the current
   account generation and cannot suppress the next account's refresh.
3. **Receipt edge case.** Hide/delete a message and receive another in the same
   poll so the array length is unchanged; the newest id dependency must still
   acknowledge. Do not accept a passing test that only grows the thread.
4. **Cloud saves.** Launch Spacebar and Quantum, make progress, wait for the
   15-second sync, sign out, use a brand-new browser context, sign in, reopen and
   see the same score/money. A second account must start at 0. Then exercise
   export/import (invalid, foreign game, valid) and offline/reconnect through the
   card information menu. Save controls must not return to the player toolbar.
5. **Harness honesty.** The production cloud-save harness now compares storage
   *values*, not key names, because Quantum creates `qcSave` at zero. The manual
   phase uses `[data-card-info-button]` and `[data-card-save-management]`; there
   is no "Save progress to cloud" button in Run 9. Reset is correctly unavailable
   until verified support is recorded. Reject any revision that restores the old
   assertions.
6. **Docs.** The five Run 9 documents must state the final SHA and 450/0, and
   must not claim EmulatorJS reload, browser manager moderation, origin
   isolation or production deployment as verified.

## Security attack cases

- Account A cannot read B's saves, notifications, private conversations or
  emulator/game storage; repeat after switching accounts in one browser.
- An unsent/delete-for-me/lost-membership forward leaks no body, id,
  conversation, author or time; a direct table select is denied.
- The attachment queue refuses traversal, unknown paths and non-manager
  requeue; a claimed delete is not trusted without an object check; backoff is
  bounded; public chat images remain disabled.
- No service-role key, `.env.qa.local`, production credential or private save
  data is committed. The service token used by the local suite is signed from
  the local stack secret, never production.

## False-pass detection

- A successful DB insert is not a Realtime test: require a second visible
  session and no refresh.
- A storage probe is not gameplay: the cloud-save pass requires the game's own
  displayed value after a fresh sign-in.
- 2048's skip is evidence of no storage manager, not a cloud-save pass.
- EmulatorJS: the runtime probe proves boot/state/storage only. A full battery
  save or save-state reload is still unverified; say so.
- Moderation and attachments were exercised at the RPC/DB level, not clicked
  through in the manager's browser; do not upgrade that status without doing it.
- Localhost success is not production success. The new domain is still older.

## Known limitations to preserve

- Bundled games remain same-origin; the storage shim is not a security boundary.
  Origin isolation is an owner/infrastructure gate.
- GUST remains BLOCKED (truncated bundles, WISP relays, Discord user token);
  no endpoint was invented.
- Physical Chromebook testing is unavailable; performance claims are desktop
  headless Chromium at 1366x768/390x844.
- Production migrations 0001–0025, the Geegle-scoped backup and the frontend
  deployment require explicit owner authorization. Production was read only.

## Deliverable

A verdict with evidence for each observation, explicit false passes, remaining
blockers, and whether the candidate is safe to hand to the owner for a
production rollout. Do not merge, deploy or change production.

## Continuation addendum — 3 December 2026 (`cc2a1d8`)

Since the handoff above was written, PR #44 (a parallel Run 9.1) merged into
`main` and PR #43 became CONFLICTING. What the auditor must look at now:

1. **The merge resolution (`4777493`).** Sixteen conflicts. Confirm nothing from
   either side was silently dropped: main's player work must be intact, and the
   Run 9.2 presence/receipt/unread fixes, migrations `0023`–`0025`, the release
   function and the cloud-save harness must all still be present. Confirm the
   three deleted modules (`PlayerControls`, `lib/offline`,
   `hooks/usePlayerFullscreen`) are genuinely unreferenced.
2. **Information-menu save controls.** Save now / Restore from cloud / Reset in
   `GameInfoMenu` + `useLibraryCustomization` + `saveCloudNow`/`restoreCloudSave`
   in `lib/cloudSaves.ts`. Ten tests in `tests/save-menu-actions.test.mjs` drive
   a fake PostgREST surface. Attack it: can Save now overwrite a reset tombstone
   or a newer revision? Can a refused restore clear device progress? Does a
   signed-out account reach the backend at all? Is the reset capability resolved
   once per menu open rather than per library render?
3. **The offline build.** `build:offline` previously reported success while
   assembling a stale HTML file, and `file://` asset paths resolved one
   directory too high. Both are fixed; `tests/local-file-paths.test.mjs` pins the
   two layouts. Re-run the Chromium `file://` smoke yourself and confirm the
   launched game file resolves inside the checkout, not into a sibling folder.
4. **`/js/main.js`.** Fifteen wrappers request it and no file satisfies it. It is
   documented, not hidden, and not edited. Confirm no functional dependency.
5. **Check status.** Vercel preview passes. Cloudflare Pages fails identically on
   `main`. `Workers Builds: geeglecom` fails on **every** PR branch head
   (`3bebd6f`, `f568314`, `d0bea7f`, `cc2a1d8`, `11c1655`) and succeeds on `main`
   `6e175ef`, which points at the Cloudflare project's branch configuration
   rather than at this code. Treat it as an open owner item: do not record it as
   a pass, and do not attribute it to this branch either.
6. **Save-now ownership and non-destructiveness.** The first implementation wrote
   straight to the row and could overwrite another device's newer progress. It now
   runs the player's save session, and it refuses a reset tombstone before the
   session can adopt one, because adopting it clears this device. Import refuses a
   tombstone, and refuses real cloud progress without an explicit `confirmed` flag
   (the menu asks first). Confirm the menu cannot bypass the checkpoint, epoch or
   reset rules, and confirm the stale-device, tombstone and unconfirmed-import
   tests genuinely fail against the previous implementations rather than merely
   passing on this one. Known limitation: an import cannot keep a recovery copy,
   because snapshot `reason` is constrained to `('reset')` by migration 0018.

Do not treat the earlier Run 9.2 two-account results as evidence for `cc2a1d8`:
they were produced at an earlier SHA and were not re-run in this continuation.
