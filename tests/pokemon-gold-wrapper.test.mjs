// `clpokemongold.html` starts a Game Boy / Game Boy Color ROM (Pokemon Gold is
// a GB/GBC title with battery-backed SRAM), but the wrapper:
//   - called `window.parent.maeExportApis_()` unguarded, so inside Geegle it
//     threw `window.parent.maeExportApis_ is not a function` before the player
//     was ever created, and
//   - set `EJS_core = "gba"`, which is the wrong core for a GB/GBC ROM and
//     cannot write battery saves.
// Both are assertions about this shipped wrapper, not about its title.

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const path = 'public/games/clpokemongold.html';
const file = readFileSync(path, 'utf8');
const code = file.replace(/\/\*[\s\S]*?\*\//g, '');

describe('Pokemon Gold wrapper', () => {
  test('never calls the parent API unguarded', () => {
    const calls = [...code.matchAll(/window\.parent\.maeExportApis_\s*\(/g)];
    for (const call of calls) {
      const before = code.slice(Math.max(0, call.index - 120), call.index);
      // The call must sit behind a typeof/function check.
      expect(before).toMatch(/typeof\s+window\.parent\.maeExportApis_\s*===?\s*['"]function['"]/);
    }
  });

  test('uses the Game Boy core for a GB/GBC ROM', () => {
    const match = code.match(/EJS_core\s*=\s*["']([^"']+)["']/);
    expect(match?.[1]).toBe('gb');
  });

  test('starts from a battery-backed ROM that the wrapper declares', () => {
    const url = code.match(/EJS_gameUrl\s*=\s*\r?\n?\s*"([^"]+)"/);
    expect(url?.[1]).toBeTruthy();
    expect(url[1]).toMatch(/\.(zip|gb|gbc)$/i);
  });

  test('keeps save states in browser storage for cloud capture', () => {
    expect(code).toContain("'save-state-location': 'browser'");
  });

  test('loads the runtime from the pinned data path', () => {
    expect(code).toContain('https://cdn.emulatorjs.org/4.2.3/data/');
  });
});
