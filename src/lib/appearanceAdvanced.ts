// Advanced appearance preferences: shape, density, typography scale, wallpaper
// treatment, ambient lighting, surface style, component transparency, optional
// gradient and named custom presets.
//
// Every value is validated and clamped on the way in, so a corrupted local
// record or another account's data can never produce an unusable interface.
// These values are applied as CSS custom properties by `applyAdvancedAppearance`
// in src/theme/advanced.ts; nothing here touches the DOM.

import { THEME_PRESETS } from '../theme/palette';
import { isWallpaperDataUrl } from './personalization';
import { stripControlChars } from './text';

export const SURFACE_STYLES = ['solid', 'glass', 'transparent'] as const;
export type SurfaceStyle = (typeof SURFACE_STYLES)[number];

/** Percent of the surface that becomes transparent (0–80). */
export interface ComponentTransparency {
  card: number;
  header: number;
  field: number;
  chat: number;
}

export interface CustomPresetColors {
  accent: string | null;
  background: string | null;
  card: string | null;
  header: string | null;
  text: string | null;
  muted: string | null;
  field: string | null;
  fieldText: string | null;
  chat: string | null;
  bubbleOut: string | null;
  bubbleIn: string | null;
}

export interface CustomPreset {
  id: string;
  name: string;
  /** Built-in preset the overrides start from. */
  base: string;
  colors: CustomPresetColors;
}

export interface DayNightConfig {
  enabled: boolean;
  dayTheme: string;
  nightTheme: string;
  /** Optional independent wallpapers; null keeps the manual wallpaper. */
  dayWallpaper: string | null;
  nightWallpaper: string | null;
}

export interface AdvancedAppearance {
  /** Corner roundness in pixels for cards (0–24). */
  radius: number;
  /** Interface spacing multiplier (0.8–1.4). */
  spacing: number;
  /** Root font-size multiplier (0.85–1.3). */
  fontScale: number;
  /** Wallpaper brightness multiplier (0.4–1.2). */
  wallpaperBrightness: number;
  /** Wallpaper blur in pixels (0–24). */
  wallpaperBlur: number;
  /** Ambient opacity (0–0.8). */
  ambientIntensity: number;
  /** Ambient spread multiplier (0.6–1.8). */
  ambientSpread: number;
  /** Ambient cross-fade speed multiplier (0.25–4). */
  ambientSpeed: number;
  surfaceStyle: SurfaceStyle;
  transparency: ComponentTransparency;
  gradient: {
    enabled: boolean;
    from: string | null;
    to: string | null;
    angle: number;
  };
  customPresets: CustomPreset[];
  autoTheme: DayNightConfig;
}

export const DEFAULT_ADVANCED_APPEARANCE: AdvancedAppearance = {
  radius: 8,
  spacing: 1,
  fontScale: 1,
  wallpaperBrightness: 1,
  wallpaperBlur: 0,
  ambientIntensity: 0.26,
  ambientSpread: 1,
  ambientSpeed: 1,
  surfaceStyle: 'solid',
  transparency: { card: 0, header: 0, field: 0, chat: 0 },
  gradient: { enabled: false, from: null, to: null, angle: 180 },
  customPresets: [],
  autoTheme: {
    enabled: false,
    dayTheme: 'blue',
    nightTheme: 'black',
    dayWallpaper: null,
    nightWallpaper: null,
  },
};

const HEX = /^#[\da-f]{6}$/i;
const MAX_CUSTOM_PRESETS = 12;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** Clamps `value` into [min, max], falling back when it is not a number. */
export function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function hex(value: unknown): string | null {
  return typeof value === 'string' && HEX.test(value.trim()) ? value.trim() : null;
}

function themeId(value: unknown, fallback: string): string {
  return typeof value === 'string' && THEME_PRESETS.some((preset) => preset.id === value) ? value : fallback;
}

function safeName(value: unknown): string {
  if (typeof value !== 'string') return '';
  return stripControlChars(value).trim().slice(0, 40);
}

/** Validates one named custom preset; the base must be a real built-in. */
export function parseCustomPreset(value: unknown): CustomPreset | null {
  const row = record(value);
  const rawId = typeof row.id === 'string' ? row.id.trim() : '';
  const id = /^[\w-]{1,40}$/.test(rawId) ? rawId : '';
  const name = safeName(row.name);
  const base = typeof row.base === 'string' ? row.base : '';
  if (!id || !name || !THEME_PRESETS.some((preset) => preset.id === base)) return null;
  const colors = record(row.colors);
  return {
    id,
    name,
    base,
    colors: {
      accent: hex(colors.accent),
      background: hex(colors.background),
      card: hex(colors.card),
      header: hex(colors.header),
      text: hex(colors.text),
      muted: hex(colors.muted),
      field: hex(colors.field),
      fieldText: hex(colors.fieldText),
      chat: hex(colors.chat),
      bubbleOut: hex(colors.bubbleOut),
      bubbleIn: hex(colors.bubbleIn),
    },
  };
}

export function parseAdvancedAppearance(value: unknown): AdvancedAppearance {
  const row = record(value);
  const transparency = record(row.transparency);
  const gradient = record(row.gradient);
  const auto = record(row.autoTheme);
  const presets = Array.isArray(row.customPresets)
    ? row.customPresets
        .map(parseCustomPreset)
        .filter((preset): preset is CustomPreset => Boolean(preset))
        .slice(0, MAX_CUSTOM_PRESETS)
    : [];
  const style = SURFACE_STYLES.includes(row.surfaceStyle as SurfaceStyle)
    ? (row.surfaceStyle as SurfaceStyle)
    : DEFAULT_ADVANCED_APPEARANCE.surfaceStyle;

  return {
    radius: clampNumber(row.radius, 8, 0, 24),
    spacing: clampNumber(row.spacing, 1, 0.8, 1.4),
    fontScale: clampNumber(row.fontScale, 1, 0.85, 1.3),
    wallpaperBrightness: clampNumber(row.wallpaperBrightness, 1, 0.4, 1.2),
    wallpaperBlur: clampNumber(row.wallpaperBlur, 0, 0, 24),
    ambientIntensity: clampNumber(row.ambientIntensity, 0.26, 0, 0.8),
    ambientSpread: clampNumber(row.ambientSpread, 1, 0.6, 1.8),
    ambientSpeed: clampNumber(row.ambientSpeed, 1, 0.25, 4),
    surfaceStyle: style,
    transparency: {
      card: clampNumber(transparency.card, 0, 0, 80),
      header: clampNumber(transparency.header, 0, 0, 80),
      field: clampNumber(transparency.field, 0, 0, 80),
      chat: clampNumber(transparency.chat, 0, 0, 80),
    },
    gradient: {
      enabled: gradient.enabled === true,
      from: hex(gradient.from),
      to: hex(gradient.to),
      angle: clampNumber(gradient.angle, 180, 0, 360),
    },
    customPresets: dedupePresets(presets),
    autoTheme: {
      enabled: auto.enabled === true,
      dayTheme: themeId(auto.dayTheme, 'blue'),
      nightTheme: themeId(auto.nightTheme, 'black'),
      dayWallpaper: isWallpaperDataUrl(auto.dayWallpaper) ? auto.dayWallpaper : null,
      nightWallpaper: isWallpaperDataUrl(auto.nightWallpaper) ? auto.nightWallpaper : null,
    },
  };
}

function dedupePresets(presets: CustomPreset[]): CustomPreset[] {
  const seen = new Set<string>();
  return presets.filter((preset) => {
    if (seen.has(preset.id)) return false;
    seen.add(preset.id);
    return true;
  });
}

/**
 * Creates a named custom preset from the current appearance draft. Returns an
 * error string instead of throwing so Settings can show it inline.
 */
export function createCustomPreset(
  name: string,
  base: string,
  colors: CustomPresetColors,
  existing: CustomPreset[],
  idSeed = Date.now().toString(36),
): { ok: true; preset: CustomPreset } | { ok: false; error: string } {
  const clean = safeName(name);
  if (!clean) return { ok: false, error: 'Give the preset a name.' };
  if (!THEME_PRESETS.some((preset) => preset.id === base)) {
    return { ok: false, error: 'Choose a base theme.' };
  }
  if (existing.some((preset) => preset.name.toLowerCase() === clean.toLowerCase())) {
    return { ok: false, error: 'A preset with that name already exists.' };
  }
  if (existing.length >= MAX_CUSTOM_PRESETS) {
    return { ok: false, error: `You can keep up to ${MAX_CUSTOM_PRESETS} custom presets.` };
  }
  return {
    ok: true,
    preset: {
      id: `custom-${idSeed}`.replace(/[^\w-]/g, '').slice(0, 40),
      name: clean,
      base,
      colors,
    },
  };
}

/** The gradient a selected surface should use, or null when it is disabled. */
export function gradientBackground(gradient: AdvancedAppearance['gradient']): string | null {
  if (!gradient.enabled || !gradient.from || !gradient.to) return null;
  return `linear-gradient(${gradient.angle}deg, ${gradient.from}, ${gradient.to})`;
}
