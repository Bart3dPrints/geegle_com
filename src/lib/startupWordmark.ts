// Startup wordmark geometry and pen rhythm.
//
// This is an original cursive "Geegle", not a font: every letterform is drawn as
// vector strokes in the order a hand would write it, so the animation is real
// handwriting rather than typed text being revealed.
//
// The skeleton is deliberately regular: one x-height, one baseline, one italic
// slant. Each glyph is described upright and then slanted, which keeps the
// letterforms even while the connecting strokes still flow into one another.
//
// Pacing is per stroke, not per pixel: upstrokes and long sweeps run quickly,
// bowls and loops slow through their curves. Durations are in milliseconds so
// tests can guard both the total (~2.5s) and the ordering.

export type WordmarkStroke = {
  /** Glyph the stroke belongs to, for tests and the accessible label. */
  letter: 'G' | 'e' | 'g' | 'l';
  /** Which part of the glyph this stroke draws. */
  part: string;
  /** SVG path data. Consecutive strokes share their start/end point. */
  d: string;
  delay: number;
  duration: number;
  easing: string;
};

/** Long sweeps and upstrokes: the pen settles, speeds through, eases out. */
const SWEEP = 'cubic-bezier(0.4, 0.05, 0.24, 1)';
/** Bowls and loops: slower around the tight turns. */
const LOOP = 'cubic-bezier(0.46, 0.08, 0.3, 0.96)';
/** Descenders: gravity takes over, then the hook slows. */
const TAIL = 'cubic-bezier(0.5, 0.04, 0.26, 1)';
/** The short bar inside the G. */
const BAR = 'cubic-bezier(0.55, 0.06, 0.5, 0.95)';

const BASELINE = 170;
/** Italic slant: horizontal offset grows with height above the baseline. */
const SLANT = 0.16;

type Point = readonly [number, number];

/** Slants an upright point so every glyph leans by the same angle. */
function at([x, y]: Point, originX = 0): string {
  const lean = (BASELINE - y) * SLANT;
  return `${round(x + lean + originX)} ${round(y)}`;
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

/** Builds a path from an explicit anchor list, as cubic segments in groups. */
function curve(start: Point, originX: number, segments: Point[][], absoluteStart = false): string {
  // An entry point comes from the previous stroke, so it is already absolute.
  const parts = [absoluteStart ? `M ${start[0]} ${start[1]}` : `M ${at(start, originX)}`];
  for (const [controlA, controlB, end] of segments) {
    parts.push(
      `C ${at(controlA, originX)} ${at(controlB, originX)} ${at(end, originX)}`,
    );
  }
  return parts.join(' ');
}

/**
 * A handwritten "e": a horizontal crossbar drawn first, then an arch that
 * rises from it, curves over the top and falls to the lower right, leaving the
 * bowl open where it meets the bar. A closed loop with a line through it reads
 * as an "o" (or a theta); the open lower-right aperture plus the protruding
 * crossbar is what makes it an "e".
 */
function eStroke(originX: number, entry?: Point): string {
  const cx = 18;
  return curve(entry ?? [cx - 12, 150], originX, [
    // Crossbar: left of the bowl to well right of it, at x-height.
    [[cx + 4, 142], [cx + 14, 138], [cx + 24, 136]],
    // Arch: up and over the top.
    [[cx + 30, 128], [cx + 22, 114], [cx + 6, 110]],
    // Down the left side of the bowl.
    [[cx - 8, 107], [cx - 17, 118], [cx - 15, 132]],
    // Close toward the bar but stop short: the aperture stays open.
    [[cx - 14, 146], [cx - 6, 156], [cx + 8, 152]],
  ], Boolean(entry));
}

/**
 * A cursive "g": a closed round bowl at x-height, then a descender that drops
 * well below the baseline and hooks left. The closed bowl is what separates it
 * from the "e" (whose crossbar and open lower-right aperture stay distinct even
 * at small sizes); the descender is what separates it from an "o". Two strokes,
 * like a hand.
 */
function gBowlStroke(originX: number, entry?: Point): string {
  const cx = 18;
  const ligature: Point[][] = entry ? [[[cx - 15, 144], [cx - 13, 150], [cx - 8, 152]]] : [];
  return curve(entry ?? [cx - 8, 152], originX, [
    ...ligature,
    // Up the left side of the bowl.
    [[cx - 16, 142], [cx - 12, 118], [cx + 2, 108]],
    // Over the top and down the right, closing the bowl.
    [[cx + 14, 100], [cx + 26, 112], [cx + 26, 130]],
    [[cx + 26, 150], [cx + 10, 162], [cx - 4, 158]],
    [[cx - 16, 154], [cx - 20, 136], [cx - 10, 122]],
    // Exit up and right, where the descender takes over.
    [[cx - 2, 112], [cx + 10, 112], [cx + 16, 120]],
  ], Boolean(entry));
}

function gTailStroke(originX: number, entry?: Point): string {
  const cx = 18;
  return curve(entry ?? [cx + 16, 120], originX, [
    // Down the right side, past the baseline.
    [[cx + 24, 142], [cx + 26, 162], [cx + 26, 178]],
    // Around the bottom of the descender.
    [[cx + 26, 196], [cx + 18, 208], [cx + 6, 208]],
    // Hook left and up: the pen never closes this loop.
    [[cx - 6, 208], [cx - 14, 200], [cx - 12, 190]],
  ], Boolean(entry));
}

/**
 * A cursive "l": a tall loop above the x-height that crosses itself, then a
 * straight fall to the baseline with a small exit flick.
 */
function lStroke(originX: number, entry?: Point): string {
  const ligature: Point[][] = entry
    ? [[[-8, BASELINE - 14], [-2, BASELINE - 4], [0, BASELINE]]]
    : [];
  return curve(entry ?? [0, BASELINE], originX, [
    ...ligature,
    [[2, 142], [2, 116], [4, 92]],
    [[6, 70], [16, 62], [21, 74]],
    [[27, 92], [17, 124], [13, 146]],
    [[11, 160], [15, 168], [24, 170]],
  ], Boolean(entry));
}

/** The capital G: an open bowl whose terminal rises into the bar. */
const G_BOWL = curve([150, 72], 0, [
  [[128, 50], [86, 54], [66, 88]],
  [[48, 122], [60, 158], [94, 170]],
  [[118, 178], [142, 168], [152, 148]],
]);

/** The G bar is drawn from the bowl's own terminal inwards, so it cannot read
 * as a C: the pen lifts only after the bar, never inside the bowl. */
const G_BAR = curve([152, 148], 0, [
  [[157, 136], [154, 126], [146, 121]],
  [[132, 115], [116, 116], [104, 121]],
]);

export const WORDMARK_STROKES: WordmarkStroke[] = [
  { letter: 'G', part: 'bowl', d: G_BOWL, delay: 40, duration: 430, easing: SWEEP },
  { letter: 'G', part: 'bar', d: G_BAR, delay: 490, duration: 100, easing: BAR },
  // Each following stroke starts where the previous one finished, including a
  // short ligature, so the pen never jumps between letters.
  { letter: 'e', part: 'loop', d: eStroke(150), delay: 610, duration: 300, easing: LOOP },
  { letter: 'e', part: 'loop', d: eStroke(215, [178.9, 152]), delay: 930, duration: 300, easing: LOOP },
  { letter: 'g', part: 'bowl', d: gBowlStroke(280, [243.5, 152]), delay: 1250, duration: 280, easing: LOOP },
  { letter: 'g', part: 'tail', d: gTailStroke(280, [322, 120]), delay: 1540, duration: 260, easing: TAIL },
  { letter: 'l', part: 'loop', d: lStroke(340, [282.8, 190]), delay: 1820, duration: 340, easing: SWEEP },
  { letter: 'e', part: 'loop', d: eStroke(385, [364, 170]), delay: 2180, duration: 300, easing: LOOP },
  {
    letter: 'e',
    part: 'flourish',
    d: curve([414, 152], 0, [
      [[426, 150], [438, 145], [450, 137]],
    ], true),
    delay: 2490,
    duration: 150,
    easing: BAR,
  },
];

/** Writing finishes on the last stroke's end. */
export const WORDMARK_WRITING_MS = Math.max(
  ...WORDMARK_STROKES.map((stroke) => stroke.delay + stroke.duration),
);

/** The finished word is held before the startup screen fades. */
export const WORDMARK_HOLD_MS = 420;

/** Cross-fade to the library. */
export const WORDMARK_FADE_MS = 460;
/** Ink weight in the viewBox. */
export const WORDMARK_STROKE_WIDTH = 7;

/**
 * The strokes span roughly x=50..425, y=60..210; the viewBox frames them with
 * room for the round caps and keeps the word centred on any screen.
 */
export const WORDMARK_VIEWBOX = '30 30 510 205';

/** Rendered width: large, but never wider than the viewport. */
export const WORDMARK_WIDTH_PX = 760;
