// Startup wordmark: handwriting rhythm and legibility contract.
//
// The wordmark is drawn stroke by stroke. These guards keep the sequence
// continuous (no letter popping in all at once), naturally paced (different
// easing per stroke, pauses between letters), sized up from the previous
// version, and short enough to stay an opening rather than a wait.

import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const { outputFiles: [{ text }] } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `export * from './src/lib/startupWordmark.ts';`,
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const mark = await import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);

const { WORDMARK_STROKES, WORDMARK_HOLD_MS, WORDMARK_FADE_MS, WORDMARK_WIDTH_PX } = mark;

const strokeEnd = (s) => s.delay + s.duration;
const writingEndsAt = () => Math.max(...WORDMARK_STROKES.map(strokeEnd));
// Letters in the order their first stroke is drawn ("e" appears three times).
const letters = () =>
  [...WORDMARK_STROKES]
    .sort((a, b) => a.delay - b.delay)
    .map((s) => s.letter)
    .filter((letter, index, all) => all.indexOf(letter) === index);

// One entry per written letter occurrence (three separate "e"s).
const letterGroups = () => {
  const groups = [];
  for (const stroke of [...WORDMARK_STROKES].sort((a, b) => a.delay - b.delay)) {
    const last = groups.at(-1);
    const sameLetter = last && last.letter === stroke.letter;
    // A repeated first part (e.g. the second "e" bar) starts a new letter.
    const repeatsFirstPart = sameLetter && last.strokes[0].part === stroke.part;
    if (sameLetter && !repeatsFirstPart) last.strokes.push(stroke);
    else groups.push({ letter: stroke.letter, strokes: [stroke] });
  }
  return groups;
};

test('the wordmark writes all six letters from separate strokes', () => {
  assert.deepEqual(letters(), ['G', 'e', 'g', 'l']);
  assert.equal(WORDMARK_STROKES.filter((s) => s.letter === 'e').length, 6, 'three e letters, two strokes each');
  assert.ok(WORDMARK_STROKES.length >= 11, 'each curve and bar is its own pen stroke');
  for (const stroke of WORDMARK_STROKES) {
    assert.match(stroke.d, /^M [-\d.]+ [-\d.]+/, `${stroke.letter}/${stroke.part}: a real SVG path`);
    assert.ok(!stroke.d.includes('NaN'), `${stroke.letter}/${stroke.part}: no broken coordinates`);
    assert.ok(stroke.duration >= 80, `${stroke.letter}/${stroke.part}: not a flicker`);
    assert.ok(stroke.duration <= 700, `${stroke.letter}/${stroke.part}: not a crawl`);
  }
});

test('the sequence is continuous, left to right, with pauses between letters', () => {
  const ordered = [...WORDMARK_STROKES].sort((a, b) => a.delay - b.delay);
  const starts = ordered.map((s) => s.delay);
  assert.equal(new Set(starts).size, starts.length, 'no two strokes start together');

  const groups = letterGroups();
  assert.deepEqual(
    groups.map((g) => g.letter),
    ['G', 'e', 'e', 'g', 'l', 'e'],
    'six letters in writing order',
  );

  // Each letter starts after the previous one has finished, so nothing pops in
  // at the same time and the motion reads as one hand moving along.
  for (let i = 1; i < groups.length; i += 1) {
    const previousEnd = Math.max(...groups[i - 1].strokes.map(strokeEnd));
    const currentStart = Math.min(...groups[i].strokes.map((s) => s.delay));
    const gap = currentStart - previousEnd;
    assert.ok(gap >= 30 && gap <= 220, `${groups[i - 1].letter} → ${groups[i].letter}: pause ${gap}ms`);
  }
});

test('pen speed changes through curves instead of running at one constant speed', () => {
  const easings = new Set(WORDMARK_STROKES.map((s) => s.easing));
  assert.ok(easings.size >= 3, 'several distinct custom easings');
  for (const easing of easings) {
    assert.match(
      easing,
      /^cubic-bezier\((?:0?\.\d+|0|1), (?:0?\.\d+|0|1), (?:0?\.\d+|0|1), (?:0?\.\d+|0|1)\)$/,
      `custom easing, got ${easing}`,
    );
  }
  const durations = new Set(WORDMARK_STROKES.map((s) => s.duration));
  assert.ok(durations.size >= 4, 'long strokes and short bars do not share one duration');
});

test('the opening writes for about two to three seconds, then holds and fades', () => {
  const writing = writingEndsAt();
  assert.ok(writing >= 2200 && writing <= 3000, `writing ends at ${writing}ms`);
  assert.ok(WORDMARK_HOLD_MS >= 200, 'the finished word is held long enough to read');
  assert.ok(WORDMARK_FADE_MS >= 300, 'the fade is not a blink');
  assert.ok(writing + WORDMARK_HOLD_MS + WORDMARK_FADE_MS <= 4200, 'the whole opening stays brisk');
});

test('the wordmark grew by roughly a quarter and still scales down', () => {
  const ratio = WORDMARK_WIDTH_PX / 560;
  assert.ok(ratio >= 1.2 && ratio <= 1.25, `size ratio ${ratio.toFixed(3)}`);
});
