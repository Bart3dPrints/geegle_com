// Shared chrome for both players (games and external applications).
//
// The interface is deliberately minimal: EXIT (top left) and FULLSCREEN (top
// right) are the only persistent Geegle controls. Favourite, reload and save
// management live in a secondary cluster that opens from a small corner target,
// so the destination keeps the viewport and neither player drifts visually.
// These are plain class strings, not components, so both players stay identical
// without a fast-refresh "only export components" warning.

/** EXIT (left) and FULLSCREEN (right). */
export const playerControl =
  'inline-flex h-9 w-9 items-center justify-center rounded-md border border-white/15 bg-black/60 text-white/90 backdrop-blur transition-colors hover:bg-black/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

/**
 * The tools dock: its layout box is exactly the trigger, while the secondary
 * cluster is absolutely positioned to its left. So the only area that can
 * swallow a click in the destination is the 28px corner target itself.
 */
export const playerToolsDock =
  'pointer-events-auto absolute bottom-3 right-3 z-20 flex items-end';

/**
 * Secondary actions. Closed by default and opened by the dock's state (hover
 * on a mouse, focus for the keyboard, tap for touch): one owner, so the CSS
 * cannot disagree with `aria-expanded`.
 */
export const playerSecondary =
  'pointer-events-none absolute bottom-0 right-full flex max-w-[min(28rem,calc(100vw-6rem))] flex-wrap items-center justify-end gap-1.5 pr-2 opacity-0 transition-opacity duration-150';

/** Open state, applied by the player's tool state. */
export const playerSecondaryOpen = 'pointer-events-auto opacity-100';

/**
 * The corner target. A hover-capable pointer sees it only when it is hovered or
 * focused; a no-hover screen shows it, because nothing else could open the
 * cluster there and save management must stay reachable. `.player-tools-trigger`
 * in index.css owns that rule.
 */
export const playerToolsTrigger =
  'player-tools-trigger inline-flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-black/55 text-white/70 backdrop-blur transition-colors hover:bg-black/80 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';
