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
