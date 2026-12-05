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

/**
 * Optional second origin that hosts the four bundled GUST builds.
 *
 * GUST initialises libcurl (curl.wasm), which needs SharedArrayBuffer, and
 * reads IndexedDB while it boots. Both only exist in a cross-origin isolated,
 * storage-capable document — and a sandboxed frame on Geegle's own origin can
 * have neither without `allow-same-origin`, which would hand third-party code
 * Geegle's storage and session tokens. Serving the same four files from a
 * second origin (another static site, same build output) gives them their own
 * storage and their own isolation, so `allow-same-origin` there exposes
 * nothing of Geegle's.
 *
 * Measured on the bundled copy (Chromium, 1440×900): the player frame reported
 * `crossOriginIsolated: false`, `SharedArrayBuffer: undefined`, and GUST's own
 * boot failed with `SecurityError` on `localStorage` and on `IDBFactory.open`,
 * leaving "Initializing…" on screen indefinitely. With the same document
 * served from a second origin it boots normally.
 *
 * Unset (the default) keeps the bundled path and the honest notice in the
 * player; set VITE_GUST_APP_ORIGIN at build time to enable the applications.
 */
export const GUST_APP_ORIGIN = String(
  (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ?.VITE_GUST_APP_ORIGIN ?? '',
).replace(/\/+$/, '');

/** True for a path served by this application, under /apps/gust/. */
export function isGustAppPath(input: string): boolean {
  const src = normalizeExternalUrl(input);
  return Boolean(src && BUNDLED_APP_PAGE.test(src) && src.startsWith('/apps/gust/'));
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
