// Handwritten Geegle wordmark.
//
// Each letter is a real SVG path with `pathLength="1"`, so the stroke is drawn
// left to right letter by letter instead of letters simply fading in. The
// sequence is short (under two seconds); the surrounding chrome fades in as the
// wordmark leaves. The whole component is skipped when reduced motion is on.

import { useEffect, useState } from 'react';

/** Six handwritten glyphs in drawing order: G e e g l e. */
const WORDMARK_PATHS: { d: string; delay: number; duration: number }[] = [
  // G
  { d: 'M 118 62 C 104 38 70 32 50 52 C 28 74 28 118 54 136 C 78 152 110 142 118 116 L 84 116', delay: 40, duration: 420 },
  // e: bar first, then the open bowl beneath it, so the letter keeps its shape
  { d: 'M 148 112 L 188 112 M 188 112 C 192 98 180 90 168 93 C 154 96 148 108 152 121 C 156 133 174 137 188 126', delay: 330, duration: 340 },
  // e
  { d: 'M 240 112 L 280 112 M 280 112 C 284 98 272 90 260 93 C 246 96 240 108 244 121 C 248 133 266 137 280 126', delay: 620, duration: 340 },
  // g: bowl, then the stem with its descender hook
  { d: 'M 366 114 C 354 102 336 108 334 122 C 332 136 348 144 360 134 L 362 122 M 362 110 C 370 102 378 108 376 118 L 372 150 C 368 172 350 180 338 172', delay: 900, duration: 430 },
  // l: a tall ascender drawn down to the baseline
  { d: 'M 436 58 C 428 82 424 112 428 136 C 430 146 436 150 444 144', delay: 1250, duration: 300 },
  // e
  { d: 'M 470 112 L 510 112 M 510 112 C 514 98 502 90 490 93 C 476 96 470 108 474 121 C 478 133 496 137 510 126', delay: 1500, duration: 340 },
];

const HOLD_MS = 120;
const FADE_MS = 320;

export function StartupAnimation({ onDone }: { onDone: () => void }) {
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    const last = WORDMARK_PATHS.reduce(
      (end, path) => Math.max(end, path.delay + path.duration),
      0,
    );
    const fadeAt = window.setTimeout(() => setLeaving(true), last + HOLD_MS);
    const doneAt = window.setTimeout(onDone, last + HOLD_MS + FADE_MS);
    return () => {
      window.clearTimeout(fadeAt);
      window.clearTimeout(doneAt);
    };
  }, [onDone]);

  return (
    <div
      className={`fixed inset-0 z-[90] flex items-center justify-center bg-[var(--geegle-bg)] transition-opacity duration-300 ease-out ${
        leaving ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
      data-startup-animation=""
    >
      <p className="sr-only" role="status">
        Geegle is opening.
      </p>
      <svg
        viewBox="0 0 640 240"
        role="img"
        aria-label="Geegle"
        className="w-[min(560px,78vw)] overflow-visible"
      >
        {WORDMARK_PATHS.map((path, index) => (
          <path
            key={index}
            d={path.d}
            pathLength={1}
            fill="none"
            stroke="var(--geegle-text)"
            strokeWidth={7}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="geegle-draw-path"
            style={{
              strokeDasharray: 1,
              strokeDashoffset: 1,
              animationDelay: `${path.delay}ms`,
              animationDuration: `${path.duration}ms`,
            }}
          />
        ))}
      </svg>
    </div>
  );
}
