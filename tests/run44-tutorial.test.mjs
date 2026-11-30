// Run 4.4 tutorial steps must fit Run 4.3C's central registry and point at
// elements that actually exist in the shell.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  RUN4_4_TUTORIAL_STEPS,
  RUN4_4_TUTORIAL_TARGETS,
  registerRun44TutorialSteps,
} from '../src/lib/tutorialSteps.ts';

const app = readFileSync('src/App.tsx', 'utf8');

test('every declared target is a real data-tutorial attribute', () => {
  for (const target of Object.values(RUN4_4_TUTORIAL_TARGETS)) {
    assert.ok(
      app.includes(`data-tutorial="${target}"`),
      `App.tsx is missing data-tutorial="${target}"`
    );
  }
});

test('steps carry the registry fields the central tutorial system requires', () => {
  for (const step of RUN4_4_TUTORIAL_STEPS) {
    assert.ok(step.id.startsWith('run4-4-'), step.id);
    assert.ok(step.feature.length > 0);
    assert.equal(step.section, 'library');
    assert.match(step.featureVersion, /^\d+\.\d+(\.\d+)?$/);
    assert.ok(step.instruction.length > 20);
    assert.ok(Object.values(RUN4_4_TUTORIAL_TARGETS).includes(step.target));
    assert.equal(step.status, 'available');
    assert.ok(step.fallback === 'skip' || step.fallback === 'center');
  }
});

test('the registrar hands the steps to the central registry without a second engine', () => {
  let received = null;
  registerRun44TutorialSteps((steps) => {
    received = steps;
  });
  assert.equal(received, RUN4_4_TUTORIAL_STEPS);
  assert.doesNotThrow(() => registerRun44TutorialSteps());
});
