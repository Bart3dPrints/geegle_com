// Startup wordmark geometry and pen rhythm.
//
// One handwritten "Geegle", split into the individual strokes a person would
// actually draw. Each stroke has its own delay, duration and easing: long
// sweeps accelerate through the middle, bars leave the pen quickly, curves
// settle, and each letter waits for a short pen-lift before the next one.
// Keeping the numbers here (instead of in the component) lets tests guard the
// pacing without rendering React.

export type WordmarkStroke = {
  letter: 'G' | 'e' | 'g' | 'l';
  part: string;
  d: string;
  delay: number;
  duration: number;
  easing: string;
};

/** Long sweeps: slower start as the pen settles, quick middle, eased finish. */
const GLIDE = 'cubic-bezier(0.42, 0.02, 0.26, 1)';
/** Crossbars and joins: the pen moves briskly and lifts. */
const BAR = 'cubic-bezier(0.58, 0.02, 0.86, 0.42)';
/** Bowls and loops: slow around the tight turns, faster across the belly. */
const BOWL = 'cubic-bezier(0.46, 0.06, 0.3, 0.96)';
/** Descenders and tails: gravity takes over, then the hook slows. */
const TAIL = 'cubic-bezier(0.52, 0.01, 0.22, 1)';
/** A single quick downstroke. */
const DROP = 'cubic-bezier(0.6, 0.02, 0.3, 1)';

// Baseline 147, x-height top 104, capital top 58, descender 190.
export const WORDMARK_STROKES: WordmarkStroke[] = [
  // G — bowl first, then the crossbar into the centre.
  {
    letter: 'G',
    part: 'bowl',
    d: 'M 157 79 C 141 61 107 57 87 75 C 65 95 65 127 85 141 C 105 153 137 147 151 127',
    delay: 60,
    duration: 470,
    easing: GLIDE,
  },
  { letter: 'G', part: 'bar', d: 'M 151 109 L 115 109', delay: 540, duration: 105, easing: BAR },

  // e — the bar, then the open bowl beneath it.
  {
    letter: 'e',
    part: 'bar',
    d: 'M 188 106 L 236 106',
    delay: 715,
    duration: 100,
    easing: BAR,
  },
  {
    letter: 'e',
    part: 'bowl',
    d: 'M 236 106 C 240 97 229 91 216 94 C 201 99 195 114 202 128 C 210 143 228 145 241 134',
    delay: 825,
    duration: 250,
    easing: BOWL,
  },

  // e
  {
    letter: 'e',
    part: 'bar',
    d: 'M 272 106 L 320 106',
    delay: 1145,
    duration: 100,
    easing: BAR,
  },
  {
    letter: 'e',
    part: 'bowl',
    d: 'M 320 106 C 324 97 313 91 300 94 C 285 99 279 114 286 128 C 294 143 312 145 325 134',
    delay: 1255,
    duration: 250,
    easing: BOWL,
  },

  // g — the bowl lifts into a stem that falls below the baseline.
  {
    letter: 'g',
    part: 'bowl',
    d: 'M 415 113 C 401 95 375 97 367 115 C 359 134 377 148 396 140 C 405 136 411 129 413 121',
    delay: 1585,
    duration: 280,
    easing: BOWL,
  },
  {
    letter: 'g',
    part: 'tail',
    d: 'M 413 101 L 409 157 C 405 181 385 191 365 183',
    delay: 1880,
    duration: 270,
    easing: TAIL,
  },

  // l — one tall downstroke with a small exit flick.
  {
    letter: 'l',
    part: 'stem',
    d: 'M 481 63 C 475 95 471 124 473 143 C 475 153 482 155 489 147',
    delay: 2225,
    duration: 240,
    easing: DROP,
  },

  // e
  {
    letter: 'e',
    part: 'bar',
    d: 'M 518 106 L 566 106',
    delay: 2540,
    duration: 100,
    easing: BAR,
  },
  {
    letter: 'e',
    part: 'bowl',
    d: 'M 566 106 C 570 97 559 91 546 94 C 531 99 525 114 532 128 C 540 143 558 145 571 134',
    delay: 2650,
    duration: 250,
    easing: BOWL,
  },
];

/** The finished word stays put long enough to be read. */
export const WORDMARK_HOLD_MS = 280;
/** Then it fades out while the library is revealed. */
export const WORDMARK_FADE_MS = 420;

/** Display width in CSS pixels; ~23% larger than the first version's 560px. */
export const WORDMARK_WIDTH_PX = 690;

export const WORDMARK_WRITING_MS = Math.max(
  ...WORDMARK_STROKES.map((stroke) => stroke.delay + stroke.duration),
);
