// Canvas renderer for the interactive backgrounds.
//
// The renderer is deliberately a plain class with no React state: the
// component owns one animation frame loop, and every draw reads preallocated
// particles/stars. Device pixel ratio is capped, particle counts are bounded,
// and a still frame is a single draw so reduced-motion and low-end mode do no
// continuous work.
//
// Shapes are built from measured proportions rather than decorative filters:
// no drop shadows, no blur passes and no per-frame gradients. Colours, the
// pointer sprite and the aurora gradients are cached and rebuilt only when a
// setting changes. Geometry that depends on the surface size is rebuilt on
// resize, not in the draw loop.
//
// Two colours drive every preset. The primary is the structural ink (links,
// contour lines, grid); the secondary is the accent light (points, ribbons,
// highlighted intersections). They are deliberately kept separate so a
// visitor can choose a calm base and a brighter accent without the whole
// layer turning into one flat tint.

import type { InteractiveBackgroundPreset } from './interactiveBackground';

export interface RenderOptions {
  preset: InteractiveBackgroundPreset;
  intensity: number;
  speed: number;
  density: number;
  cursor: boolean;
  accent: string;
  secondary: string;
  dark: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  phase: number;
  depth: number;
  /** 0 uses the primary ink, 1 the secondary accent. */
  tone: number;
}

interface Star {
  x: number;
  y: number;
  z: number;
  phase: number;
  /** Previous projected position, for the short depth trail. */
  px: number;
  py: number;
  tone: number;
}

const MAX_DPR = 1.5;
const MAX_PARTICLES = 110;
const MAX_STARS = 190;
const TAU = Math.PI * 2;
const REFERENCE_AREA = 1100 * 700;

// Static's two sweeping arc families are proportional to the surface. Keeping
// the fractions here lets the draw loop use numbers instead of allocating
// origin objects every frame.
const STATIC_ARCS = [
  { x: 0.16, y: 0.84, reach: 0.62, phase: 0 },
  { x: 0.88, y: 0.1, reach: 0.5, phase: 1.4 },
] as const;

// Particle links fade with their length in three measured bands. Three strokes
// keep every line in one path without an rgba string per pair, so the field
// reads as depth rather than a flat mesh. The middle band carries the
// secondary colour so the network has two tones without doubling the paths.
const LINK_BANDS = [
  { cut: 0.25, dark: 0.46, light: 0.34, tone: 0 },
  { cut: 0.6, dark: 0.26, light: 0.2, tone: 1 },
  { cut: 1, dark: 0.16, light: 0.12, tone: 0 },
] as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function rgba(hex: string, alpha: number): string {
  // Parse the six hex digits directly: this is only used when a colour string
  // is not already cached, so it must not allocate a RegExp or match array.
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  const int = Number.parseInt(clean, 16);
  if (!Number.isFinite(int) || clean.length !== 6) return `rgba(156, 163, 175, ${alpha})`;
  const r = (int >> 16) & 255;
  const g = (int >> 8) & 255;
  const b = int & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// A light surface needs a deeper tint: the same pale cyan that reads on black
// almost disappears on paper white. Mixing toward the ink colour keeps the
// chosen colour recognisable without raising opacity or adding glow.
function readableAccent(accent: string, dark: boolean): string {
  if (dark) return accent;
  const clean = accent.startsWith('#') ? accent.slice(1) : accent;
  const source = Number.parseInt(clean, 16);
  const ink = 0x14181d;
  if (!Number.isFinite(source) || clean.length !== 6) return accent;
  const mix = (shift: number) => {
    const from = (source >> shift) & 255;
    const to = (ink >> shift) & 255;
    return Math.round(from * 0.58 + to * 0.42) & 255;
  };
  const value = (mix(16) << 16) | (mix(8) << 8) | mix(0);
  return `#${value.toString(16).padStart(6, '0')}`;
}

function makeSprite(accent: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  if (!context) return canvas;
  const gradient = context.createRadialGradient(128, 128, 0, 128, 128, 128);
  gradient.addColorStop(0, rgba(accent, 0.4));
  gradient.addColorStop(0.5, rgba(accent, 0.14));
  gradient.addColorStop(1, rgba(accent, 0));
  context.fillStyle = gradient;
  context.fillRect(0, 0, 256, 256);
  return canvas;
}

export class BackgroundScene {
  private readonly canvas: HTMLCanvasElement;
  private readonly context: CanvasRenderingContext2D | null;
  private width = 0;
  private height = 0;
  private options: RenderOptions = {
    preset: 'particles',
    intensity: 0.55,
    speed: 0.55,
    density: 0.5,
    cursor: true,
    accent: '#9ca3af',
    secondary: '#22d3ee',
    dark: true,
  };
  private particles: Particle[] = [];
  private stars: Star[] = [];
  private sprites: HTMLCanvasElement[] = [];
  private particleDensity = -1;
  private particleWidth = 0;
  private particleHeight = 0;
  private starDensity = -1;
  private starWidth = 0;
  private starHeight = 0;
  private lastTime = 0;
  private pointerX = 0;
  private pointerY = 0;
  private pointerActive = false;
  /** Eased copy of the pointer, so the field follows rather than snaps. */
  private pointerEasedX = 0;
  private pointerEasedY = 0;
  private pointerStrength = 0;
  private contourPhase: number[] = [0, 2.1, 4.2, 5.9];
  private contourWidth = 0;
  private contourHeight = 0;
  private contourCenters: { x: number; y: number; radius: number }[] = [];
  /** Quantised alpha to rgba string: one array lookup, no string key. */
  private colorCache: string[] = [];
  private colorCacheAccent = '';
  private secondaryCache: string[] = [];
  private secondaryCacheAccent = '';
  private auroraGradient: CanvasGradient | null = null;
  private auroraGradientKey = '';
  private auroraGradientB: CanvasGradient | null = null;
  private auroraGradientBKey = '';
  private auroraFloor: CanvasGradient | null = null;
  private auroraFloorKey = '';
  private gridStroke: CanvasGradient | null = null;
  private gridStrokeKey = '';

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.context = canvas.getContext('2d', { alpha: true });
  }

  resize(width: number, height: number, dpr: number): void {
    const ratio = clamp(dpr || 1, 1, MAX_DPR);
    this.width = Math.max(1, Math.round(width));
    this.height = Math.max(1, Math.round(height));
    const pixelWidth = Math.round(this.width * ratio);
    const pixelHeight = Math.round(this.height * ratio);
    if (this.canvas.width !== pixelWidth || this.canvas.height !== pixelHeight) {
      this.canvas.width = pixelWidth;
      this.canvas.height = pixelHeight;
    }
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.context?.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.rebuild();
  }

  configure(options: RenderOptions): void {
    // Older callers and older stored rows may omit the secondary colour. It
    // falls back to the documented default instead of throwing in the loop.
    const secondary = typeof options.secondary === 'string' ? options.secondary : '#22d3ee';
    const accent = typeof options.accent === 'string' ? options.accent : '#9ca3af';
    const next = {
      ...options,
      accent: readableAccent(accent, options.dark),
      secondary: readableAccent(secondary, options.dark),
    };
    const accentChanged = next.accent !== this.options.accent;
    const secondaryChanged = next.secondary !== this.options.secondary;
    const presetChanged = next.preset !== this.options.preset;
    this.options = next;
    if (accentChanged) {
      this.sprites = [];
      this.colorCache = [];
      this.auroraGradient = null;
    }
    if (secondaryChanged) {
      this.secondaryCache = [];
      this.auroraGradientB = null;
    }
    if (presetChanged) {
      // Switching presets releases the previous preset's geometry instead of
      // keeping every field in memory for the life of the page.
      this.particles = [];
      this.stars = [];
      this.particleDensity = -1;
      this.starDensity = -1;
      this.sprites = [];
    }
    this.rebuild();
  }

  setPointer(x: number, y: number, active: boolean): void {
    this.pointerX = x;
    this.pointerY = y;
    this.pointerActive = active;
    if (!active) {
      this.pointerEasedX = x;
      this.pointerEasedY = y;
      this.pointerStrength = 0;
    }
  }

  /** Releases cached canvases and gradients. The component owns the loop. */
  dispose(): void {
    this.particles = [];
    this.stars = [];
    this.sprites = [];
    this.colorCache = [];
    this.secondaryCache = [];
    this.auroraGradient = null;
    this.auroraGradientB = null;
    this.auroraFloor = null;
    this.gridStroke = null;
    this.contourCenters = [];
    this.lastTime = 0;
  }

  /** Cached primary colour text, quantised to 256 alpha steps. */
  private color(alpha: number): string {
    const index = Math.round(Math.max(0, Math.min(1, alpha)) * 255);
    if (this.colorCacheAccent !== this.options.accent || this.colorCache.length === 0) {
      this.colorCache = Array.from({ length: 256 }, (_, step) => rgba(this.options.accent, step / 255));
      this.colorCacheAccent = this.options.accent;
    }
    return this.colorCache[index];
  }

  /** Cached secondary colour text, same quantisation as the primary. */
  private secondary(alpha: number): string {
    const index = Math.round(Math.max(0, Math.min(1, alpha)) * 255);
    if (this.secondaryCacheAccent !== this.options.secondary || this.secondaryCache.length === 0) {
      this.secondaryCache = Array.from({ length: 256 }, (_, step) => rgba(this.options.secondary, step / 255));
      this.secondaryCacheAccent = this.options.secondary;
    }
    return this.secondaryCache[index];
  }

  private rebuild(): void {
    const density = this.options.density;
    if (
      this.options.preset === 'particles' &&
      (this.particleDensity !== density || this.particleWidth !== this.width || this.particleHeight !== this.height)
    ) {
      this.particleDensity = density;
      this.particleWidth = this.width;
      this.particleHeight = this.height;
      // Stratified jitter: one candidate per cell keeps points apart, so the
      // network reads as an even field instead of a few dense clumps joined by
      // long, empty chains. Small surfaces (the settings preview) get a
      // proportionally smaller field so they do not become a full-mesh web.
      const areaScale = clamp((this.width * this.height) / REFERENCE_AREA, 0.45, 1);
      const count = Math.round(clamp((18 + density * 82) * areaScale, 18, MAX_PARTICLES));
      const columns = Math.max(1, Math.ceil(Math.sqrt(count * (this.width / Math.max(1, this.height)))));
      const rows = Math.max(1, Math.ceil(count / columns));
      const cellWidth = this.width / columns;
      const cellHeight = this.height / rows;
      const particles: Particle[] = [];
      for (let index = 0; index < count; index += 1) {
        const column = index % columns;
        const row = Math.floor(index / columns);
        const depth = 0.55 + Math.random() * 0.45;
        particles.push({
          x: (column + 0.15 + Math.random() * 0.7) * cellWidth,
          y: (row + 0.15 + Math.random() * 0.7) * cellHeight,
          vx: (Math.random() - 0.5) * 11 * depth,
          vy: (Math.random() - 0.5) * 11 * depth,
          r: (0.6 + Math.random() * 1.2) * depth,
          phase: Math.random() * TAU,
          depth,
          tone: index % 4 === 0 ? 1 : 0,
        });
      }
      this.particles = particles;
    }
    if (
      this.options.preset === 'starfield' &&
      (this.starDensity !== density || this.starWidth !== this.width || this.starHeight !== this.height)
    ) {
      this.starDensity = density;
      this.starWidth = this.width;
      this.starHeight = this.height;
      const count = Math.round(clamp(90 + density * 120, 90, MAX_STARS));
      this.stars = Array.from({ length: count }, (_, index) => ({
        x: Math.random() * 2 - 1,
        y: Math.random() * 2 - 1,
        z: 0.08 + Math.random() * 0.92,
        phase: Math.random() * TAU,
        px: Number.NaN,
        py: Number.NaN,
        tone: index % 5 === 0 ? 1 : 0,
      }));
    }
    if (this.contourWidth !== this.width || this.contourHeight !== this.height) {
      this.contourWidth = this.width;
      this.contourHeight = this.height;
      const minSide = Math.min(this.width, this.height);
      this.contourCenters = [
        { x: this.width * 0.3, y: this.height * 0.42, radius: minSide * 0.09 },
        { x: this.width * 0.72, y: this.height * 0.62, radius: minSide * 0.075 },
        { x: this.width * 0.54, y: this.height * 0.22, radius: minSide * 0.055 },
        { x: this.width * 0.18, y: this.height * 0.82, radius: minSide * 0.06 },
      ];
    }
    // The aurora gradients depend on the surface height and the strength.
    const key = `${this.options.accent}|${this.options.dark}|${this.height}|${this.options.intensity.toFixed(2)}`;
    if (this.auroraGradientKey !== key) {
      this.auroraGradientKey = key;
      this.auroraGradient = null;
    }
    const keyB = `${this.options.secondary}|${this.options.dark}|${this.height}|${this.options.intensity.toFixed(2)}`;
    if (this.auroraGradientBKey !== keyB) {
      this.auroraGradientBKey = keyB;
      this.auroraGradientB = null;
      this.auroraFloorKey = '';
    }
    if (this.auroraFloorKey !== keyB) {
      this.auroraFloorKey = keyB;
      this.auroraFloor = null;
    }
    const gridKey = `${this.options.accent}|${this.options.dark}|${this.height}|${this.options.intensity.toFixed(2)}`;
    if (this.gridStrokeKey !== gridKey) {
      this.gridStrokeKey = gridKey;
      this.gridStroke = null;
    }
  }

  /** Draws one frame. `time` is performance.now(); `still` freezes motion. */
  draw(time: number, still = false): void {
    const context = this.context;
    if (!context || this.width <= 0 || this.height <= 0) return;
    const delta = this.lastTime ? Math.min(0.05, Math.max(0, (time - this.lastTime) / 1000)) : 0;
    this.lastTime = time;
    // A still frame must be repeatable: snap the pointer instead of easing it,
    // otherwise two draws of the same frame would differ and the background
    // would keep repainting under reduced motion.
    if (still) {
      this.pointerEasedX = this.pointerX;
      this.pointerEasedY = this.pointerY;
      this.pointerStrength = this.pointerActive ? 1 : 0;
    } else {
      const ease = Math.min(1, delta * 6);
      this.pointerEasedX += (this.pointerX - this.pointerEasedX) * ease;
      this.pointerEasedY += (this.pointerY - this.pointerEasedY) * ease;
      this.pointerStrength += ((this.pointerActive ? 1 : 0) - this.pointerStrength) * ease;
    }
    context.clearRect(0, 0, this.width, this.height);
    switch (this.options.preset) {
      case 'particles':
        this.drawParticles(context, time, delta, still);
        break;
      case 'aurora':
        this.drawAurora(context, time, still);
        break;
      case 'contour':
        this.drawContour(context, delta, still);
        break;
      case 'grid':
        this.drawGrid(context, time, still);
        break;
      case 'starfield':
        this.drawStarfield(context, time, delta, still);
        break;
      case 'static':
        this.drawStatic(context);
        break;
    }
  }

  private drawParticles(context: CanvasRenderingContext2D, time: number, delta: number, still: boolean): void {
    const intensity = this.options.intensity;
    const dark = this.options.dark;
    const step = still ? 0 : delta * this.options.speed;
    // A connection length tuned for the library would connect almost every
    // pair in the short settings preview. Scale it with the surface instead.
    const connection = 122 * clamp(Math.sqrt((this.width * this.height) / REFERENCE_AREA), 0.4, 1);
    const connectionSquared = connection * connection;
    const pointerRadius = 190;
    const pointerSquared = pointerRadius * pointerRadius;
    const pointerX = this.pointerEasedX;
    const pointerY = this.pointerEasedY;
    const pointer = this.pointerStrength * (this.options.cursor ? 1 : 0);

    for (const particle of this.particles) {
      if (!still) {
        // A slow perpendicular wobble keeps the drift organic without adding
        // noise or extra allocations.
        particle.x += (particle.vx + Math.sin(time * 0.0004 + particle.phase) * 1.6) * step;
        particle.y += (particle.vy + Math.cos(time * 0.0003 + particle.phase) * 1.6) * step;
        if (particle.x < -8) particle.x = this.width + 8;
        else if (particle.x > this.width + 8) particle.x = -8;
        if (particle.y < -8) particle.y = this.height + 8;
        else if (particle.y > this.height + 8) particle.y = -8;
      }
      if (pointer > 0) {
        const dx = particle.x - pointerX;
        const dy = particle.y - pointerY;
        const distance = dx * dx + dy * dy;
        if (distance > 1 && distance < pointerSquared) {
          const force = (1 - distance / pointerSquared) * 0.5 * pointer;
          const length = Math.sqrt(distance);
          // Push away and curl a little: a field parting around the pointer,
          // not a magnet.
          particle.x += (dx / length) * force + (-dy / length) * force * 0.55;
          particle.y += (dy / length) * force + (dx / length) * force * 0.55;
        }
      }
    }

    // Connections first, then the points. A point is always drawn on top of
    // its own lines, so the field keeps a clear, structural read. Each band is
    // one path: a link is drawn in exactly the band its length falls into.
    context.lineWidth = 0.65;
    let lower = 0;
    for (const band of LINK_BANDS) {
      const upper = connectionSquared * band.cut;
      // Call through the instance. Detaching `this.color` into a variable would
      // lose `this` and crash the whole page on the first particle frame.
      const alpha = (dark ? band.dark : band.light) * intensity;
      context.strokeStyle = band.tone === 0 ? this.color(alpha) : this.secondary(alpha);
      context.beginPath();
      for (let i = 0; i < this.particles.length; i += 1) {
        const a = this.particles[i];
        for (let j = i + 1; j < this.particles.length; j += 1) {
          const b = this.particles[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const squared = dx * dx + dy * dy;
          if (squared >= lower && squared < upper) {
            context.moveTo(a.x, a.y);
            context.lineTo(b.x, b.y);
          }
        }
      }
      context.stroke();
      lower = upper;
    }

    if (pointer > 0.02) {
      this.ensureSprites();
      const size = 260;
      context.save();
      context.globalCompositeOperation = dark ? 'lighter' : 'source-over';
      context.globalAlpha = 0.16 * intensity * pointer;
      context.drawImage(this.sprites[1] ?? this.sprites[0], pointerX - size / 2, pointerY - size / 2, size, size);
      context.restore();
      context.globalAlpha = 1;
    }

    for (const particle of this.particles) {
      const twinkle = still ? 1 : 0.8 + Math.sin(time * 0.0011 + particle.phase) * 0.2;
      context.fillStyle = particle.tone === 1
        ? this.secondary((dark ? 0.95 : 0.75) * intensity * particle.depth)
        : this.color((dark ? 0.9 : 0.7) * intensity * particle.depth);
      context.beginPath();
      context.arc(particle.x, particle.y, particle.r * twinkle, 0, TAU);
      context.fill();
    }
  }

  private ensureSprites(): void {
    if (this.sprites.length < 2) {
      this.sprites = [makeSprite(this.options.accent), makeSprite(this.options.secondary)];
    }
  }

  private auroraSurface(context: CanvasRenderingContext2D): CanvasGradient {
    if (this.auroraGradient) return this.auroraGradient;
    const dark = this.options.dark;
    const intensity = this.options.intensity;
    const gradient = context.createLinearGradient(0, 0, 0, this.height);
    // A curtain is brightest near its top, thins into the page and vanishes
    // before the bottom edge. Three stops keep the falloff smooth without a
    // blur pass or a large sprite.
    gradient.addColorStop(0, this.color((dark ? 0.42 : 0.28) * intensity));
    gradient.addColorStop(0.42, this.color((dark ? 0.24 : 0.16) * intensity));
    gradient.addColorStop(0.78, this.color((dark ? 0.07 : 0.05) * intensity));
    gradient.addColorStop(1, this.color(0));
    this.auroraGradient = gradient;
    return gradient;
  }

  /** Soft floor light. A flat rect would leave a hard horizontal edge. */
  private auroraFloorSurface(context: CanvasRenderingContext2D): CanvasGradient {
    if (this.auroraFloor) return this.auroraFloor;
    const gradient = context.createLinearGradient(0, this.height * 0.6, 0, this.height);
    gradient.addColorStop(0, this.secondary(0));
    gradient.addColorStop(1, this.secondary((this.options.dark ? 0.07 : 0.045) * this.options.intensity));
    this.auroraFloor = gradient;
    return gradient;
  }

  /** Vertical grid ink: transparent at the horizon, present at the bottom. */
  private gridStrokeSurface(context: CanvasRenderingContext2D): CanvasGradient {
    if (this.gridStroke) return this.gridStroke;
    const gradient = context.createLinearGradient(0, this.height * 0.38, 0, this.height);
    gradient.addColorStop(0, this.color(0));
    gradient.addColorStop(0.22, this.color((this.options.dark ? 0.1 : 0.08) * this.options.intensity));
    gradient.addColorStop(1, this.color((this.options.dark ? 0.3 : 0.22) * this.options.intensity));
    this.gridStroke = gradient;
    return gradient;
  }

  private auroraSurfaceB(context: CanvasRenderingContext2D): CanvasGradient {
    if (this.auroraGradientB) return this.auroraGradientB;
    const dark = this.options.dark;
    const intensity = this.options.intensity;
    const gradient = context.createLinearGradient(0, 0, 0, this.height);
    gradient.addColorStop(0, this.secondary((dark ? 0.36 : 0.24) * intensity));
    gradient.addColorStop(0.46, this.secondary((dark ? 0.2 : 0.14) * intensity));
    gradient.addColorStop(0.8, this.secondary((dark ? 0.06 : 0.045) * intensity));
    gradient.addColorStop(1, this.secondary(0));
    this.auroraGradientB = gradient;
    return gradient;
  }

  private drawAurora(context: CanvasRenderingContext2D, time: number, still: boolean): void {
    const t = still ? 0 : time * 0.00006 * this.options.speed;
    const density = this.options.density;
    const count = Math.round(3 + density * 5);
    const width = this.width;
    const height = this.height;
    const dark = this.options.dark;
    const intensity = this.options.intensity;
    const gradient = this.auroraSurface(context);
    const gradientB = this.auroraSurfaceB(context);
    context.save();
    // Additive light only on a dark surface; on a light theme the curtain is
    // painted normally so the accent stays a legible tint, never a glow.
    context.globalCompositeOperation = dark ? 'lighter' : 'source-over';

    const samples = 14;
    // Each curtain is several thin strips with a bell-shaped alpha profile.
    // That softens both vertical edges without a blur filter or a per-pixel
    // gradient, so a curtain reads as light rather than a painted column.
    const strips = 11;
    for (let index = 0; index < count; index += 1) {
      const spread = count === 1 ? 0.5 : index / (count - 1);
      const baseX = width * (0.05 + spread * 0.9);
      const sway = Math.sin(t * (0.7 + index * 0.11) + index * 1.7) * width * 0.045;
      const band = width * (0.035 + ((index * 37) % 11) / 125);
      // Every curtain runs past the bottom edge: the cached falloff reaches
      // zero exactly at the canvas height, so stopping a ribbon mid-page would
      // leave a hard horizontal cut. Length variation comes from the taper and
      // the strand instead.
      const bottom = height * 1.04;
      const lean = Math.sin(index * 2.1) * width * 0.045;
      const edgeWave = Math.sin(t * 0.9 + index * 2.3) * width * 0.014;
      context.fillStyle = index % 3 === 1 ? gradientB : gradient;

      for (let strip = 0; strip < strips; strip += 1) {
        const from = strip / strips;
        const to = (strip + 1) / strips;
        const middle = (from + to) / 2;
        // Bell profile: the middle strip carries the light, the outer strips
        // fall to nothing.
        const profile = Math.pow(1 - Math.abs(middle * 2 - 1), 1.5);
        context.globalAlpha = profile * (dark ? 0.55 : 0.5);
        context.beginPath();
        for (let step = 0; step <= samples; step += 1) {
          const ratio = step / samples;
          const y = -height * 0.08 + ratio * (bottom + height * 0.08);
          const wave = Math.sin(ratio * 3.1 + t * 1.4 + index) * width * 0.014;
          const taper = 0.5 + ratio * 0.5;
          const x = baseX + sway + lean * ratio + wave + edgeWave * ratio
            - band * taper + from * band * 2 * taper;
          if (step === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        }
        for (let step = samples; step >= 0; step -= 1) {
          const ratio = step / samples;
          const y = -height * 0.08 + ratio * (bottom + height * 0.08);
          const wave = Math.sin(ratio * 3.1 + t * 1.4 + index) * width * 0.014;
          const taper = 0.5 + ratio * 0.5;
          const x = baseX + sway + lean * ratio + wave + edgeWave * ratio
            - band * taper + to * band * 2 * taper;
          context.lineTo(x, y);
        }
        context.closePath();
        context.fill();
      }

      // One narrow strand per curtain gives the vertical striation that makes
      // the shape read as aurora rather than a soft cloud.
      context.globalAlpha = 1;
      context.strokeStyle = index % 2 === 0
        ? this.secondary((dark ? 0.2 : 0.13) * intensity)
        : this.color((dark ? 0.16 : 0.1) * intensity);
      context.lineWidth = 0.7;
      context.beginPath();
      for (let step = 0; step <= samples; step += 1) {
        const ratio = (step / samples) * 0.86;
        const y = -height * 0.08 + ratio * (bottom + height * 0.08);
        const wave = Math.sin(ratio * 3.1 + t * 1.4 + index) * width * 0.014;
        const x = baseX + sway + lean * ratio + wave + edgeWave * ratio
          + Math.sin(ratio * 7 + index) * band * 0.22;
        if (step === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      }
      context.stroke();
    }

    // A soft floor light anchors the ribbons instead of letting them float.
    context.globalAlpha = 1;
    context.fillStyle = this.auroraFloorSurface(context);
    context.fillRect(0, height * 0.6, width, height * 0.4);
    context.restore();
    context.globalCompositeOperation = 'source-over';
    context.globalAlpha = 1;
  }

  private drawContour(context: CanvasRenderingContext2D, delta: number, still: boolean): void {
    const intensity = this.options.intensity;
    const dark = this.options.dark;
    const density = this.options.density;
    if (!still) {
      for (let i = 0; i < this.contourPhase.length; i += 1) {
        this.contourPhase[i] += delta * this.options.speed * (0.16 + i * 0.05);
      }
    }
    const centerCount = Math.round(1 + density * 3);
    const levels = Math.round(4 + density * 5);
    const pointer = this.pointerStrength * (this.options.cursor ? 1 : 0);
    context.lineWidth = 0.8;
    for (let centerIndex = 0; centerIndex < centerCount; centerIndex += 1) {
      const center = this.contourCenters[centerIndex];
      if (!center) continue;
      const phase = this.contourPhase[centerIndex % this.contourPhase.length];
      const px = pointer > 0 ? (this.pointerEasedX - center.x) * 0.04 * pointer : 0;
      const py = pointer > 0 ? (this.pointerEasedY - center.y) * 0.04 * pointer : 0;
      const pointerDistance = pointer > 0
        ? Math.hypot(this.pointerEasedX - center.x, this.pointerEasedY - center.y)
        : 0;
      const spacing = 15 + (1 - density) * 10;
      for (let level = 0; level < levels; level += 1) {
        // A ripple travels outward from the pointer and fades with distance:
        // the cursor disturbs the field instead of dragging the whole shape.
        const baseRadius = center.radius + level * spacing + Math.sin(phase + level * 0.5) * 3.5;
        const ripple = pointer > 0
          ? Math.sin((baseRadius - pointerDistance) * 0.045 + phase) * 7 * pointer
          : 0;
        const radius = baseRadius + ripple;
        const alpha = (dark ? 0.4 : 0.28) * intensity * (1 - level * 0.055);
        context.strokeStyle = level % 3 === 1
          ? this.secondary(Math.max(0.03, alpha * 0.82))
          : this.color(Math.max(0.035, alpha));
        context.beginPath();
        const segments = 72;
        for (let step = 0; step <= segments; step += 1) {
          const angle = (step / segments) * TAU;
          // Two low harmonics: an organic contour, never a wobbly circle.
          const wobble =
            Math.sin(angle * 3 + phase + level * 0.24) * 7 +
            Math.sin(angle * 5 - phase * 0.7 + level * 0.14) * 3;
          const x = center.x + px + Math.cos(angle) * (radius + wobble) * 1.12;
          const y = center.y + py + Math.sin(angle) * (radius + wobble * 0.82);
          if (step === 0) context.moveTo(x, y);
          else context.lineTo(x, y);
        }
        context.closePath();
        context.stroke();
      }
    }
  }

  private drawGrid(context: CanvasRenderingContext2D, time: number, still: boolean): void {
    const intensity = this.options.intensity;
    const dark = this.options.dark;
    const density = this.options.density;
    const horizon = this.height * 0.38;
    const bottom = this.height + 2;
    const pointer = this.pointerStrength * (this.options.cursor ? 1 : 0);
    const vanishX = this.width / 2 + pointer * (this.pointerEasedX - this.width / 2) * 0.16;
    const scroll = still ? 0 : (time * 0.00005 * this.options.speed) % 1;
    const columns = Math.round(10 + density * 16);
    const rows = Math.round(14 + density * 14);
    context.lineWidth = 0.65;

    // Vertical lines converge on a single vanishing point. The outer lines
    // stop at the horizon so no stroke draws a hard edge above it.
    // A vertical gradient keeps the vanishing point dark: twenty-odd lines
    // meeting on one pixel would otherwise paint a bright spike.
    context.strokeStyle = this.gridStrokeSurface(context);
    context.beginPath();
    for (let index = -columns; index <= columns; index += 1) {
      const x = this.width / 2 + (index / columns) * this.width * 1.5;
      context.moveTo(vanishX, horizon);
      context.lineTo(x, bottom);
    }
    context.stroke();

    // Horizontal lines use a quadratic spacing so the near grid is wider, and
    // fade towards the horizon instead of stacking into a dense band.
    const rowY: number[] = [];
    for (let index = 0; index < rows; index += 1) {
      const ratio = clamp((index + scroll) / rows, 0, 1);
      const y = horizon + (bottom - horizon) * ratio * ratio;
      rowY.push(y);
      const alpha = (dark ? 0.3 : 0.22) * intensity * (0.18 + ratio * 0.82);
      context.strokeStyle = this.color(Math.max(0.025, alpha));
      context.beginPath();
      context.moveTo(0, y);
      context.lineTo(this.width, y);
      context.stroke();
    }

    // A secondary horizon line gives the geometry a light source.
    context.strokeStyle = this.secondary((dark ? 0.34 : 0.26) * intensity);
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(0, horizon);
    context.lineTo(this.width, horizon);
    context.stroke();

    if (pointer > 0.02) {
      // Intersections close to the pointer brighten: the grid reacts where the
      // visitor is, and the rest stays a quiet structure.
      context.fillStyle = this.secondary(0.55 * intensity * pointer);
      for (const y of rowY) {
        if (Math.abs(y - this.pointerEasedY) > 260) continue;
        for (let index = -columns; index <= columns; index += 1) {
          const bottomX = this.width / 2 + (index / columns) * this.width * 1.5;
          const ratio = (y - horizon) / (bottom - horizon);
          if (ratio < 0) continue;
          const x = vanishX + (bottomX - vanishX) * ratio;
          const distance = Math.hypot(x - this.pointerEasedX, y - this.pointerEasedY);
          if (distance > 260) continue;
          const alpha = (1 - distance / 260) * pointer;
          context.globalAlpha = alpha;
          context.beginPath();
          context.arc(x, y, 1.4, 0, TAU);
          context.fill();
        }
      }
      context.globalAlpha = 1;
      this.ensureSprites();
      const size = 230;
      context.save();
      context.globalCompositeOperation = dark ? 'lighter' : 'source-over';
      context.globalAlpha = 0.2 * intensity * pointer;
      context.drawImage(this.sprites[1] ?? this.sprites[0], this.pointerEasedX - size / 2, this.pointerEasedY - size / 2, size, size);
      context.restore();
      context.globalAlpha = 1;
    }
  }

  private drawStarfield(context: CanvasRenderingContext2D, time: number, delta: number, still: boolean): void {
    const intensity = this.options.intensity;
    const dark = this.options.dark;
    const pointer = this.pointerStrength * (this.options.cursor ? 1 : 0);
    // A restrained parallax: the whole field leans a little towards the
    // pointer instead of any individual star chasing it.
    const parallaxX = pointer * (this.pointerEasedX - this.width / 2) * 0.06;
    const parallaxY = pointer * (this.pointerEasedY - this.height / 2) * 0.06;
    const centerX = this.width / 2 + parallaxX;
    const centerY = this.height / 2 + parallaxY;
    const scale = Math.max(this.width, this.height) * 0.55;
    const move = still ? 0 : delta * this.options.speed * 0.045;
    context.lineWidth = 0.6;
    for (const star of this.stars) {
      if (!still) {
        star.z -= move;
        if (star.z < 0.06) {
          star.z = 1;
          star.x = Math.random() * 2 - 1;
          star.y = Math.random() * 2 - 1;
          star.px = Number.NaN;
          star.py = Number.NaN;
          star.tone = Math.random() < 0.2 ? 1 : 0;
        }
      }
      const x = centerX + (star.x / star.z) * scale * 0.12;
      const y = centerY + (star.y / star.z) * scale * 0.12;
      if (x < -4 || x > this.width + 4 || y < -4 || y > this.height + 4) continue;
      const twinkle = 0.68 + Math.sin(time * 0.001 + star.phase) * 0.32;
      // Keep the farthest stars just visible on a dark page: at the old floor
      // only a handful of near stars survived a compressed screenshot.
      const alpha = clamp((1 - star.z) * 0.78 + 0.2, 0.12, 0.9) * intensity * twinkle;
      // A short trail on the closest stars only: motion is felt, not painted
      // as long light streaks.
      if (!still && star.z < 0.4 && Number.isFinite(star.px)) {
        context.strokeStyle = star.tone === 1
          ? this.secondary(alpha * (dark ? 0.4 : 0.3))
          : this.color(alpha * (dark ? 0.32 : 0.22));
        context.beginPath();
        context.moveTo(star.px, star.py);
        context.lineTo(x, y);
        context.stroke();
      }
      star.px = x;
      star.py = y;
      const ink = star.tone === 1 ? this.secondary(dark ? alpha : alpha * 0.85) : this.color(dark ? alpha : alpha * 0.85);
      context.fillStyle = ink;
      context.beginPath();
      context.arc(x, y, 0.7 + (1 - star.z) * 1.5, 0, TAU);
      context.fill();
    }
  }

  private drawStatic(context: CanvasRenderingContext2D): void {
    const intensity = this.options.intensity;
    const dark = this.options.dark;
    const density = this.options.density;
    const width = this.width;
    const height = this.height;
    const minSide = Math.min(width, height);

    // A fine dot matrix is the field; two families of concentric hairlines give
    // it an engraved, deliberate composition. Everything is one weight and one
    // palette, so the layer stays quiet behind text and cards.
    const spacing = 34 - density * 12;
    context.fillStyle = this.color((dark ? 0.16 : 0.12) * intensity);
    for (let y = spacing / 2; y < height; y += spacing) {
      for (let x = spacing / 2; x < width; x += spacing) {
        context.beginPath();
        context.arc(x, y, 0.55, 0, TAU);
        context.fill();
      }
    }

    context.lineWidth = 0.65;
    const rings = Math.round(9 + density * 5);
    STATIC_ARCS.forEach((origin, originIndex) => {
      const originX = width * origin.x;
      const originY = height * origin.y;
      const reach = minSide * origin.reach;
      context.strokeStyle = originIndex === 0
        ? this.color((dark ? 0.2 : 0.15) * intensity)
        : this.secondary((dark ? 0.22 : 0.16) * intensity);
      for (let ring = 1; ring <= rings; ring += 1) {
        const radius = (ring / rings) * reach;
        context.beginPath();
        // Arc only: a full circle would read as a target, while a sweeping arc
        // stays a compositional line.
        context.arc(originX, originY, radius, -0.35 + origin.phase, Math.PI * 1.25 + origin.phase);
        context.stroke();
      }
    });
  }
}
