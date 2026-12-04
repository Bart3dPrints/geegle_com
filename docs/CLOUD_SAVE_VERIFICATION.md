# Cloud-save verification

Statuses: NOT STARTED, IN PROGRESS, IMPLEMENTED BUT UNVERIFIED, VERIFIED, BLOCKED.
Environment is stated per row. **Local QA** is the isolated Supabase stack
(Kong `127.0.0.1:58321`, Postgres `:58322`, 23 migrations); it is not the
production project. **Production** is `https://bartisawesome.livops.app` with
project `oizdbkxnzwatytxcrvoo`, but it still serves an older bundle, so the
Run 9.2 checks below are local-QA evidence, not production acceptance.

Last verified: **3 December 2026**, branch `run9/complete`.

## How saving works

- `src/lib/saveAdapters.ts` — per-game adapters plus a generic adapter for
  shimmed local games. Storage is namespaced per `(game, account)`; IndexedDB
  databases are named `geegle-game:<gameId>:<userId>:...`.
- `public/games/geegle-storage-shim.js` — the account-scoped view a game sees,
  including `geegleSaveKey`.
- `src/lib/cloudSaves.ts` — writes `public.geegle_game_saves` with a revision;
  a stale revision matches zero rows and surfaces a conflict. Empty snapshots
  never replace a valid save, and local progress survives a failed write.
- `src/lib/saveManifest.ts` — only games with recorded fresh-context gameplay
  evidence are labelled `verified`; everything else is `engine-compatible`,
  `injectable`, `manual`, `unsupported` or `external-service`.

## Verified gameplay (local QA, fresh browser contexts)

| Game | Mechanism | Result | Evidence |
| --- | --- | --- | --- |
| `clspacebarclicker` | HTML5 `localStorage` | **VERIFIED** | Real Space presses reached counter **13**; a `geegle_game_saves` row carried the game's own key; after sign-out, profile destruction and a new browser sign-in, the game showed **13**. A second account started at **0**. |
| `clquantumclicker` | HTML5 `localStorage` (`qcSave`) | **VERIFIED** | 18 real clicks reached money **18**; the row carried `qcSave`; a brand-new browser restored **18**. A second account started at **0**. |
| `cl2048` | HTML5, all scripts from a CDN | **UNSUPPORTED — honest skip** | Real play changed the score, but the build has no storage manager and wrote nothing. It is not a cloud-save pass and is not in `VERIFIED_GAMES`. |

The harness compares stored **values**, not key names. Quantum creates `qcSave`
at zero on load, so a name-only comparison sees nothing even after 18 clicks.

## Platform checks (local QA)

| Requirement | Status | Evidence |
| --- | --- | --- |
| Automatic capture and upload | VERIFIED | A direct storage change was captured on the 15-second tick; the account-owned row appeared with the expected revision. |
| Restoration before game init | VERIFIED | Both games above restored their own displayed value in a brand-new browser context. |
| Account isolation | VERIFIED | A second account's fresh launch showed 0 for both games; saves are owner-scoped and RLS-protected. |
| Export | VERIFIED | The card information menu produced `cl2048-save.json` with `gameId=cl2048` and the game's key. |
| Import invalid | VERIFIED | `Unrecognized cloud save format.` |
| Import from another game | VERIFIED | `This save file belongs to a different game.` |
| Import valid | VERIFIED | `Save imported. It will load the next time you open the game.`; a later sync advanced the revision. |
| Failed/offline upload never replaces valid progress | VERIFIED | Offline change left the stored revision unchanged; the player exposed no false success. |
| Reconnection recovery | VERIFIED | After going back online, the pending value uploaded and the revision advanced. |
| Conflict detection / stale revision rejected | VERIFIED by tests and earlier data-integrity checks | Revision-match update; stale revisions match zero rows. |
| Empty snapshot cannot replace a valid save | VERIFIED (code + tests) | Capture returns null for empty storage; upload returns early. |
| Manual save / manual restore buttons | REMOVED IN RUN 9 | The player has only Exit and Fullscreen; save management lives in the card information menu. Do not claim the old toolbar controls. |
| Reset | NOT CLAIMED | The menu accurately says reset is unavailable until verified support is recorded; no reset was performed. |

## Historical corrections

- `cl2048` was once listed in `VERIFIED_GAMES` on the strength of a key written
  by the test itself. That proved the shim, not the game. It is absent and a test
  guards against restoring it.
- The old verification table marked "manual save" and "manual restore" verified
  against `Save progress to cloud` / `Restore progress from cloud` buttons. Those
  controls no longer exist in Run 9; the rows above replace them.
- `clspacebarclicker` was previously skipped for an initialisation failure. In
  the shimmed player on 3 December 2026 it initialised, accepted input, wrote its
  own key and restored 13 in a fresh context. It is now recorded as verified.

## Not verified

- EmulatorJS **battery saves** and **save-state reload**. A real runtime probe of
  `cl1942nes` on pinned EmulatorJS 4.2.3 booted, returned a 13,832-byte state and
  used the account-scoped `/data/saves` database, but a save-state/battery reload
  was not completed. The per-architecture adapter tests are mechanism tests, not
  game verification.
- Unity WebGL, Ruffle/Flash, Emscripten and generic IndexedDB games beyond the
  mechanism tests.
- Production game-level restoration on the deployed bundle. The current livops
  bundle predates these fixes; production acceptance follows an owner-authorized
  deploy.

## Remaining work

1. Complete an EmulatorJS battery-save and save-state reload on a representative
   ROM, then record it per architecture (not per 900 wrappers).
2. Add verified entries only after a fresh-context run of the game's own value.
3. Re-run the two verified journeys on the deployed origin after rollout.
