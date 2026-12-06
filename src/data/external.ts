// External services catalog: one stable card per application.
//
// Run 10C.4: the three supplied launchers and the general GUST Browser are the
// cards, not additional copies. Each is a full GUST Browser v4.0 build
// (AGPL-3.0) that reaches its destination through a WISP relay and renders the
// proxied page in a blob: frame. The three destination launchers are byte-
// identical to each other and are the supplied launcher build with its
// fixed-destination bootstrap substituted and the overlay/token bootstrap
// removed; the general browser is that same hardened build without a fixed
// destination. Every card has its own image: gust.jpg, everythingle.webp,
// clkrillion.webp and clkrillion-backup.webp.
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
 * General GUST Browser. It is a browser, so the catalog lists it in Proxies
 * (data/proxies.ts, id 'gust'), not in Applications; this entry keeps its
 * stable id, title and artwork and points at the bundled GUST.html build.
 */
export const GUST_BROWSER: GameEntry = {
  id: 'gust-browser',
  title: 'GUST Browser',
  path: '/apps/gust/GUST.html',
  categories: [],
  kind: 'app',
  aliases: ['gust', 'browser', 'wisp browser', 'proxy browser'],
  thumb: '/artwork/gust.jpg',
  source:
    'GUST Browser v4.0, AGPL-3.0 (github.com/nautilus-os/GUST); bundled with Geegle, Discord client removed',
  description:
    'A full browser-in-a-browser. Choose a WISP relay in Settings, then enter an address; it is not a direct embed.',
};

/**
 * Everythingle. Its card uses the site logo and launches the bundled
 * Everythingle GUST page; the direct iframe entry is intentionally gone.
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
    'GUST launcher for the Everythingle site (https://everythingle.com/); bundled under AGPL-3.0 and not a direct embed',
  description:
    'Launches Everythingle through GUST’s WISP proxy. The site catalogue opens inside the opaque-origin player.',
};

/**
 * Krillion. The official destination is reached through the bundled launcher;
 * the direct /games/krillion.html card is intentionally gone.
 */
export const KRILLION: GameEntry = {
  id: 'clkrillion',
  title: 'Krillion',
  path: '/apps/gust/krillion.html',
  categories: ['puzzle', 'casual'],
  kind: 'app',
  aliases: [
    'one in a krillion',
    'trivia',
    'daily dive',
    'rare answer',
    'krillion via gust',
    'krillion.cc',
  ],
  thumb: '/artwork/clkrillion.webp',
  source:
    'GUST launcher for https://krillion.cc/; bundled under AGPL-3.0 and not a direct embed',
  description:
    'Launches the official Krillion rare-answer game through GUST’s WISP proxy.',
};

/**
 * Krillion Backup. The fan-made site opens through the bundled launcher, with
 * its own card image, and the direct "Krillion (Backup)" row is gone.
 */
export const KRILLION_BACKUP: GameEntry = {
  id: 'clkrillion-backup',
  title: 'Krillion Backup',
  path: '/apps/gust/krillion-backup.html',
  categories: ['puzzle', 'casual'],
  kind: 'app',
  aliases: [
    'krillion unlimited',
    'krillion backup',
    'trivia backup',
    'krillion backup via gust',
  ],
  thumb: '/artwork/clkrillion-backup.webp',
  source:
    'GUST launcher for https://krillionunlimited.org/; fan-made destination, not affiliated with krillion.cc',
  description:
    'Launches the fan-made Krillion Unlimited site through GUST’s WISP proxy. Not the official game.',
};

/**
 * The bundled GUST application cards. GUST Browser is a proxy (data/proxies.ts),
 * so it is not repeated here: the catalog shows it exactly once, in Proxies.
 */
export const GUST_ENTRIES: GameEntry[] = [
  EVERYTHINGLE,
  KRILLION,
  KRILLION_BACKUP,
];
