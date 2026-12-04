// Path handling for a copy opened straight from disk.
//
// The deployed application is served from a web origin, where `/games/…` and
// `/artwork/…` are absolute URLs. A local copy opened as `file:///…/index.html`
// has no origin, so a leading-slash path resolves to the filesystem root and
// every asset request fails while the page itself still renders. These helpers
// are no-ops on the deployed site and make the same catalog data work locally.

/** True when this document was opened from disk rather than over http(s). */
export function isFileProtocol(): boolean {
  return typeof location !== 'undefined' && location.protocol === 'file:';
}

/**
 * Where public assets sit relative to this document.
 *
 * `npm run build:local` copies `public/` next to index.html, so the document
 * root is already correct and the prefix is empty. The single-file build
 * (`npm run build:offline`) writes the document at the repository root and
 * deliberately leaves the large asset tree in `public/`, because inlining a
 * 1.6 GB library is not an option; that build declares its prefix before the
 * application boots.
 */
function publicPrefix(): string {
  const declared = (globalThis as unknown as { __GEEGLE_PUBLIC_PREFIX__?: unknown }).__GEEGLE_PUBLIC_PREFIX__;
  return typeof declared === 'string' ? declared.replace(/\/$/, '') : '';
}

/**
 * Resolve an application path for the current context. Root-absolute paths are
 * made relative to the document on file://; everything else is returned
 * unchanged, so URLs from other sites are never rewritten.
 */
export function resolvePublicPath(path: string | null | undefined): string {
  if (!path) return '';
  if (!isFileProtocol()) return path;
  if (path.startsWith('//') || path.startsWith('http://') || path.startsWith('https://')) return path;
  if (!path.startsWith('/')) return path;
  const prefix = publicPrefix();
  // The prefix already begins with `.`; adding another would resolve the
  // request one directory above the document.
  return prefix ? `${prefix}${path}` : `.${path}`;
}
