// Tutorial steps for Run 4.4 (alternative-name search and advanced filtering).
//
// Run 4.3C owns the centralized tutorial registry and **merged** it to main on
// 2026-11-30 (`src/tutorials/registry.ts`, merge 151f7d8). This module declares
// Run 4.4's two steps in exactly that registry's shape so the fold-in is a
// spread inside `TUTORIAL_STEPS` — no second engine, no duplicate step ids:
//
//     import { RUN4_4_TUTORIAL_STEPS } from '../lib/tutorialSteps';
//     export const TUTORIAL_STEPS: TutorialStep[] = [
//       ...RUN4_4_TUTORIAL_STEPS,   // <- the only integration line needed
//       ...EXISTING_STEPS,
//     ];
//
// The vocabulary is redeclared structurally rather than imported so this branch
// still compiles before that merge reaches it; both step objects are assignable
// to the merged `TutorialStep` (verified field by field against registry.ts:
// id, feature, section, featureVersion, title, instruction, target, status,
// navigate, fallback). It renders nothing on its own.

/** Registry vocabulary, redeclared structurally so this branch has no import
 * cycle with a file that only exists once the tutorial branch lands. */
export type TutorialSectionId = 'library' | 'new-features';
export type TutorialStatus = 'available' | 'pending';
export type TutorialFallback = 'skip' | 'center';

export interface TutorialStepDefinition {
  /** Stable step id. Never reused or renamed once shipped. */
  id: string;
  /** Stable feature identifier the step demonstrates. */
  feature: string;
  section: TutorialSectionId;
  /** Version the feature shipped in. */
  featureVersion: string;
  title: string;
  /** Registry field name for the step body. */
  instruction: string;
  /** Value of a real `data-tutorial` attribute. */
  target: string;
  status: TutorialStatus;
  navigate?: { view?: 'library'; tab?: 'games'; scrollTop?: boolean };
  fallback: TutorialFallback;
}

export const ALTERNATIVE_NAME_STEP_ID = 'run4-4-alternative-name-search';
export const ADVANCED_FILTER_STEP_ID = 'run4-4-advanced-filters';

/** Real anchors in App.tsx; asserted by tests/run44-tutorial.test.mjs. */
export const RUN4_4_TUTORIAL_TARGETS = {
  search: 'library-search',
  filters: 'library-filters',
} as const;

export const RUN4_4_TUTORIAL_STEPS: TutorialStepDefinition[] = [
  {
    id: ALTERNATIVE_NAME_STEP_ID,
    feature: 'search-alternative-names',
    section: 'library',
    featureVersion: '4.4',
    title: 'Search by another name',
    instruction:
      'Games can be found by their full title, a common abbreviation or another ' +
      'verified name — try “BTD5”, “FNaF” or “1v1 lol”. Nicknames you add yourself ' +
      'are private to your account and also work in this search.',
    target: RUN4_4_TUTORIAL_TARGETS.search,
    status: 'available',
    navigate: { view: 'library', tab: 'games', scrollTop: true },
    fallback: 'center',
  },
  {
    id: ADVANCED_FILTER_STEP_ID,
    feature: 'filter-by-capabilities',
    section: 'library',
    featureVersion: '4.4',
    title: 'Filter by how you want to play',
    instruction:
      'Open Filters to narrow games by player count, singleplayer or multiplayer, ' +
      'local or online play, input method, platform and gameplay style. Filters ' +
      'combine, and each one can be removed on its own.',
    target: RUN4_4_TUTORIAL_TARGETS.filters,
    status: 'available',
    navigate: { view: 'library', tab: 'games', scrollTop: true },
    fallback: 'center',
  },
];

export type TutorialStepRegistrar = (steps: TutorialStepDefinition[]) => void;

/**
 * Hand the steps to the central registry. A no-op until the registry exists, so
 * this branch stays independently runnable; when the two branches merge the
 * registry can call this with `(steps) => TUTORIAL_STEPS.push(...steps)`.
 */
export function registerRun44TutorialSteps(register?: TutorialStepRegistrar): void {
  if (typeof register !== 'function') return;
  register(RUN4_4_TUTORIAL_STEPS);
}
