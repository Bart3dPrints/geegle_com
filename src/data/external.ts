// External services catalog: one stable card per application.
//
// Run 10C.4: the supplied launchers and the general GUST Browser are the cards,
// not additional copies. Each is a full GUST Browser v4.0 build (AGPL-3.0).
// Everythingle always launches its bundled GUST build (Run 12.8.1); it never
// substitutes the official site. Every card has its own image. Run 15 adds the
// eight owner-named games below as fixed-destination GUST launchers, each pinned
// to the game's own play or embed address.
//
// Verified in Chromium on the Run 10C.4 branch:
// - GUST Browser reached "Example Domain" via the default WISP.
// - Everythingle reached its own catalogue.
// - Krillion reached the official rare-answer game.
// - Krillion Backup reached the fan-made Krillion Unlimited site.
// All four destinations rendered in an opaque-origin blob frame whose parent
// storage and parent document probes throw SecurityError.

import type { GameEntry } from '../types';

/**
 * Everythingle. Its card uses the site logo and always launches the bundled
 * GUST page. The build carries the compatibility it needs for Geegle's opaque
 * player sandbox: in-memory storage, an in-document click forwarder, and the
 * `/gust-assets` bridge for its catalogue artwork.
 */
export const EVERYTHINGLE: GameEntry = {
  id: 'everythingle',
  title: 'Everythingle',
  path: '/apps/gust/everythingle.html',
  categories: [],
  kind: 'app',
  aliases: [
    'everything',
    'everythingle games',
    'retro games site',
    'everythingle via gust',
    'everythingle.com',
  ],
  thumb: '/artwork/everythingle.webp',
  source:
    'Official Everythingle site (https://everythingle.com/) through the bundled GUST launcher; the page runs in an opaque sandbox and its catalogue artwork is served through /gust-assets',
  description:
    'Launches the Everythingle catalogue and its games through GUST’s proxy engine.',
};

/**
 * Krillionverse. The standalone games directory opens directly in the app
 * player; the site permits framing and needs no GUST proxy.
 */
export const KRILLIONVERSE: GameEntry = {
  id: 'krillionverse',
  title: 'Krillionverse',
  path: 'https://krillionverse.com/games',
  categories: [],
  kind: 'app',
  aliases: [
    'krillionverse games',
    'krillionverse.com',
    'all dles directory',
    'daily games a-z',
    'krillion variants',
  ],
  thumb: '/artwork/krillionverse.webp',
  source: 'Official Krillionverse games directory (https://krillionverse.com/games), loaded directly in the application player',
  description: 'Browse Krillionverse: a directory of daily and unlimited browser games, Krillion variants and rare-answer picks.',
};

/**
 * Krillion. The krillion.cc embed route now blocks direct framing, so the
 * shared GUST trivia launcher serves the official game in the opaque player.
 * The card keeps its stable id and artwork.
 */
export const KRILLION: GameEntry = {
  id: 'clkrillion',
  title: 'Krillion',
  path: '/apps/gust/trivia.html?game=clkrillion',
  categories: ['trivia', 'word', 'puzzle'],
  modes: ['Unlimited', 'Daily'],
  kind: 'game',
  aliases: [
    'one in a krillion',
    'trivia',
    'daily dive',
    'rare answer',
    'krillion embed',
    'krillion.cc',
    'krillion.io',
  ],
  thumb: '/artwork/clkrillion.webp',
  source:
    'Shared GUST trivia launcher to the official Krillion game (https://krillion.cc/embed/), with daily and unlimited dives',
  description:
    'Opens the official Krillion rare-answer game through the shared GUST launcher, with a daily dive and a free unlimited mode.',
};

/**
 * Krillion Unlimited (formerly Krillion Backup). The fan-made site opens
 * through the shared GUST trivia launcher, with its own card image and stable
 * id. It is not affiliated with the official Krillion game.
 */
export const KRILLION_BACKUP: GameEntry = {
  id: 'clkrillion-backup',
  title: 'Krillion Unlimited',
  path: '/apps/gust/trivia.html?game=clkrillion-backup',
  categories: ['trivia', 'word', 'puzzle'],
  modes: ['Unlimited', 'Daily'],
  kind: 'game',
  aliases: [
    'krillion unlimited',
    'krillion backup',
    'krillion backup via gust',
    'krillionunlimited.org',
  ],
  thumb: '/artwork/clkrillion-backup.webp',
  source:
    'Shared GUST trivia launcher to the fan-made Krillion Unlimited site (https://krillionunlimited.org/); not affiliated with krillion.cc',
  description:
    'Launches the fan-made Krillion Unlimited rare-answer game through the shared GUST launcher, with daily and endless play. Not the official Krillion game.',
};

/**
 * Application cards. Everythingle and Krillionverse are standalone
 * applications; the featured trivia games are derived from the centralized
 * Trivia Games catalog in App.tsx so they share ids, artwork and launchers.
 * GUST Browser is a proxy (data/proxies.ts), so it is not repeated here.
 */
export const GUST_ENTRIES: GameEntry[] = [
  EVERYTHINGLE,
  KRILLIONVERSE,
];

/**
 * Owner-added word and trivia games (Run 15).
 *
 * Each card opens a fixed-destination GUST session from `/apps/gust/`. The
 * launcher pins the game's own play or embed address, so site chrome stays
 * out where the site publishes one: eraly.cc /embed/, Clueffy /embed/,
 * Anthropeum /embed/, STRANDED /embed and Hopdown /play. Cosmillion,
 * CartoVoxel and Minellion publish no game-only route, so their launcher pins
 * the single-game page.
 *
 * The launcher is the same hardened GUST build as krillion.html, with the same
 * CSP, no Discord client, and the fixed-destination bootstrap. It runs in the
 * player's opaque sandbox: Geegle's origin, storage and cookies are not
 * shared, and no top-navigation permission is granted. Each destination is
 * fetched through the WISP relay, not loaded as a direct third-party frame.
 */
export const ERALY_UNLIMITED: GameEntry = {
  id: 'eraly-unlimited',
  title: 'Eraly Unlimited',
  path: '/apps/gust/eraly-unlimited.html',
  categories: ['trivia', 'history', 'puzzle'],
  modes: ['Unlimited'],
  kind: 'game',
  aliases: [
    'eraly',
    'eraly infinite',
    'eraly endless',
    'history game',
    'guess the year',
    'history timeline',
  ],
  thumb: '/artwork/eraly-unlimited.webp',
  source:
    'Fixed-destination GUST session to the official eraly.cc embed (https://eraly.cc/embed/?mode=unlimited), the game without the site header and articles',
  description:
    'Eight moments from history, thirty seconds each. Guess the year and start a new journey as often as you like.',
};

export const CLUEFFY: GameEntry = {
  id: 'clueffy',
  title: 'Clueffy',
  path: '/apps/gust/clueffy.html',
  categories: ['trivia', 'puzzle', 'casual'],
  modes: ['Daily', 'Archive'],
  kind: 'game',
  aliases: ['clueffy game', 'daily mission', 'alien game', 'clue game'],
  thumb: '/artwork/clueffy.webp',
  source: 'Fixed-destination GUST session to the official Clueffy embed (https://clueffy.games/embed/)',
  description: 'A daily mission for one fluffy cadet. Guess what it beams home.',
};

export const STRANDED: GameEntry = {
  id: 'stranded',
  title: 'STRANDED',
  path: '/apps/gust/stranded.html',
  categories: ['trivia', 'word', 'puzzle'],
  modes: ['Daily'],
  kind: 'game',
  aliases: ['stranded run', 'stranded word game', 'alien game', 'rare answers'],
  thumb: '/artwork/stranded.webp',
  source: 'Fixed-destination GUST session to the official STRANDED embed (https://stranded.run/embed)',
  description: 'One small alien, one crashed ship. Rare answers carry him further.',
};

export const COSMILLION: GameEntry = {
  id: 'cosmillion',
  title: 'Cosmillion',
  path: '/apps/gust/cosmillion.html',
  categories: ['trivia', 'word', 'puzzle'],
  modes: ['Daily'],
  kind: 'game',
  aliases: ['cosmillion daily', 'rocket word game', 'rare answers', 'space word game'],
  thumb: '/artwork/cosmillion.webp',
  source: 'Fixed-destination GUST session to the official Cosmillion site (https://cosmillion.com/); a single-game site with no separate play address',
  description: 'Seven prompts a day. Name the answer nobody else thinks of and fly higher.',
};

export const HOPDOWN: GameEntry = {
  id: 'hopdown',
  title: 'Hopdown',
  path: '/apps/gust/hopdown.html',
  categories: ['trivia', 'word', 'puzzle'],
  modes: ['Daily'],
  kind: 'game',
  aliases: ['hop down', 'bunny trivia', 'daily dig', 'rare answers'],
  thumb: '/artwork/hopdown.webp',
  source: 'Fixed-destination GUST session to the official Hopdown play screen (https://www.hopdown.io/play)',
  description: 'Name anything that fits. The rarer your answer, the deeper the bunny digs.',
};

export const ANTHROPEUM: GameEntry = {
  id: 'anthropeum',
  title: 'Anthropeum',
  path: '/apps/gust/anthropeum.html',
  categories: ['trivia', 'history', 'puzzle'],
  modes: ['Daily'],
  kind: 'game',
  aliases: ['anthropology game', 'artifact game', 'history game', 'museum game'],
  thumb: '/artwork/anthropeum.webp',
  source: 'Fixed-destination GUST session to the official Anthropeum embed (https://anthropeum.com/embed)',
  description: 'Ten human artifacts a day. Guess where and when each one belongs.',
};

export const MINECRAFT_KRILLION: GameEntry = {
  id: 'minecraft-krillion',
  title: 'Minecraft Krillion',
  path: '/apps/gust/minecraft-krillion.html',
  categories: ['trivia', 'gaming', 'puzzle'],
  modes: ['Daily'],
  kind: 'game',
  aliases: ['minecraft trivia', 'krillion minecraft', 'minecraft quiz', 'rare answers'],
  thumb: '/artwork/minecraft-krillion.webp',
  source: 'Fixed-destination GUST session to the official CartoVoxel Minecraft Krillion page (https://cartovoxel.com/minecraft-krillion), which publishes no separate play address',
  description: 'Name Minecraft mobs, blocks and biomes. Rare answers dig deeper.',
};

export const MINELLION: GameEntry = {
  id: 'minellion',
  title: 'Minellion',
  path: '/apps/gust/minellion.html',
  categories: ['trivia', 'gaming', 'puzzle'],
  modes: ['Daily'],
  kind: 'game',
  aliases: [
    'mineillion',
    'minelion',
    'minemillion',
    'minillion',
    'minecraft krillion',
    'minecraft trivia',
    'daily minecraft trivia',
    'rare answers',
  ],
  thumb: '/artwork/minellion.webp',
  source: 'Fixed-destination GUST session to the official Minellion site (https://minellion.io/); the game and its start screen, with no separate play address',
  description: 'Seven Minecraft prompts a day. The rarer your answer, the deeper you dig.',
};

/** Owner-added embedded games, kept separate from the bundled GUST builds. */
export const EMBED_GAME_ENTRIES: GameEntry[] = [
  ERALY_UNLIMITED,
  CLUEFFY,
  STRANDED,
  COSMILLION,
  HOPDOWN,
  ANTHROPEUM,
  MINECRAFT_KRILLION,
  MINELLION,
];

/**
 * Trivia Games entries that predate the Run 17 catalog. They keep their
 * stable ids and artwork. Krillion and Krillion Unlimited use launcher-only
 * aliases in the shared trivia launcher; the other eight keep their
 * dedicated GUST launchers. Featured Trivia cards reuse these same objects.
 */
export const TRIVIA_CORE_ENTRIES: GameEntry[] = [
  KRILLION,
  KRILLION_BACKUP,
  ...EMBED_GAME_ENTRIES,
];
