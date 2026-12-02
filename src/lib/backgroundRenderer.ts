// Canvas renderer for the interactive backgrounds.
//
// The renderer is deliberately a plain class with no React state: the
// component owns one animation frame loop, and every draw reads preallocated
// particles/sprites. Device pixel ratio is capped, particle counts are bounded,
// and a still frame is a single draw so reduced-motion and low-end mode do no
// continuous work.

import type { InteractiveBackgroundPreset } from './interactiveBackground';

export interface RenderOptions {
  preset: InteractiveBackgroundPreset;
  intensity: number;
  speed: number;
  density: number;
  cursor: boolean;
  accent: string;
  dark: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  phase: number;
}

interface Star {
  x: number;
  y: number;
  z: number;
  phase: number;
}

const MAX_DPR = 1.5;
const MAX_PARTICLES = 84;
const MAX_STARS = 180;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function rgba(hex: string, alpha: number): string {
  // Parse the six hex digits directly: this runs inside draw calls, so it must
  // not allocate a RegExp or a match array per invocation.
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  const int = Number.parseInt(clean, 16);
  if (!Number.isFinite(int) || clean.length !== 6) return `rgba(156, 163, 175, ${alpha})`;
  const r = (int >> 16) & 255;
  const g = (int >> 8) & 255;
  const b = int & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function makeSprite(accent: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  if (!context) return canvas;
  const gradient = context.createRadialGradient(128, 128, 0, 128, 128, 128);
  gradient.addColorStop(0, rgba(accent, 0.55));
  gradient.addColorStop(0.45, rgba(accent, 0.22));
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
    dark: true,
  };
  private particles: Particle[] = [];
  private stars: Star[] = [];
  private sprites: HTMLCanvasElement[] = [];
  private particleDensity = -1;
  private starDensity = -1;
  private lastTime = 0;
  private pointerX = 0;
  private pointerY = 0;
  private pointerActive = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.context = canvas.getContext('2d', { alpha: true, desynchronized: true });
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
    const accentChanged = options.accent !== this.options.accent;
    const presetChanged = options.preset !== this.options.preset;
    this.options = options;
    if (accentChanged || presetChanged) this.sprites = [];
    this.rebuild();
  }

  setPointer(x: number, y: number, active: boolean): void {
    this.pointerX = x;
    this.pointerY = y;
    this.pointerActive = active;
  }

  private rebuild(): void {
    if (this.options.preset === 'particles' && this.particleDensity !== this.options.density) {
      this.particleDensity = this.options.density;
      const count = Math.round(clamp(16 + this.options.density * 68, 16, MAX_PARTICLES));
      this.particles = Array.from({ length: count }, () => ({
        x: Math.random() * this.width,
        y: Math.random() * this.height,
        vx: (Math.random() - 0.5) * 9,
        vy: (Math.random() - 0.5) * 9,
        r: 0.7 + Math.random() * 1.3,
        phase: Math.random() * Math.PI * 2,
      }));
    }
    if (this.options.preset === 'starfield' && this.starDensity !== this.options.density) {
      this.starDensity = this.options.density;
      const count = Math.round(clamp(70 + this.options.density * 110, 70, MAX_STARS));
      this.stars = Array.from({ length: count }, () => ({
        x: Math.random() * 2 - 1,
        y: Math.random() * 2 - 1,
        z: 0.08 + Math.random() * 0.92,
        phase: Math.random() * Math.PI * 2,
      }));
    }
  }

  /** Draws one frame. `time` is performance.now(); `still` freezes motion. */
  draw(time: number, still = false): void {
    const context = this.context;
    if (!context || this.width <= 0 || this.height <= 0) return;
    const delta = this.lastTime ? Math.min(0.05, Math.max(0, (time - this.lastTime) / 1000)) : 0;
    this.lastTime = time;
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

  private particleSpeed(): number {
    return this.options.speed;
  }

  private drawParticles(context: CanvasRenderingContext2D, time: number, delta: number, still: boolean): void {
    const intensity = this.options.intensity;
    const accent = this.options.accent;
    const dark = this.options.dark;
    const step = still ? 0 : delta * this.particleSpeed();
    const connection = 118;
    const connectionSquared = connection * connection;
    const pointerRadius = 150;
    const pointerSquared = pointerRadius * pointerRadius;

    for (const particle of this.particles) {
      if (!still) {
        particle.x += particle.vx * step;
        particle.y += particle.vy * step;
        if (particle.x < -8) particle.x = this.width + 8;
        else if (particle.x > this.width + 8) particle.x = -8;
        if (particle.y < -8) particle.y = this.height + 8;
        else if (particle.y > this.height + 8) particle.y = -8;
      }
      if (this.pointerActive && this.options.cursor) {
        const dx = particle.x - this.pointerX;
        const dy = particle.y - this.pointerY;
        const distance = dx * dx + dy * dy;
        if (distance > 1 && distance < pointerSquared) {
          const force = (1 - distance / pointerSquared) * 0.55;
          const length = Math.sqrt(distance);
          particle.x += (dx / length) * force;
          particle.y += (dy / length) * force;
        }
      }
    }

    context.lineWidth = 0.7;
    context.strokeStyle = rgba(accent, (dark ? 0.34 : 0.27) * intensity);
    context.beginPath();
    for (let i = 0; i < this.particles.length; i += 1) {
      const a = this.particles[i];
      for (let j = i + 1; j < this.particles.length; j += 1) {
        const b = this.particles[j];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        if (dx * dx + dy * dy < connectionSquared) {
          context.moveTo(a.x, a.y);
          context.lineTo(b.x, b.y);
        }
      }
    }
    context.stroke();

    context.fillStyle = rgba(accent, (dark ? 0.75 : 0.62) * intensity);
    for (const particle of this.particles) {
      const twinkle = still ? 1 : 0.75 + Math.sin(time * 0.0012 + particle.phase) * 0.25;
      context.beginPath();
      context.arc(particle.x, particle.y, particle.r * twinkle, 0, Math.PI * 2);
      context.fill();
    }
  }

  private ensureSprites(): void {
    if (this.sprites.length === 0) {
      this.sprites = [makeSprite(this.options.accent)];
    }
  }

  private drawAurora(context: CanvasRenderingContext2D, time: number, still: boolean): void {
    this.ensureSprites();
    const sprite = this.sprites[0];
    const t = still ? 0 : time * 0.00008 * this.options.speed;
    const intensity = this.options.intensity;
    const dark = this.options.dark;
    const width = this.width;
    const height = this.height;
    // Long, shallow ellipses read as curtains rather than round glows. They
    // stay few in number and move slowly; the gradient sprite supplies the soft
    // falloff so no hard edge is ever visible.
    const curtains = [
      { x: 0.28 + Math.sin(t * 1.1) * 0.07, y: 0.36 + Math.cos(t * 0.8) * 0.05, size: 0.58, tilt: -0.35, width: 2.2, height: 0.38 },
      { x: 0.64 + Math.cos(t * 0.9) * 0.08, y: 0.52 + Math.sin(t * 1.2) * 0.05, size: 0.5, tilt: 0.42, width: 1.9, height: 0.42 },
      { x: 0.48 + Math.sin(t * 0.6 + 1.6) * 0.1, y: 0.24 + Math.cos(t * 0.7 + 0.5) * 0.03, size: 0.66, tilt: 0.12, width: 2.5, height: 0.34 },
    ];
    context.save();
    context.globalCompositeOperation = dark ? 'lighter' : 'source-over';
    for (const curtain of curtains) {
      const size = Math.max(width, height) * curtain.size;
      context.save();
      context.translate(curtain.x * width, curtain.y * height);
      context.rotate(curtain.tilt);
      context.scale(curtain.width, curtain.height);
      context.globalAlpha = (dark ? 0.36 : 0.28) * intensity;
      context.drawImage(sprite, -size / 2, -size / 2, size, size);
      context.restore();
    }
    context.restore();
    context.globalAlpha = 1;
  }

  private contourPhase: number[] = [0, 2.1, 4.2];

  private drawContour(context: CanvasRenderingContext2D, delta: number, still: boolean): void {
    const intensity = this.options.intensity;
    const accent = this.options.accent;
    const dark = this.options.dark;
    if (!still) {
      for (let i = 0; i < this.contourPhase.length; i += 1) {
        this.contourPhase[i] += delta * this.options.speed * (0.16 + i * 0.05);
      }
    }
    const centers = [
      { x: this.width * 0.32, y: this.height * 0.42, radius: Math.min(this.width, this.height) * 0.1 },
      { x: this.width * 0.72, y: this.height * 0.62, radius: Math.min(this.width, this.height) * 0.08 },
      { x: this.width * 0.54, y: this.height * 0.24, radius: Math.min(this.width, this.height) * 0.06 },
    ];
    context.lineWidth = 0.8;
    for (let centerIndex = 0; centerIndex < centers.length; centerIndex += 1) {
      const center = centers[centerIndex];
      const phase = this.contourPhase[centerIndex];
      const px = this.pointerActive && this.options.cursor
        ? (this.pointerX - center.x) * 0.035
        : 0;
      const py = this.pointerActive && this.options.cursor
        ? (this.pointerY - center.y) * 0.035
        : 0;
      for (let level = 0; level < 7; level += 1) {
        const radius = center.radius + level * 17 + Math.sin(phase + level * 0.5) * 4;
        const alpha = (dark ? 0.42 : 0.3) * intensity * (1 - level * 0.09);
        context.strokeStyle = rgba(accent, Math.max(0.04, alpha));
        context.beginPath();
        for (let step = 0; step <= 72; step += 1) {
          const angle = (step / 72) * Math.PI * 2;
          const wobble =
            Math.sin(angle * 3 + phase + level * 0.28) * 7 +
            Math.sin(angle * 5 - phase * 0.7 + level * 0.16) * 3;
          const x = center.x + px + Math.cos(angle) * (radius + wobble);
          const y = center.y + py + Math.sin(angle) * (radius + wobble * 0.8);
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
    const accent = this.options.accent;
    const dark = this.options.dark;
    const horizon = this.height * 0.38;
    const bottom = this.height + 2;
    const vanishX = this.width / 2 + (this.pointerActive && this.options.cursor
      ? (this.pointerX - this.width / 2) * 0.14
      : 0);
    const scroll = still ? 0 : (time * 0.00006 * this.options.speed) % 1;
    context.lineWidth = 0.65;
    context.strokeStyle = rgba(accent, (dark ? 0.3 : 0.22) * intensity);

    // Vertical lines converge on a single vanishing point.
    context.beginPath();
    const columns = 18;
    for (let index = -columns; index <= columns; index += 1) {
      const x = this.width / 2 + (index / columns) * this.width * 1.5;
      context.moveTo(vanishX, horizon);
      context.lineTo(x, bottom);
    }
    context.stroke();

    // Horizontal lines use a quadratic spacing so the near grid is wider.
    context.beginPath();
    for (let index = 0; index < 22; index += 1) {
      const t = clamp((index + scroll) / 22, 0, 1);
      const y = horizon + (bottom - horizon) * t * t;
      const alpha = (dark ? 0.32 : 0.24) * intensity * (0.25 + t * 0.75);
      context.strokeStyle = rgba(accent, Math.max(0.03, alpha));
      context.beginPath();
      context.moveTo(0, y);
      context.lineTo(this.width, y);
      context.stroke();
    }

    if (this.pointerActive && this.options.cursor) {
      this.ensureSprites();
      const size = 220;
      context.save();
      context.globalCompositeOperation = 'lighter';
      context.globalAlpha = 0.3 * intensity;
      context.drawImage(this.sprites[0], this.pointerX - size / 2, this.pointerY - size / 2, size, size);
      context.restore();
      context.globalAlpha = 1;
    }
  }

  private drawStarfield(context: CanvasRenderingContext2D, time: number, delta: number, still: boolean): void {
    const intensity = this.options.intensity;
    const accent = this.options.accent;
    const dark = this.options.dark;
    const centerX = this.width / 2;
    const centerY = this.height / 2;
    const scale = Math.max(this.width, this.height) * 0.55;
    const move = still ? 0 : delta * this.options.speed * 0.045;
    for (const star of this.stars) {
      if (!still) {
        star.z -= move;
        if (star.z < 0.06) {
          star.z = 1;
          star.x = Math.random() * 2 - 1;
          star.y = Math.random() * 2 - 1;
        }
      }
      const depth = still ? star.z : star.z;
      const x = centerX + (star.x / depth) * scale * 0.12;
      const y = centerY + (star.y / depth) * scale * 0.12;
      if (x < -4 || x > this.width + 4 || y < -4 || y > this.height + 4) continue;
      const twinkle = 0.65 + Math.sin(time * 0.001 + star.phase) * 0.35;
      const alpha = clamp((1 - depth) * 0.9 + 0.1, 0.05, 0.9) * intensity * twinkle;
      context.fillStyle = rgba(accent, dark ? alpha : alpha * 0.8);
      context.beginPath();
      context.arc(x, y, 0.8 + (1 - depth) * 1.4, 0, Math.PI * 2);
      context.fill();
    }
  }

  private drawStatic(context: CanvasRenderingContext2D): void {
    const intensity = this.options.intensity;
    const accent = this.options.accent;
    const dark = this.options.dark;
    context.fillStyle = rgba(accent, (dark ? 0.28 : 0.19) * intensity);
    const spacing = 26;
    for (let y = spacing / 2; y < this.height; y += spacing) {
      for (let x = spacing / 2; x < this.width; x += spacing) {
        const offset = (Math.floor(y / spacing) % 2) * (spacing / 2);
        context.beginPath();
        context.arc(x + offset, y, 0.7, 0, Math.PI * 2);
        context.fill();
      }
    }
    context.strokeStyle = rgba(accent, (dark ? 0.16 : 0.11) * intensity);
    context.lineWidth = 0.6;
    context.beginPath();
    for (let index = 0; index < 6; index += 1) {
      const y = (this.height / 6) * index + this.height * 0.08;
      context.moveTo(0, y);
      context.bezierCurveTo(
        this.width * 0.3, y - 24,
        this.width * 0.7, y + 24,
        this.width, y,
      );
    }
    context.stroke();
  }
}
