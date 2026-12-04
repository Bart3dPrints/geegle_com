// Performance settings with a real measurement, not just stored toggles.
//
// Each switch changes rendering (see resolveRendering in
// src/lib/performanceSettings.ts). "Measure" samples the browser's actual frame
// timing for about a second and reports the average frame interval and the
// number of long frames, so the effect of a change can be compared.

import { useEffect, useRef, useState } from 'react';
import { Activity, Loader2 } from 'lucide-react';
import type { AppearanceSettings } from '../../lib/userData';
import type { PerformanceSettings } from '../../lib/performanceSettings';

interface Measurement {
  frames: number;
  averageMs: number;
  longestMs: number;
  longFrames: number;
}

function useMeasurement() {
  const [measuring, setMeasuring] = useState(false);
  const [result, setResult] = useState<Measurement | null>(null);
  const frame = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    },
    [],
  );

  const measure = () => {
    if (measuring) return;
    setMeasuring(true);
    setResult(null);
    const deltas: number[] = [];
    let last = performance.now();
    const start = last;
    const tick = (time: number) => {
      deltas.push(time - last);
      last = time;
      if (time - start < 1100) {
        frame.current = requestAnimationFrame(tick);
        return;
      }
      setMeasuring(false);
      const total = deltas.reduce((sum, value) => sum + value, 0);
      setResult({
        frames: deltas.length,
        averageMs: Math.round((total / Math.max(1, deltas.length)) * 10) / 10,
        longestMs: Math.round(Math.max(...deltas, 0) * 10) / 10,
        longFrames: deltas.filter((value) => value > 50).length,
      });
    };
    frame.current = requestAnimationFrame(tick);
  };

  return { measuring, result, measure };
}

function Toggle({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="mb-2 flex items-start justify-between gap-3 rounded border border-[var(--geegle-border)] p-2">
      <span>
        <span className="block text-sm">{label}</span>
        <span className="block text-xs text-[var(--geegle-muted)]">{description}</span>
      </span>
      <input type="checkbox" className="mt-1" checked={checked} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

export function PerformancePanel({
  draft,
  applyDraft,
  ambientActive,
  wallpaperActive,
  wallpaperBytes,
}: {
  draft: AppearanceSettings;
  applyDraft: (patch: Partial<AppearanceSettings>) => void;
  ambientActive: boolean;
  wallpaperActive: boolean;
  wallpaperBytes: number;
}) {
  const perf = draft.performance;
  const { measuring, result, measure } = useMeasurement();
  const patch = (value: Partial<PerformanceSettings>) =>
    applyDraft({ performance: { ...perf, ...value } });

  return (
    <div className="space-y-3" data-tutorial="appearance-performance">
      <p className="text-xs text-[var(--geegle-muted)]">
        These settings change what the browser actually draws. Your appearance choices are kept.
      </p>

      <div className="rounded border border-[var(--geegle-border)] p-2">
        <label className="flex items-start justify-between gap-3">
          <span>
            <span className="block text-sm">Low-end device mode</span>
            <span className="block text-xs text-[var(--geegle-muted)]">
              For slow Chromebooks and weak integrated graphics: no blur, no ambient wash, no wallpaper filtering, no decorative animation, and fewer cards kept mounted. Everything else stays exactly as you styled it. Suggested automatically on low-memory devices, and always yours to turn off.
            </span>
          </span>
          <input
            type="checkbox"
            className="mt-1"
            checked={perf.lowEndMode}
            onChange={(event) => patch({ lowEndMode: event.target.checked })}
          />
        </label>
      </div>

      <Toggle
        label="Disable nonessential animations"
        description="Card lifts, reveals and dialog transitions snap to their end state."
        checked={perf.reduceAnimations}
        onChange={(reduceAnimations) => patch({ reduceAnimations })}
      />
      <Toggle
        label="Reduce expensive blur"
        description="Removes backdrop blur and the blurred ambient field, which are the most GPU-costly effects."
        checked={perf.reduceBlur}
        onChange={(reduceBlur) => patch({ reduceBlur })}
      />
      <Toggle
        label="Disable ambient lighting"
        description="Stops the ambient layer without changing the colours you chose."
        checked={perf.disableAmbient}
        onChange={(disableAmbient) => patch({ disableAmbient })}
      />
      <Toggle
        label="Disable custom wallpaper rendering"
        description="Keeps the wallpaper saved but stops decoding and painting it."
        checked={perf.disableWallpaper}
        onChange={(disableWallpaper) => patch({ disableWallpaper })}
      />
      <Toggle
        label="Prioritise visible artwork"
        description="Loads each card's artwork only when it approaches the viewport."
        checked={perf.prioritizeVisibleArtwork}
        onChange={(prioritizeVisibleArtwork) => patch({ prioritizeVisibleArtwork })}
      />
      <Toggle
        label="Defer offscreen sections"
        description="Lets the browser skip painting sections that are outside the viewport."
        checked={perf.deferOffscreenSections}
        onChange={(deferOffscreenSections) => patch({ deferOffscreenSections })}
      />

      <div className="rounded border border-[var(--geegle-border)] p-2">
        <label className="flex items-start justify-between gap-3">
          <span>
            <span className="block text-sm">Simplified appearance</span>
            <span className="block text-xs text-[var(--geegle-muted)]">
              Temporarily draws the default look: no ambient light, wallpaper, blur or custom shape. Turning it off restores everything.
            </span>
          </span>
          <input
            type="checkbox"
            className="mt-1"
            checked={perf.simplified}
            onChange={(event) => patch({ simplified: event.target.checked })}
          />
        </label>
      </div>

      <div className="rounded border border-[var(--geegle-border)] p-2" aria-label="Measured rendering state">
        <p className="mb-1 text-xs text-[var(--geegle-muted)]">Active now</p>
        <ul className="space-y-0.5 text-xs">
          <li>Low-end device mode: {perf.lowEndMode ? 'on' : 'off'}</li>
          <li>Ambient lighting: {ambientActive ? 'drawing' : 'not drawn'}</li>
          <li>Custom wallpaper: {wallpaperActive ? `drawing (${Math.round(wallpaperBytes / 1024)} KB)` : 'not drawn'}</li>
          <li>
            Interactive background: {draft.interactive.enabled
              ? perf.simplified
                ? 'stored, not drawn'
                : perf.lowEndMode
                  ? `${draft.interactive.preset} · still frame`
                  : `${draft.interactive.preset} · running`
              : 'off'}
          </li>
          <li>Blur: {perf.reduceBlur || perf.simplified || perf.lowEndMode ? 'reduced' : 'on'}</li>
          <li>Artwork: {perf.prioritizeVisibleArtwork ? 'loaded when visible' : 'loaded immediately'}</li>
          <li>Offscreen sections: {perf.deferOffscreenSections ? 'paint deferred' : 'always painted'}</li>
          <li>Catalog cards: {perf.lowEndMode ? 'visible plus a small buffer' : 'visible plus a 50-card buffer'}</li>
        </ul>
        <button type="button" className="btn-secondary mt-2 py-1 text-xs" onClick={measure} disabled={measuring}>
          {measuring ? <Loader2 size={13} className="animate-spin" /> : <Activity size={13} />} Measure frame timing
        </button>
        {result && (
          <p className="mt-1 text-xs" role="status">
            {result.frames} frames · {result.averageMs} ms average · longest {result.longestMs} ms ·{' '}
            {result.longFrames} long {result.longFrames === 1 ? 'frame' : 'frames'}
          </p>
        )}
      </div>
    </div>
  );
}
