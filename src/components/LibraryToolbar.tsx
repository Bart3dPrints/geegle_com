// Library presentation controls: grid/list, card size, rating sort, continue,
// random discovery and gameplay history. Queue and collections live in the one
// primary dock, so they are not repeated here. Every control acts on the real
// library; none is decorative.

import {
  ArrowDownWideNarrow,
  Bookmark,
  Check,
  Clock3,
  Dices,
  Grid3X3,
  History,
  List,
  Shuffle,
  Star,
} from 'lucide-react';
import type { CardSize, CardView } from './GameCard';
import type { RatingSort } from '../lib/gameMeta';

function Segment<T extends string>({
  label,
  value,
  options,
  onChange,
  dataTutorial,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; icon?: React.ReactNode }[];
  onChange: (value: T) => void;
  dataTutorial?: string;
}) {
  return (
    <div
      className="flex items-center gap-0.5 rounded-md border border-[var(--geegle-border)] p-0.5"
      role="group"
      aria-label={label}
      data-tutorial={dataTutorial}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          aria-label={option.label}
          title={option.label}
          onClick={() => onChange(option.value)}
          className={`flex items-center gap-1 rounded px-1.5 py-1 text-xs transition-colors ${
            value === option.value ? 'accent-surface' : 'text-[var(--geegle-muted)] hover:bg-[var(--geegle-elevated)]'
          }`}
        >
          {option.icon}
          <span className={option.icon ? 'sr-only' : ''}>{option.label}</span>
        </button>
      ))}
    </div>
  );
}

export function LibraryToolbar({
  view,
  size,
  sort,
  onView,
  onSize,
  onSort,
  continueTitle,
  onContinue,
  onRandomAll,
  onRandomCategory,
  categoryLabel,
  onOpenHistory,
  onOpenViews,
}: {
  view: CardView;
  size: CardSize;
  sort: RatingSort;
  onView: (view: CardView) => void;
  onSize: (size: CardSize) => void;
  onSort: (sort: RatingSort) => void;
  continueTitle: string | null;
  onContinue: () => void;
  onRandomAll: () => void;
  onRandomCategory: () => void;
  categoryLabel: string;
  onOpenHistory: () => void;
  onOpenViews: () => void;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2" data-library-toolbar>
      <Segment
        label="Library view"
        value={view}
        onChange={onView}
        dataTutorial="library-view-toggle"
        options={[
          { value: 'grid', label: 'Grid', icon: <Grid3X3 size={14} /> },
          { value: 'list', label: 'List', icon: <List size={14} /> },
        ]}
      />
      <Segment
        label="Card size"
        value={size}
        onChange={onSize}
        options={[
          { value: 'compact', label: 'Compact' },
          { value: 'default', label: 'Default' },
          { value: 'large', label: 'Large' },
        ]}
      />
      <button
        type="button"
        className="btn-secondary py-1.5 text-xs"
        onClick={onOpenViews}
        data-saved-views-open
        data-tutorial="saved-views-open"
        title="Save or load the library view and card size"
      >
        <Bookmark size={14} /> Saved views
      </button>
      <Segment
        label="Sort by rating"
        value={sort}
        onChange={onSort}
        dataTutorial="library-sort"
        options={[
          { value: 'default', label: 'A–Z', icon: <ArrowDownWideNarrow size={14} /> },
          { value: 'highest', label: 'Highest rated', icon: <Star size={14} /> },
          { value: 'lowest', label: 'Lowest rated', icon: <Star size={14} className="rotate-180" /> },
          { value: 'unrated', label: 'Unrated', icon: <Check size={14} /> },
        ]}
      />

      <div className="ml-auto flex flex-wrap items-center gap-2">
        {continueTitle && (
          <button
            type="button"
            className="btn-secondary py-1.5 text-xs"
            onClick={onContinue}
            data-continue-playing
            data-tutorial="continue-playing"
            title={`Continue ${continueTitle}`}
          >
            <Clock3 size={14} /> Continue {continueTitle.length > 18 ? `${continueTitle.slice(0, 18)}…` : continueTitle}
          </button>
        )}
        <button type="button" className="btn-secondary py-1.5 text-xs" onClick={onRandomAll} title="Random game from the whole library" data-tutorial="library-random">
          <Shuffle size={14} /> Random
        </button>
        <button
          type="button"
          className="btn-secondary py-1.5 text-xs"
          onClick={onRandomCategory}
          title={`Random game in ${categoryLabel}`}
        >
          <Dices size={14} /> {categoryLabel}
        </button>
        <button
          type="button"
          className="btn-secondary py-1.5 text-xs"
          onClick={onOpenHistory}
          data-history-open
          data-tutorial="library-history"
          title="Games you have launched on this account"
        >
          <History size={14} /> History
        </button>
      </div>
    </div>
  );
}
