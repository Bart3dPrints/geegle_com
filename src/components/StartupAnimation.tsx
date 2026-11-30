// Handwritten Geegle wordmark.
//
// The geometry and pen rhythm live in `src/lib/startupWordmark.ts`: one
// continuous cursive word, written stroke by stroke in the order a hand would
// draw it. Each stroke starts where the previous one ended, so the motion reads
// as a single left-to-right gesture with no simultaneous letter drawing.
//
// Each stroke is revealed by its own mask. The mask path is drawn with butt
// caps, so a stroke that has not started yet renders nothing at all: a rounded
// pen cap can never appear ahead of the ink as a stray white dot. The visible
// stroke keeps its round caps and joins, and is clipped to the moving mask.
//
// The screen is deliberately independent of the site theme: a solid medium-dark
// gray field and pure white ink, no wallpaper, gradient or blur showing through.

import { useEffect, useState } from 'react';
import {
  WORDMARK_FADE_MS,
  WORDMARK_HOLD_MS,
  WORDMARK_STROKES,
  WORDMARK_STROKE_WIDTH,
  WORDMARK_VIEWBOX,
  WORDMARK_WIDTH_PX,
  WORDMARK_WRITING_MS,
} from '../lib/startupWordmark';

/** Solid medium-dark gray; 14.7:1 against the white wordmark. */
export const STARTUP_BACKGROUND = '#3a3a3a';
/** Pure white ink in every theme. */
export const STARTUP_INK = '#ffffff';

export function StartupAnimation({ onDone }: { onDone: () => void }) {
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    const fadeAt = window.setTimeout(() => setLeaving(true), WORDMARK_WRITING_MS + WORDMARK_HOLD_MS);
    const doneAt = window.setTimeout(onDone, WORDMARK_WRITING_MS + WORDMARK_HOLD_MS + WORDMARK_FADE_MS);
    return () => {
      window.clearTimeout(fadeAt);
      window.clearTimeout(doneAt);
    };
  }, [onDone]);

  return (
    <div
      className={`fixed inset-0 z-[90] flex items-center justify-center transition-opacity ease-in ${
        leaving ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
      style={{ transitionDuration: `${WORDMARK_FADE_MS}ms`, backgroundColor: STARTUP_BACKGROUND }}
      data-startup-animation=""
      data-startup-background={STARTUP_BACKGROUND}
    >
      <p className="sr-only" role="status">
        Geegle is opening.
      </p>
      <svg
        viewBox={WORDMARK_VIEWBOX}
        role="img"
        aria-label="Geegle"
        className="block overflow-visible"
        style={{ width: `min(${WORDMARK_WIDTH_PX}px, 84vw)` }}
      >
        <defs>
          {WORDMARK_STROKES.map((stroke, index) => (
            <mask
              key={`ink-${index}`}
              id={`geegle-ink-${index}`}
              maskUnits="userSpaceOnUse"
              x="0"
              y="0"
              width="560"
              height="260"
            >
              {/* Butt caps: an unstarted stroke draws literally nothing. */}
              <path
                d={stroke.d}
                fill="none"
                stroke="#ffffff"
                strokeWidth={WORDMARK_STROKE_WIDTH}
                strokeLinecap="butt"
                strokeLinejoin="round"
                pathLength={1}
                className="geegle-ink-mask"
                style={{
                  // A dash shorter than the gap: with a 1/1 pattern the shifted
                  // dash would reappear in the second half of the path.
                  strokeDasharray: '1 2',
                  strokeDashoffset: 1,
                  animationDelay: `${stroke.delay}ms`,
                  animationDuration: `${stroke.duration}ms`,
                  animationTimingFunction: stroke.easing,
                }}
              />
            </mask>
          ))}
        </defs>
        {WORDMARK_STROKES.map((stroke, index) => (
          <path
            key={`ink-${index}`}
            d={stroke.d}
            fill="none"
            stroke={STARTUP_INK}
            strokeWidth={WORDMARK_STROKE_WIDTH}
            strokeLinecap="round"
            strokeLinejoin="round"
            mask={`url(#geegle-ink-${index})`}
            data-letter={stroke.letter}
          />
        ))}
      </svg>
    </div>
  );
}
