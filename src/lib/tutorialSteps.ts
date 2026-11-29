// Tutorial steps for Run 4.4 (alternative-name search and advanced filtering).
//
// Run 4.3C owns the centralized tutorial system. Until that registry lands this
// module only declares the steps, with stable ids and real anchors that exist in
// the library header, and exposes `registerRun44TutorialSteps` for the central
// system to call. It renders nothing on its own.

export interface TutorialStepDefinition {
  /** Stable id: the central tutorial registry stores completion by id. */
  id: string;
  title: string;
  body: string;
  /** CSS selector for the element the step points at. */
  anchor: string;
  /** Library tab that must be showing for the anchor to exist. */
  surface: 'library-games';
}

export const ALTERNATIVE_NAME_STEP_ID = 'run4-4-alternative-name-search';
export const ADVANCED_FILTER_STEP_ID = 'run4-4-advanced-filters';

export const RUN4_4_TUTORIAL_STEPS: TutorialStepDefinition[] = [
  {
    id: ALTERNATIVE_NAME_STEP_ID,
    title: 'Search by another name',
    body:
      'Games can be found by their full title, a common abbreviation or another ' +
      'verified name — try “BTD5”, “FNaF” or “1v1 lol”. Nicknames you add yourself ' +
      'are private to your account and also work in this search.',
    anchor: '#library-search',
    surface: 'library-games',
  },
  {
    id: ADVANCED_FILTER_STEP_ID,
    title: 'Filter by how you want to play',
    body:
      'Open Filters to narrow games by player count, singleplayer or multiplayer, ' +
      'local or online play, input method, platform and gameplay style. Filters ' +
      'combine, and each one can be removed on its own.',
    anchor: '[data-filters-toggle]',
    surface: 'library-games',
  },
];

export type TutorialStepRegistrar = (steps: TutorialStepDefinition[]) => void;

/**
 * Hand the steps to the central tutorial system. Safe to call once at startup;
 * a no-op until Run 4.3C's registry exists.
 */
export function registerRun44TutorialSteps(register?: TutorialStepRegistrar): void {
  if (typeof register !== 'function') return;
  register(RUN4_4_TUTORIAL_STEPS);
}
