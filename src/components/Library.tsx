// Games library: Starred, optional Recently Played, then the full alphabetical
// catalog.
//
// The catalog is virtualized against the window scroll: only the card rows that
// intersect the viewport (plus a bounded overscan) are mounted, while the page
// keeps its full logical scroll height. A catalog of 2,700 games therefore
// mounts roughly one screen of cards instead of thousands of DOM nodes, which
// is what makes the first library paint and every scroll affordable on a
// low-end Chromebook.
//
// Row heights are measured from real cards rendered once per layout (view, card
// size, column count) inside a hidden probe, so positions are exact before the
// first paint and scrolling never jumps. Only the visible-first reveal animation
// still runs, and only for cards at the top of the list.
//
// The rail always shows all 28 entries (FAV, #, A–Z) and sizes its rows from the
// real viewport height, so nothing is cut off on a short display. Each
// alphabetical section can be expanded or collapsed vertically.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { animate } from 'animejs';
import { ChevronDown } from 'lucide-react';
import type { GameEntry } from '../types';
import { groupByLetter } from '../lib/alphabet';
import { GameCard, EmptyState, type CardSize, type CardView } from './GameCard';
import type { InfoMenuActions } from './GameInfoMenu';
import type { RatingAggregate } from '../lib/gameMeta';

/** Section heading box height (text-sm line, padding, border, no margin). */
const SECTION_HEADER_HEIGHT = 38;
/** Used only until the probe reports the real card height. */
const FALLBACK_CARD_HEIGHT = 240;

type Grid = { columns: number; gap: number; cardGap: number };

/** Column count and gaps for each layout, matching the Tailwind breakpoints. */
function gridFor(view: CardView, size: CardSize, viewport: number): Grid {
  const gap = size === 'compact' || view === 'list' ? 8 : 16;
  if (view === 'list') return { columns: 1, gap, cardGap: 8 };
  const sm = viewport >= 640;
  const md = viewport >= 768;
  const lg = viewport >= 1024;
  if (size === 'compact') {
    return { columns: lg ? 8 : md ? 6 : sm ? 4 : 3, gap, cardGap: 8 };
  }
  if (size === 'large') {
    return { columns: lg ? 4 : md ? 3 : sm ? 2 : 1, gap, cardGap: 16 };
  }
  return { columns: lg ? 6 : md ? 4 : sm ? 3 : 2, gap, cardGap: 16 };
}

/** FAV, #, and every letter: 28 entries, in that order. */
const RAIL_ENTRIES = [
  'FAV',
  '#',
  ...Array.from({ length: 26 }, (_, index) => String.fromCharCode(65 + index)),
] as const;

type Row =
  | { key: string; kind: 'section'; letter: string; sectionIndex: number }
  | { key: string; kind: 'cards'; letter: string; sectionIndex: number; entries: GameEntry[]; start: number };

interface RowLayout {
  tops: number[];
  heights: number[];
  total: number;
  /** Row index of each section heading, for rail jumps and active tracking. */
  sectionRows: { letter: string; row: number }[];
}

function layoutRows(
  rows: Row[],
  cardHeight: number,
  nickExtra: number,
  aggExtra: number,
  gap: number,
  nicknames: Record<string, string>,
  ratings: Map<string, RatingAggregate> | undefined,
  sectionHeight: number,
): RowLayout {
  const tops: number[] = new Array(rows.length);
  const heights: number[] = new Array(rows.length);
  const sectionRows: { letter: string; row: number }[] = [];
  let top = 0;
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    tops[index] = top;
    let height: number;
    if (row.kind === 'section') {
      height = sectionHeight;
      sectionRows.push({ letter: row.letter, row: index });
    } else {
      let extra = 0;
      for (const entry of row.entries) {
        if (nicknames[entry.id]) {
          extra = Math.max(extra, nickExtra);
          break;
        }
      }
      if (ratings) {
        for (const entry of row.entries) {
          const aggregate = ratings.get(entry.id);
          if (aggregate && aggregate.count > 0) {
            extra = Math.max(extra, aggExtra);
            break;
          }
        }
      }
      height = cardHeight + extra;
    }
    heights[index] = height;
    top += height + gap;
  }
  return { tops, heights, total: Math.max(0, top - gap), sectionRows };
}

/** First row whose bottom edge passes `offset` (binary search over sorted tops). */
function rowAt(layout: RowLayout, offset: number): number {
  const { tops, heights } = layout;
  let low = 0;
  let high = tops.length - 1;
  let found = 0;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (tops[mid] + heights[mid] >= offset) {
      found = mid;
      high = mid - 1;
    } else {
      low = mid + 1;
    }
  }
  return found;
}

function LetterRail({
  entries,
  active,
  hasFavorites,
  onPick,
  layout,
  headerOffset,
  railHeight,
}: {
  entries: string[];
  active: string;
  hasFavorites: boolean;
  onPick: (letter: string) => void;
  layout: 'column' | 'row';
  headerOffset: number;
  railHeight: number;
}) {
  const available = new Set(entries);
  const rowHeight = railHeight / RAIL_ENTRIES.length;
  return (
    <nav
      aria-label="Alphabetical navigation"
      data-tutorial="letter-rail"
      className={
        layout === 'column'
          ? 'sticky grid w-8 shrink-0 gap-0 overflow-y-auto'
          : 'flex gap-1 overflow-x-auto pb-1'
      }
      style={
        layout === 'column'
          ? {
              top: headerOffset + 8,
              // Measured from the real viewport, so every entry fits even on a
              // short display. The grid divides that height evenly.
              height: `${railHeight}px`,
              gridTemplateRows: `repeat(${RAIL_ENTRIES.length}, minmax(0, 1fr))`,
            }
          : undefined
      }
    >
      {RAIL_ENTRIES.map((letter) => {
        const enabled = letter === 'FAV' ? hasFavorites : available.has(letter);
        const current = active === letter;
        return (
          <button
            key={letter}
            type="button"
            onClick={() => onPick(letter)}
            disabled={!enabled}
            aria-label={
              letter === 'FAV'
                ? 'Jump to starred games'
                : `Jump to ${letter === '#' ? 'numbers and symbols' : letter}`
            }
            aria-current={current ? 'true' : undefined}
            className={
              layout === 'column'
                ? `flex h-full min-h-0 w-7 items-center justify-center overflow-hidden rounded font-medium leading-none transition-colors ${
                    current
                      ? 'accent-surface'
                      : enabled
                        ? 'text-[var(--geegle-muted)] hover:bg-neutral-100 hover:text-neutral-900'
                        : 'text-neutral-300'
                  }`
                : `flex h-6 w-7 shrink-0 items-center justify-center rounded text-xs font-medium transition-colors ${
                    current
                      ? 'accent-surface'
                      : enabled
                        ? 'text-[var(--geegle-muted)] hover:bg-neutral-100 hover:text-neutral-900'
                        : 'text-neutral-300'
                  }`
            }
            style={layout === 'column' ? { fontSize: rowHeight < 15 ? 9 : 11 } : undefined}
          >
            {letter}
          </button>
        );
      })}
    </nav>
  );
}

/** Card props that stay identical between scroll renders, so cards do not rerender. */
function useCardHandlers(onLaunch: (game: GameEntry) => void, onToggleFavorite: (id: string) => void) {
  const cache = useRef(new Map<string, { launch: () => void; favorite: () => void }>());
  const signature = useRef({ onLaunch, onToggleFavorite });
  if (signature.current.onLaunch !== onLaunch || signature.current.onToggleFavorite !== onToggleFavorite) {
    cache.current = new Map();
    signature.current = { onLaunch, onToggleFavorite };
  }
  return useCallback(
    (game: GameEntry) => {
      let handlers = cache.current.get(game.id);
      if (!handlers) {
        handlers = {
          launch: () => signature.current.onLaunch(game),
          favorite: () => signature.current.onToggleFavorite(game.id),
        };
        cache.current.set(game.id, handlers);
      }
      return handlers;
    },
    [],
  );
}

/** Hidden measuring card: one plain, plus optional nickname and rating variants. */
function MeasureProbe({
  entry,
  nickname,
  aggregate,
  kind,
  grid,
  view,
  size,
  onMeasure,
}: {
  entry: GameEntry | undefined;
  nickname?: string | null;
  aggregate?: RatingAggregate;
  kind: 'plain' | 'nickname' | 'rating';
  grid: Grid;
  view: CardView;
  size: CardSize;
  onMeasure: (kind: 'plain' | 'nickname' | 'rating', height: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = ref.current?.firstElementChild as HTMLElement | null;
    if (!element) return;
    onMeasure(kind, element.getBoundingClientRect().height);
  }, [kind, onMeasure, grid.columns, view, size]);
  if (!entry) return null;
  return (
    <div
      ref={ref}
      aria-hidden="true"
      data-probe=""
      className="pointer-events-none absolute left-0 top-0 w-full opacity-0"
      style={{
        display: 'grid',
        gridTemplateColumns: `repeat(${grid.columns}, minmax(0, 1fr))`,
        gap: grid.cardGap,
        visibility: 'hidden',
      }}
      data-grid-columns={grid.columns}
    >
      <GameCard
        game={entry}
        onLaunch={() => undefined}
        view={view}
        size={size}
        nickname={nickname ?? null}
        aggregate={aggregate}
        probe
      />
    </div>
  );
}

export function Library({
  games,
  favorites,
  recent,
  showRecent,
  query,
  headerOffset,
  onLaunch,
  onToggleFavorite,
  animateIn = false,
  view = 'grid',
  size = 'default',
  nicknames = {},
  ratings,
  infoFor,
  prioritizeArtwork = false,
  reduceAnimations = false,
  hiddenSections = [],
  overscanCards = 50,
}: {
  games: GameEntry[];
  favorites: string[];
  recent: GameEntry[];
  showRecent: boolean;
  query: string;
  headerOffset: number;
  onLaunch: (game: GameEntry) => void;
  onToggleFavorite: (id: string) => void;
  /** Short post-startup reveal for the first visible cards only. */
  animateIn?: boolean;
  view?: CardView;
  size?: CardSize;
  nicknames?: Record<string, string>;
  ratings?: Map<string, RatingAggregate>;
  infoFor?: (game: GameEntry) => InfoMenuActions;
  prioritizeArtwork?: boolean;
  reduceAnimations?: boolean;
  /** Optional sections the visitor hid through the layout editor. */
  hiddenSections?: string[];
  /** Cards kept mounted above and below the viewport. */
  overscanCards?: number;
}) {
  const [activeLetter, setActiveLetter] = useState('');
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [railHeight, setRailHeight] = useState(0);
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window === 'undefined' ? 1366 : window.innerWidth,
  );
  const [metrics, setMetrics] = useState<{ card: number; nickname: number; rating: number } | null>(null);
  const reduceMotion = useReducedMotion();
  const collapsedRef = useRef(collapsed);
  collapsedRef.current = collapsed;
  const listRef = useRef<HTMLDivElement>(null);
  const layoutRef = useRef<RowLayout | null>(null);
  const rangeRef = useRef<[number, number]>([0, -1]);
  const [range, setRange] = useState<[number, number]>([0, -1]);
  const measureRef = useRef(new Map<string, number>());
  const handlersFor = useCardHandlers(onLaunch, onToggleFavorite);

  const grid = useMemo(() => gridFor(view, size, viewportWidth), [view, size, viewportWidth]);

  useEffect(() => {
    const update = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  // Measured metrics belong to one layout; a new layout starts from the
  // previous values (they are close) and is corrected on the next probe pass.
  useEffect(() => {
    measureRef.current.clear();
  }, [view, size, grid.columns]);

  const onMeasure = useCallback((kind: 'plain' | 'nickname' | 'rating', height: number) => {
    const rounded = Math.max(40, Math.round(height));
    if (measureRef.current.get(kind) === rounded) return;
    measureRef.current.set(kind, rounded);
    setMetrics({
      card: measureRef.current.get('plain') ?? rounded,
      nickname: measureRef.current.get('nickname') ?? 0,
      rating: measureRef.current.get('rating') ?? 0,
    });
  }, []);

  const sections = useMemo(() => groupByLetter(games), [games]);
  const letters = useMemo(() => sections.map((section) => section.letter), [sections]);

  const favoriteEntries = useMemo(() => {
    const byId = new Map(games.map((game) => [game.id, game]));
    return favorites.map((id) => byId.get(id)).filter((game): game is GameEntry => Boolean(game));
  }, [games, favorites]);

  const rows = useMemo(() => {
    const out: Row[] = [];
    sections.forEach((section, sectionIndex) => {
      out.push({
        key: `h:${section.letter}`,
        kind: 'section',
        letter: section.letter,
        sectionIndex,
      });
      if (collapsed.includes(section.letter)) return;
      for (let start = 0; start < section.entries.length; start += grid.columns) {
        out.push({
          key: `c:${section.letter}:${start}`,
          kind: 'cards',
          letter: section.letter,
          sectionIndex,
          entries: section.entries.slice(start, start + grid.columns),
          start,
        });
      }
    });
    return out;
  }, [sections, collapsed, grid.columns]);

  // Measured height corrections for nickname and rating lines are clamped so a
  // stale probe can never make a row shorter than its own content.
  const cardHeight = metrics?.card ?? FALLBACK_CARD_HEIGHT;
  const nickExtra = metrics ? Math.max(0, metrics.nickname - metrics.card) : 14;
  const aggExtra = metrics ? Math.max(0, metrics.rating - metrics.card) : 14;

  const layout = useMemo(
    () =>
      layoutRows(
        rows,
        cardHeight,
        nickExtra,
        aggExtra,
        grid.gap,
        nicknames,
        ratings,
        SECTION_HEADER_HEIGHT,
      ),
    [rows, cardHeight, nickExtra, aggExtra, grid.gap, nicknames, ratings],
  );
  layoutRef.current = layout;

  // Whole rows only: a card budget of 50 is at most 50 cards per side.
  const overscanRows = Math.max(1, Math.floor(overscanCards / grid.columns));
  const overscanPx = overscanRows * (cardHeight + grid.gap);

  /** Recomputes the mounted window from the live scroll position. */
  const syncWindow = useCallback(() => {
    const element = listRef.current;
    if (!element) return;
    const current = layoutRef.current;
    if (!current) return;
    const top = element.getBoundingClientRect().top + window.scrollY;
    const relative = window.scrollY - top;
    const from = relative - overscanPx;
    const to = relative + window.innerHeight + overscanPx;
    const first = rowAt(current, from);
    let last = first;
    for (let index = first; index < current.tops.length; index += 1) {
      if (current.tops[index] > to) break;
      last = index;
    }
    const next: [number, number] = [first, last];
    if (rangeRef.current[0] !== next[0] || rangeRef.current[1] !== next[1]) {
      rangeRef.current = next;
      setRange(next);
    }
    // The active rail letter follows the same geometry.
    let letter = current.sectionRows[0]?.letter ?? '';
    const anchor = relative + headerOffset + 16;
    for (const entry of current.sectionRows) {
      if (current.tops[entry.row] <= anchor) letter = entry.letter;
      else break;
    }
    setActiveLetter((previous) => (previous === letter ? previous : letter));
  }, [headerOffset, overscanPx]);

  useLayoutEffect(() => {
    syncWindow();
    const onScroll = () => syncWindow();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    const element = listRef.current;
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onScroll);
    if (element && observer) observer.observe(element);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      observer?.disconnect();
    };
  }, [syncWindow, rows.length, metrics, grid.columns]);

  // The rail spans the real viewport below the header, not a fixed height.
  useEffect(() => {
    const update = () => setRailHeight(Math.max(140, window.innerHeight - headerOffset - 40));
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [headerOffset]);

  const scrollToLetter = useCallback(
    (letter: string) => {
      if (letter === 'FAV') {
        const element = document.getElementById('starred');
        if (element) {
          const target = Math.max(0, element.getBoundingClientRect().top + window.scrollY - headerOffset - 4);
          window.scrollTo({ top: target, behavior: reduceMotion ? 'auto' : 'smooth' });
        }
        return;
      }
      if (collapsedRef.current.includes(letter)) {
        // The jump target is computed from the row layout, so the expansion has
        // to be committed before the position is read.
        flushSync(() => setCollapsed((current) => current.filter((entry) => entry !== letter)));
      }
      const run = () => {
        const current = layoutRef.current;
        const entry = current?.sectionRows.find((candidate) => candidate.letter === letter);
        const element = listRef.current;
        if (!current || !entry || !element) return;
        const top = element.getBoundingClientRect().top + window.scrollY;
        const target = Math.max(0, top + current.tops[entry.row] - headerOffset - 4);
        if (reduceMotion) {
          window.scrollTo(0, target);
          return;
        }
        const position = { y: window.scrollY };
        animate(position, {
          y: target,
          duration: 420,
          ease: 'outCubic',
          onUpdate: () => window.scrollTo(0, position.y),
        });
      };
      // The section has to be expanded before its real position is measured.
      window.requestAnimationFrame(() => window.requestAnimationFrame(run));
    },
    [reduceMotion, headerOffset],
  );

  const toggleSection = useCallback((letter: string) => {
    setCollapsed((current) =>
      current.includes(letter) ? current.filter((entry) => entry !== letter) : [...current, letter],
    );
  }, []);

  // Arrow keys move between the mounted cards in visual order. Only the mounted
  // window exists, so a destination just outside it is reached by scrolling the
  // window first and focusing once the card mounts.
  const onGridKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      const key = event.key;
      if (key !== 'ArrowRight' && key !== 'ArrowLeft' && key !== 'ArrowDown' && key !== 'ArrowUp') return;
      const active = document.activeElement as HTMLElement | null;
      if (!active || !active.closest('[data-card-id]')) return;
      const buttons = [...document.querySelectorAll<HTMLElement>('[data-card-id] [data-card-focus]')];
      const index = buttons.indexOf(active);
      if (index < 0) return;
      const columns = grid.columns;
      const step = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : key === 'ArrowDown' ? columns : -columns;
      const target = index + step;
      event.preventDefault();
      if (target >= 0 && target < buttons.length) {
        buttons[target].focus({ preventScroll: false });
        return;
      }
      // Beyond the mounted window: scroll by half a screen and retry.
      window.scrollBy({ top: step > 0 ? window.innerHeight / 2 : -window.innerHeight / 2, behavior: 'auto' });
      window.setTimeout(() => {
        const next = [...document.querySelectorAll<HTMLElement>('[data-card-id] [data-card-focus]')];
        const element = next[Math.min(Math.max(target, 0), next.length - 1)];
        element?.focus({ preventScroll: false });
      }, 90);
    },
    [grid.columns],
  );

  const visible = rows.slice(range[0], range[1] + 1);
  const showRail = letters.length > 1;
  const plainEntry = useMemo(
    () => games.find((game) => !nicknames[game.id]) ?? games[0],
    [games, nicknames],
  );
  const needsNicknameProbe = useMemo(() => games.some((game) => nicknames[game.id]), [games, nicknames]);
  const hasRatedGames = useMemo(
    () => Boolean(ratings) && games.some((game) => (ratings?.get(game.id)?.count ?? 0) > 0),
    [games, ratings],
  );
  const needsRatingProbe = hasRatedGames && (view === 'list' || size === 'large');

  return (
    <div>
      {favoriteEntries.length > 0 && !hiddenSections.includes('starred') && (
        <section id="starred" className="mb-8 scroll-mt-40" aria-label="Starred">
          <h2 className="mb-3">Starred</h2>
          <div
            className={
              view === 'list'
                ? 'flex flex-col gap-2'
                : 'grid gap-4'
            }
            data-library-grid={view}
            style={
              view === 'list'
                ? undefined
                : {
                    gridTemplateColumns: `repeat(${grid.columns}, minmax(0, 1fr))`,
                    gap: grid.cardGap,
                  }
            }
          >
            {favoriteEntries.slice(0, 18).map((game) => (
              <GameCard
                key={game.id}
                game={game}
                onLaunch={handlersFor(game).launch}
                isFavorite
                onToggleFavorite={handlersFor(game).favorite}
                view={view}
                size={size}
                nickname={nicknames[game.id] ?? null}
                aggregate={ratings?.get(game.id)}
                info={infoFor?.(game)}
                prioritizeArtwork={prioritizeArtwork}
                reduceAnimations={reduceAnimations}
              />
            ))}
          </div>
        </section>
      )}

      <AnimatePresence initial={false}>
        {showRecent && recent.length > 0 && !hiddenSections.includes('recent') && (
          <motion.section
            className="mb-8"
            aria-label="Recently played"
            data-tutorial="recently-played"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.2, ease: 'easeOut' }}
          >
            <h2 className="mb-3">Recently Played</h2>
            <div
              className={view === 'list' ? 'flex flex-col gap-2' : 'grid'}
              data-library-grid={view}
              style={
                view === 'list'
                  ? undefined
                  : { gridTemplateColumns: `repeat(${grid.columns}, minmax(0, 1fr))`, gap: grid.cardGap }
              }
            >
              {recent.slice(0, 12).map((game) => (
                <GameCard
                  key={game.id}
                  game={game}
                  onLaunch={handlersFor(game).launch}
                  isFavorite={favorites.includes(game.id)}
                  onToggleFavorite={handlersFor(game).favorite}
                  view={view}
                  size={size}
                  nickname={nicknames[game.id] ?? null}
                  aggregate={ratings?.get(game.id)}
                  info={infoFor?.(game)}
                  prioritizeArtwork={prioritizeArtwork}
                  reduceAnimations={reduceAnimations}
                />
              ))}
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      <p className="mb-3 text-xs text-[var(--geegle-muted)]" role="status" data-library-count>
        {query
          ? `${games.length} ${games.length === 1 ? 'result' : 'results'} for “${query}”`
          : `${games.length} ${games.length === 1 ? 'game' : 'games'}`}
        {rows.length > 0 && range[1] >= range[0]
          ? ` · showing rows ${range[0] + 1}–${range[1] + 1} of ${rows.length}`
          : ''}
      </p>

      {showRail && (
        <div className="mb-4 lg:hidden">
          <LetterRail
            entries={letters}
            active={activeLetter}
            hasFavorites={favoriteEntries.length > 0}
            onPick={scrollToLetter}
            layout="row"
            headerOffset={headerOffset}
            railHeight={railHeight}
          />
        </div>
      )}

      {games.length === 0 ? (
        <EmptyState
          title={query ? `No games match “${query}”` : 'No games here'}
          body="Try another category or search for a game."
        />
      ) : (
        <div className="flex gap-6">
          {showRail && (
            <aside className="hidden lg:block">
              <LetterRail
                entries={letters}
                active={activeLetter}
                hasFavorites={favoriteEntries.length > 0}
                onPick={scrollToLetter}
                layout="column"
                headerOffset={headerOffset}
                railHeight={railHeight}
              />
            </aside>
          )}
          <div className="min-w-0 flex-1">
            <div
              ref={listRef}
              className="relative"
              style={{ height: `${layout.total}px` }}
              data-library-virtual
              data-library-grid={view}
              role="group"
              aria-label="Game catalog"
              onKeyDown={onGridKeyDown}
            >
              {plainEntry && (
                <>
                  <MeasureProbe
                    entry={plainEntry}
                    kind="plain"
                    grid={grid}
                    view={view}
                    size={size}
                    onMeasure={onMeasure}
                  />
                  {needsNicknameProbe && (
                    <MeasureProbe
                      entry={plainEntry}
                      kind="nickname"
                      nickname="Nickname"
                      grid={grid}
                      view={view}
                      size={size}
                      onMeasure={onMeasure}
                    />
                  )}
                  {needsRatingProbe && (
                    <MeasureProbe
                      entry={plainEntry}
                      kind="rating"
                      aggregate={{ average: 4.5, count: 12 }}
                      grid={grid}
                      view={view}
                      size={size}
                      onMeasure={onMeasure}
                    />
                  )}
                </>
              )}

              {metrics &&
                visible.map((row, offset) => {
                  const index = range[0] + offset;
                  const top = layout.tops[index];
                  const height = layout.heights[index];
                  if (row.kind === 'section') {
                    const isCollapsed = collapsed.includes(row.letter);
                    return (
                      <div
                        key={row.key}
                        id={`letter-${row.letter}`}
                        className="absolute left-0 right-0"
                        style={{ top: `${top}px`, height: `${height}px`, scrollMarginTop: headerOffset + 8 }}
                      >
                        <h2
                          id={`letter-heading-${row.letter}`}
                          className="flex h-full items-center justify-between border-b border-neutral-200 text-sm font-semibold uppercase tracking-wide text-[var(--geegle-muted)] dark:border-[var(--geegle-border)]"
                        >
                          <button
                            type="button"
                            className="flex h-full w-full items-center justify-between gap-2 text-left"
                            aria-expanded={!isCollapsed}
                            aria-controls={`letter-panel-${row.letter}`}
                            onClick={() => toggleSection(row.letter)}
                          >
                            <span>{row.letter}</span>
                            <ChevronDown
                              size={14}
                              aria-hidden="true"
                              className={`shrink-0 transition-transform duration-200 ${isCollapsed ? '-rotate-90' : ''}`}
                            />
                          </button>
                        </h2>
                      </div>
                    );
                  }
                  return (
                    <div
                      key={row.key}
                      id={row.start === 0 ? `letter-panel-${row.letter}` : undefined}
                      className="absolute left-0 right-0"
                      style={{ top: `${top}px`, height: `${height}px` }}
                    >
                      <div
                        className="grid h-full"
                        style={{
                          gridTemplateColumns: `repeat(${grid.columns}, minmax(0, 1fr))`,
                          gap: grid.cardGap,
                        }}
                      >
                        {row.entries.map((game, cardIndex) => (
                          <GameCard
                            key={game.id}
                            game={game}
                            onLaunch={handlersFor(game).launch}
                            isFavorite={favorites.includes(game.id)}
                            onToggleFavorite={handlersFor(game).favorite}
                            dataTutorial={
                              row.sectionIndex === 0 && row.start === 0 && cardIndex === 0
                                ? 'game-card'
                                : undefined
                            }
                            // Only the first visible rows animate; everything
                            // else — and every row mounted while scrolling —
                            // stays completely still.
                            animateIn={animateIn && row.sectionIndex === 0 && row.start === 0 && cardIndex < 12}
                            staggerIndex={cardIndex}
                            view={view}
                            size={size}
                            nickname={nicknames[game.id] ?? null}
                            aggregate={ratings?.get(game.id)}
                            info={infoFor?.(game)}
                            prioritizeArtwork={prioritizeArtwork}
                            reduceAnimations={reduceAnimations}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
            </div>
            <p className="sr-only" aria-live="polite">
              {`Showing ${Math.min(range[1] - range[0] + 1, rows.length)} of ${rows.length} rows`}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
