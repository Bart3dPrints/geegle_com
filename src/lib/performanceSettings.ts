// Performance preferences and the appearance they imply.
//
// These toggles must change real behaviour, not just be stored. The resolved
// flags below are read by the renderer: they disable animation variants, blur,
// the ambient layer, wallpaper rendering, offscreen artwork and offscreen
// section painting. Simplified appearance is deliberately a *view* over the
// stored appearance: turning it off restores every custom value untouched.

import type { AdvancedAppearance } from './appearanceAdvanced';

export interface PerformanceSettings {
  reduceAnimations: boolean;
  reduceBlur: boolean;
  disableAmbient: boolean;
  disableWallpaper: boolean;
  /** Temporarily draw the plain default appearance without forgetting styling. */
  simplified: boolean;
  /** Only load artwork once its card is near the viewport. */
  prioritizeVisibleArtwork: boolean;
  /** Let the browser skip painting offscreen sections. */
  deferOffscreenSections: boolean;
  /**
   * Low-end device mode: one switch for the combination that actually matters
   * on a weak Chromebook (no blur, no ambient wash, no wallpaper filtering, no
   * decorative animation, a smaller virtualized overscan). An explicit choice
   * always wins; the initial value is a cautious capability guess.
   */
  lowEndMode: boolean;
}

/**
 * A deliberately conservative guess: only devices that report very little
 * memory or very few cores are suggested low-end mode. Nothing is fingerprinted
 * and the visitor can switch it off at any time.
 */
export function suggestsLowEndMode(): boolean {
  try {
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    const cores = navigator.hardwareConcurrency;
    return (typeof memory === 'number' && memory > 0 && memory <= 4) ||
      (typeof cores === 'number' && cores > 0 && cores <= 4);
  } catch {
    return false;
  }
}

export const DEFAULT_PERFORMANCE_SETTINGS: PerformanceSettings = {
  reduceAnimations: false,
  reduceBlur: false,
  disableAmbient: false,
  disableWallpaper: false,
  simplified: false,
  prioritizeVisibleArtwork: true,
  deferOffscreenSections: false,
  lowEndMode: false,
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function parsePerformanceSettings(value: unknown): PerformanceSettings {
  const row = record(value);
  const flag = (key: keyof PerformanceSettings) => row[key] === true;
  return {
    reduceAnimations: flag('reduceAnimations'),
    reduceBlur: flag('reduceBlur'),
    disableAmbient: flag('disableAmbient'),
    disableWallpaper: flag('disableWallpaper'),
    simplified: flag('simplified'),
    // Visible-first artwork is the safer default (fewer bytes offscreen).
    prioritizeVisibleArtwork: row.prioritizeVisibleArtwork !== false,
    deferOffscreenSections: flag('deferOffscreenSections'),
    lowEndMode: typeof row.lowEndMode === 'boolean' ? row.lowEndMode : suggestsLowEndMode(),
  };
}

export interface ResolvedRendering {
  /** Animations may run (false = jump straight to the end state). */
  animations: boolean;
  blur: boolean;
  ambient: boolean;
  wallpaper: boolean;
  /** The wallpaper data URL to draw, or null. */
  wallpaperUrl: string | null;
  prioritizeVisibleArtwork: boolean;
  deferOffscreenSections: boolean;
  /** True when the OS asked for reduced motion. */
  systemReducedMotion: boolean;
  /** The advanced appearance actually applied (defaults when simplified). */
  advanced: AdvancedAppearance;
  /** True when the chosen wallpaper exists but is intentionally not drawn. */
  wallpaperSuppressed: boolean;
  /** True when low-end device mode is active. */
  lowEnd: boolean;
  /** Cards kept mounted above and below the viewport. */
  overscanCards: number;
}

/**
 * Combines the user's appearance with the performance toggles and the
 * operating system's reduced-motion setting. `simplified` never mutates the
 * stored appearance; it substitutes the defaults for rendering only.
 */
export function resolveRendering({
  advanced,
  wallpaper,
  ambientEnabled,
  performance,
  systemReducedMotion,
  defaultAdvanced,
}: {
  advanced: AdvancedAppearance;
  wallpaper: string | null;
  ambientEnabled: boolean;
  performance: PerformanceSettings;
  systemReducedMotion: boolean;
  defaultAdvanced: AdvancedAppearance;
}): ResolvedRendering {
  const lowEnd = performance.lowEndMode;
  const base = performance.simplified ? defaultAdvanced : advanced;
  // Low-end mode keeps the visitor's shape and colour choices but removes the
  // filters that cost the most on weak integrated graphics.
  const effectiveAdvanced = lowEnd ? { ...base, wallpaperBlur: 0 } : base;
  const wallpaperSuppressed =
    Boolean(wallpaper) && (performance.disableWallpaper || performance.simplified || lowEnd);
  const blur = !performance.reduceBlur && !performance.simplified && !lowEnd;
  return {
    animations: !(performance.reduceAnimations || performance.simplified || systemReducedMotion || lowEnd),
    blur,
    ambient: ambientEnabled && !performance.disableAmbient && !performance.simplified && blur,
    wallpaper: Boolean(wallpaper) && !wallpaperSuppressed,
    wallpaperUrl: !wallpaperSuppressed && wallpaper ? wallpaper : null,
    prioritizeVisibleArtwork: performance.prioritizeVisibleArtwork,
    deferOffscreenSections: performance.deferOffscreenSections && !performance.simplified,
    systemReducedMotion,
    advanced: effectiveAdvanced,
    wallpaperSuppressed,
    lowEnd,
    overscanCards: lowEnd ? 16 : 50,
  };
}
