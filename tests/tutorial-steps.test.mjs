// Tutorial steps for Run 5's player/save features. Run 4.3C owns presentation;
// this test protects the contract: unique ids, real anchors and useful copy.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const { outputFiles: [{ text }] } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: "export * from './src/lib/tutorialSteps.ts';",
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const { TUTORIAL_STEPS, tutorialStep } = await import(
  `data:text/javascript;base64,${Buffer.from(text).toString('base64')}`
);

test('every required save and player topic has a tutorial step', () => {
  const ids = TUTORIAL_STEPS.map((step) => step.id);
  for (const required of [
    'launch-game',
    'cloud-save',
    'save-sync',
    'reset-game',
    'restore-save',
    'recover-error',
  ]) {
    assert.ok(ids.includes(required), `missing tutorial step ${required}`);
  }
  assert.equal(new Set(ids).size, ids.length);
});

test('each step has player-visible copy and a stable anchor', () => {
  for (const step of TUTORIAL_STEPS) {
    assert.match(step.anchor, /^data-tutorial="[a-z0-9-]+"$/);
    assert.ok(step.title.length > 2);
    assert.ok(step.body.length > 10);
    assert.ok(!/run \d|agent|TODO/i.test(step.body), 'public copy must not mention development process');
  }
});

test('lookup by id returns the step and rejects unknown ids', () => {
  assert.equal(tutorialStep('reset-game')?.anchor, 'data-tutorial="reset-game"');
  assert.equal(tutorialStep('not-a-step'), null);
});
