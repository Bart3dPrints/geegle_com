// Run 10D appearance contracts: the six background presets, their validated
// settings, the three neutral themes, and the tutorial steps that are now live.
//
// These are pure checks. The rendering itself is exercised in a real browser by
// scripts/qa/run10d-audit.mjs; a unit test cannot see a canvas.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  DEFAULT_INTERACTIVE_BACKGROUND,
  INTERACTIVE_BACKGROUND_PRESETS,
  parseInteractiveBackground,
  presetInfo,
} from '../src/lib/interactiveBackground.ts';
import { resolveTheme, THEME_PRESETS } from '../src/theme/palette.ts';
import { TUTORIAL_STEPS } from '../src/tutorials/registry.ts';

function sourceFiles(directory) {
  const out = [];
  for (const name of readdirSync(directory)) {
    const path = join(directory, name);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (/\.(ts|tsx)$/.test(name)) out.push(path);
  }
  return out;
}

const source = sourceFiles('src')
  .map((path) => readFileSync(path, 'utf8'))
  .join('\n');
// Two attributes carry tutorial anchors: the DOM attribute and the `dataTutorial`
// prop that GameCard and LibraryToolbar forward. Two more are generated from a
// tab list rather than written literally; those are expanded only when the
// template itself is present, so the check cannot silently pass after a rename.
const declaredTargets = new Set([
  ...[...source.matchAll(/data-tutorial="([a-z0-9-]+)"/g)].map((match) => match[1]),
  ...[...source.matchAll(/dataTutorial="([a-z0-9-]+)"/g)].map((match) => match[1]),
  ...(source.includes('data-tutorial={`nav-${t}`}') ? ['nav-games', 'nav-apps', 'nav-friends', 'nav-chat'] : []),
  ...(source.includes('data-tutorial={`settings-tab-${entry.key}`}')
    ? ['settings-tab-appearance', 'settings-tab-changelog', 'settings-tab-tutorial']
    : []),
  ...(source.includes("'game-card'") ? ['game-card'] : []),
  ...(source.includes("'app-card'") ? ['app-card'] : []),
]);

test('the six background presets are preserved with stable ids and names', () => {
  assert.deepEqual(
    INTERACTIVE_BACKGROUND_PRESETS.map((preset) => preset.id),
    ['particles', 'aurora', 'contour', 'grid', 'starfield', 'static'],
  );
  assert.deepEqual(
    INTERACTIVE_BACKGROUND_PRESETS.map((preset) => preset.name),
    ['Particle Network', 'Aurora', 'Contour Waves', 'Interactive Grid', 'Starfield', 'Static'],
  );
  assert.equal(INTERACTIVE_BACKGROUND_PRESETS.filter((preset) => !preset.animated).length, 1);
  assert.equal(presetInfo('static').animated, false);
  assert.equal(presetInfo('particles').interactive, true);
  assert.equal(presetInfo('aurora').interactive, false);
});

test('density is a real setting for every preset, including the still one', () => {
  for (const preset of INTERACTIVE_BACKGROUND_PRESETS) {
    const settings = parseInteractiveBackground({ enabled: true, preset: preset.id, density: 0.9 });
    assert.equal(settings.density, 0.9, preset.id);
  }
  // The static pattern's pitch is density-driven even though it never animates.
  assert.equal(presetInfo('static').animated, false);
  assert.ok(source.includes('const spacing = 34 - density * 12'), 'static density must reach the renderer');
});

test('stored background settings are clamped and unknown presets fall back', () => {
  const parsed = parseInteractiveBackground({
    enabled: true,
    preset: 'not-a-preset',
    intensity: 9,
    speed: -4,
    density: 42,
    opacity: 0,
    accent: 'red',
    background: '#123456',
  });
  assert.equal(parsed.preset, DEFAULT_INTERACTIVE_BACKGROUND.preset);
  assert.equal(parsed.intensity, 1);
  assert.equal(parsed.speed, 0.1);
  assert.equal(parsed.density, 1);
  assert.equal(parsed.opacity, 0.05);
  assert.equal(parsed.accent, DEFAULT_INTERACTIVE_BACKGROUND.accent);
  assert.equal(parsed.background, '#123456');
});

test('every animated preset reads speed and density in the renderer', () => {
  const renderer = readFileSync('src/lib/backgroundRenderer.ts', 'utf8');
  for (const preset of INTERACTIVE_BACKGROUND_PRESETS) {
    assert.ok(renderer.includes(`case '${preset.id}':`), `missing renderer case for ${preset.id}`);
  }
  assert.ok(renderer.includes('this.options.speed'), 'speed must be applied');
  assert.ok(renderer.includes('this.options.density'), 'density must be applied');
  assert.ok(renderer.includes("this.options.preset === 'particles'"), 'density must resize particles');
  assert.ok(renderer.includes("this.options.preset === 'starfield'"), 'density must resize stars');
});

test('the 22 themes include three distinct neutral surfaces', () => {
  assert.equal(THEME_PRESETS.length, 22);
  const ids = new Set(THEME_PRESETS.map((preset) => preset.id));
  for (const id of ['gray', 'white', 'black']) assert.ok(ids.has(id), id);

  for (const dark of [false, true]) {
    const gray = resolveTheme('gray', dark);
    const white = resolveTheme('white', dark);
    const black = resolveTheme('black', dark);
    assert.notEqual(gray.bg, white.bg, `gray/white background must differ (${dark ? 'dark' : 'light'})`);
    assert.notEqual(black.bg, white.bg, `black/white background must differ (${dark ? 'dark' : 'light'})`);
    assert.notEqual(black.bg, gray.bg, `black/gray background must differ (${dark ? 'dark' : 'light'})`);
  }
  // True black is the darkest surface in dark mode; Gray sits above it.
  const grayDark = resolveTheme('gray', true);
  const blackDark = resolveTheme('black', true);
  assert.ok(blackDark.bg !== grayDark.bg);
});

test('no library tutorial step is still pending, and every target exists', () => {
  const library = TUTORIAL_STEPS.filter((step) => step.section === 'library');
  assert.ok(library.length >= 19, `expected the full library tour, saw ${library.length}`);
  const pending = library.filter((step) => step.status !== 'available');
  assert.deepEqual(pending.map((step) => step.id), [], 'library steps must not be held back');
  for (const step of library) {
    assert.ok(step.instruction.length > 20, `${step.id} needs a real instruction`);
    assert.ok(step.target, `${step.id} needs a target`);
    assert.ok(declaredTargets.has(step.target), `${step.id} targets a missing element: ${step.target}`);
  }
});

test('every available tutorial target in every section exists in the interface', () => {
  const missing = TUTORIAL_STEPS
    .filter((step) => step.status === 'available' && step.target)
    .filter((step) => !declaredTargets.has(step.target))
    .map((step) => `${step.id} -> ${step.target}`);
  assert.deepEqual(missing, []);
});
