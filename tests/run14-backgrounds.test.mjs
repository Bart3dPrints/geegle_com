// Run 14 interactive background contracts: the secondary colour, the two-colour
// renderer, the HEX controls, the single canvas/loop and cleanup.
//
// Rendering is exercised by scripts/qa/run10d-backgrounds.mjs in a real browser.
// These checks pin the settings contract so a stored row, the preview and the
// library cannot drift apart.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_INTERACTIVE_BACKGROUND,
  INTERACTIVE_BACKGROUND_PRESETS,
  parseInteractiveBackground,
} from '../src/lib/interactiveBackground.ts';

const renderer = readFileSync('src/lib/backgroundRenderer.ts', 'utf8');
const component = readFileSync('src/components/InteractiveBackground.tsx', 'utf8');
const settings = readFileSync('src/components/settings/InteractiveBackgroundSettings.tsx', 'utf8');

test('the secondary colour is a validated, clamped setting', () => {
  const parsed = parseInteractiveBackground({ enabled: true, secondary: '#38bdf8' });
  assert.equal(parsed.secondary, '#38bdf8');
  for (const bad of ['red', '#abc', '36bdf8', 123, null, '#12345g']) {
    assert.equal(
      parseInteractiveBackground({ secondary: bad }).secondary,
      DEFAULT_INTERACTIVE_BACKGROUND.secondary,
      `secondary ${String(bad)} must fall back`,
    );
  }
  // Older rows without the field keep working and get the default.
  assert.equal(parseInteractiveBackground({}).secondary, DEFAULT_INTERACTIVE_BACKGROUND.secondary);
});

test('primary and secondary are distinct defaults', () => {
  assert.notEqual(
    DEFAULT_INTERACTIVE_BACKGROUND.accent,
    DEFAULT_INTERACTIVE_BACKGROUND.secondary,
  );
});

test('every preset reads the secondary colour', () => {
  assert.ok(renderer.includes('secondary: string'), 'render options need secondary');
  assert.ok(renderer.includes('private secondary(alpha: number)'), 'secondary needs a cache');
  // Each drawing routine must use the secondary ink, not just the settings UI.
  for (const method of ['drawParticles', 'drawAurora', 'drawContour', 'drawGrid', 'drawStarfield', 'drawStatic']) {
    const start = renderer.indexOf(`private ${method}(`);
    assert.ok(start > 0, `${method} must exist`);
    const end = renderer.indexOf('\n  private ', start + 1);
    const body = renderer.slice(start, end === -1 ? undefined : end);
    assert.ok(body.includes('this.secondary('), `${method} must use the secondary colour`);
  }
});

test('a missing secondary from an older caller is safe', () => {
  assert.ok(renderer.includes("typeof options.secondary === 'string'"));
});

test('switching presets releases the previous geometry and unmount disposes', () => {
  assert.ok(renderer.includes('dispose(): void'));
  assert.ok(component.includes('scene.dispose()'));
  assert.ok(renderer.includes('this.particles = []'));
  assert.ok(renderer.includes('this.stars = []'));
});

test('the component owns one canvas and one animation loop', () => {
  assert.equal((component.match(/new BackgroundScene\(/g) ?? []).length, 1);
  assert.equal((component.match(/<canvas/g) ?? []).length, 1);
  // Exactly one frame handle and one scheduler. `tick` re-schedules itself and
  // `start` schedules the first frame; both write the same single ref.
  assert.equal((component.match(/const frameRef = useRef<number \| null>\(null\);/g) ?? []).length, 1);
  assert.ok(component.includes('cancelAnimationFrame'));
  assert.ok(component.includes("document.addEventListener('visibilitychange'"));
  assert.ok(component.includes('ResizeObserver'));
});

test('the settings expose primary and secondary HEX controls and a reset', () => {
  assert.ok(settings.includes('label="Primary"'));
  assert.ok(settings.includes('label="Secondary"'));
  assert.ok(settings.includes('HEX colour'));
  assert.ok(settings.includes("type=\"text\""));
  assert.ok(settings.includes('Reset to defaults'));
  assert.ok(settings.includes('patch({ secondary })'));
  assert.ok(settings.includes('patch({ accent })'));
  // A custom background must never rewrite card styling: only the interactive
  // settings object is patched here.
  assert.ok(!settings.includes('applyDraft({ card'));
  assert.ok(!settings.includes('applyDraft({ theme'));
});

test('the six presets are unchanged', () => {
  assert.deepEqual(
    INTERACTIVE_BACKGROUND_PRESETS.map((preset) => preset.id),
    ['particles', 'aurora', 'contour', 'grid', 'starfield', 'static'],
  );
});
