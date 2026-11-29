// Handwritten Geegle wordmark.
//
// Each letter is a real SVG path with `pathLength="1"`, so the stroke is drawn
// left to right letter by letter instead of letters simply fading in. The
// sequence is short (under two seconds); the surrounding chrome fades in as the
// wordmark leaves. The whole component is skipped when reduced motion is on.

import { useEffect, useState } from 'react';

/** Six cursive glyphs plus a closing flourish, in drawing order. */
const WORDMARK_PATHS: { d: string; delay: number; duration: number }[] = [
  // G
  { d: 'M 118 62 C 104 38 70 32 50 52 C 28 74 28 118 54 136 C 78 152 110 142 118 116 L 84 116', delay: 40, duration: 420 },
  // e
  { d: 'M 146 116 C 146 98 168 92 180 104 C 188 112 184 126 168 130 C 150 134 140 120 144 106 C 148 90 170 86 186 100', delay: 300, duration: 300 },
  // e
  { d: 'M 236 116 C 236 98 258 92 270 104 C 278 112 274 126 258 130 C 240 134 230 120 234 106 C 238 90 260 86 276 100', delay: 520, duration: 300 },
  // g
  { d: 'M 346 106 C 332 92 312 98 310 116 C 308 134 326 142 340 132 C 348 126 350 114 346 104 L 352 156 C 356 182 336 200 316 190 C 302 182 300 166 314 158', delay: 740, duration: 440 },
  // l
  { d: 'M 418 58 C 408 76 402 96 406 118 C 410 140 420 148 414 156 C 408 164 396 162 390 152', delay: 1050, duration: 280 },
  // e
  { d: 'M 466 116 C 466 98 488 92 500 104 C 508 112 504 126 488 130 C 470 134 460 120 464 106 C 468 90 490 86 506 100', delay: 1260, duration: 300 },
  // closing flourish
  { d: 'M 520 150 C 548 138 580 140 604 152', delay: 1480, duration: 320 },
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
