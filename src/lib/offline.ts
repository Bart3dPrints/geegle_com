// Offline / file:// support.
//
// The normal site is served from a web origin, where root-absolute public paths
// are correct. The offline build is a single `Geegle-offline.html` at the
// repository root, opened with file://. In that mode every public asset lives
// under `./public`, and ES-module chunks cannot be fetched from disk, so the
// offline build is bundled as one inline script and these helpers map root
// paths to the public folder. No other behaviour changes.

export const IS_FILE_PROTOCOL =
  typeof window !== 'undefined' && window.location.protocol === 'file:';

const EXTERNAL_OR_DATA = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

/**
 * Resolves a catalog/public path for the current document.
 * `https:`, `data:`, `blob:` and other schemes are returned untouched.
 */
export function assetUrl(path: string): string {
  if (!path) return path;
  if (!IS_FILE_PROTOCOL) return path;
  if (EXTERNAL_OR_DATA.test(path)) return path;
  if (path.startsWith('./') || path.startsWith('../')) return path;
  if (path.startsWith('/')) return `./public${path}`;
  return path;
}

/** True when the path is a page this application serves locally. */
export function isBundledPath(path: string): boolean {
  return path.startsWith('/games/') || path.startsWith('./public/games/');
}

/** True when cloud saves and the storage service worker can run. */
export function supportsStorageServices(): boolean {
  return !IS_FILE_PROTOCOL && typeof navigator !== 'undefined' && 'serviceWorker' in navigator;
}
