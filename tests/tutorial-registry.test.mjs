// Tutorial registry guards.
//
// These tests fail when a declared user-facing feature has no tutorial
// registration, when a presented step points at a target that does not exist in
// the source, when a pending feature leaks into a run, or when the exact
// Skip/Back/Next/Finish arrangement drifts.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';

const { outputFiles: [{ text }] } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `export {
      TUTORIAL_STEPS,
      TUTORIAL_SECTIONS,
      USER_FACING_FEATURES,
    } from './src/tutorials/registry.ts';
    export {
      isStepEligible,
      selectTutorialSteps,
      tutorialNavigation,
      isStepComplete,
      stepProgress,
      tutorialSectionProgress,
    } from './src/tutorials/logic.ts';
    export {
      RELEASE_VERSION,
      RELEASE_LABEL,
      RELEASE_NEW_ENTRIES,
      RELEASE_NEW_FEATURES,
      NEW_FEATURE_TUTORIAL_SECTION,
      shouldAnnounceRelease,
    } from './src/release/release.ts';`,
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  loader: { '.json': 'json' },
});
const tutorial = await import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);

const {
  TUTORIAL_STEPS,
  TUTORIAL_SECTIONS,
  USER_FACING_FEATURES,
  selectTutorialSteps,
  tutorialNavigation,
  isStepComplete,
  stepProgress,
  tutorialSectionProgress,
  RELEASE_VERSION,
  RELEASE_LABEL,
  RELEASE_NEW_ENTRIES,
  NEW_FEATURE_TUTORIAL_SECTION,
  shouldAnnounceRelease,
} = tutorial;

const SEMVER = /^[0-9]+\.[0-9]+\.[0-9]+$/;
const TARGET = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function sourceFiles(dir = 'src', files = []) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) sourceFiles(path, files);
    else if (/\.(tsx?|css)$/.test(entry)) files.push(path);
  }
  return files;
}

const SOURCES = sourceFiles().map((path) => readFileSync(path, 'utf8')).join('\n');
const DYNAMIC_TARGETS = ['settings-tab-', 'nav-'];

function targetIsRendered(target) {
  if (SOURCES.includes(`data-tutorial="${target}"`)) return true;
  if (
    DYNAMIC_TARGETS.some(
      (prefix) =>
        target.startsWith(prefix) &&
        SOURCES.includes('data-tutorial={`' + prefix + '${'),
    )
  ) {
    return true;
  }
  // Cards receive their identifier through a forwarded prop. Require both the
  // literal at the call site and the attribute forwarding inside GameCard, so
  // this cannot pass on a stray string.
  const forwarded = new RegExp(
    `dataTutorial=(?:"${target}"|\\{[^}]*'${target}'[^}]*\\})`,
  );
  return forwarded.test(SOURCES) && SOURCES.includes('data-tutorial={dataTutorial}');
}

test('every step has one stable id and a complete registration', () => {
  const ids = TUTORIAL_STEPS.map((step) => step.id);
  assert.equal(new Set(ids).size, ids.length, 'step ids must be unique');
  const sections = new Set(TUTORIAL_SECTIONS.map((section) => section.id));
  const features = new Set(USER_FACING_FEATURES.map((feature) => feature.id));
  for (const step of TUTORIAL_STEPS) {
    assert.ok(step.feature, `${step.id}: stable feature identifier is required`);
    assert.ok(features.has(step.feature), `${step.id}: unknown feature ${step.feature}`);
    assert.ok(sections.has(step.section), `${step.id}: unknown section`);
    assert.match(step.featureVersion, SEMVER, `${step.id}: feature version`);
    assert.ok(step.instruction.trim().length > 0, `${step.id}: instruction`);
    assert.ok(step.title.trim().length > 0, `${step.id}: title`);
    assert.ok(['available', 'pending'].includes(step.status), `${step.id}: status`);
    assert.ok(['skip', 'center'].includes(step.fallback), `${step.id}: fallback`);
    if (step.status === 'available') {
      assert.ok(step.target, `${step.id}: an available step needs a target`);
      assert.match(step.target, TARGET, `${step.id}: targets are identifiers, not selectors`);
    }
  }
});

test('every declared user-facing feature has a tutorial registration', () => {
  const registered = new Set(TUTORIAL_STEPS.map((step) => step.feature));
  const missing = USER_FACING_FEATURES.filter((feature) => !registered.has(feature.id));
  assert.deepEqual(missing, [], `missing tutorial registrations: ${missing.map((f) => f.id).join(', ')}`);
});

test('every available target exists as a data-tutorial attribute in the source', () => {
  const missing = TUTORIAL_STEPS.filter(
    (step) => step.status === 'available' && !targetIsRendered(step.target),
  ).map((step) => `${step.id} -> ${step.target}`);
  assert.deepEqual(missing, [], `targets that would show a broken spotlight: ${missing.join(', ')}`);
});

test('pending features are registered but never presented', () => {
  const pending = TUTORIAL_STEPS.filter((step) => step.status === 'pending');
  assert.ok(pending.length > 0, 'unfinished features should stay visible in the registry');
  const offered = selectTutorialSteps('all', { signedIn: true });
  const offeredIds = new Set(offered.map((step) => step.id));
  for (const step of pending) assert.equal(offeredIds.has(step.id), false, step.id);
});

test('steps that require an account are hidden from guests', () => {
  const guest = selectTutorialSteps('all', { signedIn: false });
  const signedIn = selectTutorialSteps('all', { signedIn: true });
  assert.ok(guest.length > 0);
  assert.ok(signedIn.length > guest.length, 'signed-in visitors get account-only steps');
  for (const step of guest) assert.notEqual(step.requires?.signedIn, true, step.id);
});

test('a single section can be replayed without the rest of the tour', () => {
  const chat = selectTutorialSteps('chat', { signedIn: true });
  assert.ok(chat.length > 0);
  assert.ok(chat.every((step) => step.section === 'chat'));
  const all = selectTutorialSteps('all', { signedIn: true });
  assert.ok(all.length > chat.length);
});

test('Skip is bottom-left; Back and Next/Finish are bottom-right exactly', () => {
  assert.deepEqual(tutorialNavigation(0, 3), { skip: true, right: ['next'] });
  assert.deepEqual(tutorialNavigation(1, 3), { skip: true, right: ['back', 'next'] });
  assert.deepEqual(tutorialNavigation(2, 3), { skip: true, right: ['back', 'finish'] });
  assert.deepEqual(tutorialNavigation(0, 1), { skip: true, right: ['finish'] });
  assert.deepEqual(tutorialNavigation(0, 0), { skip: true, right: [] });
});

test('completion is tracked per feature and version, not per visit', () => {
  const step = TUTORIAL_STEPS.find((entry) => entry.status === 'available');
  assert.ok(step);
  assert.equal(isStepComplete({}, step), false);
  assert.equal(isStepComplete({ [step.feature]: step.featureVersion }, step), true);
  assert.equal(isStepComplete({ [step.feature]: '0.0.1' }, step), false);

  const progress = { [step.feature]: step.featureVersion };
  const overall = stepProgress(progress, { signedIn: true });
  assert.equal(overall.completed >= 1, true);
  assert.equal(overall.total, selectTutorialSteps('all', { signedIn: true }).length);

  const sections = tutorialSectionProgress(progress, { signedIn: true });
  assert.equal(sections.length, TUTORIAL_SECTIONS.length);
  const owner = sections.find((section) => section.id === step.section);
  assert.ok(owner.completed >= 1);
  assert.ok(owner.total >= 1);
});

test('pending steps have no progress share, so section counts stay honest', () => {
  const chat = tutorialSectionProgress({}, { signedIn: true }).find((section) => section.id === 'chat');
  const offered = selectTutorialSteps('chat', { signedIn: true }).length;
  assert.equal(chat.total, offered);
  assert.equal(chat.completed, 0);
  assert.equal(chat.done, false);
});

test('the release version is centralized and the label matches it', () => {
  assert.match(RELEASE_VERSION, SEMVER);
  assert.equal(RELEASE_LABEL, `V${RELEASE_VERSION}`);
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  assert.equal(pkg.version, RELEASE_VERSION, 'package.json and the release module must agree');

  const changelog = JSON.parse(readFileSync('src/data/changelog.json', 'utf8'));
  assert.ok(Array.isArray(changelog.entries) && changelog.entries.length > 0);
  for (const entry of changelog.entries) {
    assert.ok(Number.isInteger(entry.pr));
    assert.ok(Number.isFinite(Date.parse(entry.mergedAt)));
    assert.ok(String(entry.summary).trim().length > 0);
  }
});

test('the announcement appears once per release and not after a repeat unlock', () => {
  assert.equal(shouldAnnounceRelease(null), true);
  assert.equal(shouldAnnounceRelease('1.4.0'), true);
  assert.equal(shouldAnnounceRelease(RELEASE_VERSION), false);
});

test('newly listed entries are real source data, not invented games', () => {
  const external = readFileSync('src/data/external.ts', 'utf8');
  const proxies = readFileSync('src/data/proxies.ts', 'utf8');
  for (const entry of RELEASE_NEW_ENTRIES) {
    const present =
      external.includes(`id: '${entry.id}'`) ||
      proxies.includes(`id: '${entry.id}'`) ||
      readdirSync('src/data/raw')
        .filter((file) => file.endsWith('.txt'))
        .some((file) => readFileSync(join('src/data/raw', file), 'utf8').includes(`${entry.id}|`));
    assert.equal(present, true, `${entry.id} must exist in the catalogue data`);
  }
});

test('the new-feature walkthrough has at least one available step', () => {
  assert.ok(TUTORIAL_SECTIONS.some((section) => section.id === NEW_FEATURE_TUTORIAL_SECTION));
  const steps = selectTutorialSteps(NEW_FEATURE_TUTORIAL_SECTION, { signedIn: false });
  assert.ok(steps.length >= 1);
  assert.ok(steps.every((step) => step.featureVersion === RELEASE_VERSION));
});

test('documentation exists for the tutorial development requirement', () => {
  assert.equal(existsSync('docs/DEVELOPMENT_GUIDELINES.md'), true);
  const guidelines = readFileSync('docs/DEVELOPMENT_GUIDELINES.md', 'utf8');
  assert.match(guidelines, /tutorial registry/i);
  assert.match(guidelines, /data-tutorial/);
});
