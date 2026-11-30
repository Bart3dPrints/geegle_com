// Compact release announcement, shown once per release after the library is
// unlocked. Recent entries come from the committed merged-PR changelog; new
// entries are verified source-data additions, never invented game names.

import { motion, useReducedMotion } from 'motion/react';
import { Sparkles, X } from 'lucide-react';
import changelog from '../data/changelog.json';
import { formatEastern, type ChangelogEntry } from '../lib/changelog';
import {
  RECENT_CHANGELOG_COUNT,
  RELEASE_LABEL,
  RELEASE_NAME,
  RELEASE_NEW_ENTRIES,
  RELEASE_NEW_FEATURES,
  RELEASE_VERSION,
} from '../release/release';

const RECENT = (changelog.entries as ChangelogEntry[])
  .filter((entry) => entry.mergedAt && entry.summary && Number.isInteger(entry.pr))
  .slice()
  .sort((a, b) => Date.parse(b.mergedAt) - Date.parse(a.mergedAt))
  .slice(0, RECENT_CHANGELOG_COUNT);

export function ReleaseAnnouncement({
  onDismiss,
  onStartTutorial,
}: {
  onDismiss: () => void;
  onStartTutorial: () => void;
}) {
  const reduceMotion = useReducedMotion();
  return (
    <motion.section
      aria-label={`Release ${RELEASE_VERSION} announcement`}
      data-tutorial="release-announcement"
      data-release-version={RELEASE_VERSION}
      className="card relative mb-6 p-4 pr-10"
      initial={reduceMotion ? false : { opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reduceMotion ? { opacity: 1 } : { opacity: 0, y: -4 }}
      transition={{ duration: reduceMotion ? 0 : 0.16, ease: 'easeOut' }}
    >
      <button
        type="button"
        className="absolute right-2 top-2 rounded p-1.5 text-[var(--geegle-muted)] transition-colors hover:bg-neutral-100 hover:text-neutral-900"
        onClick={onDismiss}
        aria-label="Dismiss release notes"
      >
        <X size={15} />
      </button>

      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--geegle-text)]">
          <Sparkles size={13} aria-hidden="true" /> {RELEASE_LABEL}
        </span>
        <span className="text-xs text-[var(--geegle-muted)]">{RELEASE_NAME}</span>
      </div>

      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--geegle-muted)]">
            New in this release
          </p>
          <ul className="mt-1 space-y-1">
            {RELEASE_NEW_FEATURES.slice(0, 3).map((feature) => (
              <li key={feature} className="text-[13px] leading-5 text-neutral-700">
                {feature}
              </li>
            ))}
          </ul>
          {RELEASE_NEW_ENTRIES.length > 0 && (
            <p className="mt-2 text-xs text-[var(--geegle-muted)]">
              Added recently:{' '}
              {RELEASE_NEW_ENTRIES.map((entry) => `${entry.label} (${entry.kind})`).join(', ')}.
            </p>
          )}
        </div>
        <div>
          <p className="text-[11px] font-medium uppercase tracking-wide text-[var(--geegle-muted)]">
            Recent releases
          </p>
          <ul className="mt-1 space-y-1">
            {RECENT.map((entry) => {
              const { date } = formatEastern(entry.mergedAt);
              return (
                <li key={entry.pr} className="text-xs leading-4 text-neutral-600">
                  <span className="text-[var(--geegle-muted)]">{date}</span> · {entry.summary}
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className="btn-primary px-3 py-1.5 text-xs" onClick={onStartTutorial}>
          Start the new-feature tour
        </button>
        <button
          type="button"
          className="text-xs text-[var(--geegle-muted)] underline underline-offset-2 hover:text-[var(--geegle-text)]"
          onClick={onDismiss}
        >
          Not now
        </button>
      </div>
    </motion.section>
  );
}
