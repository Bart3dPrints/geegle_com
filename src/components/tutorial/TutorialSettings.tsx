// Settings → Tutorial: replay everything, replay one section, see per-section
// completion and overall progress. Only steps whose features already exist are
// counted or offered.

import { Check, Play } from 'lucide-react';
import {
  stepProgress,
  tutorialSectionProgress,
} from '../../tutorials/logic';
import type { TutorialProgress, TutorialSectionId } from '../../tutorials/types';
import { NEW_FEATURE_TUTORIAL_SECTION, RELEASE_LABEL } from '../../release/release';

export function TutorialSettings({
  progress,
  signedIn,
  onStart,
}: {
  progress: TutorialProgress;
  signedIn: boolean;
  onStart: (section: TutorialSectionId | 'all') => void;
}) {
  const context = { signedIn };
  const overall = stepProgress(progress, context);
  const sections = tutorialSectionProgress(progress, context);
  const percent = overall.total === 0 ? 0 : Math.round((overall.completed / overall.total) * 100);
  const newFeatures = sections.find((section) => section.id === NEW_FEATURE_TUTORIAL_SECTION);

  return (
    <section aria-labelledby="settings-tutorial" data-tutorial="tutorial-panel">
      <h3 id="settings-tutorial" className="mb-1 text-sm font-medium">
        Tutorial
      </h3>
      <p className="mb-3 text-xs text-[var(--geegle-muted)]">
        Spotlight tours point at the real controls. Completion is remembered per
        feature and version, so a new release only adds what changed.
      </p>

      <div className="mb-4 rounded-md border border-neutral-200 p-3 dark:border-[var(--geegle-border)]">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-[var(--geegle-muted)]">Overall progress</span>
          <span className="tabular-nums">
            {overall.completed} of {overall.total} steps
          </span>
        </div>
        <div
          className="mt-2 h-1.5 overflow-hidden rounded-full bg-neutral-200 dark:bg-[var(--geegle-elevated)]"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-label="Tutorial progress"
        >
          <div
            className="h-full rounded-full bg-[var(--geegle-accent)] transition-[width] duration-200"
            style={{ width: `${percent}%` }}
          />
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-primary px-3 py-1.5 text-xs"
            onClick={() => onStart('all')}
            disabled={overall.total === 0}
          >
            <Play size={13} aria-hidden="true" /> Replay the full tutorial
          </button>
          <button
            type="button"
            className="btn-secondary px-3 py-1.5 text-xs"
            onClick={() => onStart(NEW_FEATURE_TUTORIAL_SECTION)}
            disabled={!newFeatures || newFeatures.total === 0}
          >
            New in {RELEASE_LABEL}
          </button>
        </div>
      </div>

      <ul className="space-y-1.5">
        {sections.map((section) => (
          <li
            key={section.id}
            className="flex items-center justify-between gap-3 rounded-md border border-neutral-200 px-3 py-2 dark:border-[var(--geegle-border)]"
            data-tutorial-section={section.id}
          >
            <span className="flex min-w-0 items-center gap-2">
              <span
                aria-hidden="true"
                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                  section.done
                    ? 'border-[var(--geegle-accent)] bg-[var(--geegle-accent)] text-[var(--geegle-accent-ink)]'
                    : 'border-neutral-300 text-transparent dark:border-[var(--geegle-border)]'
                }`}
              >
                <Check size={11} />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm">{section.label}</span>
                <span className="block text-[11px] text-[var(--geegle-muted)]">
                  {section.total === 0
                    ? 'No available steps yet'
                    : `${section.completed} of ${section.total} complete`}
                </span>
              </span>
            </span>
            <button
              type="button"
              className="shrink-0 text-xs text-[var(--geegle-muted)] underline underline-offset-2 hover:text-[var(--geegle-text)] disabled:opacity-40"
              onClick={() => onStart(section.id)}
              disabled={section.total === 0}
              aria-label={`Replay the ${section.label} tutorial`}
            >
              Replay
            </button>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[11px] text-[var(--geegle-muted)]">
        Features that other releases are still building keep their tutorial
        registered but hidden until the feature actually exists.
      </p>
    </section>
  );
}
