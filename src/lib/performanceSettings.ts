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
}

export const DEFAULT_PERFORMANCE_SETTINGS: PerformanceSettings = {
  reduceAnimations: false,
  reduceBlur: false,
  disableAmbient: false,
  disableWallpaper: false,
  simplified: false,
  prioritizeVisibleArtwork: true,
  deferOffscreenSections: false,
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
  const effectiveAdvanced = performance.simplified ? defaultAdvanced : advanced;
  const wallpaperSuppressed = Boolean(wallpaper) && (performance.disableWallpaper || performance.simplified);
  const blur = !performance.reduceBlur && !performance.simplified;
  return {
    animations: !(performance.reduceAnimations || performance.simplified || systemReducedMotion),
    blur,
    ambient: ambientEnabled && !performance.disableAmbient && !performance.simplified && blur,
    wallpaper: Boolean(wallpaper) && !wallpaperSuppressed,
    wallpaperUrl: !wallpaperSuppressed && wallpaper ? wallpaper : null,
    prioritizeVisibleArtwork: performance.prioritizeVisibleArtwork,
    deferOffscreenSections: performance.deferOffscreenSections && !performance.simplified,
    systemReducedMotion,
    advanced: effectiveAdvanced,
    wallpaperSuppressed,
  };
}
