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
      // The overlay was closed by its own EXIT control (or unmounted), so step
      // off the marker entry; replaceState alone would leave a Back step that
      // does nothing. One step is not always enough to reach the marker:
      // navigating inside the destination's iframe adds to the joint session
      // history, so Back may undo an in-frame page first. Traversing further
      // would risk skipping past the library, so instead the entry we land on
      // has any remaining marker stripped from its state. Either way no stale
      // player entry stays current.
      // A tick later, so a remount (React StrictMode, a game switch) has already
      // pushed its own entry and this cleanup cannot pop it by mistake.
      window.setTimeout(() => {
        if (window.history.state?.geeglePlayer !== marker) return;
        window.history.back();
        window.setTimeout(() => {
          if (window.history.state?.geeglePlayer !== marker) return;
          const rest = { ...(window.history.state ?? {}) } as Record<string, unknown>;
          delete rest.geeglePlayer;
          window.history.replaceState(rest, '', window.location.href);
        }, 300);
      }, 0);
    };
  }, []);
}
