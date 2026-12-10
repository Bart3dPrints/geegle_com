// Renderer review and draw-cost benchmark for the six interactive backgrounds.
//
// It imports the real `src/lib/backgroundRenderer.ts` from the Vite dev server,
// draws every preset for a deterministic number of frames, writes a PNG per
// preset and reports the average draw time. No mock renderer and no copied
// artwork: this is the component the library ships.
//
//   APP_URL=http://127.0.0.1:5091/ \
//     node scripts/qa/run10d-backgrounds.mjs [devUrl] [outDir]
//
// APP_URL is the built app served by `npm start`. The harness opens it after
// the renderer benchmark and records the real page layer. The run exits 1 if
// that app probe fails, so a missing app server is a failure, not a pass.
//
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { probeBackgroundApp } from './run14-app-probe.mjs';

const devUrl = process.argv[2] || 'http://127.0.0.1:57123/';
const outDir = resolve(process.argv[3] || 'docs/evidence/run10/backgrounds');
await mkdir(outDir, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(devUrl, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1200);

const data = await page.evaluate(async () => {
  const { BackgroundScene } = await import('/src/lib/backgroundRenderer.ts');
  document.body.innerHTML = '';
  document.body.style.margin = '0';
  document.body.style.background = '#101010';
  const presets = ['particles', 'aurora', 'contour', 'grid', 'starfield', 'static'];
  const results = [];
  for (const preset of presets) {
    for (const dark of [true, false]) {
      const host = document.createElement('div');
      host.style.cssText = 'position:relative;width:960px;height:540px;background:#101010;margin:0';
      const canvas = document.createElement('canvas');
      canvas.style.cssText = 'display:block;width:960px;height:540px';
      host.appendChild(canvas);
      document.body.appendChild(host);
      const scene = new BackgroundScene(canvas);
      scene.resize(960, 540, 2);
      scene.configure({
        preset,
        intensity: 0.8,
        speed: 0.55,
        density: 0.6,
        cursor: false,
        accent: '#9ca3af',
        secondary: '#22d3ee',
        dark,
      });
      let time = 0;
      let total = 0;
      const frames = preset === 'static' ? 1 : 24;
      for (let i = 0; i < frames; i += 1) {
        time += 33;
        const start = performance.now();
        scene.draw(time, false);
        total += performance.now() - start;
      }
      results.push({
        preset,
        dark,
        width: 960,
        height: 540,
        dpr: 1.5,
        averageDrawMs: Number((total / frames).toFixed(2)),
        frames,
      });
      canvas.setAttribute('data-preset', `${preset}-${dark ? 'dark' : 'light'}`);
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      // The canvas is transparent by design; composite it onto the real theme
      // surface so the review shows what a visitor sees, not a white PNG.
      const composite = document.createElement('canvas');
      composite.width = canvas.width;
      composite.height = canvas.height;
      const context = composite.getContext('2d');
      context.fillStyle = dark ? '#0b0b0c' : '#fafafa';
      context.fillRect(0, 0, composite.width, composite.height);
      context.drawImage(canvas, 0, 0);
      const shot = await new Promise((done) => {
        composite.toBlob(async (blob) => {
          const buffer = await blob.arrayBuffer();
          done({ buffer: Array.from(new Uint8Array(buffer)), type: blob.type });
        }, 'image/png');
      });
      window.__shots = window.__shots || {};
      window.__shots[`${preset}-${dark ? 'dark' : 'light'}`] = shot;
      host.remove();
    }
  }

  // Draw cost at the benchmark viewport: 60 timed frames after a 6-frame
  // warm-up, on a canvas the renderer caps at DPR 1.5 like the app does.
  const perfSurface = { width: 1366, height: 768, dpr: 1.5, warmupFrames: 6, frames: 60 };
  const perf = [];
  for (const preset of presets) {
    const canvas = document.createElement('canvas');
    const scene = new BackgroundScene(canvas);
    scene.resize(1366, 768, 2);
    scene.configure({ preset, intensity: 0.8, speed: 0.55, density: 0.6, cursor: true, accent: '#9ca3af', secondary: '#22d3ee', dark: true });
    let time = 0;
    // Warm up.
    for (let i = 0; i < 6; i += 1) {
      time += 33;
      scene.draw(time, false);
    }
    const start = performance.now();
    const frames = 60;
    for (let i = 0; i < frames; i += 1) {
      time += 33;
      scene.draw(time, false);
    }
    perf.push({
      preset,
      ...perfSurface,
      averageDrawMs: Number(((performance.now() - start) / frames).toFixed(2)),
    });
  }

  // Control behaviour, measured on the real renderer. A hash is the FNV-1a
  // digest of the alpha channel; it is only compared between frames of the
  // same canvas and settings, where any difference is a visible change.
  // FNV-1a over RGBA. Hashing alpha alone cannot see a colour-only change,
  // which is exactly what the primary/secondary controls test.
  const hashCanvas = (canvas) => {
    const context = canvas.getContext('2d');
    const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let hash = 2166136261;
    let ink = 0;
    for (let index = 0; index < data.length; index += 4) {
      const alpha = data[index + 3];
      if (alpha) ink += 1;
      hash = Math.imul(hash ^ data[index], 16777619) >>> 0;
      hash = Math.imul(hash ^ data[index + 1], 16777619) >>> 0;
      hash = Math.imul(hash ^ data[index + 2], 16777619) >>> 0;
      hash = Math.imul(hash ^ alpha, 16777619) >>> 0;
    }
    return { hash, ink };
  };
  const makeScene = (preset, overrides = {}) => {
    const canvas = document.createElement('canvas');
    const scene = new BackgroundScene(canvas);
    scene.resize(480, 270, 1);
    scene.configure({
      preset,
      intensity: 0.8,
      speed: 0.55,
      density: 0.6,
      cursor: false,
      accent: '#9ca3af',
      secondary: '#22d3ee',
      dark: true,
      ...overrides,
    });
    return { canvas, scene };
  };
  const snapshot = (canvas) => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.slice();
  const controls = { stillRepeatable: {}, animates: {}, densityChanges: {}, cursorChanges: {}, intensityChanges: {}, colorChanges: {}, secondaryChanges: {}, speedChanges: {} };
  for (const preset of presets) {
    const { canvas, scene } = makeScene(preset);
    scene.draw(1000, true);
    const first = hashCanvas(canvas);
    const firstPixels = snapshot(canvas);
    scene.draw(1000, true);
    const second = hashCanvas(canvas);
    const secondPixels = snapshot(canvas);
    // Skia can differ by a level or two on a handful of antialiased edge
    // pixels. The frame is still repeated when nothing visibly changed.
    let visibleChanges = 0;
    for (let index = 0; index < firstPixels.length; index += 4) {
      if (Math.abs(firstPixels[index + 3] - secondPixels[index + 3]) > 8) visibleChanges += 1;
    }
    controls.stillRepeatable[preset] = visibleChanges < 40 && first.ink > 0;
    if (preset !== 'static') {
      scene.draw(1000, false);
      const early = hashCanvas(canvas);
      scene.draw(2000, false);
      const late = hashCanvas(canvas);
      controls.animates[preset] = early.hash !== late.hash;
    }

    // Density is changed on the same scene so random particle placement cannot
    // account for a difference. Static's pitch is the cleanest demonstration;
    // the particle and star arrays are counted directly.
    scene.configure({ preset, intensity: 0.8, speed: 0.55, density: 0.2, cursor: false, accent: '#9ca3af', secondary: '#22d3ee', dark: true });
    scene.draw(1000, true);
    const sparse = hashCanvas(canvas);
    const sparseCount = scene.particles.length + scene.stars.length;
    scene.configure({ preset, intensity: 0.8, speed: 0.55, density: 0.9, cursor: false, accent: '#9ca3af', secondary: '#22d3ee', dark: true });
    scene.draw(1000, true);
    const dense = hashCanvas(canvas);
    const denseCount = scene.particles.length + scene.stars.length;
    controls.densityChanges[preset] =
      preset === 'particles' || preset === 'starfield'
        ? denseCount > sparseCount
        : sparse.hash !== dense.hash;

    // Pointer support must be enabled for the comparison; the renderer
    // ignores the pointer when the visitor turned cursor interaction off.
    scene.configure({ preset, intensity: 0.8, speed: 0.55, density: 0.6, cursor: true, accent: '#9ca3af', secondary: '#22d3ee', dark: true });
    scene.setPointer(0, 0, false);
    scene.draw(1000, true);
    const withoutPointer = hashCanvas(canvas);
    scene.setPointer(110, 80, true);
    scene.draw(1000, true);
    const withPointer = hashCanvas(canvas);
    controls.cursorChanges[preset] = withPointer.hash !== withoutPointer.hash;

    scene.configure({ preset, intensity: 0.25, speed: 0.55, density: 0.6, cursor: false, accent: '#9ca3af', secondary: '#22d3ee', dark: true });
    scene.draw(1000, true);
    const faint = hashCanvas(canvas);
    scene.configure({ preset, intensity: 1, speed: 0.55, density: 0.6, cursor: false, accent: '#9ca3af', secondary: '#22d3ee', dark: true });
    scene.draw(1000, true);
    const strong = hashCanvas(canvas);
    controls.intensityChanges[preset] = faint.hash !== strong.hash;

    scene.configure({ preset, intensity: 0.8, speed: 0.55, density: 0.6, cursor: false, accent: '#38bdf8', secondary: '#22d3ee', dark: true });
    scene.draw(1000, true);
    const cyan = hashCanvas(canvas);
    controls.colorChanges[preset] = strong.hash !== cyan.hash && cyan.ink > 0;

    // The secondary colour must reach the canvas on every preset, including
    // the still one, or the second picker is decoration.
    scene.configure({ preset, intensity: 0.8, speed: 0.55, density: 0.6, cursor: false, accent: '#9ca3af', secondary: '#22d3ee', dark: true });
    scene.draw(1000, true);
    const secondaryA = hashCanvas(canvas);
    scene.configure({ preset, intensity: 0.8, speed: 0.55, density: 0.6, cursor: false, accent: '#9ca3af', secondary: '#f59e0b', dark: true });
    scene.draw(1000, true);
    const secondaryB = hashCanvas(canvas);
    controls.secondaryChanges[preset] = secondaryA.hash !== secondaryB.hash && secondaryB.ink > 0;
  }
  // Animation speed must change the amount of motion, not just exist. Particle
  // displacement is measured over the same one-second step at two speeds; the
  // grid is deterministic, so the same scene can be redrawn at each speed.
  const particleSpeed = (speed) => {
    const { scene } = makeScene('particles', { speed });
    scene.draw(1000, false);
    const before = scene.particles.map((particle) => ({ x: particle.x, y: particle.y }));
    scene.draw(2000, false);
    const total = scene.particles.reduce((sum, particle, index) => {
      const dx = particle.x - before[index].x;
      const dy = particle.y - before[index].y;
      return sum + Math.hypot(dx, dy);
    }, 0);
    return total / Math.max(1, scene.particles.length);
  };
  const slowMove = particleSpeed(0.2);
  const fastMove = particleSpeed(1);
  controls.speedChanges.particles = fastMove > slowMove * 2.5;

  const { canvas: gridCanvas, scene: gridScene } = makeScene('grid', { speed: 0.1 });
  gridScene.draw(1000, false);
  const slowGrid = hashCanvas(gridCanvas);
  gridScene.configure({ preset: 'grid', intensity: 0.8, speed: 1, density: 0.6, cursor: false, accent: '#9ca3af', secondary: '#22d3ee', dark: true });
  gridScene.draw(1000, false);
  const fastGrid = hashCanvas(gridCanvas);
  controls.speedChanges.grid = slowGrid.hash !== fastGrid.hash;

  // Every animated preset exposes the same speed control, so every animated
  // preset is measured. Aurora and Contour are deterministic for a given time
  // and step, so the same frame at two speeds must differ. Starfield starts
  // its stars at random depths, so it is sampled by mean depth movement.
  const hashAtSpeed = (preset, speed) => {
    const { canvas, scene } = makeScene(preset, { speed });
    scene.draw(1000, false);
    scene.draw(2000, false);
    return hashCanvas(canvas).hash;
  };
  for (const preset of ['aurora', 'contour']) {
    controls.speedChanges[preset] = hashAtSpeed(preset, 0.1) !== hashAtSpeed(preset, 2);
  }
  const starDepthMove = (speed) => {
    const { scene } = makeScene('starfield', { speed });
    scene.draw(1000, false);
    const before = scene.stars.map((star) => star.z);
    scene.draw(2000, false);
    return scene.stars.reduce((sum, star, index) => sum + Math.abs(star.z - before[index]), 0)
      / Math.max(1, scene.stars.length);
  };
  controls.speedChanges.starfield = starDepthMove(2) > starDepthMove(0.1) * 2.5;

  const interactive = ['particles', 'contour', 'grid', 'starfield'];
  const cursorHonest = interactive.every((preset) => controls.cursorChanges[preset])
    && ['aurora', 'static'].every((preset) => !controls.cursorChanges[preset]);

  return { results, perf, perfSurface, controls: { ...controls, cursorHonest } };
});

// Draw cost on a 4x CPU-throttled page. This is the nearest CI-safe stand-in
// for a weak laptop; it measures the renderer, not the whole application.
const cdp = await page.context().newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
const throttled = await page.evaluate(async () => {
  const { BackgroundScene } = await import('/src/lib/backgroundRenderer.ts');
  const presets = ['particles', 'aurora', 'contour', 'grid', 'starfield', 'static'];
  const rows = [];
  for (const preset of presets) {
    const canvas = document.createElement('canvas');
    const scene = new BackgroundScene(canvas);
    scene.resize(1366, 768, 2);
    scene.configure({ preset, intensity: 0.8, speed: 0.55, density: 0.6, cursor: false, accent: '#9ca3af', secondary: '#22d3ee', dark: true });
    let time = 0;
    for (let i = 0; i < 6; i += 1) {
      time += 33;
      scene.draw(time, false);
    }
    const frames = preset === 'static' ? 1 : 30;
    const start = performance.now();
    for (let i = 0; i < frames; i += 1) {
      time += 33;
      scene.draw(time, false);
    }
    rows.push({
      preset,
      frames,
      averageDrawMs: Number(((performance.now() - start) / frames).toFixed(2)),
    });
  }
  return rows;
});
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });

// A real two-second animation loop: frame cadence, long tasks and heap while
// the renderer draws through requestAnimationFrame. The app caps the library
// layer at 30 fps; this number is the renderer's own ceiling.
const runtime = await page.evaluate(async () => {
  const { BackgroundScene } = await import('/src/lib/backgroundRenderer.ts');
  const canvas = document.createElement('canvas');
  const scene = new BackgroundScene(canvas);
  scene.resize(1366, 768, 2);
  scene.configure({ preset: 'particles', intensity: 0.8, speed: 0.55, density: 0.6, cursor: true, accent: '#9ca3af', secondary: '#22d3ee', dark: true });
  let longTasks = 0;
  let observer = null;
  try {
    observer = new PerformanceObserver((list) => { longTasks += list.getEntries().length; });
    observer.observe({ entryTypes: ['longtask'] });
  } catch {
    // A browser without long-task entries still reports frames and heap.
  }
  let frames = 0;
  const start = performance.now();
  await new Promise((resolve) => {
    const tick = (now) => {
      scene.draw(now, false);
      frames += 1;
      if (now - start < 2000) requestAnimationFrame(tick);
      else resolve();
    };
    requestAnimationFrame(tick);
  });
  const seconds = (performance.now() - start) / 1000;
  observer?.disconnect();
  const heapMb = performance.memory
    ? Math.round(performance.memory.usedJSHeapSize / 1048576)
    : null;
  return {
    seconds: Number(seconds.toFixed(2)),
    frames,
    fps: Number((frames / seconds).toFixed(1)),
    longTasks,
    heapMb,
    note: 'renderer-only rAF loop; the app caps its library layer at 30 fps',
  };
});

// Real app behaviour: the renderer numbers above are useful, but the plan also
// needs the layer's draw rate, pause rules, hidden tab and reduced motion in
// the built product. A failure here is recorded, not hidden.
let appProbe;
try {
  appProbe = await probeBackgroundApp(browser, process.env.APP_URL || 'http://127.0.0.1:5091/', outDir);
} catch (error) {
  appProbe = { error: String(error?.message ?? error).slice(0, 500) };
}

const { writeFile } = await import('node:fs/promises');
const shots = await page.evaluate(() => {
  const entries = Object.entries(window.__shots || {});
  return entries.map(([name, shot]) => ({ name, bytes: shot.buffer, type: shot.type }));
});
for (const shot of shots) {
  await writeFile(resolve(outDir, `${shot.name}.png`), Buffer.from(shot.bytes));
}

// The harness owns its report: previously it only printed JSON, so the
// committed file could drift from the renderer it claims to measure.
const report = {
  generatedAt: new Date().toISOString(),
  surface: { width: 960, height: 540, dpr: 1.5, note: 'visual renders' },
  ...data,
  throttled4x: throttled,
  runtime,
  app: appProbe,
  outDir,
  shots: shots.map((shot) => shot.name),
};
await writeFile(resolve(outDir, '..', 'backgrounds.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
// A recorded app-probe failure must fail the harness, not look like a pass in
// CI just because the renderer half succeeded.
if (!appProbe.ok) process.exitCode = 1;
await browser.close();
