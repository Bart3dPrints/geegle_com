# Run 7F task manifest

Branch: `fix/run7f-customization-code-quality`
Foundation: `53cf417261aa8ac7e69471b9b0322da7eb57f748`

Status values: PENDING, IN_PROGRESS, VERIFIED, FAILED, BLOCKED.

| Task | Status | Evidence |
| --- | --- | --- |
| Remove the duplicate dock and mount exactly one primary navigation | VERIFIED | `App.tsx` has one `data-primary-dock`; `QuickDock`/`LayoutEditor` deleted; interface QA `docks:1`, `secondDock:0` |
| Remove canceled dock/layout rearrangement controls | VERIFIED | No layout/dock editor state, imports or buttons; interface QA `layoutButtons:0`, `dockEditors:0`, `manageDock:0` |
| Preserve retired stored preferences without applying them | VERIFIED | `userData.ts` parses/re-saves `dock`, `hiddenSections`, `sectionOrder`, `layoutLocked`; `grep` shows no UI reads |
| Keep every destination reachable from the one dock | VERIFIED | Eight destinations clicked in interface QA; screenshots at 1440/1366/390 |
| Saved views remain usable and recoverable | VERIFIED | Browser save/load/delete/restore; 30-day recovery path in `layouts.ts` |
| Fix conditional PATCH 406 on settings/cloud saves/note restore | VERIFIED | `tests/run7f-settings-write.test.mjs`; list `.select` in `userData.ts`, `libraryData.ts`, `cloudSaves.ts` |
| Fix historical HTTP 500 saving notes and nicknames | VERIFIED | `tests/run7f-recovery-write.test.mjs` (4 cases) |
| Report library load failures instead of silently empty collections | VERIFIED | Initial `Promise.all` reports first non-schema error; guest gate asserted in interface QA |
| Dialog Escape and phone overflow fixes | VERIFIED | `useDialogDismiss`; interface QA zero overflow/clipping at 390/1366/1440 |
| Distinct White/Gray/Black palettes | VERIFIED | Appearance QA: 98.5/87/94 light; Black dark 2%; screenshot set |
| Wallpaper, automatic day/night, midnight and DST | VERIFIED | Appearance QA: wallpaper painted/removed; day/night/DST/winter assertions |
| Manual mode/preset controls under automatic appearance | VERIFIED | Both disabled with explanation; appearance QA asserts disabled |
| Onboarding steps, replay, progress and focus | VERIFIED | Tutorial QA: 47 steps, 17 library, all replays enabled, focus `settings-open` |
| Remove dead code and duplicated controls | VERIFIED | 510 lines of editor components removed; unused `updateSavedLayout` removed; lint 0 errors |
| Full regression and build gates | VERIFIED | 380 pass / 6 skip / 0 fail; tsc 0; lint 0 errors; build 0 |
| Live authenticated cross-device persistence | BLOCKED | No `.env*` and Supabase intentionally unconfigured in this worktree; requires 7C environment and schema |
| 7C database requirements documented | VERIFIED | `docs/run7/7F.md` section 8; no 7F migration created |

Cloudflare Pages/Workers checks failed identically on foundation PR #33; the Vercel build for this PR passed.
