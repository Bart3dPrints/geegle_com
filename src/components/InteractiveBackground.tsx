// One shared canvas for the interactive background.
//
// The component owns exactly one animation frame loop, pauses when the tab is
// hidden or a game is open, and draws a single still frame when motion is
// reduced, low-end mode is active, or the device reports a very small core or
// memory budget. It never calls setState per frame, never allocates particles
// in the loop, and caps the device pixel ratio at 1.5.

import { useEffect, useRef, useState } from 'react';
import { BackgroundScene } from '../lib/backgroundRenderer';
import { presetInfo, type InteractiveBackgroundSettings } from '../lib/interactiveBackground';

function isDarkTheme(): boolean {
  return document.documentElement.classList.contains('dark');
}

/** Two cores or 2 GB or less gets one still frame instead of a 30 fps loop. */
function weakHardware(): boolean {
  const cores = navigator.hardwareConcurrency ?? 8;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
  return cores <= 2 || memory <= 2;
}

export function InteractiveBackground({
  settings,
  paused = false,
  still = false,
  preview = false,
  className = '',
}: {
  settings: InteractiveBackgroundSettings;
  /** A game or another opaque surface is covering the library. */
  paused?: boolean;
  /** Reduced motion, low-end mode or simplified appearance. */
  still?: boolean;
  /** Renders inside a settings preview box instead of the page background. */
  preview?: boolean;
  className?: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<BackgroundScene | null>(null);
  const frameRef = useRef<number | null>(null);
  const pausedRef = useRef(paused);
  const [weakHardwareDevice] = useState(weakHardware);
  // A preset that declares no animation, or a device that reports very little
  // capacity, must never run the frame loop even when motion is otherwise
  // allowed. This is what makes Static genuinely static.
  const stillNow = still || weakHardwareDevice || !presetInfo(settings.preset).animated;
  const stillRef = useRef(stillNow);
  const settingsRef = useRef(settings);
  const startRef = useRef<() => void>(() => {});
  const stopRef = useRef<() => void>(() => {});
  const drawOnceRef = useRef<() => void>(() => {});
  pausedRef.current = paused;
  stillRef.current = stillNow;
  settingsRef.current = settings;

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return undefined;
    const scene = new BackgroundScene(canvas);
    sceneRef.current = scene;
    let dark = isDarkTheme();
    let disposed = false;
    let visible = !document.hidden;
    let lastFrame = 0;

    const options = () => ({
      preset: settingsRef.current.preset,
      intensity: settingsRef.current.intensity,
      speed: settingsRef.current.speed,
      density: settingsRef.current.density,
      cursor: settingsRef.current.cursor,
      accent: settingsRef.current.accent,
      secondary: settingsRef.current.secondary,
      dark,
    });

    const drawOnce = () => {
      scene.draw(performance.now(), true);
    };

    const resize = () => {
      const rect = host.getBoundingClientRect();
      scene.resize(rect.width, rect.height, window.devicePixelRatio || 1);
      scene.configure(options());
      if (stillRef.current || pausedRef.current || !settingsRef.current.enabled) drawOnce();
    };

    const tick = (time: number) => {
      if (disposed) return;
      frameRef.current = null;
      if (pausedRef.current || stillRef.current || !visible || !settingsRef.current.enabled) {
        // A paused layer keeps its last frame; do not schedule work at all.
        return;
      }
      // 30 fps is enough for these slow motions and halves the CPU cost on
      // weak hardware. The first frame always draws immediately.
      if (time - lastFrame >= 33 || lastFrame === 0) {
        lastFrame = time;
        scene.draw(time, false);
      }
      frameRef.current = window.requestAnimationFrame(tick);
    };

    const start = () => {
      if (frameRef.current !== null) return;
      if (pausedRef.current || stillRef.current || !visible || !settingsRef.current.enabled) {
        drawOnce();
        return;
      }
      lastFrame = 0;
      frameRef.current = window.requestAnimationFrame(tick);
    };

    const stop = () => {
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
    };

    // The props effect below uses these to resume the loop after the player
    // closes, reduced motion is switched off, or an animated preset returns.
    startRef.current = start;
    stopRef.current = stop;
    drawOnceRef.current = drawOnce;

    const onPointer = (event: PointerEvent) => {
      if (!settingsRef.current.cursor) return;
      const rect = host.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      scene.setPointer(x, y, x >= 0 && y >= 0 && x <= rect.width && y <= rect.height);
    };
    const onPointerLeave = () => scene.setPointer(0, 0, false);
    const onVisibility = () => {
      visible = !document.hidden;
      if (visible) start();
      else stop();
    };
    const themeObserver = new MutationObserver(() => {
      const next = isDarkTheme();
      if (next === dark) return;
      dark = next;
      scene.configure(options());
      if (stillRef.current || pausedRef.current) drawOnce();
    });

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);
    resize();
    scene.configure(options());
    start();

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pointermove', onPointer, { passive: true });
    window.addEventListener('pointerleave', onPointerLeave, { passive: true });
    window.addEventListener('blur', onPointerLeave);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

    return () => {
      disposed = true;
      stop();
      resizeObserver.disconnect();
      themeObserver.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pointermove', onPointer);
      window.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('blur', onPointerLeave);
      scene.dispose();
      sceneRef.current = null;
    };
  }, []);

  // A settings change updates the same scene instead of remounting it, so
  // moving a slider does not restart the particles.
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    scene.configure({
      preset: settings.preset,
      intensity: settings.intensity,
      speed: settings.speed,
      density: settings.density,
      cursor: settings.cursor,
      accent: settings.accent,
      secondary: settings.secondary,
      dark: isDarkTheme(),
    });
    // A still layer has no frame loop to pick the new settings up. Without
    // this, moving Density/Intensity/Accent on Static (or with reduced motion)
    // left the old frame on screen and the control looked broken.
    if (stillRef.current || pausedRef.current || !settingsRef.current.enabled) {
      drawOnceRef.current();
    }
  }, [settings.preset, settings.intensity, settings.speed, settings.density, settings.cursor, settings.accent, settings.secondary]);

  // `tick` stops scheduling frames while paused/still, and nothing else used to
  // restart it: closing a game left the background frozen until a resize or a
  // tab switch. This effect is the single start/stop switch for those props.
  useEffect(() => {
    if (!settings.enabled || paused || stillNow) {
      stopRef.current();
      if (!document.hidden) drawOnceRef.current();
      return;
    }
    if (!document.hidden) startRef.current();
  }, [settings.enabled, settings.preset, paused, stillNow]);

  return (
    <div
      ref={hostRef}
      aria-hidden="true"
      data-interactive-background={settings.preset}
      data-interactive-preview={preview ? 'true' : undefined}
      data-interactive-paused={paused ? 'true' : 'false'}
      data-interactive-still={stillNow ? 'true' : 'false'}
      data-interactive-weak={weakHardwareDevice ? 'true' : 'false'}
      className={`pointer-events-none ${preview ? 'absolute inset-0 overflow-hidden rounded' : 'fixed inset-0 -z-30'} ${className}`}
      style={{
        opacity: settings.opacity,
        backgroundColor: settings.background ?? 'transparent',
      }}
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
}
