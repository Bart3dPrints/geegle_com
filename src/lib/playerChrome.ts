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
 * Secondary actions, hidden until the bottom-right tools corner is hovered or
 * holds keyboard focus. The trigger's own `group` scopes the reveal: hovering
 * the destination anywhere else must not paint Geegle buttons over it.
 */
export const playerSecondary =
  'pointer-events-none flex max-w-[min(28rem,calc(100vw-6rem))] flex-wrap items-center justify-end gap-1.5 opacity-0 transition-opacity duration-150 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100';

/** Applied while the tools were opened by click/tap (no hover on touch). */
export const playerSecondaryOpen = 'pointer-events-auto opacity-100';

/**
 * The corner target that reveals the secondary actions. A hover-capable
 * pointer sees it only when it is hovered or focused; a no-hover screen shows
 * it, because nothing else could open the cluster there and save management
 * must stay reachable. `.player-tools-trigger` in index.css owns that rule.
 */
export const playerToolsTrigger =
  'player-tools-trigger inline-flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-black/55 text-white/70 backdrop-blur transition-colors hover:bg-black/80 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';
