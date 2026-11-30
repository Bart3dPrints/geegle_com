// Handwritten Geegle wordmark.
//
// The geometry and pen rhythm live in `src/lib/startupWordmark.ts`: each letter
// is split into the strokes a person would draw, with its own delay, duration
// and easing. Long sweeps speed up through the middle, bars leave the pen
// quickly, and there is a short pen-lift between letters. The finished word is
// held, then fades while the library and its cards rise into place.
//
// The screen is deliberately independent of the site theme: a solid medium-dark
// gray field and pure white ink, no wallpaper, gradient or blur showing through.

import { useEffect, useState } from 'react';
import {
  WORDMARK_FADE_MS,
  WORDMARK_HOLD_MS,
  WORDMARK_STROKES,
  WORDMARK_WIDTH_PX,
  WORDMARK_WRITING_MS,
} from '../lib/startupWordmark';

/** Solid medium-dark gray; 14.7:1 against the white wordmark. */
const STARTUP_BACKGROUND = '#3a3a3a';
/** Pure white ink in every theme. */
const STARTUP_INK = '#ffffff';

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
        viewBox="0 0 640 240"
        role="img"
        aria-label="Geegle"
        className="block overflow-visible"
        style={{ width: `min(${WORDMARK_WIDTH_PX}px, 86vw)` }}
      >
        {WORDMARK_STROKES.map((stroke, index) => (
          // The group stays invisible until its pen stroke starts, so the
          // rounded cap of a not-yet-drawn dashed path cannot appear as a dot.
          <g
            key={`${stroke.letter}-${stroke.part}-${index}`}
            className="geegle-wordmark-stroke"
            style={{ animationDelay: `${stroke.delay}ms` }}
          >
            <path
              d={stroke.d}
              pathLength={1}
              fill="none"
              stroke={STARTUP_INK}
              strokeWidth={7}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="geegle-draw-path"
              data-letter={stroke.letter}
              style={{
                strokeDasharray: 1,
                strokeDashoffset: 1,
                animationDelay: `${stroke.delay}ms`,
                animationDuration: `${stroke.duration}ms`,
                animationTimingFunction: stroke.easing,
              }}
            />
          </g>
        ))}
      </svg>
    </div>
  );
}
