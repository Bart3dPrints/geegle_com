// Applications grid.
//
// Split into its own lazily loaded module because it is the only non-library
// surface that needs GameCard — and GameCard imports the whole artwork
// manifest. Keeping it out of the entry bundle means the landing page and the
// library shell never pay for the Apps tab.
import type { CardSize, CardView } from './GameCard';
import { GameCard } from './GameCard';
import type { GameEntry } from '../types';
import type { InfoMenuActions } from './GameInfoMenu';
import type { RatingAggregate } from '../lib/gameMeta';

export interface AppsGridProps {
  apps: GameEntry[];
  view: CardView;
  size: CardSize;
  favorites: string[];
  nicknames: Record<string, string>;
  ratings: Map<string, RatingAggregate>;
  infoFor: (game: GameEntry) => InfoMenuActions;
  onLaunch: (game: GameEntry) => void;
  onToggleFavorite: (id: string) => void;
  prioritizeArtwork: boolean;
  reduceAnimations: boolean;
  onView: (view: CardView) => void;
  onSize: (size: CardSize) => void;
  /** Section label; defaults to Apps so existing screens and queries stay put. */
  sectionLabel?: string;
  /** Optional alphabetical direction and toggle for the Trivia Games grid. */
  sortOrder?: 'az' | 'za';
  onToggleSort?: () => void;
}

export function AppsGrid({
  apps,
  view,
  size,
  favorites,
  nicknames,
  ratings,
  infoFor,
  onLaunch,
  onToggleFavorite,
  prioritizeArtwork,
  reduceAnimations,
  onView,
  onSize,
  sectionLabel = 'Apps',
  sortOrder,
  onToggleSort,
}: AppsGridProps) {
  return (
    <section aria-label={sectionLabel}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-0.5 rounded-md border border-[var(--geegle-border)] p-0.5" role="group" aria-label="Applications view">
          {(['grid', 'list'] as CardView[]).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              className={`rounded px-2 py-1 text-xs capitalize ${view === value ? 'accent-surface' : 'hover:bg-[var(--geegle-elevated)]'}`}
              onClick={() => onView(value)}
            >
              {value}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-0.5 rounded-md border border-[var(--geegle-border)] p-0.5" role="group" aria-label="Applications card size">
          {(['compact', 'default', 'large'] as CardSize[]).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={size === value}
              className={`rounded px-2 py-1 text-xs capitalize ${size === value ? 'accent-surface' : 'hover:bg-[var(--geegle-elevated)]'}`}
              onClick={() => onSize(value)}
            >
              {value}
            </button>
          ))}
        </div>
        {onToggleSort && (
          <button
            type="button"
            className="rounded-md border border-[var(--geegle-border)] px-2 py-1 text-xs font-medium hover:bg-[var(--geegle-elevated)]"
            aria-label={`Sort ${sortOrder === 'za' ? 'Z to A' : 'A to Z'}`}
            onClick={onToggleSort}
          >
            Sort: {sortOrder === 'za' ? 'Z–A' : 'A–Z'}
          </button>
        )}
      </div>
      <div
        className={
          view === 'list'
            ? 'flex flex-col gap-2'
            : size === 'compact'
              ? 'grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8'
              : size === 'large'
                ? 'grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4'
                : 'grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6'
        }
      >
        {apps.map((game, index) => (
          <GameCard
            key={game.id}
            game={game}
            onLaunch={() => onLaunch(game)}
            dataTutorial={game.id === 'youtube' ? 'youtube-card' : index === 0 ? 'app-card' : undefined}
            isFavorite={favorites.includes(game.id)}
            onToggleFavorite={() => onToggleFavorite(game.id)}
            view={view}
            size={size}
            nickname={nicknames[game.id] ?? null}
            aggregate={ratings.get(game.id)}
            info={infoFor(game)}
            prioritizeArtwork={prioritizeArtwork}
            reduceAnimations={reduceAnimations}
          />
        ))}
      </div>
    </section>
  );
}
