// Run 12.5: the Everythingle/Krillion acceptance harnesses must measure
// real readiness and real gameplay instead of timing out on a brand title.
import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';

const read = (path) => readFileSync(path, 'utf8');
const suite = read('scripts/qa/run125-suite.mjs');
const acceptance = read('scripts/qa/run124-acceptance.mjs');
const visual = read('scripts/qa/run125-visual.mjs');
const play = read('scripts/qa/run125-everythingle-play.mjs');
const visualEvidence = JSON.parse(read('docs/final-repair/evidence/run125/visual.json'));
const playEvidence = JSON.parse(read('docs/final-repair/evidence/run125/everythingle-play.json'));

describe('Run 12.5 Everythingle/Krillion harness', () => {
  test('the suite builds the bridge then runs the four measured scripts', () => {
    expect(suite).toContain("'scripts/qa/run124-acceptance.mjs'");
    expect(suite).toContain("'scripts/qa/run125-visual.mjs'");
    expect(suite).toContain("'scripts/qa/run125-everythingle-play.mjs'");
    expect(suite).toContain("'scripts/qa/run124-krillion-play.mjs'");
    expect(suite).toContain("console.log('BUILD'");
    expect(suite).toContain('dist-bridge');
    expect(suite).toContain("VITE_GUST_APP_ORIGIN: 'http://127.0.0.1:5007'");
    expect(suite.indexOf("console.log('BUILD'")).toBeLessThan(suite.indexOf('for (const script of scripts)'));
  });

  test('package.json exposes the Run 12.5 suite', () => {
    const pkg = JSON.parse(read('package.json'));
    expect(pkg.scripts['acceptance:125']).toBe('node scripts/qa/run125-suite.mjs');
  });

  test('game readiness is controls-aware, not a title wait', () => {
    expect(acceptance).toContain('state.controls > 0');
    expect(acceptance).toContain('state.url === target.dest');
    expect(acceptance).not.toContain("!state.title.includes('Everythingle')");
    expect(acceptance).toContain('50');
  });

  test('the visual harness disables motion, settles icons and records ads as excluded', () => {
    expect(visual).toContain("reducedMotion: 'reduce'");
    expect(visual).toContain('painted');
    expect(visual).toContain('ad blocks are deliberately not part of the comparison');
    expect(visual).toContain('data-gust-href');
  });

  test('the Everythingle play script types and submits a real guess', () => {
    expect(play).toContain("page.keyboard.type('crane'");
    expect(play).toContain("page.keyboard.press('Enter')");
    expect(play).toContain("doc.querySelectorAll('#board .row')");
    expect(play).toContain("row.querySelectorAll('.t')");
    expect(play).toContain("doc.querySelector('#msg')");
  });

  test('visual evidence covers the whole live catalogue and every check passes', () => {
    // The live catalogue grows; the assertion is that both sides agree and that
    // the comparison covered every card, not a fixed snapshot of 58.
    expect(visualEvidence.original.tiles).toBe(visualEvidence.integrated.tiles);
    expect(visualEvidence.original.tiles).toBeGreaterThanOrEqual(60);
    expect(visualEvidence.original.cats).toBe(12);
    expect(visualEvidence.original.search).toBe(21);
    expect(visualEvidence.results.every((r) => r.pass)).toBe(true);
    expect(visualEvidence.results.length).toBe(7);
  });

  test('the submitted Wordle guess was scored by the game', () => {
    const scored = playEvidence.results.find((r) => r.id === 'A15');
    expect(scored.pass).toBe(true);
    expect(scored.actual).toContain('typed row \"crane\"');
    expect(playEvidence.after.tiles.filter((cls) => /^[gyx]$/.test(cls)).length).toBe(5);
  });

  test('Everythingle’s official Krillion game evidence is kept and passing', () => {
    const path = 'docs/final-repair/evidence/run125/shots/results-krillion.json';
    expect(existsSync(path)).toBe(true);
    const krillion = JSON.parse(read(path));
    expect(krillion.results.length).toBe(2);
    expect(krillion.results.every((r) => r.pass)).toBe(true);
  });

  test('the Run 12.5 docs record the corrected, new-document measurement', () => {
    const report = read('docs/final-repair/RUN125.md');
    expect(report).toContain('new document');
    // The report must quote the range the acceptance evidence actually shows.
    const times = JSON.parse(read('docs/final-repair/evidence/run124/acceptance.json')).results
      .filter((r) => r.id === 'A04')
      .map((r) => Number((r.actual.match(/\| (\d+) ms \| new document true/) || [])[1]))
      .filter(Boolean);
    expect(times.length).toBe(10);
    expect(report).toContain(`${Math.min(...times)}–${Math.max(...times)} ms`);
    // The earlier 96–327 ms figure is named and withdrawn, not silently kept.
    expect(report).toContain('96–327 ms');
    expect(report).toContain('false positive');
    // The krillion.cc app is documented as a blocker, not claimed as playable.
    expect(report).toContain('inert');
    expect(report).toContain('frame-ancestors');
    expect(read('docs/final-repair/RUN124.md')).toContain('Correction (Run 12.5)');
    expect(read('docs/final-repair/RUN124.md')).not.toContain('five games take');
  });

  test('the ten-game gameplay probe passed for every game', () => {
    const gameplay = JSON.parse(read('docs/final-repair/evidence/run126/gameplay.json'));
    expect(gameplay.results.length).toBe(10);
    expect(gameplay.results.every((r) => r.pass)).toBe(true);
    expect(gameplay.results.find((r) => r.game === 'Wordle').response).toContain('crane');
    expect(gameplay.results.find((r) => r.game === 'Fermi').response).toMatch(/ANSWER/i);
  });

  test('Everythingle forwards same-site category links, not only game cards', () => {
    const html = read('public/apps/gust/everythingle.html');
    expect(html).toContain('new URL(resolved).origin !== new URL(base).origin');
    expect(html).not.toContain('if (!/\\/games\\//.test(dest)) return;');
    expect(html).toContain('category tiles');
  });
});
