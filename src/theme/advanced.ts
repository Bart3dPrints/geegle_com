// Writes advanced appearance preferences as CSS custom properties and a small
// set of data attributes. Components read only variables, so one write restyles
// the whole interface without re-rendering it.

import type { AdvancedAppearance } from '../lib/appearanceAdvanced';
import { gradientBackground } from '../lib/appearanceAdvanced';
import type { ResolvedRendering } from '../lib/performanceSettings';

export interface AppliedAdvanced {
  root: CSSStyleDeclaration;
  element: HTMLElement;
}

/**
 * Applies shape, density, typography, transparency, ambient and surface style.
 * `rendering` decides which of those are actually drawn; the stored values are
 * passed separately so simplified appearance can restore them later.
 */
export function applyAdvancedAppearance(
  // Kept in the signature so callers always hand over the stored values even
  // when simplified appearance is drawing a reduced version of them.
  _advanced: AdvancedAppearance,
  rendering: ResolvedRendering,
  target?: HTMLElement | null,
): void {
  const element = target ?? (typeof document === 'undefined' ? null : document.documentElement);
  if (!element) return;
  const style = element.style;
  const effective = rendering.advanced;

  style.setProperty('--geegle-radius-card', `${effective.radius}px`);
  style.setProperty('--geegle-radius-control', `${Math.max(2, Math.round(effective.radius * 0.75))}px`);
  style.setProperty('--geegle-space', String(effective.spacing));
  style.setProperty('--geegle-font-scale', String(effective.fontScale));

  style.setProperty('--geegle-card-transparency', `${effective.transparency.card}%`);
  style.setProperty('--geegle-header-transparency', `${effective.transparency.header}%`);
  style.setProperty('--geegle-field-transparency', `${effective.transparency.field}%`);
  style.setProperty('--geegle-chat-transparency', `${effective.transparency.chat}%`);

  const intensity = rendering.ambient ? effective.ambientIntensity : 0;
  style.setProperty('--geegle-ambient-intensity', String(intensity));
  style.setProperty('--geegle-ambient-spread', String(effective.ambientSpread));
  // Slower speed means a longer cross-fade.
  style.setProperty('--geegle-ambient-duration', `${Math.round(340 / effective.ambientSpeed)}ms`);

  element.dataset.geegleSurface = rendering.blur ? effective.surfaceStyle : 'solid';
  element.dataset.geegleAnimations = rendering.animations ? 'on' : 'off';
  element.dataset.geegleBlur = rendering.blur ? 'on' : 'off';
  element.dataset.geegleDeferPaint = rendering.deferOffscreenSections ? 'on' : 'off';

  const gradient = gradientBackground(effective.gradient);
  if (gradient && !rendering.wallpaper) style.setProperty('--geegle-gradient', gradient);
  else style.removeProperty('--geegle-gradient');
}
