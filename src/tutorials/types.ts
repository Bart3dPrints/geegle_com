// Shared tutorial vocabulary. The registry is the only place that defines
// steps; the engine and the Settings tab read these types.

export type TutorialSectionId =
  | 'getting-started'
  | 'library'
  | 'apps'
  | 'accounts'
  | 'friends'
  | 'chat'
  | 'notifications'
  | 'appearance'
  | 'new-features';

export type TutorialViewTab = 'games' | 'apps' | 'proxies' | 'friends' | 'chat';

export type TutorialSettingsTab =
  | 'theme'
  | 'appearance'
  | 'performance'
  | 'preferences'
  | 'time'
  | 'tab'
  | 'tutorial'
  | 'changelog';

/**
 * The navigation a step needs before its target can be shown. The shell owns
 * the real state, so the engine only describes the destination.
 */
export interface TutorialNavigation {
  view?: 'library';
  tab?: TutorialViewTab;
  settingsTab?: TutorialSettingsTab;
  closeSettings?: boolean;
  expandCategories?: boolean;
  scrollTop?: boolean;
}

export type TutorialStatus = 'available' | 'pending';

/** What to do when a declared target is not on screen at runtime. */
export type TutorialFallback = 'skip' | 'center';

export interface TutorialRequirement {
  /** Step only applies to signed-in visitors. */
  signedIn?: boolean;
}

export interface TutorialStep {
  /** Stable step id. Never reuse or rename once shipped. */
  id: string;
  /** Stable feature identifier this step demonstrates. */
  feature: string;
  section: TutorialSectionId;
  /** Version the feature shipped in. Progress is tracked per feature+version. */
  featureVersion: string;
  title: string;
  instruction: string;
  /**
   * Value of a `data-tutorial` attribute on a real element. Stable identifiers
   * only: never a Tailwind class, DOM path or element position.
   */
  target: string;
  status: TutorialStatus;
  navigate?: TutorialNavigation;
  requires?: TutorialRequirement;
  fallback: TutorialFallback;
}

export interface TutorialSection {
  id: TutorialSectionId;
  label: string;
  description: string;
}

export type TutorialProgress = Record<string, string>;

export interface TutorialStepContext {
  signedIn: boolean;
}

export interface TutorialSectionProgress {
  id: TutorialSectionId;
  label: string;
  completed: number;
  total: number;
  done: boolean;
}
