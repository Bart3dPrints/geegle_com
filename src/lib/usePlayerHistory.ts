// Browser Back closes the open player instead of leaving the library.
//
// Opening a game or application is a same-document navigation: the player is an
// overlay, not a route. Without an entry of its own, Back skips past the
// library to the landing page. This pushes a marker entry while the player is
// mounted, closes the player when that entry is popped, and clears the marker on
// an ordinary exit so the history has no dead step.

import { useEffect, useRef } from 'react';

export function usePlayerHistory(onClose: () => void): void {
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const marker = `player-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const state = { ...(window.history.state ?? {}), geeglePlayer: marker };
    window.history.pushState(state, '', window.location.href);

    const onPopState = () => {
      // Any traversal away from the marker entry means the player should close.
      if (window.history.state?.geeglePlayer !== marker) close.current();
    };
    window.addEventListener('popstate', onPopState);

    return () => {
      window.removeEventListener('popstate', onPopState);
      // The overlay was closed by its own EXIT control (or unmounted): remove
      // the marker so pressing Back later does not land on an empty step.
      if (window.history.state?.geeglePlayer === marker) {
        window.history.replaceState(
          { ...(window.history.state ?? {}), geeglePlayer: undefined },
          '',
          window.location.href,
        );
      }
    };
  }, []);
}
