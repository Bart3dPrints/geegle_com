// Frame policy for external applications.
//
// Remote destinations are cross-origin by definition: allowing their own
// origin lets them use their own cookies/storage, while the browser's
// same-origin policy still prevents them from reading Geegle's origin. The
// sandbox deliberately omits every top-navigation permission, so a destination
// cannot replace the Geegle tab.
//
// Bundled proxy pages are served from Geegle's origin. They must NOT receive
// allow-same-origin: omitting it gives the document an opaque origin, so it
// cannot read Geegle's localStorage, sessionStorage, IndexedDB or cookies.

import { normalizeExternalUrl } from './externalUrl';

export interface ExternalFramePolicy {
  /** Validated URL to put in the frame (absolute https or a /games/, /apps/ path). */
  src: string;
  /** True for another site, false for a page this application serves. */
  remote: boolean;
  /** Host shown in the player chrome. */
  host: string;
  /** Value for the iframe sandbox attribute. */
  sandbox: string;
  /**
   * False for a bundled GUST page that cannot boot in an opaque frame.
   * Everythingle and the eight Run 15 launchers are the exceptions: each
   * carries an in-memory storage shim, and Everythingle also has an
   * in-document click forwarder. The other three builds still expect a
   * same-origin blob document; a second origin makes them boot, and its
   * absence is reported honestly instead of spinning.
   */
  canBoot: boolean;
}

const REMOTE_SANDBOX = [
  'allow-same-origin',
  'allow-scripts',
  'allow-forms',
  'allow-modals',
  'allow-popups',
  'allow-popups-to-escape-sandbox',
  'allow-downloads',
  'allow-pointer-lock',
].join(' ');

const BUNDLED_SANDBOX = [
  'allow-scripts',
  'allow-forms',
  'allow-modals',
  'allow-popups',
  'allow-popups-to-escape-sandbox',
  'allow-downloads',
  'allow-pointer-lock',
].join(' ');

/** Bundled application pages this repository serves under /apps/. */
const BUNDLED_APP_PAGE = /^\/apps\/[^?#]+\.html?$/i;

/** Shared GUST Trivia launcher: one page, one allowlisted game per query. */
export const TRIVIA_LAUNCHER_PATH = '/apps/gust/trivia.html';
const TRIVIA_GAME_PAGE = /^\/apps\/gust\/trivia\.html\?game=[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** True for a plain bundled /apps/ page or the allowlisted-shape trivia launch. */
function isBundledAppPage(input: string): boolean {
  return BUNDLED_APP_PAGE.test(input) || TRIVIA_GAME_PAGE.test(input);
}

/**
 * Validates an external destination and returns the frame policy, or null when
 * the destination is not safe to frame. Only absolute http(s) URLs and
 * application pages under /games/ or /apps/ are accepted.
 */
export function externalFramePolicy(input: string): ExternalFramePolicy | null {
  const src = normalizeExternalUrl(input);
  if (!src) return null;

  if (src.startsWith('/')) {
    const bundled =
      (src.startsWith('/games/') && !src.includes('..')) || isBundledAppPage(src);
    if (!bundled) return null;
    const gust = isBundledAppPage(src) && src.startsWith('/apps/gust/');
    return {
      src,
      remote: false,
      host: 'Bundled app',
      sandbox: BUNDLED_SANDBOX,
      // These builds shim the storage APIs they probe while booting, so they
      // work in the opaque sandbox. Other GUST builds still need their own
      // origin; they show the notice instead of spinning. The shared trivia
      // launcher uses the same shim; its slug is validated against the query
      // shape here and against the embedded allowlist in the page itself.
      canBoot: !gust || OPAQUE_GUST_PAGES.has(src) || TRIVIA_GAME_PAGE.test(src),
    };
  }

  let host: string;
  try {
    host = new URL(src).host;
  } catch {
    return null;
  }
  return { src, remote: true, host, sandbox: REMOTE_SANDBOX, canBoot: true };
}

/** The bundled page that first booted without a second origin (Run 12.8.1). */
export const EVERYTHINGLE_PATH = '/apps/gust/everythingle.html';

/**
 * Bundled GUST launchers that carry the in-memory storage shim and therefore
 * boot in the player's opaque sandbox. Everythingle carries the same shim
 * plus its catalogue bridge; Run 15 added the eight fixed-destination
 * launchers with the storage shim and their pinned play addresses.
 */
export const OPAQUE_GUST_PAGES: ReadonlySet<string> = new Set([
  EVERYTHINGLE_PATH,
  '/apps/gust/eraly-unlimited.html',
  '/apps/gust/clueffy.html',
  '/apps/gust/stranded.html',
  '/apps/gust/cosmillion.html',
  '/apps/gust/hopdown.html',
  '/apps/gust/anthropeum.html',
  '/apps/gust/minecraft-krillion.html',
  '/apps/gust/minellion.html',
  TRIVIA_LAUNCHER_PATH,
]);

/**
 * Optional second origin that hosts the bundled GUST builds without the shim.
 *
 * The other GUST pages read a same-origin blob document and use browser
 * storage while they boot. The player mounts bundled pages in a sandboxed
 * frame without `allow-same-origin`, so those documents have an opaque origin
 * and the pages never finish booting. `allow-same-origin` on Geegle's own
 * origin would hand third-party code Geegle's storage and session, so that is
 * not an option. Serving those files from a second origin (another
 * static site on the same build output) gives them their own storage, and
 * `allow-same-origin` there exposes nothing of Geegle's.
 *
 * Everythingle and the eight Run 15 launchers no longer need it: their builds
 * shim storage. Set VITE_GUST_APP_ORIGIN at build time to enable the three
 * builds that do not; leave it unset and they show an honest notice instead
 * of an endless spinner.
 */
export const GUST_APP_ORIGIN = String(
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ?.VITE_GUST_APP_ORIGIN ?? '',
).replace(/\/+$/, '');

/** True for a path served by this application, under /apps/gust/. */
export function isGustAppPath(input: string): boolean {
  const src = normalizeExternalUrl(input);
  return Boolean(src && isBundledAppPage(src) && src.startsWith('/apps/gust/'));
}

/**
 * Where the GUST player should point. A configured second origin gets the
 * same relative path on that origin; everything else is returned unchanged,
 * so no destination is ever silently rewritten.
 */
export function resolveGustAppUrl(input: string): string {
  if (!GUST_APP_ORIGIN || !isGustAppPath(input)) return input;
  try {
    const origin = new URL(GUST_APP_ORIGIN);
    // Only an http(s) origin is usable; a malformed value changes nothing.
    if (origin.protocol !== 'https:' && origin.protocol !== 'http:') return input;
    return `${origin.origin}${input}`;
  } catch {
    return input;
  }
}

/** True when a catalog path is an external site, not a page we serve. */
export function isRemoteExternal(input: string): boolean {
  const src = normalizeExternalUrl(input);
  return Boolean(src && !src.startsWith('/'));
}

/**
 * True for a bundled application page under /apps/ (the GUST builds). These are
 * same-origin files but untrusted third-party code, so they must use the
 * opaque-origin player rather than the game player or an unsandboxed frame.
 */
export function isBundledExternalApp(input: string): boolean {
  const src = normalizeExternalUrl(input);
  return Boolean(src && isBundledAppPage(src));
}

/** Opens only validated remote destinations from a user gesture. */
export function openExternalDestination(input: string): boolean {
  const policy = externalFramePolicy(input);
  // A bundled page opened top-level would no longer be sandboxed, so it is
  // never offered as a new-tab destination.
  if (!policy || !policy.remote) return false;
  const opened = window.open(policy.src, '_blank', 'noopener,noreferrer');
  if (opened) opened.opener = null;
  return Boolean(opened);
}
