// Startup wordmark guards.
//
// The owner reported mechanical pacing, generic lettering and stray white dots
// appearing before a stroke had started. These tests protect the three things
// that fixed it: one continuous custom-drawn word, slower curves than sweeps,
// and an ink reveal that cannot leave a cap behind.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const { outputFiles: [{ text }] } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents:
      "export { WORDMARK_STROKES, WORDMARK_WRITING_MS, WORDMARK_HOLD_MS, WORDMARK_FADE_MS, WORDMARK_STROKE_WIDTH, WORDMARK_VIEWBOX } from './src/lib/startupWordmark.ts';",
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const {
  WORDMARK_STROKES,
  WORDMARK_WRITING_MS,
  WORDMARK_HOLD_MS,
  WORDMARK_FADE_MS,
  WORDMARK_STROKE_WIDTH,
  WORDMARK_VIEWBOX,
} = await import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);

const component = readFileSync('src/components/StartupAnimation.tsx', 'utf8');
const css = readFileSync('src/index.css', 'utf8');
const lib = readFileSync('src/lib/startupWordmark.ts', 'utf8');

test('the word is written in 2-3 seconds, then held and cross-faded', () => {
  assert.ok(WORDMARK_WRITING_MS >= 2000, `writing is ${WORDMARK_WRITING_MS}ms`);
  assert.ok(WORDMARK_WRITING_MS <= 3000, `writing is ${WORDMARK_WRITING_MS}ms`);
  assert.ok(WORDMARK_HOLD_MS > 0 && WORDMARK_FADE_MS > 0);
});

test('no two strokes are drawn at the same time, and none can start early', () => {
  const ordered = [...WORDMARK_STROKES].sort((a, b) => a.delay - b.delay);
  for (let index = 1; index < ordered.length; index += 1) {
    const previous = ordered[index - 1];
    const current = ordered[index];
    assert.ok(
      current.delay >= previous.delay + previous.duration - 1,
      `${current.letter}/${current.part} overlaps ${previous.letter}/${previous.part}`,
    );
  }
  assert.equal(ordered[0].delay > 0, true, 'the first stroke does not start immediately');
});

test('simple sweeps run faster than the curves they connect', () => {
  const durations = WORDMARK_STROKES.map((stroke) => stroke.duration);
  const longest = Math.max(...durations);
  const shortest = Math.min(...durations);
  assert.ok(longest / shortest >= 2, 'pacing varies, rather than a constant-speed trace');
  // Every stroke carries its own easing curve, so speed changes inside a stroke.
  for (const stroke of WORDMARK_STROKES) {
    assert.match(stroke.easing, /^cubic-bezier\(/);
  }
});

test('the letterforms are custom geometry in the order G-e-e-g-l-e', () => {
  const letters = [...new Set(WORDMARK_STROKES.map((stroke) => stroke.letter))].join('');
  assert.equal(letters, 'Gegl');
  assert.equal(
    WORDMARK_STROKES.filter((stroke) => stroke.letter === 'e').length,
    4,
    'G, two e, g, l and a final e are all present as loops or bowls',
  );
  for (const stroke of WORDMARK_STROKES) {
    assert.match(stroke.d, /^M [\d.-]+ [\d.-]+ /, 'a stroke is a real path, not a font glyph');
  }
  assert.ok(
    !/font-family|@font-face/.test(component),
    'the startup wordmark must not fall back to a typed font',
  );
});

test('consecutive strokes meet, with exactly one documented pen lift', () => {
  const endOf = (d) => {
    const numbers = d.match(/-?\d+(?:\.\d+)?/g).map(Number);
    return [numbers.at(-2), numbers.at(-1)];
  };
  const startOf = (d) => {
    const numbers = d.match(/-?\d+(?:\.\d+)?/g).map(Number);
    return [numbers[0], numbers[1]];
  };
  const ordered = [...WORDMARK_STROKES].sort((a, b) => a.delay - b.delay);
  const lifts = [];
  for (let index = 1; index < ordered.length; index += 1) {
    const [ex, ey] = endOf(ordered[index - 1].d);
    const [sx, sy] = startOf(ordered[index].d);
    const gap = Math.hypot(ex - sx, ey - sy);
    if (gap > 6) lifts.push(`${ordered[index - 1].letter}/${ordered[index - 1].part} -> ${ordered[index].letter}/${ordered[index].part}`);
  }
  // A hand writing a cursive capital G lifts once, between the bar and the
  // first following letter. Anything else would look like teleporting ink.
  assert.deepEqual(lifts, ['G/bar -> e/loop']);
});

test('the ink reveal cannot leave a premature cap or dot', () => {
  // The visible stroke is clipped by a mask; only the mask animates, so a
  // rounded cap can never be painted ahead of the ink.
  assert.match(component, /<mask/, 'each stroke is revealed through a mask');
  assert.match(component, /strokeLinecap="butt"/, 'the mask uses butt caps');
  assert.match(component, /mask=\{`url\(#geegle-ink-\$\{index\}\)`\}/);
  // A 1/1 dash pattern shifted by a whole path length reappears in the second
  // half of the path; the gap must be longer than the dash.
  assert.match(component, /strokeDasharray: '1 2'/);
  assert.ok(!/strokeDasharray: 1,/.test(component));
  assert.match(css, /\.geegle-ink-mask\s*\{[^}]*stroke-dashoffset: 1/);
  assert.ok(!/geegle-wordmark-stroke/.test(css), 'the old opacity groups must not come back');
});

test('the startup screen is a solid gray field with white ink in every theme', () => {
  assert.match(component, /STARTUP_BACKGROUND = '#3a3a3a'/);
  assert.match(component, /STARTUP_INK = '#ffffff'/);
  assert.ok(!/linear-gradient|radial-gradient/.test(component), 'no gradient behind the word');
  assert.ok(!/backdropFilter|filter:/.test(component), 'no blur or filter on the startup screen');
  assert.match(component, /backgroundColor: STARTUP_BACKGROUND/);
  // Fixed, full screen and above the shell so nothing of the library shows.
  assert.match(component, /fixed inset-0 z-\[90\]/);
});

test('the wordmark stays large and readable at any width', () => {
  assert.match(component, /min\(/);
  assert.match(component, /84vw/);
  assert.ok(WORDMARK_STROKE_WIDTH >= 6, 'the ink is heavy enough to read at a distance');
  const [, , width, height] = WORDMARK_VIEWBOX.split(' ').map(Number);
  assert.ok(width > height, 'the viewBox is landscape, matching the word');
});

test('reduced motion shows the finished word instead of animating it', () => {
  const reduced = css.slice(css.indexOf('prefers-reduced-motion: reduce'));
  assert.match(reduced, /\.geegle-ink-mask\s*\{[^}]*animation: none/);
  assert.match(reduced, /\.geegle-ink-mask\s*\{[^}]*stroke-dashoffset: 0/);
});

test('the wordmark geometry is authored here, not imported from a font', () => {
  assert.ok(!/import .*font/i.test(lib));
  assert.match(lib, /This is an original cursive "Geegle", not a font/);
});
