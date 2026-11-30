// Library presentation controls: grid/list, card size, rating sort, continue,
// random discovery, queue and collections. Every control acts on the real
// library; none is decorative.

import {
  ArrowDownWideNarrow,
  Check,
  Clock3,
  Dices,
  Grid3X3,
  History,
  LayoutDashboard,
  List,
  ListOrdered,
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
  onOpenQueue,
  queueCount,
  onOpenCollections,
  collectionCount,
  onOpenLayouts,
  layoutLocked,
  onOpenHistory,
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
  onOpenQueue: () => void;
  queueCount: number;
  onOpenCollections: () => void;
  collectionCount: number;
  onOpenLayouts: () => void;
  layoutLocked: boolean;
  onOpenHistory: () => void;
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
        <button
          type="button"
          className="btn-secondary py-1.5 text-xs"
          onClick={onOpenQueue}
          data-queue-open
          data-tutorial="queue-open"
        >
          <ListOrdered size={14} /> Queue{queueCount ? ` (${queueCount})` : ''}
        </button>
        <button
          type="button"
          className="btn-secondary py-1.5 text-xs"
          onClick={onOpenCollections}
          data-collections-open
          data-tutorial="collections-open"
        >
          <LayoutDashboard size={14} /> Collections{collectionCount ? ` (${collectionCount})` : ''}
        </button>
        <button
          type="button"
          className="btn-secondary py-1.5 text-xs"
          onClick={onOpenLayouts}
          data-layout-editor-open
          data-tutorial="layout-editor-open"
        >
          <Grid3X3 size={14} /> {layoutLocked ? 'Layout (locked)' : 'Layout'}
        </button>
      </div>
    </div>
  );
}
