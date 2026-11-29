# Run 5 — compatibility, player reliability and cloud saves

Branch: `feature/geegle-run5-compatibility-cloud-saves` (PR #26).
Worktree: `cloud-projects/run5-geegle-worktree`.
Updated: 2026-11-29 after the migration reconciliation and real-save verification.

Status vocabulary: NOT STARTED, IN PROGRESS, IMPLEMENTED BUT UNVERIFIED,
VERIFIED (environment stated), BLOCKED.

## Headline numbers

- Catalog entries represented in the manifest: **2,708**.
- Games loaded through the real player in this continuation: **13** (all 13
  opened a frame; 6 showed active rendering; 2 wrote their own storage).
- Games with verified real gameplay in this continuation: **1**
  (`clquantumclicker`, 25 clicks reached `c=25`).
- Games with real game-generated cloud saves verified end to end: **1**
  (`clquantumclicker`: played → uploaded → restored in a new authenticated
  session → isolated from a second account → reset → recovered).
- Emulator save files/states verified: **0** of 914 EmulatorJS wrappers.
- Production: **BLOCKED** on owner-approved rollout. Nothing here touched it.

## Migration conflicts — resolved

Authoritative sequence in `docs/MIGRATION_SEQUENCE.md`:

| Version | Owner | File |
| --- | --- | --- |
| 0015 | Run 4.3A | `0015_geegle_profile_fields.sql` |
| 0016 | Run 4.3A | `0016_geegle_run43a_social.sql` |
| 0017 | Run 4.3B | library customization (must be renamed from its current 0016) |
| 0018 | Run 5 | `0018_geegle_run5_reset_snapshots.sql` |

Run 5 moved from 0015 to 0018 on this branch. 4.3A pushed 0015/0016 first; 4.3B
currently has a second 0016 and must renumber to 0017. Run 4.4 adds none.
Production is at the 0008 schema level and no 0015+ migration has been applied,
so this renumbering rewrites no applied history.

**Combined chain verified** in a throwaway database built from `origin/main` plus
4.3A's 0015/0016, 4.3B's file renumbered to 0017, and Run 5's 0018:

- `supabase db reset --yes` applied 0001–0018 in order with no errors.
- `docs/evidence/run5/combined-migrations.txt` records the applied versions,
  the 0015 profile columns, the 4.3A/4.3B tables, and the 0018 reset objects.
- The chain test found a real PL/pgSQL bug (ambiguous `revision` in
  `RETURNING`); it was fixed before the successful run.

## Reset and recovery hardening

`0018_geegle_run5_reset_snapshots.sql` now provides:

- **Atomic reset** via `geegle_reset_game_save(game, save_key, expected_revision)`:
  row lock, compare-and-set revision, snapshot insert, epoch rotation and
  tombstone in one transaction. The player uses the RPC; a legacy two-step
  fallback remains for backends without it.
- **Server-enforced 30-day window**: a BEFORE INSERT trigger sets
  `created_at = now()` and `expires_at = now() + 30 days`; check constraints
  bound the window. Client-supplied timestamps are ignored.
- **Expired copies are invisible**: the SELECT policy requires
  `expires_at > now()`, so an expired snapshot cannot be listed or restored even
  before cleanup.
- **No extension**: there is no UPDATE policy; an authenticated update matches
  zero rows.
- **Purge restricted**: `geegle_purge_expired_game_save_snapshots()` is revoked
  from `public`, `anon` and `authenticated`, granted to `service_role`, and
  scheduled hourly with pg_cron when the extension exists. An authenticated
  call was denied in the SQL check; the owner call removed 3 expired rows.
- Reset/recovery still keep exactly one copy per reset and leave other games
  untouched (30-check suite).

Verified in the isolated database: RPC returns revision/epoch/snapshot, writes a
tombstone, creates one snapshot; expired rows return 0 visible; update affects 0
rows; purge denied to authenticated. The full browser suite still passes 30/30
with the RPC path.

## Real game save — `clquantumclicker` (12/12 checks)

Evidence: `docs/evidence/run5/game-save-verification.json`.
Script: `scripts/qa/run5-verify-game-save.mjs`.
Three independent browser contexts, two accounts, one isolated Supabase stack.

| Check | Result |
| --- | --- |
| Account A signs up with a UUID | PASS |
| The game writes its own `qcSave` key | PASS |
| Progress increases through real button clicks | PASS (`c=25`) |
| Cloud row stored for the account and game | PASS (revision `7be8e8d3…`) |
| Cloud payload carries `qcSave` | PASS |
| Cloud value has the played progress | PASS (cloud `c=25`) |
| A new session receives the key before play | PASS (`c=25`) |
| Restored progress equals played progress | PASS (`c=25`) |
| Reset clears this game's progress | PASS (`c=0`) |
| Recovery restores the pre-reset progress | PASS (`c=25`) |
| Account C gets a different UUID | PASS |
| Another account cannot see the save | PASS (`c=0`) |

This is the first game promoted to `VERIFIED_GAMES` on real evidence. The
manifest records native persistence, local save, cloud save, reset and recovery
as verified for this id. It does **not** generalize to the catalog.

### Defect found and fixed: double-prefixed saves

Earlier probes showed Quantum Clicker writing `qcSave`, yet the cloud row was
empty. Root cause: games already using the `geegleSaveKey` convention were also
processed by the injected shim, producing
`geegle-game:<game>:<user>:geegle-game:<game>:<user>:qcSave`. Capture looked for
the single-prefixed key and found nothing, so progress silently never synced.

`public/games/geegle-storage-shim.js` now treats a key that already starts with
`geegle-game:` as absolute **only inside this game/account's namespace**;
foreign absolute keys are neither readable nor writable, and older
double-prefixed data remains readable. Three regression tests cover this; the
platform suite still passes 30/30 after the change.

## Gameplay batch — 13 games

Evidence: `docs/evidence/run5/gameplay-probe.json` (latest batch; earlier batch
measured separately). Method: launch in the real player, real pointer/keyboard
input plus visible-button clicks, screenshot change detection, then read the
game's account-scoped storage. The probe writes no game key.

| Game | Loaded | Rendering changed | Game-written storage |
| --- | --- | --- | --- |
| `clquantumclicker` | yes | no | yes — `qcSave` |
| `cladarkroom` | yes | yes | no |
| `clcoreball` | yes | no | no |
| `clbasketbros` | yes | yes | no (ad SDK keys only) |
| `clbaseballbros` | yes | yes | no |
| `clescaperoad3` | yes | no | no (vendor SDK keys only, excluded) |
| `clmonkeymartenc` | yes (25.3 s) | no | no |
| `cloppositeday` | yes | yes | no |
| `clobby456` | yes | no | no |
| `clbrainrot` | yes | yes | yes — session flag + Unity `/idbfs` |
| `cldyingdreams` | yes | no | no |
| `clunonomercy` | yes (23.3 s) | no | no |
| `clblockblast`/`cl3dash`/`cl10bullets`/`cl13bones` (earlier batch) | yes | n/a | no |

`clbrainrot` wrote an IndexedDB `/idbfs` database and a first-session flag; the
flag was present in a second session. That proves engine storage capture, not
meaningful progress, so it is not marked save-verified.

Load times observed: 0.39 s to 25.3 s. "Rendering changed" only means pixels
changed after input; it is not proof of a playable game.

## Compatibility manifest

`schemaVersion: 2`, one record for all 2,708 entries. Statuses are independent:

- launch: 2,699 available, 4 external, 5 missing-file.
- gameplay: 2 playable (`cl2048`, `clquantumclicker`), 1 broken
  (`clspacebarclicker`), 1 blocked (`cl10bullets` — its SWF host blocks CORS),
  4 external-service, 2,700 unverified.
- verification: wrapper loaded 10 observed / 2,698 unobserved; gameplay verified
  2; native persistence observed 2; local save verified 1; cloud save verified 1;
  reset verified 1; recovery verified 1.
- compatibility: 1 verified, 2,626 experimental, 70 unsupported, 4
  external-service, 6 broken, 1 blocked.
- cloud save: 1 verified, 1,105 engine-compatible, 1,523 experimental/injectable,
  35 external-service, 44 unsupported.
- reset: supported 2,629, unsupported 79.

Runtime detection remains a heuristic over wrapper content; `unity-webgl` count
(499) includes bundles that merely reference Unity. The manifest records it as a
hint, not proof.

## Reset capability contract for Run 4.3B

`src/lib/resetCapability.ts` exports `resetCapabilityFor(game)` and the
missing-file set; `src/lib/gameReset.ts` exports `resetGameForAccount(game,
userId)` for the information menu. External, missing-file and unsupported games
return a reason instead of a reset control. The caller must obtain explicit
confirmation before invoking the reset. PR #27 still has `canReset: false`; it
must consume this contract in its own branch (not modified here).

## Automated checks (this branch)

| Check | Result |
| --- | --- |
| `bun run typecheck` | exit 0 |
| `bun run lint` | exit 0, 0 errors, 2 pre-existing `react-refresh` warnings |
| `bun run build` | exit 0 (chunk-size warning only) |
| Manifest `--check` | exit 0 |
| `bun test tests` | 227 pass, **2 pre-existing failures + 1 suite error** |
| Run 5 focused suites | save/reset 12, compatibility 8, reset capability 4, shim 14, tutorial 3 — all pass |
| Two-account platform suite | **30/30** on rerun (RLS probes once returned a transient 401 after an auth restart; no code change, rerun passed) |
| Real game save suite | **12/12** |

Pre-existing, unrelated failures on `origin/main`: stale changelog expecting PR
22 instead of 23; `presence-identity.test.mjs` needs a local `.env.qa.local`.

## Emulator saves — not verified

914 catalog wrappers use EmulatorJS (`EJS_player`), which supports battery
`.srm` files and save states. No emulator ROM was played to a save point in this
run. Their persistence is engine-compatible, not verified, and no ROM or
unauthorized game file was added. This remains IN PROGRESS/BLOCKED on a
legitimate emulator test session.

## Performance and visual review — partial

Measured: wrapper/player startup across 13 games (0.39–25.3 s to a loaded,
interactive body), save interval 15 s with no-op suppression, atomic reset
round-trip exercised through the real UI. **No memory profiling, no network
waterfall benchmark, and no multi-viewport visual review were performed in this
continuation.** Those remain open and are not claimed.

## Other blockers and unsupported cases

- Production migration/deployment/auth verification: BLOCKED on approved
  rollout and backup.
- `clspacebarclicker`: crashes during init (`init is not defined`); not repaired.
- `cl10bullets`: SWF host blocks CORS; cannot start from this origin without
  circumventing an access restriction, which is not attempted.
- 5 missing game files: `clgdwaveover100mb`, `clkengriffeyjr`,
  `clprecisionclient`, `clu-can-t-believe`, `clundertale-gameboy-1`;
  coordination with Run 4.4 is
  still required to source or retire them.
- Run 4.3A Deleted section integration: the reset API and snapshot table are
  ready, but the UI belongs to PR #25 and is not wired here.
- Run 4.3C tutorial rendering: steps and anchors exist; the visual tour is not in
  this branch.

## Reproduce

```bash
npx supabase start -x studio,imgproxy,logflare,vector,supavisor,edge-runtime
npx vite --host 127.0.0.1 --port 5199
# platform suite
API_URL=http://127.0.0.1:55321 ANON_KEY=... SERVICE_ROLE_KEY=... \
  BASE_URL=http://127.0.0.1:5199 node scripts/qa/run5-cloud-save-verification.mjs
# one real game, including reset/recovery
GAME=clquantumclicker TITLE="Quantum Clicker" KEY=qcSave \
  API_URL=... ANON_KEY=... SERVICE_ROLE_KEY=... BASE_URL=http://127.0.0.1:5199 \
  node scripts/qa/run5-verify-game-save.mjs
# gameplay batch
GAMES=cladarkroom,clcoreball BASE_URL=http://127.0.0.1:5199 \
  node scripts/qa/run5-gameplay-probe.mjs
```

## Next actions

1. Rename 4.3B's migration to 0017 (PR #27) and comment the contract there.
2. Wire `resetCapabilityFor`/`resetGameForAccount` into the 4.3B information menu
   with confirmation; add snapshot rows to 4.3A's Deleted section.
3. Play more games to real save points per engine, adding ids to
   `VERIFIED_GAMES` only with a 12-check evidence run each.
4. Run an authorized emulator save test (battery save + state across sessions).
5. Profile player memory/network and review the player at 1440×900, 1366×768 and
   390×844 before any release claim.
6. Address the two pre-existing test failures separately.
