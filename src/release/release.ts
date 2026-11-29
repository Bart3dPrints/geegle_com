// Central release information.
//
// This module is the ONE source of truth for the release number shown in the
// version indicator, the post-unlock release announcement and new-feature
// tutorials. Update it when a release ships; never hardcode a version in a
// component. `tests/tutorial-registry.test.mjs` checks that package.json keeps
// the same number and that every entry listed as newly added really exists in
// the catalogue data.

export const RELEASE_VERSION = '1.5.0';

export const RELEASE_NAME = 'Onboarding';

export const RELEASE_DATE = '2026-11-29';

/** Display form used by the version indicator, e.g. V1.5.0. */
export const RELEASE_LABEL = `V${RELEASE_VERSION}`;

/** How many merged changelog entries the compact announcement lists. */
export const RECENT_CHANGELOG_COUNT = 4;

/**
 * Genuine user-facing features introduced in this release. Each one has a
 * matching tutorial registration in `src/tutorials/registry.ts`.
 */
export const RELEASE_NEW_FEATURES = [
  'A handwritten Geegle intro plays after the entry password unlocks the library.',
  'A spotlight tutorial highlights real controls and can be replayed section by section.',
  'Release notes appear once per version, with a shortcut into the new-feature tour.',
  'A small version indicator sits in the bottom-right corner.',
] as const;

/**
 * Real catalogue and service entries added in the most recent releases. These
 * are verified in the source data, not invented for the announcement.
 * `everythingle` lives in src/data/external.ts; `gust` in src/data/proxies.ts.
 */
export const RELEASE_NEW_ENTRIES: {
  id: string;
  label: string;
  kind: 'App' | 'Game' | 'Server service';
  source: string;
}[] = [
  { id: 'everythingle', label: 'Everythingle', kind: 'App', source: 'Run 4.2' },
  { id: 'gust', label: 'GUST', kind: 'Server service', source: 'Run 4.2' },
];

/** Section id of the incremental walkthrough for the current release. */
export const NEW_FEATURE_TUTORIAL_SECTION = 'new-features' as const;

/**
 * A new release is announced once per version. Acknowledging the current
 * version suppresses it everywhere until the next release ships.
 */
export function shouldAnnounceRelease(
  acknowledgedVersion: string | null | undefined,
  currentVersion: string = RELEASE_VERSION,
): boolean {
  if (!currentVersion) return false;
  return acknowledgedVersion !== currentVersion;
}
