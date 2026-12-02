// Minimal player chrome shared by the game and external-app players.
//
// Exactly two persistent Geegle controls exist: a small exit button and a
// fullscreen toggle. Both use translucent neutral surfaces, accessible labels,
// visible focus rings and 40–44 px touch targets. Fullscreen is requested on the
// player container (not the iframe), so the exit control remains available and
// Escape follows the browser's native exit behaviour.

import { ArrowLeft, Maximize2, Minimize2 } from 'lucide-react';

const PLAYER_CONTROL_CLASS =
  'inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-black/55 text-white/90 shadow-sm backdrop-blur-sm transition-colors hover:bg-black/75 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white sm:h-9 sm:w-9';

export function PlayerExitButton({
  onClick,
  disabled = false,
  label = 'Exit to library',
  className = '',
}: {
  onClick: () => void;
  disabled?: boolean;
  label?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={`${PLAYER_CONTROL_CLASS} ${className}`}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      data-player-exit
    >
      <ArrowLeft size={18} aria-hidden="true" />
    </button>
  );
}

export function PlayerFullscreenButton({
  isFullscreen,
  onClick,
  className = '',
}: {
  isFullscreen: boolean;
  onClick: () => void;
  className?: string;
}) {
  const label = isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen';
  return (
    <button
      type="button"
      className={`${PLAYER_CONTROL_CLASS} ${className}`}
      onClick={onClick}
      aria-label={label}
      aria-pressed={isFullscreen}
      title={label}
      data-player-fullscreen
      data-fullscreen-active={isFullscreen ? 'true' : 'false'}
    >
      {isFullscreen
        ? <Minimize2 size={18} aria-hidden="true" />
        : <Maximize2 size={18} aria-hidden="true" />}
    </button>
  );
}

export function PlayerNotice({ children }: { children: string }) {
  return (
    <p
      role="status"
      className="pointer-events-none absolute inset-x-3 bottom-4 z-30 mx-auto max-w-md rounded-full bg-black/60 px-3 py-1.5 text-center text-xs text-white/90 shadow-sm backdrop-blur-sm"
    >
      {children}
    </p>
  );
}
