# Run 10C.4 — battery-save attempt, actual result

Date: 2026-12-04
Branch: `run10/player-cloud-saves`
Test: `scripts/qa/run10c1-battery-play.mjs saveattempt 'wait*15,z*40,Enter,ArrowDown*4,z,z,wait*4'`
Environment: production build at `http://127.0.0.1:4174`, real Gambatte Game Boy core,
signed-in QA account, Pokémon Gold.

## Result: no battery save

`EmulatorJS-states` **never appeared**. At every step the only databases were:

```text
/data/saves, EmulatorJS-core, EmulatorJS-roms
```

The final screen was still the “NEW GAME / OPTION” title menu
(`shots/saveattempt-step7-waitx4.png`), not gameplay, the START menu or the save
confirmation.

This is a negative result, not a save. No SRAM, save state or synthetic storage was
inserted. The failed attempt produced screenshots at every step:

- `saveattempt-step1-waitx15.png`
- `saveattempt-step2-zx40.png`
- `saveattempt-step3-Enterx1.png`
- `saveattempt-step4-ArrowDownx4.png`
- `saveattempt-step5-zx1.png`
- `saveattempt-step6-zx1.png`
- `saveattempt-step7-waitx4.png`

The fixed input plan is still nondeterministic. The next required approach is a
screen-signature driver that detects the title menu, selects NEW GAME, reads each
dialogue/menu screen, and only then presses START → SAVE → confirmation. That
implementation was not completed before the deadline.

## Already verified: local emulator save state

`docs/run10c/apps/cloud-save-adapter.json` records real EmulatorJS state evidence
from the earlier Run 10C work:

- state created through the runtime: **13,832 bytes**;
- captured through `adapterFor(...)` under account A;
- restored in a **fresh browser context** and loaded through `gameManager.loadState`;
- account B read `null` for the same state.

That verifies a local adapter restore and account isolation, not authenticated
Supabase persistence. No authenticated state round-trip is claimed here.

## Remaining blockers

1. Real game-generated battery save and Continue-menu recognition.
2. Authenticated battery-save upload/restore and byte/hash/backend evidence.
3. Authenticated emulator-state persistence through the isolated QA Supabase backend.
4. Game-written IndexedDB save from a representative title.
5. Full save-management UI acceptance (conflicts, import/export, reset recovery,
   concurrent sessions, offline recovery, account switching).
6. Firefox/WebKit and separate-origin work were deferred at the deadline.

No migration was added; migration 0018 remains worker A's. Production was not changed.
