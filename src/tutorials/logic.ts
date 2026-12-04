// Pure tutorial rules shared by the engine, the Settings tab and the tests.
// No DOM and no React here, so every decision is unit-testable.

import { TUTORIAL_SECTIONS, TUTORIAL_STEPS } from './registry';
import { filterTutorialSteps } from './select';
import type {
  TutorialProgress,
  TutorialSectionId,
  TutorialSectionProgress,
  TutorialStep,
  TutorialStepContext,
} from './types';

// The pure selection rules live in `select.ts`, which does not import the step
// registry. The tutorial engine loads that registry only when a run starts, so
// the step copy stays out of the entry bundle; this module keeps the default
// step list for Settings and the unit tests.
export { filterTutorialSteps, isStepEligible, tutorialTargetSelector } from './select';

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
  return filterTutorialSteps(steps, section, context);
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

export function clampToViewport(
  value: number,
  size: number,
  viewport: number,
  margin = 12,
): number {
  if (size + margin * 2 >= viewport) return margin;
  return Math.max(margin, Math.min(value, viewport - size - margin));
}
