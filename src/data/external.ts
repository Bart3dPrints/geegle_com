// External services catalog: one stable card per application.
//
// Run 10C.4: the supplied launchers and the general GUST Browser are the cards,
// not additional copies. Each is a full GUST Browser v4.0 build (AGPL-3.0); the
// Everythingle card uses the bundled launcher when a second origin is
// configured, and falls back to the official Everythingle site on a
// single-origin deployment (the production static site). Every card has its own
// image: gust.jpg, everythingle.webp, clkrillion.webp and
// clkrillion-backup.webp.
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
 * Everythingle. Its card uses the site logo. With VITE_GUST_APP_ORIGIN set it
 * launches the bundled GUST page; without that second origin App resolves the
 * card to the official Everythingle site, because a single-origin bundled page
 * cannot boot inside the opaque player (production regression, Run 12.8).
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
    'Official Everythingle site (https://everythingle.com/); direct cross-origin player, or the bundled GUST launcher when a second origin is configured',
  description:
    'Opens the Everythingle catalogue and its games in the external player.',
};

/**
 * Krillion. The official site publishes an embed route whose frame-ancestors
 * policy explicitly permits any parent (https://krillion.cc/embed/), so the
 * card frames that route directly instead of proxying the page. It is a real
 * cross-origin destination with its own origin, storage and cookies; Geegle
 * never sees or proxies its code.
 */
export const KRILLION: GameEntry = {
  id: 'clkrillion',
  title: 'Krillion',
  path: 'https://krillion.cc/embed/',
  categories: ['puzzle', 'casual'],
  kind: 'app',
  aliases: [
    'one in a krillion',
    'trivia',
    'daily dive',
    'rare answer',
    'krillion embed',
    'krillion.cc',
  ],
  thumb: '/artwork/clkrillion.webp',
  source:
    'Official krillion.cc embed route (https://krillion.cc/embed/, frame-ancestors *); loaded directly, not proxied',
  description:
    'Opens the official Krillion rare-answer game through its published embed route, with its own origin, storage and cookies.',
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
