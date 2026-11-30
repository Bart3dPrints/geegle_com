// Run 7A: performance settings and bounded image loading.
//
// These cover the pure logic the low-end configuration and the artwork queue
// rely on. The catalog virtualization itself is verified in Chromium (see
// scripts/perf/run7a-checks.mjs) because it depends on real layout.
import { describe, expect, test } from 'bun:test';
import {
  DEFAULT_PERFORMANCE_SETTINGS,
  parsePerformanceSettings,
  resolveRendering,
} from '../src/lib/performanceSettings';
import { DEFAULT_ADVANCED_APPEARANCE } from '../src/lib/appearanceAdvanced';
import { ARTWORK_INDEX } from '../src/data/artworkIndex';
import { CAPTURED_ARTWORK, CLEARED_ARTWORK } from '../src/data/artwork';
import { artworkFor } from '../src/data/artworkManifest';
import { activeArtworkLoads, scheduleArtworkLoad } from '../src/lib/artworkQueue';

const base = {
  advanced: DEFAULT_ADVANCED_APPEARANCE,
  wallpaper: null,
  ambientEnabled: true,
  performance: DEFAULT_PERFORMANCE_SETTINGS,
  systemReducedMotion: false,
  defaultAdvanced: DEFAULT_ADVANCED_APPEARANCE,
};

describe('low-end device mode', () => {
  test('removes blur, ambient light, wallpaper filtering and decorative animation', () => {
    const rendering = resolveRendering({
      ...base,
      wallpaper: 'data:image/png;base64,aaa',
      performance: { ...DEFAULT_PERFORMANCE_SETTINGS, lowEndMode: true },
    });
    expect(rendering.lowEnd).toBe(true);
    expect(rendering.blur).toBe(false);
    expect(rendering.ambient).toBe(false);
    expect(rendering.animations).toBe(false);
    expect(rendering.wallpaperUrl).toBeNull();
    expect(rendering.wallpaperSuppressed).toBe(true);
    expect(rendering.advanced.wallpaperBlur).toBe(0);
  });

  test('keeps the visitor\'s shape and colour choices', () => {
    const advanced = { ...DEFAULT_ADVANCED_APPEARANCE, radius: 22, fontScale: 1.25, wallpaperBlur: 12 };
    const rendering = resolveRendering({
      ...base,
      advanced,
      performance: { ...DEFAULT_PERFORMANCE_SETTINGS, lowEndMode: true },
    });
    expect(rendering.advanced.radius).toBe(22);
    expect(rendering.advanced.fontScale).toBe(1.25);
    expect(rendering.advanced.wallpaperBlur).toBe(0);
  });

  test('lowers the virtualized overscan to a small buffer, and to 50 cards otherwise', () => {
    expect(resolveRendering(base).overscanCards).toBe(50);
    expect(
      resolveRendering({ ...base, performance: { ...DEFAULT_PERFORMANCE_SETTINGS, lowEndMode: true } })
        .overscanCards,
    ).toBe(16);
  });

  test('manual overrides still work outside low-end mode', () => {
    const rendering = resolveRendering({
      ...base,
      performance: { ...DEFAULT_PERFORMANCE_SETTINGS, reduceBlur: true, reduceAnimations: true },
    });
    expect(rendering.blur).toBe(false);
    expect(rendering.animations).toBe(false);
    expect(rendering.lowEnd).toBe(false);
  });

  test('an explicit choice survives parsing; an untouched profile gets a cautious default', () => {
    const explicit = parsePerformanceSettings({ lowEndMode: false });
    expect(explicit.lowEndMode).toBe(false);
    // Whatever the capability guess is, it is a boolean and never undefined.
    expect(typeof parsePerformanceSettings({ lowEndMode: undefined }).lowEndMode).toBe('boolean');
  });
});

describe('artwork index', () => {
  test('covers every artwork record and prefers verified artwork', () => {
    const ids = new Set([...Object.keys(CLEARED_ARTWORK), ...Object.keys(CAPTURED_ARTWORK)]);
    expect(Object.keys(ARTWORK_INDEX).length).toBe(ids.size);
    for (const [id, entry] of Object.entries(ARTWORK_INDEX)) {
      expect(entry.url.startsWith('/artwork/')).toBe(true);
      expect(['verified', 'captured']).toContain(entry.tier);
      expect(entry.tier === 'verified').toBe(Boolean(CLEARED_ARTWORK[id]));
    }
  });

  test('resolves a card to its image, and an unknown id to the placeholder', () => {
    expect(artworkFor({ id: 'cl2048', title: '2048' }).url).toBe('/artwork/cl2048.webp');
    expect(artworkFor({ id: 'not-a-game', title: 'Nothing' }).status).toBe('unavailable');
  });
});

describe('artwork load queue', () => {
  test('starts at most eight loads at once and drains as slots free up', () => {
    const started = [];
    const handles = Array.from({ length: 20 }, () =>
      scheduleArtworkLoad(() => {
        started.push(() => undefined);
      }),
    );
    expect(started.length).toBe(8);
    expect(activeArtworkLoads()).toBe(8);
    for (const handle of handles.slice(0, 8)) handle.done();
    expect(started.length).toBe(16);
    expect(activeArtworkLoads()).toBe(8);
    for (const handle of handles) handle.done();
    expect(activeArtworkLoads()).toBe(0);
  });

  test('a cancelled card never starts its request', () => {
    const started = [];
    const handles = Array.from({ length: 12 }, (_, index) =>
      scheduleArtworkLoad(() => started.push(index)),
    );
    handles[10].cancel();
    handles[11].cancel();
    for (const handle of handles.slice(0, 8)) handle.done();
    expect(started).not.toContain(10);
    expect(started).not.toContain(11);
    for (const handle of handles) handle.done();
  });
});
