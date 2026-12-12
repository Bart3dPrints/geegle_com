// Interactive background preferences.
//
// One validated settings object owns every preset so guests, signed-in
// accounts and cross-device loads all parse the same way. Values are clamped on
// the way in; nothing here touches the DOM or starts an animation.

export const INTERACTIVE_BACKGROUND_PRESETS = [
  {
    id: 'particles',
    name: 'Particle Network',
    description: 'Sparse points joined by fine lines. The cursor nudges nearby points.',
    animated: true,
    interactive: true,
  },
  {
    id: 'aurora',
    name: 'Aurora',
    description: 'Slow, soft fields of colour with no hard edges.',
    animated: true,
    interactive: false,
  },
  {
    id: 'contour',
    name: 'Contour Waves',
    description: 'Topographic lines drifting under a smooth mathematical distortion.',
    animated: true,
    interactive: true,
  },
  {
    id: 'grid',
    name: 'Interactive Grid',
    description: 'A receding, structured grid that follows the pointer.',
    animated: true,
    interactive: true,
  },
  {
    id: 'starfield',
    name: 'Starfield',
    description: 'Restrained points of light with a shallow sense of depth.',
    animated: true,
    interactive: true,
  },
  {
    id: 'static',
    name: 'Static',
    description: 'A still, low-contrast pattern. No animation, no pointer input.',
    animated: false,
    interactive: false,
  },
] as const;

export type InteractiveBackgroundPreset = (typeof INTERACTIVE_BACKGROUND_PRESETS)[number]['id'];

export interface InteractiveBackgroundSettings {
  enabled: boolean;
  preset: InteractiveBackgroundPreset;
  /** Visual strength, 0.15–1. */
  intensity: number;
  /** Animation speed multiplier, 0.1–2.5. */
  speed: number;
  /** Motion density, 0.1–1. */
  density: number;
  /** Pointer influence for presets that support it. */
  cursor: boolean;
  /** Layer opacity, 0.05–1. */
  opacity: number;
  /** Primary structural colour: links, contour lines, grid. */
  accent: string;
  /** Secondary accent light: points, ribbons, highlighted intersections. */
  secondary: string;
  /** Optional solid base colour; null follows the active theme. */
  background: string | null;
}

export const DEFAULT_INTERACTIVE_BACKGROUND: InteractiveBackgroundSettings = {
  enabled: false,
  preset: 'particles',
  intensity: 0.8,
  speed: 0.55,
  density: 0.6,
  cursor: true,
  opacity: 0.9,
  accent: '#9ca3af',
  secondary: '#22d3ee',
  background: null,
};

export const HEX = /^#[\da-f]{6}$/i;
const PRESET_IDS = new Set<string>(INTERACTIVE_BACKGROUND_PRESETS.map((preset) => preset.id));

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function numberIn(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function presetOf(value: unknown): InteractiveBackgroundPreset {
  return typeof value === 'string' && PRESET_IDS.has(value)
    ? (value as InteractiveBackgroundPreset)
    : DEFAULT_INTERACTIVE_BACKGROUND.preset;
}

/** Validates a stored or remote settings row. Unknown fields are discarded. */
export function parseInteractiveBackground(value: unknown): InteractiveBackgroundSettings {
  const row = record(value);
  const accent = typeof row.accent === 'string' && HEX.test(row.accent) ? row.accent : null;
  const secondary = typeof row.secondary === 'string' && HEX.test(row.secondary) ? row.secondary : null;
  const background = typeof row.background === 'string' && HEX.test(row.background) ? row.background : null;
  return {
    enabled: row.enabled === true,
    preset: presetOf(row.preset),
    intensity: numberIn(row.intensity, DEFAULT_INTERACTIVE_BACKGROUND.intensity, 0.15, 1),
    speed: numberIn(row.speed, DEFAULT_INTERACTIVE_BACKGROUND.speed, 0.1, 2.5),
    density: numberIn(row.density, DEFAULT_INTERACTIVE_BACKGROUND.density, 0.1, 1),
    cursor: row.cursor !== false,
    opacity: numberIn(row.opacity, DEFAULT_INTERACTIVE_BACKGROUND.opacity, 0.05, 1),
    accent: accent ?? DEFAULT_INTERACTIVE_BACKGROUND.accent,
    secondary: secondary ?? DEFAULT_INTERACTIVE_BACKGROUND.secondary,
    background,
  };
}

export function presetInfo(id: InteractiveBackgroundPreset) {
  return INTERACTIVE_BACKGROUND_PRESETS.find((preset) => preset.id === id)
    ?? INTERACTIVE_BACKGROUND_PRESETS[0];
}
