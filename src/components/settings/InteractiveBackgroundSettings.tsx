// Appearance → Interactive background.
//
// Presets are real renderers, not thumbnails: the preview below the picker is
// the same component the library uses, so what is previewed is what is applied.
// Every control writes into the existing appearance draft and therefore uses
// the existing preview, debounce, guest persistence and account sync.

import { RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import type { AppearanceSettings } from '../../lib/userData';
import {
  DEFAULT_INTERACTIVE_BACKGROUND,
  INTERACTIVE_BACKGROUND_PRESETS,
  presetInfo,
  type InteractiveBackgroundPreset,
} from '../../lib/interactiveBackground';
import { InteractiveBackground } from '../InteractiveBackground';

function Slider({
  label,
  value,
  min,
  max,
  step,
  suffix,
  disabled = false,
  onChange,
  testId,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  suffix: string;
  disabled?: boolean;
  onChange: (value: number) => void;
  testId: string;
}) {
  return (
    <label className={`mb-2 block text-xs text-[var(--geegle-muted)] ${disabled ? 'opacity-50' : ''}`} data-slider={testId}>
      <span className="mb-0.5 flex justify-between">
        <span>{label}</span>
        <span className="tabular-nums text-[var(--geegle-text)]">
          {Number.isInteger(step) ? value : value.toFixed(2)}
          {suffix}
        </span>
      </span>
      <input
        type="range"
        className="w-full accent-[var(--geegle-accent)]"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
        aria-label={label}
      />
    </label>
  );
}

const HEX = /^#[\da-f]{6}$/i;

/** A colour picker plus a HEX field. The text commits only a valid colour. */
function ColorField({
  label,
  hint,
  value,
  disabled,
  onChange,
}: {
  label: string;
  hint: string;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = (next: string) => {
    const normalized = next.trim().startsWith('#') ? next.trim() : `#${next.trim()}`;
    if (HEX.test(normalized)) onChange(normalized.toLowerCase());
    else setDraft(value);
  };
  return (
    <div
      className={`flex items-center gap-2 text-xs text-[var(--geegle-muted)] ${disabled ? 'opacity-60' : ''}`}
      data-color-field={label.toLowerCase()}
    >
      <input
        type="color"
        aria-label={`${label} colour`}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className="h-7 w-9 cursor-pointer border-0 bg-transparent p-0 disabled:cursor-default"
      />
      <span className="flex flex-col">
        <span className="flex items-center gap-1.5">
          <span>{label}</span>
          <input
            type="text"
            aria-label={`${label} HEX colour`}
            value={draft}
            disabled={disabled}
            spellCheck={false}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => commit(draft)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                commit(draft);
              }
            }}
            className="w-[5.4rem] rounded border border-[var(--geegle-border)] bg-transparent px-1 py-0.5 font-mono text-[11px] uppercase text-[var(--geegle-text)]"
          />
        </span>
        <span className="text-[10px]">{hint}</span>
      </span>
    </div>
  );
}

export function InteractiveBackgroundSettings({
  draft,
  applyDraft,
}: {
  draft: AppearanceSettings;
  applyDraft: (patch: Partial<AppearanceSettings>) => void;
}) {
  const settings = draft.interactive;
  const info = presetInfo(settings.preset);
  // The preview must show what the visitor will actually get: with reduced
  // motion the library draws a single still frame, so the preview does too.
  const reduceMotion = useReducedMotion();
  const patch = (value: Partial<AppearanceSettings['interactive']>) =>
    applyDraft({ interactive: { ...settings, ...value } });

  const reset = () => applyDraft({
    interactive: {
      ...DEFAULT_INTERACTIVE_BACKGROUND,
      // Keep the switch on if the visitor explicitly turned it on; resetting
      // values should not also hide the feature they are adjusting.
      enabled: settings.enabled,
    },
  });

  return (
    <section data-interactive-settings className="space-y-3 border-t border-[var(--geegle-border)] pt-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h4 className="text-sm font-medium">Interactive background</h4>
          <p className="mt-0.5 text-xs text-[var(--geegle-muted)]">
            A single lightweight layer behind the library. It pauses when a game is open or the tab is hidden.
          </p>
        </div>
        <label className="flex shrink-0 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={settings.enabled}
            onChange={(event) => patch({ enabled: event.target.checked })}
            aria-label="Enable interactive background"
          />
          <span>Enable</span>
        </label>
      </div>

      <div className={`space-y-3 ${settings.enabled ? '' : 'opacity-60'}`}>
        <div>
          <p className="mb-1 text-xs text-[var(--geegle-muted)]">Preset</p>
          <div className="grid grid-cols-2 gap-1 sm:grid-cols-3" role="group" aria-label="Background preset">
            {INTERACTIVE_BACKGROUND_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                aria-pressed={settings.preset === preset.id}
                className={`rounded border px-2 py-1.5 text-left text-xs transition-colors ${
                  settings.preset === preset.id
                    ? 'accent-surface border-transparent'
                    : 'border-[var(--geegle-border)] hover:bg-[var(--geegle-elevated)]'
                }`}
                onClick={() => patch({ preset: preset.id as InteractiveBackgroundPreset })}
              >
                {preset.name}
              </button>
            ))}
          </div>
          <p className="mt-1 text-[11px] text-[var(--geegle-muted)]">{info.description}</p>
        </div>

        <div className="relative h-32 overflow-hidden rounded border border-[var(--geegle-border)] bg-[var(--geegle-background)]">
          {settings.enabled ? (
            <InteractiveBackground
              settings={{ ...settings, enabled: true }}
              preview
              still={!info.animated || Boolean(reduceMotion)}
            />
          ) : (
            <p className="flex h-full items-center justify-center text-xs text-[var(--geegle-muted)]">
              Turn the background on to preview it.
            </p>
          )}
          <span className="absolute bottom-1 right-2 rounded bg-black/40 px-1.5 py-0.5 text-[10px] text-white/80">
            Live preview
          </span>
        </div>

        <Slider
          label="Intensity"
          value={settings.intensity}
          min={0.15}
          max={1}
          step={0.05}
          suffix=""
          disabled={!settings.enabled}
          onChange={(intensity) => patch({ intensity })}
          testId="interactive-intensity"
        />
        <Slider
          label="Animation speed"
          value={settings.speed}
          min={0.1}
          max={2.5}
          step={0.05}
          suffix="×"
          disabled={!settings.enabled || !info.animated}
          onChange={(speed) => patch({ speed })}
          testId="interactive-speed"
        />
        <Slider
          label="Density"
          value={settings.density}
          min={0.1}
          max={1}
          step={0.05}
          suffix=""
          // Every preset reads density: point count, curtain count, contour
          // rings, grid spacing or the static pattern's pitch.
          disabled={!settings.enabled}
          onChange={(density) => patch({ density })}
          testId="interactive-density"
        />
        <Slider
          label="Opacity"
          value={settings.opacity}
          min={0.05}
          max={1}
          step={0.05}
          suffix=""
          disabled={!settings.enabled}
          onChange={(opacity) => patch({ opacity })}
          testId="interactive-opacity"
        />

        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={settings.cursor}
            disabled={!settings.enabled || !info.interactive}
            onChange={(event) => patch({ cursor: event.target.checked })}
          />
          <span>
            Respond to the pointer
            <span className="mt-0.5 block text-xs text-[var(--geegle-muted)]">
              Only presets that support it move; nothing else on the page receives pointer events.
            </span>
          </span>
        </label>

        <div className="flex flex-wrap items-center gap-4">
          <ColorField
            label="Primary"
            hint="Links and lines"
            value={settings.accent}
            onChange={(accent) => patch({ accent })}
            disabled={!settings.enabled}
          />
          <ColorField
            label="Secondary"
            hint="Highlights"
            value={settings.secondary}
            onChange={(secondary) => patch({ secondary })}
            disabled={!settings.enabled}
          />
          <label className="flex items-center gap-2 text-xs text-[var(--geegle-muted)]">
            Base
            <input
              type="color"
              aria-label="Background base colour"
              value={settings.background ?? '#0a0a0a'}
              disabled={!settings.enabled}
              onChange={(event) => patch({ background: event.target.value })}
              className="h-7 w-9 cursor-pointer border-0 bg-transparent p-0"
            />
            {settings.background ? (
              <button
                type="button"
                className="underline underline-offset-2 disabled:opacity-50"
                disabled={!settings.enabled}
                onClick={() => patch({ background: null })}
              >
                Use theme
              </button>
            ) : (
              <span className="text-[11px]">Theme</span>
            )}
          </label>
          <button
            type="button"
            className="btn-secondary ml-auto inline-flex items-center gap-1 py-1 text-xs disabled:opacity-50"
            onClick={reset}
            disabled={!settings.enabled}
          >
            <RotateCcw size={12} /> Reset to defaults
          </button>
        </div>

        <p className="text-[11px] text-[var(--geegle-muted)]">
          Adapts to light and dark themes. A custom wallpaper takes precedence: the interactive layer is not drawn over
          it, and your wallpaper is never replaced. Reduced motion or low-end mode draws a single still frame.
        </p>
      </div>
    </section>
  );
}
