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
      (src.startsWith('/games/') && !src.includes('..')) || BUNDLED_APP_PAGE.test(src);
    if (!bundled) return null;
    return { src, remote: false, host: 'Bundled app', sandbox: BUNDLED_SANDBOX };
  }

  let host: string;
  try {
    host = new URL(src).host;
  } catch {
    return null;
  }
  return { src, remote: true, host, sandbox: REMOTE_SANDBOX };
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
  return Boolean(src && BUNDLED_APP_PAGE.test(src));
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
