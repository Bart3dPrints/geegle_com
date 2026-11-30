// Appearance controls that genuinely change the interface: shape, density,
// typography scale, surface style, component transparency, wallpaper treatment,
// ambient light, an optional gradient and named custom presets.
//
// Each control writes to the appearance draft, which is previewed immediately
// and saved (and synced) by Settings' existing debounce.

import { useState } from 'react';
import { Loader2, Star, Trash2, Upload } from 'lucide-react';
import type { AppearanceSettings } from '../../lib/userData';
import {
  SURFACE_STYLES,
  createCustomPreset,
  type CustomPreset,
  type SurfaceStyle,
} from '../../lib/appearanceAdvanced';
import { isWallpaperDataUrl } from '../../lib/personalization';
import { prepareWallpaper } from '../../lib/wallpaper';
import { THEME_PRESETS } from '../../theme/palette';

function Slider({
  label,
  value,
  min,
  max,
  step,
  suffix,
  onChange,
  testId,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  suffix: string;
  onChange: (value: number) => void;
  testId: string;
}) {
  return (
    <label className="mb-2 block text-xs text-[var(--geegle-muted)]" data-slider={testId}>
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
        onChange={(event) => onChange(Number(event.target.value))}
        aria-label={label}
      />
    </label>
  );
}

function WallpaperChoice({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string | null;
  onChange: (value: string | null) => void;
}) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pick = async (file: File | null) => {
    if (!file) return;
    setWorking(true);
    setError(null);
    const result = await prepareWallpaper(file);
    setWorking(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    if (!isWallpaperDataUrl(result.dataUrl)) {
      setError('That image could not be used as a wallpaper.');
      return;
    }
    onChange(result.dataUrl);
  };

  return (
    <div className="mb-2">
      <span className="mb-1 block text-xs text-[var(--geegle-muted)]">{label}</span>
      <div className="flex items-center gap-2">
        <span className="flex h-8 w-14 shrink-0 items-center justify-center overflow-hidden rounded border border-[var(--geegle-border)] bg-neutral-100">
          {value ? <img src={value} alt="" className="h-full w-full object-cover" /> : null}
        </span>
        <label className="btn-secondary cursor-pointer py-1 text-xs">
          {working ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />} Choose
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            disabled={working}
            onChange={(event) => {
              void pick(event.target.files?.[0] ?? null);
              event.target.value = '';
            }}
          />
        </label>
        {value && (
          <button type="button" className="text-xs underline underline-offset-2" onClick={() => onChange(null)}>
            Clear
          </button>
        )}
      </div>
      {error && <p className="mt-1 text-[11px] text-red-600 dark:text-red-400" role="alert">{error}</p>}
    </div>
  );
}

export function AdvancedAppearance({
  draft,
  applyDraft,
}: {
  draft: AppearanceSettings;
  applyDraft: (patch: Partial<AppearanceSettings>) => void;
}) {
  const advanced = draft.advanced;
  const patch = (value: Partial<AppearanceSettings['advanced']>) =>
    applyDraft({ advanced: { ...advanced, ...value } });
  const [presetName, setPresetName] = useState('');
  const [presetBase, setPresetBase] = useState(draft.theme);
  const [presetError, setPresetError] = useState<string | null>(null);

  const applyPreset = (preset: CustomPreset) => {
    applyDraft({
      theme: preset.base,
      accent: preset.colors.accent,
      background: preset.colors.background,
      card: preset.colors.card,
      header: preset.colors.header,
      fontColor: preset.colors.text,
      muted: preset.colors.muted,
      field: preset.colors.field,
      fieldText: preset.colors.fieldText,
      chat: preset.colors.chat,
      bubbleOut: preset.colors.bubbleOut,
      bubbleIn: preset.colors.bubbleIn,
    });
  };

  const savePreset = () => {
    const result = createCustomPreset(
      presetName,
      presetBase,
      {
        accent: draft.accent,
        background: draft.background,
        card: draft.card,
        header: draft.header,
        text: draft.fontColor,
        muted: draft.muted,
        field: draft.field,
        fieldText: draft.fieldText,
        chat: draft.chat,
        bubbleOut: draft.bubbleOut,
        bubbleIn: draft.bubbleIn,
      },
      advanced.customPresets,
    );
    if (!result.ok) {
      setPresetError(result.error);
      return;
    }
    setPresetError(null);
    setPresetName('');
    patch({ customPresets: [...advanced.customPresets, result.preset] });
  };

  return (
    <div className="space-y-4" data-appearance-advanced>
      <div>
        <p className="mb-2 text-xs text-[var(--geegle-muted)]">Live preview</p>
        <div className="rounded-md border border-[var(--geegle-border)] p-2" data-appearance-preview>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-xs font-medium">Sample game</span>
            <Star size={14} className="fill-amber-400 text-amber-500" />
          </div>
          <div className="mb-1.5 h-10 rounded border border-[var(--geegle-border)] bg-[var(--geegle-elevated)]" />
          <div className="flex gap-1">
            <span className="h-5 flex-1 rounded bg-[var(--geegle-accent)]" />
            <span className="h-5 flex-1 rounded border border-[var(--geegle-border)]" />
          </div>
        </div>
      </div>

      <section>
        <p className="mb-2 text-xs text-[var(--geegle-muted)]">Shape and spacing</p>
        <Slider label="Corner roundness" value={advanced.radius} min={0} max={24} step={1} suffix=" px" testId="radius" onChange={(radius) => patch({ radius })} />
        <Slider label="Interface spacing" value={advanced.spacing} min={0.8} max={1.4} step={0.05} suffix="×" testId="spacing" onChange={(spacing) => patch({ spacing })} />
        <Slider label="Font size" value={advanced.fontScale} min={0.85} max={1.3} step={0.05} suffix="×" testId="font-scale" onChange={(fontScale) => patch({ fontScale })} />
      </section>

      <section>
        <p className="mb-1 text-xs text-[var(--geegle-muted)]">Interface style</p>
        <div className="flex gap-1" role="group" aria-label="Interface style">
          {SURFACE_STYLES.map((style) => (
            <button
              key={style}
              type="button"
              aria-pressed={advanced.surfaceStyle === style}
              className={`flex-1 rounded border px-2 py-1 text-xs capitalize ${
                advanced.surfaceStyle === style ? 'accent-surface border-transparent' : 'border-[var(--geegle-border)] hover:bg-[var(--geegle-elevated)]'
              }`}
              onClick={() => patch({ surfaceStyle: style as SurfaceStyle })}
            >
              {style}
            </button>
          ))}
        </div>
        <p className="mt-1 text-[11px] text-[var(--geegle-muted)]">
          Glass adds translucency and blur; transparent keeps colour but shows the wallpaper through; solid is fully opaque.
        </p>
      </section>

      <section>
        <p className="mb-2 text-xs text-[var(--geegle-muted)]">Component transparency</p>
        <Slider label="Cards" value={advanced.transparency.card} min={0} max={80} step={5} suffix="%" onChange={(card) => patch({ transparency: { ...advanced.transparency, card } })} testId="transparency-card" />
        <Slider label="Header" value={advanced.transparency.header} min={0} max={80} step={5} suffix="%" onChange={(header) => patch({ transparency: { ...advanced.transparency, header } })} testId="transparency-header" />
        <Slider label="Search field" value={advanced.transparency.field} min={0} max={80} step={5} suffix="%" onChange={(field) => patch({ transparency: { ...advanced.transparency, field } })} testId="transparency-field" />
        <Slider label="Chat surface" value={advanced.transparency.chat} min={0} max={80} step={5} suffix="%" onChange={(chat) => patch({ transparency: { ...advanced.transparency, chat } })} testId="transparency-chat" />
      </section>

      <section>
        <p className="mb-2 text-xs text-[var(--geegle-muted)]">Wallpaper</p>
        <WallpaperChoice label="Main wallpaper" value={draft.wallpaper} onChange={(wallpaper) => applyDraft({ wallpaper })} />
        <Slider label="Brightness" value={advanced.wallpaperBrightness} min={0.4} max={1.2} step={0.05} suffix="×" onChange={(wallpaperBrightness) => patch({ wallpaperBrightness })} testId="wallpaper-brightness" />
        <Slider label="Blur" value={advanced.wallpaperBlur} min={0} max={24} step={1} suffix=" px" onChange={(wallpaperBlur) => patch({ wallpaperBlur })} testId="wallpaper-blur" />
      </section>

      <section>
        <p className="mb-2 text-xs text-[var(--geegle-muted)]">Ambient lighting</p>
        <Slider label="Intensity" value={advanced.ambientIntensity} min={0} max={0.8} step={0.02} suffix="" onChange={(ambientIntensity) => patch({ ambientIntensity })} testId="ambient-intensity" />
        <Slider label="Spread" value={advanced.ambientSpread} min={0.6} max={1.8} step={0.05} suffix="×" onChange={(ambientSpread) => patch({ ambientSpread })} testId="ambient-spread" />
        <Slider label="Transition speed" value={advanced.ambientSpeed} min={0.25} max={4} step={0.25} suffix="×" onChange={(ambientSpeed) => patch({ ambientSpeed })} testId="ambient-speed" />
      </section>

      <section>
        <p className="mb-1 text-xs text-[var(--geegle-muted)]">Optional gradient</p>
        <label className="mb-2 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={advanced.gradient.enabled}
            onChange={(event) => {
              const enabled = event.target.checked;
              // The colour inputs show these defaults, so store them when the
              // gradient is switched on; otherwise enabling it draws nothing.
              patch({
                gradient: {
                  ...advanced.gradient,
                  enabled,
                  from: advanced.gradient.from ?? '#f5f5f5',
                  to: advanced.gradient.to ?? '#e5e5e5',
                },
              });
            }}
          />
          Use a gradient behind the interface
        </label>
        {advanced.gradient.enabled && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="color"
              aria-label="Gradient start colour"
              value={advanced.gradient.from ?? '#f5f5f5'}
              onChange={(event) => patch({ gradient: { ...advanced.gradient, from: event.target.value } })}
              className="h-7 w-9 cursor-pointer border-0 bg-transparent p-0"
            />
            <input
              type="color"
              aria-label="Gradient end colour"
              value={advanced.gradient.to ?? '#e5e5e5'}
              onChange={(event) => patch({ gradient: { ...advanced.gradient, to: event.target.value } })}
              className="h-7 w-9 cursor-pointer border-0 bg-transparent p-0"
            />
            <label className="flex items-center gap-1 text-xs text-[var(--geegle-muted)]">
              Angle
              <input
                type="number"
                min={0}
                max={360}
                className="input w-16 py-0.5 text-xs"
                value={advanced.gradient.angle}
                onChange={(event) => patch({ gradient: { ...advanced.gradient, angle: Number(event.target.value) } })}
                aria-label="Gradient angle"
              />
            </label>
            <span className="text-[11px] text-[var(--geegle-muted)]">Gradients are off by default.</span>
          </div>
        )}
      </section>

      <section>
        <p className="mb-1 text-xs text-[var(--geegle-muted)]">Named custom presets</p>
        <div className="mb-2 flex flex-wrap gap-1">
          {advanced.customPresets.length === 0 && (
            <span className="text-[11px] text-[var(--geegle-muted)]">Save the colours you have now as a preset you can reuse.</span>
          )}
          {advanced.customPresets.map((preset) => (
            <span key={preset.id} className="badge border border-[var(--geegle-border)]">
              <button type="button" className="underline-offset-2 hover:underline" onClick={() => applyPreset(preset)}>
                {preset.name}
              </button>
              <button
                type="button"
                aria-label={`Delete preset ${preset.name}`}
                onClick={() => patch({ customPresets: advanced.customPresets.filter((entry) => entry.id !== preset.id) })}
              >
                <Trash2 size={11} />
              </button>
            </span>
          ))}
        </div>
        <div className="flex flex-wrap gap-1">
          <input
            className="input w-36 py-1 text-xs"
            value={presetName}
            maxLength={40}
            placeholder="Preset name"
            aria-label="Custom preset name"
            onChange={(event) => setPresetName(event.target.value)}
          />
          <select
            className="input w-auto py-1 text-xs"
            value={presetBase}
            aria-label="Custom preset base theme"
            onChange={(event) => setPresetBase(event.target.value)}
          >
            {THEME_PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>{preset.name}</option>
            ))}
          </select>
          <button type="button" className="btn-secondary py-1 text-xs" onClick={savePreset}>Save preset</button>
        </div>
        {presetError && <p className="mt-1 text-[11px] text-red-600 dark:text-red-400" role="alert">{presetError}</p>}
      </section>
    </div>
  );
}
