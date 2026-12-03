// Pure tutorial selection rules with no registry import.
//
// The engine uses this module so importing the hook does not pull every step's
// copy into the entry chunk. Settings and tests keep using `logic.ts`, which
// supplies the full default step list.

import type { TutorialSectionId, TutorialStep, TutorialStepContext } from './types';

/** A step is presented only when its feature is shipped and the visitor may use it. */
export function isStepEligible(step: TutorialStep, context: TutorialStepContext): boolean {
  if (step.status !== 'available') return false;
  if (step.requires?.signedIn && !context.signedIn) return false;
  return Boolean(step.target || step.fallback === 'center');
}

/**
 * The ordered steps a run may present: the whole tour, or one section's steps.
 * Pending features and steps the visitor cannot use are filtered out, so a run
 * is never empty just because a declared step belongs to an unfinished feature.
 */
export function filterTutorialSteps(
  steps: TutorialStep[],
  section: TutorialSectionId | 'all' | undefined,
  context: TutorialStepContext,
): TutorialStep[] {
  return steps.filter(
    (step) =>
      (section === 'all' || !section || step.section === section) &&
      isStepEligible(step, context),
  );
}

/** CSS selector for a stable target identifier. */
export function tutorialTargetSelector(target: string): string {
  return `[data-tutorial="${target}"]`;
}
