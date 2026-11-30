// Advanced appearance: strict defaults and clamping, custom presets, and the
// resolved rendering flags that prove performance toggles change behaviour.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

async function load(entry) {
  const { outputFiles: [{ text }] } = await build({
    stdin: { resolveDir: process.cwd(), contents: entry },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
  });
  return import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);
}

const advanced = await load("export * from './src/lib/appearanceAdvanced.ts';");
const perf = await load("export * from './src/lib/performanceSettings.ts';");

test('advanced appearance defaults leave the current design unchanged', () => {
  const parsed = advanced.parseAdvancedAppearance(null);
  assert.equal(parsed.radius, 8);
  assert.equal(parsed.spacing, 1);
  assert.equal(parsed.fontScale, 1);
  assert.equal(parsed.wallpaperBrightness, 1);
  assert.equal(parsed.wallpaperBlur, 0);
  assert.equal(parsed.surfaceStyle, 'solid');
  assert.deepEqual(parsed.transparency, { card: 0, header: 0, field: 0, chat: 0 });
  assert.equal(parsed.gradient.enabled, false);
  assert.deepEqual(parsed.customPresets, []);
  assert.equal(parsed.autoTheme.enabled, false);
});

test('out-of-range and hostile values are clamped or rejected, never applied', () => {
  const parsed = advanced.parseAdvancedAppearance({
    radius: 999,
    spacing: -5,
    fontScale: 'big',
    wallpaperBrightness: 9,
    wallpaperBlur: 200,
    ambientIntensity: 4,
    ambientSpread: 0,
    ambientSpeed: 99,
    surfaceStyle: 'neon',
    transparency: { card: 500, header: -20, field: 'x' },
    gradient: { enabled: true, from: 'red', to: '#112233', angle: 900 },
    autoTheme: { enabled: true, dayTheme: 'nope', nightTheme: 'black' },
  });
  assert.equal(parsed.radius, 24);
  assert.equal(parsed.spacing, 0.8);
  assert.equal(parsed.fontScale, 1);
  assert.equal(parsed.wallpaperBrightness, 1.2);
  assert.equal(parsed.wallpaperBlur, 24);
  assert.equal(parsed.ambientIntensity, 0.8);
  assert.equal(parsed.ambientSpread, 0.6);
  assert.equal(parsed.ambientSpeed, 4);
  assert.equal(parsed.surfaceStyle, 'solid');
  assert.deepEqual(parsed.transparency, { card: 80, header: 0, field: 0, chat: 0 });
  assert.equal(parsed.gradient.from, null, 'a named colour is not a hex value');
  assert.equal(parsed.gradient.angle, 360);
  assert.equal(parsed.autoTheme.dayTheme, 'blue', 'an unknown theme falls back');
});

test('named custom presets require a name, a real base and unique ids', () => {
  const colors = {
    accent: '#123456', background: null, card: null, header: null, text: null,
    muted: null, field: null, fieldText: null, chat: null, bubbleOut: null, bubbleIn: null,
  };
  assert.equal(advanced.createCustomPreset('', 'blue', colors, []).ok, false);
  assert.equal(advanced.createCustomPreset('Mine', 'not-a-theme', colors, []).ok, false);
  const created = advanced.createCustomPreset('Mine', 'blue', colors, [], 'abc');
  assert.equal(created.ok, true);
  assert.equal(created.preset.id, 'custom-abc');
  assert.equal(
    advanced.createCustomPreset('mine', 'blue', colors, [created.preset]).ok,
    false,
    'names are unique regardless of case',
  );
  const parsed = advanced.parseAdvancedAppearance({
    customPresets: [
      created.preset,
      created.preset,
      { id: 'bad id!', name: 'Broken', base: 'blue', colors },
    ],
  });
  assert.equal(parsed.customPresets.length, 1);
});

test('gradient backgrounds are only produced from complete hex pairs', () => {
  assert.equal(advanced.gradientBackground({ enabled: true, from: null, to: '#fff', angle: 90 }), null);
  assert.equal(
    advanced.gradientBackground({ enabled: true, from: '#111111', to: '#eeeeee', angle: 90 }),
    'linear-gradient(90deg, #111111, #eeeeee)',
  );
});

test('performance defaults favour visible artwork but keep full effects', () => {
  const parsed = perf.parsePerformanceSettings(undefined);
  assert.deepEqual(parsed, perf.DEFAULT_PERFORMANCE_SETTINGS);
  assert.equal(parsed.prioritizeVisibleArtwork, true);
  assert.equal(parsed.simplified, false);
});

test('simplified appearance suppresses effects without changing stored styling', () => {
  const stored = advanced.parseAdvancedAppearance({ radius: 20, ambientIntensity: 0.7 });
  const resolved = perf.resolveRendering({
    advanced: stored,
    wallpaper: 'data:image/webp;base64,AAAA',
    ambientEnabled: true,
    performance: { ...perf.DEFAULT_PERFORMANCE_SETTINGS, simplified: true },
    systemReducedMotion: false,
    defaultAdvanced: advanced.DEFAULT_ADVANCED_APPEARANCE,
  });
  assert.equal(resolved.ambient, false);
  assert.equal(resolved.wallpaper, false);
  assert.equal(resolved.wallpaperSuppressed, true);
  assert.equal(resolved.advanced.radius, 8, 'rendering uses defaults');
  assert.equal(stored.radius, 20, 'the stored appearance is untouched');
});

test('every performance toggle has a real rendering consequence', () => {
  const base = {
    advanced: advanced.DEFAULT_ADVANCED_APPEARANCE,
    wallpaper: 'data:image/webp;base64,AAAA',
    ambientEnabled: true,
    systemReducedMotion: false,
    defaultAdvanced: advanced.DEFAULT_ADVANCED_APPEARANCE,
  };
  const on = perf.resolveRendering({ ...base, performance: perf.DEFAULT_PERFORMANCE_SETTINGS });
  assert.equal(on.animations, true);
  assert.equal(on.blur, true);
  assert.equal(on.ambient, true);
  assert.equal(on.wallpaper, true);

  const reduced = perf.resolveRendering({
    ...base,
    performance: {
      ...perf.DEFAULT_PERFORMANCE_SETTINGS,
      reduceAnimations: true,
      reduceBlur: true,
      disableAmbient: true,
      disableWallpaper: true,
      prioritizeVisibleArtwork: false,
      deferOffscreenSections: true,
    },
  });
  assert.equal(reduced.animations, false);
  assert.equal(reduced.blur, false);
  assert.equal(reduced.ambient, false);
  assert.equal(reduced.wallpaper, false);
  assert.equal(reduced.prioritizeVisibleArtwork, false);
  assert.equal(reduced.deferOffscreenSections, true);
});

test('the operating system reduced-motion preference is respected', () => {
  const resolved = perf.resolveRendering({
    advanced: advanced.DEFAULT_ADVANCED_APPEARANCE,
    wallpaper: null,
    ambientEnabled: true,
    performance: perf.DEFAULT_PERFORMANCE_SETTINGS,
    systemReducedMotion: true,
    defaultAdvanced: advanced.DEFAULT_ADVANCED_APPEARANCE,
  });
  assert.equal(resolved.animations, false);
  assert.equal(resolved.systemReducedMotion, true);
});
