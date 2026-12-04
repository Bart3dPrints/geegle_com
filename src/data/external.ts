// External services catalog: official embeds and backup sites with stable IDs.
// Each entry appears in multiple sections (Games + Apps) from ONE source of
// truth, so favorites/history/settings cannot diverge between sections.

import type { GameEntry } from '../types';

/**
 * Providers with EVIDENCE-BASED support for launching a supplied destination.
 *
 * Cherry: verified by direct fetch of all 5 mirror wrappers (they forward
 * `location.hash` to the loader: `iframe.src = "index.svg" + location.hash`)
 * and the loader parses a URL from the hash with fetch/status checks. Using
 * the hash form `#<encoded destination>` is the provider's own mechanism.
 *
 * Providers NOT listed have no evidence of a destination interface and are
 * excluded rather than guessed:
 * - Arctic: hardcoded app loader chain (no URL input path).
 * - Soluos: React dashboard with no destination parameter.
 * - Helios: user-input search launcher.
 * - Achroma/Bull-33/Backup: static landing pages, no documented interface.
 */

/** Official Krillion embed (documented at krillion.cc/embed-guide/). */
export const KRILLION: GameEntry = {
  // Stable catalog ID shared with the legacy row so Games, Apps, search,
  // favorites and history all resolve to one card.
  id: 'clkrillion',
  title: 'Krillion',
  path: '/games/krillion.html',
  categories: ['puzzle', 'casual'],
  kind: 'game',
  aliases: ['one in a krillion', 'trivia', 'daily dive', 'rare answer'],
  thumb: '/artwork/clkrillion.webp',
  source: 'Official embed, https://krillion.cc/embed-guide/',
  description: 'Official Krillion — Daily and Unlimited rare-answer trivia.',
};

/**
 * Fan-made backup site. NOT presented as the official game.
 *
 * Run 10C.3: displayed as "Krillion Backup" (no parenthetical suffix). The
 * "krillion unlimited" alias stays here so a visitor searching for the site's
 * own name still reaches this one card.
 */
export const KRILLION_BACKUP: GameEntry = {
  id: 'clkrillion-backup',
  title: 'Krillion Backup',
  path: 'https://krillionunlimited.org/',
  categories: ['puzzle', 'casual'],
  kind: 'game',
  aliases: ['krillion unlimited', 'krillion backup', 'trivia backup'],
  thumb: '/artwork/clkrillion-backup.webp',
  source: 'External fan-made site (krillionunlimited.org); not affiliated with krillion.cc',
  description:
    'Independent fan-made Krillion-style trivia site. Not the official game.',
};

/**
 * Everythingle is a website, not a Geegle game: the entry opens the site's own
 * catalogue inside the player, and the site handles destination selection and
 * gameplay itself. It is a single entry on purpose — the catalogue is not
 * mirrored here. No browser chrome is involved: the player renders the site in
 * a plain iframe, so what the user sees is the destination as served.
 */
export const EVERYTHINGLE: GameEntry = {
  id: 'everythingle',
  title: 'Everythingle',
  path: 'https://everythingle.com/',
  categories: [],
  kind: 'app',
  aliases: ['everything', 'everythingle games', 'retro games site'],
  thumb: '/artwork/everythingle.webp',
  source: 'External site, https://everythingle.com/',
  description:
    'Everythingle opens its own catalogue of browser games; pick a game inside the site.',
};

/** Entries shown in BOTH Games and Apps sections. */
export const DUAL_SECTION_ENTRIES: GameEntry[] = [
  KRILLION_BACKUP,
];
