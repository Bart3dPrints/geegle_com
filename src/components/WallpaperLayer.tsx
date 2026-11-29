// The wallpaper layer, with its own brightness and blur.
//
// Drawn as a fixed element rather than a body background so brightness and blur
// can be applied to the image alone. When custom wallpaper rendering is off (or
// simplified appearance is on) nothing is painted, and an optional gradient
// still renders behind the interface.

import type { ResolvedRendering } from '../lib/performanceSettings';

export function WallpaperLayer({ rendering }: { rendering: ResolvedRendering }) {
  const gradient = rendering.advanced.gradient;
  const gradientValue =
    gradient.enabled && gradient.from && gradient.to
      ? `linear-gradient(${gradient.angle}deg, ${gradient.from}, ${gradient.to})`
      : null;

  if (!rendering.wallpaperUrl) {
    if (!gradientValue) return null;
    return <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-20" style={{ backgroundImage: gradientValue }} />;
  }

  const blur = rendering.advanced.wallpaperBlur;
  return (
    <div
      aria-hidden="true"
      data-wallpaper
      className="pointer-events-none fixed inset-0 -z-20 bg-cover bg-center bg-no-repeat"
      style={{
        backgroundImage: `linear-gradient(var(--geegle-scrim), var(--geegle-scrim)), url("${rendering.wallpaperUrl}")`,
        filter: `brightness(${rendering.advanced.wallpaperBrightness})${blur > 0 ? ` blur(${blur}px)` : ''}`,
        transform: blur > 0 ? 'scale(1.04)' : undefined,
      }}
    />
  );
}
