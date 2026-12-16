// Game card: real artwork, title, category, rating and favorite toggle.
//
// Grid and list views, compact/default/large sizes, an optional personal
// nickname, and the three-second information menu. The menu is a fixed panel
// (see GameInfoMenu) so it never covers a neighbouring card, and interacting
// with it never launches the game.
//
// The favorite control is always visible and its star stays yellow in every
// theme. Artwork is only loaded when visible-first loading is enabled and the
// card is near the viewport.

import { memo, useEffect, useRef, useState } from 'react';
import { Info, Star } from 'lucide-react';
import { motion } from 'motion/react';
import type { GameEntry } from '../types';
import type { RatingAggregate } from '../lib/gameMeta';
import { ratingLabel } from '../lib/gameMeta';
import { CATEGORIES } from '../data/types';
import { GameArt } from './GameArt';
import { GameInfoMenu, type InfoMenuActions } from './GameInfoMenu';

export type CardView = 'grid' | 'list';
export type CardSize = 'compact' | 'default' | 'large';

const INFO_DELAY_MS = 3000;

function GameCardImpl({
  game,
  onLaunch,
  isFavorite,
  onToggleFavorite,
  dataTutorial,
  animateIn,
  staggerIndex = 0,
  view = 'grid',
  size = 'default',
  nickname = null,
  aggregate,
  info,
  prioritizeArtwork = false,
  reduceAnimations = false,
  probe = false,}: {
  game: GameEntry;
  onLaunch: () => void;
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
  /** Stable tutorial target identifier for this card, when relevant. */
  dataTutorial?: string;
  /** Part of the short post-startup reveal; offscreen cards stay still. */
  animateIn?: boolean;
  staggerIndex?: number;
  view?: CardView;
  size?: CardSize;
  nickname?: string | null;
  aggregate?: RatingAggregate;
  /** When present, the card offers the information menu. */
  info?: InfoMenuActions;
  /** Load artwork only once the card is near the viewport. */
  prioritizeArtwork?: boolean;
  /** Skip the hover lift when animations are reduced. */
  reduceAnimations?: boolean;
  /** Offscreen measuring copy: it must never appear in card counts or queries. */
  probe?: boolean;}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [nearViewport, setNearViewport] = useState(!prioritizeArtwork);
  const cardRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);
  const hoverRef = useRef(false);

  const cancelTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => cancelTimer, []);

  // Defer artwork until the card is within one screen of the viewport.
  useEffect(() => {
    if (nearViewport || !prioritizeArtwork) return;
    const element = cardRef.current;
    if (!element || typeof IntersectionObserver === 'undefined') {
      setNearViewport(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNearViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [nearViewport, prioritizeArtwork]);

  const startHoverTimer = () => {
    if (!info || menuOpen) return;
    hoverRef.current = true;
    cancelTimer();
    timerRef.current = window.setTimeout(() => {
      // Only open while the pointer is still on this card.
      if (hoverRef.current) setMenuOpen(true);
    }, INFO_DELAY_MS);
  };

  const stopHoverTimer = () => {
    hoverRef.current = false;
    cancelTimer();
  };

  const categoryLabel = game.categories.length
    ? game.categories.map((key) => CATEGORIES.find((entry) => entry.key === key)?.label ?? key).slice(0, 2).join(' · ')
    : game.kind === 'app'
      ? 'Application'
      : '';

  const artClass =
    view === 'list'
      ? size === 'compact'
        ? 'h-full w-full'
        : 'h-full w-full'
      : size === 'compact'
        ? 'h-full w-full'
        : size === 'large'
          ? 'h-full w-full'
          : 'h-full w-full';

  const gridAspect = size === 'compact' ? 'aspect-[16/10]' : size === 'large' ? 'aspect-[16/9]' : 'aspect-video';
  const titleSize = size === 'compact' ? 'text-xs' : size === 'large' ? 'text-base' : 'text-sm';

  const inner = view === 'list' ? (
    <button
      className="flex w-full items-center gap-3 text-left"
      onClick={onLaunch}
      data-card-focus=""
      aria-label={`${game.kind === 'app' ? 'Open' : 'Play'} ${game.title}`}
    >
      <span
        className={`flex shrink-0 items-center justify-center overflow-hidden rounded bg-neutral-200 ${
          size === 'compact' ? 'h-10 w-16' : size === 'large' ? 'h-20 w-32' : 'h-14 w-24'
        }`}
      >
        {nearViewport && <GameArt game={game} className={artClass} />}
      </span>
      <span className="min-w-0 flex-1 py-1 pr-16">
        <span className={`block truncate font-medium ${titleSize}`} data-card-nickname>
          {nickname || game.title}
        </span>
        {nickname && <span className="block truncate text-[11px] text-[var(--geegle-muted)]">{game.title}</span>}
        {(categoryLabel || game.modes?.length) && (
          <span className="block truncate text-[11px] text-[var(--geegle-muted)]">
            {[categoryLabel, game.modes?.join(' · ')].filter(Boolean).join(' · ')}
          </span>
        )}
        {aggregate && aggregate.count > 0 && (
          <span className="block truncate text-[11px] text-[var(--geegle-muted)]">{ratingLabel(aggregate)}</span>
        )}
      </span>
    </button>
  ) : (
    <button
      className="block w-full text-left"
      onClick={onLaunch}
      data-card-focus=""
      aria-label={`${game.kind === 'app' ? 'Open' : 'Play'} ${game.title}`}
    >
      <div className={`relative flex items-center justify-center overflow-hidden bg-neutral-200 ${gridAspect}`}>
        {nearViewport && <GameArt game={game} className={artClass} />}
        {game.modes && game.modes.length > 0 && (
          <span className="pointer-events-none absolute left-2 top-2 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white">
            {game.modes[0]}
          </span>
        )}
      </div>
      <div className={size === 'compact' ? 'p-2' : 'p-3'}>
        <p className={`truncate font-medium ${titleSize}`} data-card-nickname>
          {nickname || game.title}
        </p>
        {nickname && <p className="truncate text-[11px] text-[var(--geegle-muted)]">{game.title}</p>}
        {size !== 'compact' && categoryLabel && (
          <p className="truncate text-[11px] text-[var(--geegle-muted)]">{categoryLabel}</p>
        )}
        {size === 'large' && aggregate && aggregate.count > 0 && (
          <p className="mt-0.5 truncate text-[11px] text-[var(--geegle-muted)]">{ratingLabel(aggregate)}</p>
        )}
      </div>
    </button>
  );

  return (
    <div
      ref={cardRef}
      data-card={probe ? undefined : ''}
      data-card-id={probe ? undefined : game.id}
      data-probe={probe ? '' : undefined}
      data-tutorial={dataTutorial}
      onPointerEnter={startHoverTimer}
      onPointerLeave={stopHoverTimer}
      className={`card group relative ${
        view === 'list' ? '' : 'overflow-hidden'
      } transition-[transform,border-color,box-shadow,background-color] duration-150 ease-out ${
        reduceAnimations ? '' : 'hover:-translate-y-0.5'
      } hover:border-neutral-300 hover:shadow-[0_1px_2px_rgba(0,0,0,0.16),0_6px_14px_-6px_rgba(0,0,0,0.28)] ${        animateIn ? 'geegle-card-in' : ''
      }`}
      style={animateIn ? ({ '--stagger': staggerIndex } as React.CSSProperties) : undefined}
    >
      {inner}

      {onToggleFavorite && (
        <motion.button
          type="button"
          whileTap={reduceAnimations ? undefined : { scale: 0.86 }}
          transition={{ duration: 0.12, ease: 'easeOut' }}
          data-tutorial="card-favorite"
          className={`absolute rounded-md border border-[var(--geegle-border)] bg-[var(--geegle-card)] p-1.5 shadow-sm transition-colors hover:bg-[var(--geegle-elevated)] ${
            view === 'list' ? 'right-10 top-1/2 -translate-y-1/2' : 'right-2 top-2'
          }`}          onClick={(e) => {
            e.stopPropagation();
            onToggleFavorite();
          }}
          aria-label={isFavorite ? `Remove ${game.title} from favorites` : `Add ${game.title} to favorites`}
          aria-pressed={Boolean(isFavorite)}
        >
          <Star
            size={16}
            className={isFavorite ? 'fill-amber-400 text-amber-500' : 'text-[var(--geegle-muted)]'}
          />
        </motion.button>
      )}

      {info && (
        <button
          type="button"
          data-card-info-button
          data-tutorial="card-info-menu"
          className={`absolute rounded-md border border-[var(--geegle-border)] bg-[var(--geegle-card)] p-1.5 shadow-sm transition-colors hover:bg-[var(--geegle-elevated)] ${
            view === 'list' ? 'right-2 top-1/2 -translate-y-1/2' : 'right-2 bottom-2'
          }`}
          aria-label={`Details for ${game.title}`}
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
          onClick={(event) => {
            event.stopPropagation();
            cancelTimer();
            setMenuOpen(true);
          }}
        >
          <Info size={16} className="text-[var(--geegle-muted)]" />
        </button>
      )}

      {menuOpen && info && cardRef.current && (
        <GameInfoMenu
          game={game}
          actions={info}
          anchor={(() => {
            const rect = cardRef.current.getBoundingClientRect();
            return { top: rect.top, left: rect.left, width: rect.width, height: rect.height, bottom: rect.bottom };
          })()}
          onClose={() => {
            setMenuOpen(false);
            cancelTimer();
          }}
        />
      )}
    </div>
  );
}

/**
 * Cards re-receive identical props while the visitor scrolls (stable handlers,
 * cached information actions and stable data maps), so memoization turns every
 * scroll frame into a no-op for mounted cards.
 */
export const GameCard = memo(GameCardImpl);

export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="card flex flex-col items-center justify-center p-12 text-center">
      <h3 className="mb-1 text-base font-semibold">{title}</h3>
      <p className="max-w-sm text-sm text-[var(--geegle-muted)]">{body}</p>
    </div>
  );
}
