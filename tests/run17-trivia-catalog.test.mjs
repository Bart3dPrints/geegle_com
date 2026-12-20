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
const { FEATURED_TRIVIA_IDS, FEATURED_TRIVIA_ENTRIES, FEATURED_TRIVIA_ID_SET } = await bundle('src/data/featuredTrivia.ts');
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

test('every Trivia Games card is unique and either GUST-launched or a verified direct card, with artwork', () => {
  const cardSource = source.filter((entry) => !entry.launcherOnly);
  const rows = new Map(source.map((entry) => [entry.id, entry]));
  assert.equal(TRIVIA_GUST_ENTRIES.length, cardSource.length);
  assert.ok(TRIVIA_GUST_ENTRIES.length >= 200, 'the trivia catalog was added');
  const launcherOnly = source.filter((entry) => entry.launcherOnly);
  assert.ok(launcherOnly.length >= 2, 'launcher-only aliases exist for core cards');
  for (const entry of launcherOnly) {
    assert.ok(!TRIVIA_GUST_ENTRIES.some((card) => card.id === entry.id), `${entry.id} is not emitted as a card`);
    assert.match(html, new RegExp(`"${entry.id}":\\{"url":"`), `${entry.id} alias is allowlisted`);
  }
  const direct = source.filter((entry) => entry.direct);
  assert.ok(direct.length >= 4, 'sites that cannot run through GUST load directly');
  const ids = new Set();
  const titles = new Set();
  const paths = new Set();
  for (const entry of TRIVIA_GUST_ENTRIES) {
    const row = rows.get(entry.id);
    assert.ok(row, `${entry.id} source row`);
    assert.match(entry.id, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, `${entry.id} slug`);
    assert.ok(!ids.has(entry.id), `duplicate id ${entry.id}`);
    ids.add(entry.id);
    assert.ok(!titles.has(entry.title.toLowerCase()), `duplicate title ${entry.title}`);
    titles.add(entry.title.toLowerCase());
    assert.equal(entry.kind, 'game', `${entry.id} is a game`);
    if (row.direct) {
      assert.equal(entry.path, row.url, `${entry.id} direct path`);
      assert.doesNotMatch(html, new RegExp(`"${entry.id}":\\{"url":"`), `${entry.id} bypasses the GUST allowlist`);
    } else {
      assert.equal(entry.path, `/apps/gust/trivia.html?game=${entry.id}`);
      assert.match(html, new RegExp(`"${entry.id}":\\{"url":"`), `${entry.id} is allowlisted`);
    }
    assert.ok(!paths.has(entry.path), `duplicate path ${entry.id}`);
    paths.add(entry.path);
    assert.equal(entry.thumb, `/artwork/${entry.id}.webp`);
    assert.ok(existsSync(`public${entry.thumb}`), `${entry.id} artwork exists`);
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

test('verified direct games and withdrawn broken games stay pinned', () => {
  const directIds = source.filter((entry) => entry.direct).map((entry) => entry.id).sort();
  assert.deepEqual(directIds, [
    'anime-krillion', 'baffle', 'book-krillion', 'clamber', 'flagle', 'gd-krillion',
    'geography-krillion', 'google-feud', 'kick-off-grid', 'scale-of-things', 'sporcle',
    'timeguessr', 'travle', 'wonderhop', 'worldguessr', 'worldle',
  ], 'only browser-verified direct destinations bypass GUST');
  for (const id of ['canoedle', 'dartle', 'thrice']) {
    assert.ok(!source.some((entry) => entry.id === id), `${id} is not advertised as playable`);
    assert.ok(!TRIVIA_GUST_ENTRIES.some((entry) => entry.id === id), `${id} has no catalog card`);
    assert.doesNotMatch(html, new RegExp(`"${id}":\\{"url":"`), `${id} is not in the GUST allowlist`);
  }
  assert.ok(FEATURED_TRIVIA_IDS.includes('jinxed'), 'Jinxed is in Featured Trivia and Applications');
  assert.ok(FEATURED_TRIVIA_ENTRIES.some((entry) => entry.id === 'travle' && entry.path === 'https://travle.earth/'), 'Featured Travle keeps its verified direct path');
});

test('the Trivia Games catalog has no overlap with the applications or legacy core entries', () => {
  const appIds = new Set(external.GUST_ENTRIES.map((entry) => entry.id));
  assert.deepEqual([...appIds], ['everythingle', 'krillionverse']);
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

test('Featured Trivia resolves the exact requested list to the central catalog entries', () => {
  const expected = [
    'Krillion', 'Krillion Unlimited', 'Eraly Unlimited', 'Clueffy', 'STRANDED',
    'Cosmillion', 'Hopdown', 'Anthropeum', 'Minellion', 'Minecraft Krillion',
    'Noillirk', 'Perceptle', 'Farflung', 'Fairway', 'Wonderhop', 'Riddler',
    'Fermi', 'Scale of Things', 'Wordle', 'Connections', 'Contexto', 'Worldle',
    'WorldGuessr', 'TimeGuessr', 'Globle', 'Flagle', 'Travle', 'Chronophoto',
    'FoodGuessr', 'Minecraftle', 'Framed', 'Bandle', 'GuessThe.Game', 'Costcodle',
    'Google Feud', 'Jinxed',
  ];
  const expectedIds = [
    'clkrillion', 'clkrillion-backup', 'eraly-unlimited', 'clueffy', 'stranded',
    'cosmillion', 'hopdown', 'anthropeum', 'minellion', 'minecraft-krillion',
    'noillirk', 'perceptle', 'farflung', 'fairway', 'wonderhop', 'riddler',
    'fermi', 'scale-of-things', 'wordle', 'connections', 'contexto', 'worldle',
    'worldguessr', 'timeguessr', 'globle', 'flagle', 'travle', 'chronophoto',
    'foodguessr', 'minecraftle-random', 'framed', 'bandle', 'guessthe-game',
    'costcodle', 'google-feud', 'jinxed',
  ];
  assert.deepEqual([...FEATURED_TRIVIA_IDS], expectedIds, 'the featured list names these 36 games in order');
  assert.equal(new Set(FEATURED_TRIVIA_IDS).size, 36, 'featured ids are unique');
  const catalog = new Map(
    [...external.TRIVIA_CORE_ENTRIES, ...TRIVIA_GUST_ENTRIES].map((entry) => [entry.id, entry]),
  );
  const appsById = new Map([...external.GUST_ENTRIES].map((entry) => [entry.id, entry]));
  assert.equal(FEATURED_TRIVIA_ENTRIES.length, 36);
  assert.deepEqual(
    FEATURED_TRIVIA_ENTRIES.map((entry) => entry.title).sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })),
    [...expected].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })),
    'the featured cards carry the exact requested titles',
  );
  assert.equal(FEATURED_TRIVIA_ID_SET.size, 36);
  for (const id of expectedIds) {
    const entry = catalog.get(id);
    assert.ok(entry, `${id} resolves in the central Trivia catalog`);
    assert.deepEqual(FEATURED_TRIVIA_ENTRIES.find((featured) => featured.id === id), entry, `${id} reuses the central entry data`);
    assert.ok(FEATURED_TRIVIA_ID_SET.has(id), `${id} is in the feature filter set`);
    assert.ok(entry.categories.includes('trivia'), `${id} is a trivia game`);
    assert.ok(
      entry.path.startsWith('/apps/gust/') || entry.path.startsWith('https://'),
      `${id} keeps its central launch path`,
    );
    if (entry.path.includes('?')) assert.match(entry.path, /^\/apps\/gust\/trivia\.html\?game=/, `${id} shared slug launcher`);
    assert.ok(!appsById.has(id), `${id} is not duplicated in GUST_ENTRIES`);
    assert.ok(existsSync(`public/artwork/${id}.webp`), `${id} artwork`);
    const record = captured.screens[id] ?? captured.assets[id];
    assert.ok(record, `${id} captured artwork record`);
    assert.equal(record.title, entry.title, `${id} artwork provenance title matches the card`);
  }
  assert.match(app, /import \{ FEATURED_TRIVIA_ENTRIES, FEATURED_TRIVIA_ID_SET \} from '\.\/data\/featuredTrivia';/);
  assert.doesNotMatch(app, /const FEATURED_TRIVIA_ENTRIES/, 'resolution lives only in featuredTrivia.ts');
  assert.match(app, /const APPS_TAB_ENTRIES: GameEntry\[\] = \[\.\.\.APPS_GRID, \.\.\.FEATURED_TRIVIA_ENTRIES\];/);
  assert.match(app, /appIndex\(APPS_TAB_ENTRIES, nicknames\)/);
  assert.match(app, /warmCatalogIndexes\(SEARCHABLE, APPS_TAB_ENTRIES, nicknames\)/);
  assert.match(app, /appsCategory === 'featured-trivia'/);
  assert.match(app, /Featured Trivia/);
  assert.match(app, /sectionLabel=\{appsCategory === 'featured-trivia' \? 'Featured Trivia' : 'Applications'\}/);
  // Every remaining trivia card stays exclusively in Trivia Games.
  const featured = new Set(FEATURED_TRIVIA_IDS);
  for (const id of catalog.keys()) {
    if (!featured.has(id)) assert.ok(!appsById.has(id), `${id} stays out of Applications`);
  }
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
