// Small release indicator in the bottom-right corner. No container, no
// background: muted text that follows the active theme and never intercepts
// clicks. The shell hides it while a game, dialog or Chat is on screen.

import { RELEASE_LABEL, RELEASE_VERSION } from '../release/release';

export function VersionBadge() {
  return (
    <span
      data-tutorial="version-badge"
      aria-label={`Geegle release ${RELEASE_VERSION}`}
      title={`Geegle release ${RELEASE_VERSION}`}
      className="pointer-events-none fixed bottom-2 right-3 z-30 select-none text-[10px] font-medium tracking-wide text-[var(--geegle-muted)] opacity-70 sm:text-[11px]"
    >
      {RELEASE_LABEL}
    </span>
  );
}
