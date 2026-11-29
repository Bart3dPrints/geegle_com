// Pure tutorial rules shared by the engine, the Settings tab and the tests.
// No DOM and no React here, so every decision is unit-testable.

import { TUTORIAL_SECTIONS, TUTORIAL_STEPS } from './registry';
import type {
  TutorialProgress,
  TutorialSectionId,
  TutorialSectionProgress,
  TutorialStep,
  TutorialStepContext,
} from './types';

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
export function selectTutorialSteps(
  section: TutorialSectionId | 'all' | undefined,
  context: TutorialStepContext,
  steps: TutorialStep[] = TUTORIAL_STEPS,
): TutorialStep[] {
  return steps.filter(
    (step) =>
      (section === 'all' || !section || step.section === section) &&
      isStepEligible(step, context),
  );
}

export type TutorialNavigationAction = 'back' | 'next' | 'finish';

/**
 * The exact navigation arrangement required for every step of every run:
 * - first: Skip on the left, Next on the right (no Back);
 * - middle: Skip on the left, Back and Next on the right;
 * - last: Skip on the left, Back and Finish on the right.
 */
export function tutorialNavigation(
  index: number,
  total: number,
): { skip: true; right: TutorialNavigationAction[] } {
  if (total <= 0) return { skip: true, right: [] };
  const first = index <= 0;
  const last = index >= total - 1;
  if (first && last) return { skip: true, right: ['finish'] };
  if (first) return { skip: true, right: ['next'] };
  if (last) return { skip: true, right: ['back', 'finish'] };
  return { skip: true, right: ['back', 'next'] };
}

/** Completion is tracked per feature and feature version, not per visit. */
export function isStepComplete(progress: TutorialProgress, step: TutorialStep): boolean {
  return progress[step.feature] === step.featureVersion;
}

export function stepProgress(
  progress: TutorialProgress,
  context: TutorialStepContext,
  steps: TutorialStep[] = TUTORIAL_STEPS,
): { completed: number; total: number } {
  const eligible = selectTutorialSteps('all', context, steps);
  return {
    completed: eligible.filter((step) => isStepComplete(progress, step)).length,
    total: eligible.length,
  };
}

export function tutorialSectionProgress(
  progress: TutorialProgress,
  context: TutorialStepContext,
  steps: TutorialStep[] = TUTORIAL_STEPS,
): TutorialSectionProgress[] {
  return TUTORIAL_SECTIONS.map((section) => {
    const eligible = selectTutorialSteps(section.id, context, steps);
    const completed = eligible.filter((step) => isStepComplete(progress, step)).length;
    return {
      id: section.id,
      label: section.label,
      completed,
      total: eligible.length,
      done: eligible.length > 0 && completed === eligible.length,
    };
  });
}

/** CSS selector for a stable target identifier. */
export function tutorialTargetSelector(target: string): string {
  return `[data-tutorial="${target}"]`;
}

export function clampToViewport(
  value: number,
  size: number,
  viewport: number,
  margin = 12,
): number {
  if (size + margin * 2 >= viewport) return margin;
  return Math.max(margin, Math.min(value, viewport - size - margin));
}
