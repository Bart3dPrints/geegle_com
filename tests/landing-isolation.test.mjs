import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { landingPalette } from '../src/landing/appearance.ts';

const landingCss = readFileSync(new URL('../src/landing/landing.css', import.meta.url), 'utf8');
const appSource = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const indexCss = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');

function pageBlock(css) {
  const start = css.indexOf('.gl-page {');
  const end = css.indexOf('}', start);
  assert.ok(start >= 0 && end > start, 'the landing page block exists');
  return css.slice(start, end);
}

describe('landing appearance isolation', () => {
  it('never maps landing colours onto authenticated theme variables', () => {
    // The regression: the landing inherited --geegle-* so Blue/Purple/Green
    // presets, custom colours, wallpapers and ambient palettes altered it.
    assert.equal(pageBlock(landingCss).includes('--geegle-'), false);
    assert.equal(landingCss.includes('var(--geegle-bg)'), false);
    assert.equal(landingCss.includes('var(--geegle-card)'), false);
    assert.equal(landingCss.includes('var(--geegle-accent)'), false);
  });

  it('defines a complete independent light and dark palette', () => {
    for (const ink of [false, true]) {
      const tokens = landingPalette(ink);
      for (const name of ['--gl-text', '--gl-muted', '--gl-surface', '--gl-soft', '--gl-line', '--gl-accent', '--gl-tint', '--gl-ink']) {
        assert.match(tokens[name], /^(#[\da-f]{6}|rgba?\()/i, `${name} is a concrete colour`);
      }
      assert.equal(Object.values(tokens).some((value) => value.includes('var(--geegle-')), false);
    }
    assert.notDeepEqual(landingPalette(false), landingPalette(true));
  });

  it('keeps the authenticated ambient layer out of the landing surface', () => {
    const start = appSource.indexOf('if (showLanding) {');
    // The shell's outer div owns the chat height lock and is the first element
    // after the landing branch; its data attribute is a stable end marker even
    // when the class list is conditional.
    const end = appSource.indexOf('data-chat-shell', start);
    assert.ok(start >= 0 && end > start, 'the landing branch is identifiable');
    const landingBranch = appSource.slice(start, end);
    assert.equal(landingBranch.includes('<AmbientLayer'), false);
  });

  it('overrides the document surface while the landing is shown', () => {
    assert.match(indexCss, /html\[data-geegle-surface='landing'\] body\s*\{[^}]*background-image:\s*none/s);
    assert.ok(appSource.includes("dataset.geegleSurface"), 'the app marks which surface owns the document');
    assert.ok(appSource.includes("dataset.geegleLandingMode"), 'the app marks the landing light/dark mode');
  });
});
