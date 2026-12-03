// SPACEBAR CLICKER starts itself (`let game = new Game; game.init();`), but the
// ad-SDK bootstrap also called a bare `init()` on the first page click. Nothing
// in the file defines a global `init`, so every player's first click threw
// `ReferenceError: init is not defined` while the game was already running.
//
// These assertions follow the file itself rather than a whole-file digest, so an
// unrelated edit does not fail them.

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const file = readFileSync('public/games/clspacebarclicker.html', 'utf8');

/** The script that owns the ad-SDK bootstrap and its click handler. */
const bootstrap = file.slice(file.indexOf('let isAdShown = false'));
const handler = bootstrap.slice(0, bootstrap.indexOf('</script>'));
/** The same handler with comments removed: the assertions are about code. */
const code = handler.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');

describe('Spacebar Clicker bootstrap', () => {
  test('starts the game itself, exactly once', () => {
    expect(file).toContain('game.init();');
    // The handler must not start the game again.
    expect(code).not.toMatch(/(^|[^\w.$])init\s*\(\s*\)/);
  });

  test('the click handler does not call an undefined start function', () => {
    // A bare call to a function the file never defines is the defect.
    for (const name of ['init', 'main', 'start', 'run']) {
      const defined = new RegExp(`function\\s+${name}\\s*\\(`).test(file)
        || new RegExp(`(const|let|var)\\s+${name}\\s*=`).test(file)
        || new RegExp(`${name}\\s*[:=]\\s*function`).test(file);
      if (defined) continue;
      expect(code).not.toMatch(new RegExp(`(^|[^\\w.$])${name}\\s*\\(\\s*\\)`));
    }
  });

  test('keeps its own save through geegleSaveKey', () => {
    expect(file).toContain('geegleSaveKey("spacebar_clicker_game")');
    expect(file).toMatch(/function geegleSaveKey\(key\)/);
  });

  test('the click handler is still registered and removed once', () => {
    expect(file).toContain('window.addEventListener("click", onClick);');
    expect(handler).toContain('window.removeEventListener("click", onClick);');
  });
});

// Rapid clicking expires several particles in one tick. The particle system
// collected their indices and then spliced them out in ascending order, so every
// index after the first removal pointed past the end of the shrinking array and
// `this.particles[t[e]]` was undefined:
//   Cannot read properties of undefined (reading 'element')
// Removing from the end first keeps every collected index valid.
describe('Spacebar Clicker particle cleanup', () => {
  test('removes expired particles without indexing past the array', () => {
    // Ascending over collected indices, then splicing, is the defect.
    expect(file).not.toContain('for(let e in t)this.particles[t[e]].element.remove()');
    // Removing from the end first keeps every collected index valid.
    expect(file).toContain(
      'for(let e=t.length-1;e>=0;e--)this.particles[t[e]].element.remove(),this.particles.splice(t[e],1)',
    );
  });
});
