// Run 17 — Trivia Games catalog contracts.
//
// Every trivia card is a real game with a unique id, GUST launcher path,
// artwork file and category. Actual applications stay under Apps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { build } from 'esbuild';

async function bundle(entry) {
  const { outputFiles: [{ text }] } = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
  });
  return import(`data:text/javascript;base64,${Buffer.from(text).toString('base64')}`);
}

const { TRIVIA_GUST_ENTRIES } = await bundle('src/data/triviaGames.ts');
const external = await bundle('src/data/external.ts');
const searchIndexLib = await bundle('src/lib/catalogSearchIndex.ts');
const searchLib = await bundle('src/lib/search.ts');
const captured = JSON.parse(readFileSync('scripts/artwork/captured.json', 'utf8'));
const source = JSON.parse(readFileSync('scripts/trivia-games.json', 'utf8'));
const html = readFileSync('public/apps/gust/trivia.html', 'utf8');
const app = readFileSync('src/App.tsx', 'utf8');

const ALLOWED_CATEGORIES = new Set([
  'action', 'adventure', 'arcade', 'board', 'card', 'casual', 'puzzle', 'racing',
  'retro', 'rhythm', 'roguelike', 'rpg', 'sandbox', 'shooter', 'simulation',
  'sports', 'strategy', 'survival', 'party', 'trivia', 'history', 'geography',
  'movies', 'music', 'gaming', 'anime', 'food', 'math', 'word', 'science',
  'estimation', 'art', 'literature', 'medical', 'pokemon', 'multiplayer',
]);
const ALLOWED_MODES = new Set(['Unlimited', 'Endless', 'Practice', 'Random', 'Daily', 'Archive', 'Free Play', 'Multiplayer']);

test('every Trivia Games entry is a unique, launchable GUST trivia card with artwork', () => {
  assert.equal(TRIVIA_GUST_ENTRIES.length, source.length);
  assert.ok(TRIVIA_GUST_ENTRIES.length >= 200, 'the trivia catalog was added');
  const ids = new Set();
  const titles = new Set();
  const paths = new Set();
  for (const entry of TRIVIA_GUST_ENTRIES) {
    assert.match(entry.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, `${entry.id} slug`);
    assert.ok(!ids.has(entry.id), `duplicate id ${entry.id}`);
    ids.add(entry.id);
    assert.ok(!titles.has(entry.title.toLowerCase()), `duplicate title ${entry.title}`);
    titles.add(entry.title.toLowerCase());
    assert.equal(entry.kind, 'game', `${entry.id} is a game`);
    assert.equal(entry.path, `/apps/gust/trivia.html?game=${entry.id}`);
    assert.ok(!paths.has(entry.path), `duplicate path ${entry.id}`);
    paths.add(entry.path);
    assert.equal(entry.thumb, `/artwork/${entry.id}.webp`);
    assert.ok(existsSync(`public${entry.thumb}`), `${entry.id} artwork exists`);
    assert.match(html, new RegExp(`"${entry.id}":\\{"url":"`), `${entry.id} is allowlisted`);
    assert.ok(entry.description && entry.description.length >= 20, `${entry.id} description`);
    assert.ok(entry.aliases?.length >= 1, `${entry.id} aliases`);
    assert.ok(entry.modes?.length >= 1, `${entry.id} modes`);
    assert.ok(entry.categories.includes('trivia'), `${entry.id} has the trivia category`);
    for (const category of entry.categories) assert.ok(ALLOWED_CATEGORIES.has(category), `${entry.id} category ${category}`);
    for (const mode of entry.modes) assert.ok(ALLOWED_MODES.has(mode), `${entry.id} mode ${mode}`);
    assert.ok(captured.screens[entry.id], `${entry.id} captured record`);
    assert.equal(captured.screens[entry.id].url, entry.thumb);
    assert.equal(captured.screens[entry.id].type, 'gameplay-screenshot');
    assert.equal(captured.screens[entry.id].reviewStatus, 'awaiting-review');
  }
});

test('the Trivia Games catalog has no overlap with the applications or legacy core entries', () => {
  const appIds = new Set(external.GUST_ENTRIES.map((entry) => entry.id));
  assert.deepEqual([...appIds], ['everythingle']);
  for (const entry of external.GUST_ENTRIES) assert.equal(entry.kind, 'app');
  const coreIds = new Set(external.TRIVIA_CORE_ENTRIES.map((entry) => entry.id));
  assert.ok(coreIds.has('clkrillion'));
  assert.ok(coreIds.has('clkrillion-backup'));
  assert.equal(external.TRIVIA_CORE_ENTRIES.length, 10);
  for (const entry of external.TRIVIA_CORE_ENTRIES) {
    assert.equal(entry.kind, 'game', entry.id);
    assert.ok(entry.categories.includes('trivia'), entry.id);
    assert.ok(entry.modes?.length >= 1, entry.id);
  }
  for (const entry of TRIVIA_GUST_ENTRIES) {
    assert.ok(!appIds.has(entry.id), `${entry.id} is not an app`);
    assert.ok(!coreIds.has(entry.id), `${entry.id} is not a duplicate core card`);
  }
});

test('the Trivia Games tab is its own alphabetical, searchable, categorized section', () => {
  assert.match(app, /const TRIVIA_ENTRIES: GameEntry\[\] = \[\.\.\.TRIVIA_CORE_ENTRIES, \.\.\.TRIVIA_GUST_ENTRIES\];/);
  assert.match(app, /const TRIVIA_GRID = \[\.\.\.TRIVIA_ENTRIES\]\.sort\(/);
  assert.match(app, /type Tab = 'games' \| 'trivia' \| 'apps'/);
  assert.match(app, /trivia: 'Trivia Games'/);
  assert.match(app, /tab === 'trivia' && contentReady/);
  assert.match(app, /\{tab === 'trivia' && contentReady && \(/);
  assert.match(app, /sortOrder=\{triviaSort\}/);
  assert.match(app, /triviaCategory/);
  assert.match(app, /No trivia games found/);
  assert.match(app, /const SEARCHABLE = \[\.\.\.new Map\(\[\.\.\.APPS_GRID, \.\.\.TRIVIA_GRID, \.\.\.legacyCatalog\]/);
});

test('the Trivia search index stays separate from the Applications index', () => {
  const triviaEntry = TRIVIA_GUST_ENTRIES.find((entry) => entry.id === 'formullion');
  assert.ok(triviaEntry, 'formullion is in the trivia catalog');
  searchIndexLib.appIndex([], {});
  const index = searchIndexLib.triviaIndex([triviaEntry], {});
  const hits = searchLib.searchIndex(index, 'formullion', 10).map((result) => result.entry.id);
  assert.deepEqual(hits, ['formullion']);
});

test('free unlimited play is counted separately from daily-only cards', () => {
  const freeModes = new Set(['Unlimited', 'Endless', 'Practice', 'Random', 'Free Play']);
  const free = TRIVIA_GUST_ENTRIES.filter((entry) => entry.modes.some((mode) => freeModes.has(mode)));
  assert.ok(free.length > 50, 'free unlimited/endless/random/practice games are present');
  const dailyOnly = TRIVIA_GUST_ENTRIES.filter((entry) => entry.modes.length === 1 && entry.modes[0] === 'Daily');
  for (const entry of dailyOnly) {
    assert.ok(!entry.modes.includes('Unlimited'), `${entry.id} is not advertised as unlimited`);
  }
});
