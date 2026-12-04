/**
 * Central catalog. Single source of truth for every card grid, the fuzzy
 * search index, category filters, and launch actions.
 *
 * The legacy library is stored as compact pipe-delimited data in
 * src/data/raw/*.txt (format: id|title|categories). Launch paths follow
 * /games/{id}.html except where overridden in path-exceptions.txt.
 *
 * Data files are discovered with import.meta.glob and bundled at build time —
 * no runtime fetch, zero extra network requests.
 */
import type { Category, GameEntry } from './types';
import { CATEGORIES } from './types';

const rawModules = import.meta.glob('./raw/*.txt', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const pathExceptions: Record<string, string> = {};
{
  const exceptionsRaw = rawModules['./raw/path-exceptions.txt'] ?? '';
  for (const line of exceptionsRaw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const bar = trimmed.indexOf('|');
    if (bar > 0) pathExceptions[trimmed.slice(0, bar)] = trimmed.slice(bar + 1);
  }
}

const VALID_CATEGORIES = new Set(CATEGORIES.map((c) => c.key));

/** Games whose legacy title was misspelled or badly cased. */
const TITLE_FIXES: Record<string, string> = {
  clachillies: 'Achilles',
  clachillies2: 'Achilles 2',
  clbanjotooie: 'Banjo-Tooie',
  clbearbarians: 'Bearbarians',
  clbejeweledtwistflash: 'Bejeweled Twist (Flash)',
  clfuschiax: 'Fuchsia X',
  clastynax: 'Astyanax',
  clmario3: 'Super Mario Bros. 3',
  clmegamanbasscftf: 'Mega Man & Bass: Challenger from the Future',
  clbloonspp3: 'Bloons Player Pack 3',
  clprecivilationbronzeage: 'Pre-Civilization Bronze Age',
  // Run 10C.3: the card is named exactly "Krillion Backup" in the Apps grid;
  // the Games grid reads this corrected title from the same catalog row.
  'clkrillion-backup': 'Krillion Backup',
};

/** Extra search terms for well-known games and series. */
const ALIASES: Record<string, string[]> = {
  cl1v1lol: ['1v1 lol', 'build fight', 'one vs one'],
  clkrillion: ['one in a krillion', 'trivia', 'daily dive', 'rare answer'],
  cl2048: ['numbers', 'merge tiles'],
  clbaldisbasics: ['baldi'],
  clbloonstd5: ['btd5', 'bloons tower defense 5', 'bloons td 5'],
  clbtd5: ['bloons td 5', 'bloons tower defense 5'],
  clcrashbandicoot2: ['crash bandicoot 2', 'the huge adventure'],
  clpolytrackworksnow: ['polytrack', 'polytrack works now'],
  clhobo: ['hobo 1', 'hobo brawl', 'seethingswarm'],
  clhobo2: ['hobo 2'],
  clhobo3: ['hobo 3'],
  clhobo4: ['hobo 4'],
  clhobo5: ['hobo 5'],
  clhobo6: ['hobo 6'],
  clhobo7: ['hobo 7'],
  clhobovszombies: ['hobo vs zombies'],
  clstickminbreakingbank: ['henry stickmin', 'breaking the bank', 'stickman'],
  clstickminescapingprison: ['henry stickmin', 'escaping the prison', 'stickman'],
  clstickmanstealingdiamond: ['henry stickmin', 'stealing the diamond', 'stickman'],
  clstickminfleecomplex: ['henry stickmin', 'fleeing the complex', 'stickman'],
  clstickminairship: ['henry stickmin', 'infiltrating the airship', 'stickman'],
  clsnowrider: ['snow rider', 'snow rider 3d', 'snowboard'],
  'snow-rider': ['snow rider', 'snow rider 3d nostalgia', 'snow rider rrr', 'snowboard'],
  clsnowridergoodygumdrops: ['snow rider', 'goody gumdrops', 'snowboard'],
  clmario3: ['mario 3', 'super mario bros 3', 'smb3'],
  clfifa2000: ['fifa 2000'],
  clplantsvszombies: ['pvz', 'plants vs zombies'],
  clmortalkombat4: ['mk4', 'mortal kombat 4 alt'],
  clboxinglive2: ['boxinglive 2', 'boxing live 2'],
  cljourneydownhill: ['down the mountain', 'journey downhill'],
  clpapapizzagood: ["papa's pizzeria", 'papa pizzeria', 'pizza papa', 'mama mia'],
  clprecivilationbronzeage: ['pre bronze age', 'pre-civilization bronze age', 'precivilization bronze age'],
  clsupersmashflash2: ['super smash flash 2', 'ssf2', 'alt version'],
  clkengriffeyjrpresentsmajorleaguebaseball: ['ken griffey jr baseball', 'ken griffey jr'],
  clpokeemeraldrogueex: ['pokemon emerald rogue', 'emerald rogue ex'],
  clthisistheonlyleveltoo: ['this is the only level 2', 'only level 2', 'only level too'],
  clbloonspp3: ['bloons pp 3', 'bloons player pack 3'],
  clvampiresurvivors: ['vampire survivors'],
  clfnfsonicexe: ['sonic exe', 'fnf sonic'],
  clgeometrydashwave: ['geometry dash'],
  clslope: ['slope game'],
  cltunnelrush: ['tunnel rush'],
};

/**
 * Owner-authorized exception to the restore-everything policy: only
 * "Polytrack (working)" (clpolytrackworksnow) may appear in Games, search,
 * categories, Recently Played and Starred. These IDs are filtered even if a
 * historical restoration or saved-data reference tries to bring them back.
 */
const EXCLUDED_IDS = new Set([
  'clpolytrackbutnotflagged',
  'clpolytrackbutnotflagged-1',
  // Not games: both are 1.9 MB single-file WISP proxy shells presented as the
  // puzzle "Sandstone". Keeping them would host a filtering bypass on the
  // Geegle origin and contradict the same rule that keeps GUST disabled. The
  // raw catalog rows stay for provenance; the files are removed from public/.
  'clsandstone',
  'clsandstone-1',
  // Run 10C.3: /games/krillion.html is served by the curated `clkrillion`
  // card (src/data/external.ts), which carries the artwork, aliases and
  // provenance. The file-derived row pointed at the same wrapper and produced
  // a second "Krillion" card, so it is superseded rather than duplicated.
  'krillion.html',
  // Run 10C.4: one card per game. The curated GUST cards own these stable
  // IDs; keeping the legacy rows would show a second, direct card in Games.
  'clkrillion',
  'clkrillion-backup',
]);

/** Derived secondary categories for accurate classification. */
const CATEGORY_ADDITIONS: Record<string, Category[]> = {
  clhobo: ['fighting'],
  clhobo2: ['fighting'],
  clhobo3: ['fighting'],
  clhobo4: ['fighting'],
  clhobo5: ['fighting'],
  clhobo6: ['fighting'],
  clhobo7: ['fighting'],
  clhobovszombies: ['fighting'],
  clmortalkombat: ['fighting'],
  clmortalkombat2: ['fighting'],
  clmortalkombat3: ['fighting'],
  clmortalkombat4: ['fighting'],
  clultimatemortalkombat: ['fighting'],
  clultimatemortalkombat3: ['fighting'],
  clstreetfighter2: ['fighting'],
  clstreetfighteralpha3: ['fighting'],
  clsupersmashbros: ['fighting'],
  clsupersmashflash: ['fighting'],
  clsupersmashflash2: ['fighting'],
  cltekken2ps1: ['fighting'],
  cltekken3ps1: ['fighting'],
  clpunchout: ['fighting', 'sports'],
  clsuperpunchout: ['fighting', 'sports'],
  clbulletforce: ['shooting'],
  clbuildnowgg: ['shooting'],
  clpixelshooter: ['shooting'],
  clmineshooter: ['shooting'],
  clpixelgun: ['shooting'],
  clpixelcombat2: ['shooting'],
  clsnipershot: ['shooting'],
  cljohnnytrigger: ['shooting'],
  clfunnyshooter2: ['shooting'],
  clcounterstrike16: ['shooting'],
  clidlebreakout: ['idle', 'casual'],
  clidleidlegamedev: ['idle'],
  clidledice: ['idle'],
  clantimatterdimensions: ['idle'],
  clnguidle: ['idle'],
  clmagetoweridle: ['idle'],
  clcookieclicker: ['idle', 'casual'],
  clrevolutionidle: ['idle'],
  clprestigetree: ['idle'],
  clomegalayers: ['idle'],
  clspacebarclicker: ['idle'],
  clquantumclicker: ['idle'],
  clcsgoclicker: ['idle'],
  clcapybaraclicker: ['idle'],
  clomeganuggetclicker: ['idle'],
  clhardwaretycoon: ['idle', 'simulation'],
  clprocessor: ['idle', 'simulation'],
};

const legacyGames: GameEntry[] = [];
for (const [fileName, raw] of Object.entries(rawModules)) {
  if (fileName === './raw/path-exceptions.txt') continue;
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const [id, title, cats] = trimmed.split('|');
    if (!id || !title || !cats) continue;

    const base = cats
      .split(',')
      .filter((c): c is Category => VALID_CATEGORIES.has(c as Category));
    const extra = CATEGORY_ADDITIONS[id] ?? [];
    const categories = [...new Set([...base, ...extra])];

    const fix = TITLE_FIXES[id];
    const alias = ALIASES[id];

    legacyGames.push({
      id,
      title: fix ?? title,
      path: pathExceptions[id] ?? `/games/${encodeURIComponent(id)}.html`,
      categories: categories.length > 0 ? categories : ['arcade'],
      kind: 'game',
      ...(alias ? { aliases: alias } : {}),
    });
  }
}

/** Deduplicate by id, keeping the first occurrence. Distinct game versions
 * keep distinct IDs, so this only guards against the same row appearing in two
 * raw data files; it never collapses alternate builds. */
const seen = new Set<string>();
export const legacyCatalog: GameEntry[] = legacyGames.filter((g) => {
  if (EXCLUDED_IDS.has(g.id)) return false;
  if (seen.has(g.id)) return false;
  seen.add(g.id);
  return true;
});

export { CATEGORIES };
export type { Category, GameEntry };
