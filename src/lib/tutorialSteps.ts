// Tutorial steps for launching a game, cloud saves, resetting one game and
// recovering from a failed save. Run 4.3C owns the visual tour; these steps are
// the contract it renders, and every anchor exists in the player markup.

export interface TutorialStep {
  id: string;
  /** CSS/HTML attribute anchor the tour highlights. */
  anchor: string;
  title: string;
  body: string;
}

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    id: 'launch-game',
    anchor: 'data-tutorial="launch-game"',
    title: 'Opening a game',
    body: 'Choose any game card. It opens here, and Back returns you to the same place in the library.',
  },
  {
    id: 'cloud-save',
    anchor: 'data-tutorial="cloud-save"',
    title: 'Saving your progress',
    body: 'Signed-in games save progress to your account. Use Save to Cloud after an important level.',
  },
  {
    id: 'save-sync',
    anchor: 'data-tutorial="save-sync"',
    title: 'Playing on another device',
    body: 'Progress syncs automatically while you play. Sign in elsewhere and the latest save is restored before the game starts.',
  },
  {
    id: 'reset-game',
    anchor: 'data-tutorial="reset-game"',
    title: 'Starting one game over',
    body: 'Reset Game clears progress for the game you are playing, and only for this account. A recovery copy is kept for 30 days when the game can be captured.',
  },
  {
    id: 'restore-save',
    anchor: 'data-tutorial="restore-save"',
    title: 'Recovering a reset game',
    body: 'After a reset, Restore Previous Progress brings the recovery copy back to this account.',
  },
  {
    id: 'recover-error',
    anchor: 'data-tutorial="recover-error"',
    title: 'If saving fails',
    body: 'A failed sync keeps your progress on this device. Retry when you are back online; Retry reloads a game that did not open.',
  },
];

export function tutorialStep(id: string): TutorialStep | null {
  return TUTORIAL_STEPS.find((step) => step.id === id) ?? null;
}

// ---------------------------------------------------------------------------
// Run 4.4 catalogue steps.
//
// Run 4.3C owns the tutorial engine and `src/tutorials/registry.ts` is the only
// place that defines live steps. The registry spreads RUN4_4_TUTORIAL_STEPS into
// itself, so these are ordinary registry entries rather than a second engine.
// They live here because the player/save contract above shares this module.
// ---------------------------------------------------------------------------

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
    feature: 'library.search',
    section: 'library',
    featureVersion: '1.4.4',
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
    feature: 'library.filters',
    section: 'library',
    featureVersion: '1.4.4',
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
