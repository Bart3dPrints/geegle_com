# Run 7G — Complete Release Integration Task Manifest

Branch: `release/run7-integrated`  
Base: `origin/main` @ `67c716e`  
Owner: Run 7G integration session  
Last updated: 2026-11-30

Status legend: PENDING · IN_PROGRESS · VERIFIED · FAILED · BLOCKED

## 1. Inventory and integration

| ID | Task | Status | Evidence |
| --- | --- | --- | --- |
| I1 | Inspect all open PRs (#25, #27, #33) and Runs 7B–7F | VERIFIED | `gh pr list`; 7B–7F branches have 0 commits and no remote branch |
| I2 | Read latest commits, manifests and verification reports | VERIFIED | `git log --oneline`, `git show --stat` for every unique commit |
| I3 | Create `release/run7-integrated` from latest `origin/main` | VERIFIED | branch at `67c716e`, independent checkout `~/geegle-run7g` |
| I4 | Integrate verified Run 7A foundation (#33) | VERIFIED | merge commit, clean, no conflicts |
| I5 | Integrate Run 7B (GUST integration) | BLOCKED | branch `feature/run7b-gust-integration` has no commits beyond 7A; nothing to integrate |
| I6 | Integrate Run 7C (database/chat security) | BLOCKED | branch `fix/run7c-database-chat-security` has no commits beyond 7A; nothing to integrate |
| I7 | Integrate Run 7D (player/cloud saves) | BLOCKED | branch `fix/run7d-player-cloud-saves` has no commits beyond 7A; nothing to integrate |
| I8 | Integrate Run 7E (catalog/search) | BLOCKED | branch `fix/run7e-catalog-search` has no commits beyond 7A; nothing to integrate |
| I9 | Integrate Run 7F (customization/code quality) | BLOCKED | branch `fix/run7f-customization-code-quality` has no commits beyond 7A; nothing to integrate |
| I10 | Recover unique work from #25 without reverting newer improvements | VERIFIED | 4.3A unique commits contain QA scripts/docs; migration 0019 already in main via #31 |
| I11 | Recover unique work from #27 without reverting newer improvements | VERIFIED | 4.3B `c8c945b` write-path fixes ported; tutorial anchors already present in main |
| I12 | Resolve player/adapter/catalog/settings/navigation/database dependencies | VERIFIED | integrated branch typechecks, lints, tests and builds |
| I13 | Remove competing implementations and repeated controls | VERIFIED | single `QuickDock`, single chat surface, one nav tab row (see audit A7–A10) |

## 2. Mandatory acceptance criteria

| ID | Criterion | Status | Evidence |
| --- | --- | --- | --- |
| A1 | Chat panel never grows vertically with conversation length | PENDING | browser measurement |
| A2 | Internal message scrolling | PENDING | browser measurement |
| A3 | Accessible composer and header | PENDING | keyboard + role audit |
| A4 | Public chat always first | PENDING | unit + browser |
| A5 | Working end-to-end notifications without duplication | PENDING | unit + browser |
| A6 | Accurate unread counters | PENDING | unit + browser |
| A7 | Exactly one primary navigation dock | PENDING | DOM audit |
| A8 | No repeated regular and customizable docks | PENDING | DOM audit |
| A9 | No unnecessary manual rearrangement | PENDING | manual flow |
| A10 | No duplicate competing controls | PENDING | DOM audit |
| A11 | Accurate, translucent, unobtrusive save notifications | PENDING | browser |
| A12 | Real save failures remain actionable | PENDING | unit + browser |
| A13 | Buttons perform advertised actions without unexplained errors | PENDING | browser sweep |
| A14 | Existing useful functionality remains accessible | PENDING | browser sweep |
| A15 | Run 7A performance improvements intact | PENDING | perf scripts |

## 3. Comprehensive audit

| ID | Surface | Status |
| --- | --- | --- |
| U1 | Landing, authorized unlock, startup animation | PENDING |
| U2 | Games, external apps, GUST, Krillion, Everythingle | PENDING |
| U3 | Search, filters, game player | PENDING |
| U4 | Cloud saves, emulators | PENDING |
| U5 | Public chat, DMs, groups, notifications | PENDING |
| U6 | Friends, profiles, moderation, administrative functions | PENDING |
| U7 | Accounts, settings, themes, collections, tutorials | PENDING |
| U8 | Responsive desktop / Chromebook / mobile | PENDING |
| U9 | Console errors, failed requests, incorrect state | PENDING |

## 4. Performance

| ID | Task | Status |
| --- | --- | --- |
| P1 | Reproduce Run 7A benchmarks | PENDING |
| P2 | Startup paint, first card, interactive library | PENDING |
| P3 | Main-thread blocking, mounted cards, search responsiveness | PENDING |
| P4 | Resource cleanup and JavaScript size | PENDING |
| P5 | Preserve virtualization, lazy loading, bounded images, low-end mode | PENDING |

## 5. Database and security

| ID | Task | Status |
| --- | --- | --- |
| D1 | Verify complete migration chain (0001–0019) on isolated Postgres | PENDING |
| D2 | Late cross-run schema requirements | PENDING |
| D3 | RLS, RPC permissions, attachments, forwarding privacy | PENDING |
| D4 | Notification isolation, cloud-save isolation, external app isolation | PENDING |
| D5 | Administrator authorization | PENDING |
| D6 | Backup, migration, rollback and post-deploy instructions | PENDING |

## 6. Release candidate

| ID | Task | Status |
| --- | --- | --- |
| R1 | Complete automated tests | PENDING |
| R2 | Actual browser tests | PENDING |
| R3 | Database tests | PENDING |
| R4 | Typecheck, lint, production build | PENDING |
| R5 | Update RELEASE_BACKLOG.md and changelog | PENDING |
| R6 | Create docs/run7/7G.md | PENDING |
| R7 | Draft PR "Run 7: Complete Geegle Release" | PENDING |
| R8 | 7H independent audit (separate run) | BLOCKED | must be performed by Run 7H |
