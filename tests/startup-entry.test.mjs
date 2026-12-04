// The library entry transition owns the startup animation.
//
// Regression guard for the deployed symptom: the library opened with no
// handwritten wordmark and no reveal, because the sequence waited on a signal
// from `verifyEntryPassword()` while the real entry path (`openLibrary`, handed
// the visitor by SearchLanding) never emitted one.

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8');
const animation = await readFile(new URL('../src/components/StartupAnimation.tsx', import.meta.url), 'utf8');
const userData = await readFile(new URL('../src/lib/userData.ts', import.meta.url), 'utf8');

/** Source of one `const name = ...` declaration, up to the next sibling const. */
function declaration(source, name) {
  const prefix = `const ${name} = `;
  const start = source.indexOf(prefix);
  assert.notEqual(start, -1, `${name} is declared`);
  const rest = source.slice(start + prefix.length);
  const next = rest.indexOf('\n  const ');
  return next === -1 ? rest : rest.slice(0, next);
}

function occurrences(source, needle) {
  return source.split(needle).length - 1;
}

test('the library entry action starts the sequence in the same event as the view switch', () => {
  const openLibrary = declaration(app, 'openLibrary');
  assert.match(openLibrary, /startStartup\(\)/, 'openLibrary must request the startup sequence');
  assert.ok(
    openLibrary.indexOf('startStartup()') < openLibrary.indexOf('setShowLanding(false)'),
    'the stage must be set before the library is shown, so React commits one frame and never paints the library first',
  );
});

test('only the library entry requests the sequence', () => {
  assert.equal(
    occurrences(app, 'startStartup()'),
    1,
    'exactly one call site: a reload, tab change or account switch must not replay the animation',
  );
  const start = declaration(app, 'startStartup');
  assert.match(start, /beginStartupStage\(\)/, 'the entry uses the one wordmark transition');
  assert.equal(
    occurrences(app, "setStartupStage('wordmark')"),
    1,
    'only the shared transition sets the stage, so the two entry paths cannot drift',
  );
  assert.match(
    start,
    /if \(reduceMotion \|\| !startupAnimation\)/,
    'reduced motion or the Startup Animation preference skips the sequence',
  );
  assert.match(start, /setStartupStage\('off'\)/, 'skipping leaves no startup overlay behind');
});

test('the device mirror decides the first unlock and survives a failed read', () => {
  assert.match(
    app,
    /useState\(readStartupAnimationLocal\)/,
    'the switch is seeded from the device before the first render',
  );
  assert.doesNotMatch(
    app,
    /if \(userId && !settingsLoaded\)/,
    'a slow account load must not drop an enabled animation',
  );
  assert.match(
    userData,
    /if \(error\) return \{ ok: false, error: error\.message, data: local \}/,
    'a failed account read falls back to the mirror',
  );
  assert.doesNotMatch(
    userData,
    /writeJson\(STARTUP_ANIMATION_KEY, value\)/,
    'loading stays a pure read; it must not write storage while a request is in flight',
  );
  assert.match(
    app,
    /acceptStartupValue\([\s\S]*?rememberStartupAnimationLocal\(accepted\)/,
    'the account value is accepted through the decision and only then mirrored',
  );
  assert.match(
    app,
    /startupLoad\.current = markStartupTouched\(startupLoad\.current\)/,
    'using the switch claims the choice before the save starts',
  );
});

test('the startup screen is theme independent: solid gray, pure white ink', () => {
  assert.doesNotMatch(animation, /--geegle-/, 'no theme variables may colour the startup screen');
  assert.doesNotMatch(animation, /backdrop-blur|bg-gradient/, 'no gradient or blur behind the word');
  // The only url() a stroke may reference is its own local ink mask.
  const externalRefs = animation.match(/url\((?!#)[^)]*\)/g) ?? [];
  assert.deepEqual(externalRefs, [], 'no wallpaper or theme image showing through');
  assert.match(animation, /STARTUP_BACKGROUND = '#3a3a3a'/, 'a fixed medium-dark gray field');
  assert.match(animation, /STARTUP_INK = '#ffffff'/, 'pure white lettering');
  assert.match(animation, /backgroundColor: STARTUP_BACKGROUND/, 'the field is painted opaquely');
  assert.match(animation, /stroke=\{STARTUP_INK\}/, 'the strokes use the fixed ink');
});

test('release notes, notices, tours and reminders wait for the startup screen', () => {
  assert.ok(
    occurrences(app, '!startupRunning') >= 5,
    'every entry popup is gated on the startup stage being off',
  );
  const release = app.slice(app.indexOf('shouldAnnounceRelease(releaseAck, RELEASE_VERSION)') - 80, app.indexOf('shouldAnnounceRelease(releaseAck, RELEASE_VERSION)'));
  assert.match(release, /!startupRunning/, 'the release note cannot cover the wordmark');
  const tour = app.slice(app.indexOf('{!startupRunning && tutorial.active'), app.indexOf('{!startupRunning && tutorial.active') + 60);
  assert.match(tour, /tutorial\.active/, 'the tour cannot start mid-sequence');
});
