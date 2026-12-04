# Run 10C.1 — handoff to the integration owner (worker A)

- Branch: `run10/player-cloud-saves`
- Integration branch: `run9/complete` (PR #43, base `main`)
- Nothing here is merged, rebased or force-pushed; `main` is untouched.

## Exact commits

`run9/complete` merged the *earlier* Run 10C work as `d47ce40`, but none of the
commits below. The list of commits unique to this branch is authoritative from
`git log --oneline origin/run9/complete..origin/run10/player-cloud-saves`; the
four that matter are:

| Commit | Subject | What it carries |
| --- | --- | --- |
| `2307924` | Scope game storage to the signed-in account and prove save capture | the substance: account-scoped storage keys and the capture path |
| `e332eb5` | Keep the storage shim owned by the service worker | shim injection stays in the service worker; no static shim tags |
| `7d08b2e` | Prove authenticated gameplay cloud saves for two accounts | the two-account harness, the Spacebar and Pokemon Gold fixes, their regression tests, the reports |
| `645fb4b` | Record the audit fixes and the integration handoff | this document, tracked check evidence, battery boot evidence, one harness selector |

Everything in this branch that changes **application behaviour** is in `2307924`,
`e332eb5` and `7d08b2e`. Every commit after `7d08b2e` touches only documentation,
QA scripts, test evidence and one whitespace revert — check it with
`git diff 7d08b2e..origin/run10/player-cloud-saves --stat`.

The branch tip is `git rev-parse origin/run10/player-cloud-saves`. The commits
after `7d08b2e` add the check log, a gameplay screenshot and these report edits;
none of them changes application behaviour, and the diff command above shows that.

`run9/complete` already contains an earlier merge of this branch (`d47ce40`), so
`git log --oneline origin/run9/complete..origin/run10/player-cloud-saves` is the
authoritative list of what is new — use it rather than a count kept by hand.

Integration is a normal merge of this branch into `run9/complete`; no migration,
schema or configuration change is involved, and no application file was touched
after `7d08b2e`.

## What the unique commits do

1. **Authenticated gameplay cloud saves (the Run 10C.1 priority).**
   `scripts/qa/run10c1-authenticated-cloud-saves.mjs` plays each named game with
   real input, waits for the 15-second automatic sync, reads the backend row as
   the same account, restores in a brand-new browser context, and confirms a
   second account receives nothing. Result on the isolated QA project
   `wkdlsaydqyymynoipmhl`: **16/16 checks**, Spacebar Clicker and Quantum Clicker,
   each `0 → 12` by real clicks with the row holding the game's own save at `12`
   and the fresh context showing `12` before play.
2. **`public/games/clspacebarclicker.html`** — removed a dead `init()` call that
   threw `ReferenceError` on every first click (the game already starts itself),
   and fixed particle cleanup that indexed past a shrinking array during fast
   play. Two lines of game code plus comments.
3. **`public/games/clpokemongold.html`** — guarded the
   `window.parent.maeExportApis_()` host hook and set `EJS_core = "gb"` (it was
   `"gba"` for a GB/GBC ROM). The title now boots the real Gambatte core; see
   `battery-boot.json`.
4. **Tests** — `tests/spacebar-clicker-init.test.mjs` (5 checks) and
   `tests/pokemon-gold-wrapper.test.mjs` (5 checks), both written first and seen
   to fail before their fixes.
5. **Evidence** — `docs/run10c1/{REPORT.md,task-manifest.md,battery-boot.json,authenticated-cloud-saves.json,shots/}`
   and `docs/run10c/checks/final-checks.txt` (a `.txt` on purpose: `*.log` is
   gitignored, so a `.log` could not be reviewed by an integrator).
6. **Harness hygiene** — `scripts/qa/check-cloud-save.mjs` is labelled as the
   mechanism probe it is and its stale `hasText: /^2048$/` card selector is fixed
   (verified: 6/6 passes again).

## Test results at the candidate

`docs/run10c/checks/final-checks.txt` records every command and its own exit code,
plus the commit it ran at and whether the tree was dirty. It is generated at the
candidate and committed immediately afterwards as the only change, so a reviewer
can tie the log to a commit:

| Command | Result |
| --- | --- |
| `bun run typecheck` | exit 0 |
| `bun run lint` | exit 0, 0 errors, 3 pre-existing fast-refresh warnings |
| `bun test tests` | exit 0 — **469 pass, 6 skip, 0 fail** (69 files) |
| `bun run build` | exit 0 |
| `bun run build:local` | exit 0 |
| `node scripts/apply-emulator-save-location.mjs --check` | exit 0 — 911 wrappers, 0 to change |

The 6 skips are the presence suites that need a live project; they are **skipped,
not passed**.

## Audit

An independent `freebuff-auditor` pass on `7d08b2e` reproduced the cloud-save
result independently (8/8 for Spacebar) and confirmed the two new test files are
genuine red-green (5 failures on the pre-fix files, 10 passes after). Its
actionable findings were all fixed in the audit-fix commit:

- `HANDOFF.md` did not exist although the manifest certified the handoff — this
  file is that fix.
- The cited check evidence was a gitignored `*.log` — now a tracked `.txt`.
- The battery boot claims lived only in a terminal — now `battery-boot.json`.
- "Run 10C's 404 was wrong" was an overclaim — now "answers 200 today".
- 17 unused screenshots removed; the harness is labelled as scaffolding.
- Unrelated CRLF churn removed from `clpokemongold.html` (the diff is now exactly
  the two intended changes).
- The stale 2048 selector in the older harness fixed, with a pointer making the
  new harness authoritative.

## Migration and configuration dependencies

**None.** No migration was added, `0018`'s snapshot-reason constraint is
untouched, no schema or RLS change is proposed, and no environment variable is
required by these commits.

## Remaining blockers (unchanged, and not fixable in this branch)

| Item | Status |
| --- | --- |
| EmulatorJS **battery** save written by a game | IMPLEMENTED BUT UNVERIFIED — the title boots the right core, starts a new game and reaches Mom's in-game clock line (`shots/clpokemongold-gameplay.png`); the START-menu `SAVE` was not reached because the attract loop makes a fixed press plan land differently each run. `scripts/qa/run10c1-battery-play.mjs` is the scaffolding, and the next step is a frame-signature-driven play script |
| Representative **game-written IndexedDB** save | IMPLEMENTED BUT UNVERIFIED |
| Save-management UI run (conflict, reset, recovery, import/export) against two live accounts | IMPLEMENTED BUT UNVERIFIED this turn |
| Local `file://` browser checks at this candidate | IMPLEMENTED BUT UNVERIFIED (the build exits 0; Run 9.1's browser results are not this candidate's) |
| Firefox / WebKit | NOT STARTED |
| GUST inside Geegle | **BLOCKED** — filtering bypass and unauthorized public relays |
| `1 (Classic)` `/js/main.js` | **BLOCKED** — owner asset, absent |
| Origin isolation for bundled games | **BLOCKED** — needs a separately hosted game origin |
| Production deploy / production database | **BLOCKED** — owner authorization; nothing deployed, `oizdbkxnzwatytxcrvoo` untouched |

## How to reproduce

```bash
# isolated QA build (gitignored .env.local, QA project only)
VITE_SUPABASE_URL=https://wkdlsaydqyymynoipmhl.supabase.co \
VITE_SUPABASE_ANON_KEY=<qa anon key> bun run build
bunx vite preview --host 127.0.0.1 --port 4174 --strictPort
GEEGLE_AUTH_BASE=http://127.0.0.1:4174 node --env-file=.env.local \
  scripts/qa/run10c1-authenticated-cloud-saves.mjs
GEEGLE_AUTH_BASE=http://127.0.0.1:4174 node --env-file=.env.local \
  scripts/qa/run10c1-battery-boot.mjs
```

Never point either at the production project.
