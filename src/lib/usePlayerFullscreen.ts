// Fullscreen for both players. The player container (not the iframe) is the
// fullscreen element, so EXIT stays reachable, and `fullscreenchange` keeps the
// icon correct when the browser or the user leaves fullscreen with Esc.

import { useEffect, useState, type RefObject } from 'react';

export function usePlayerFullscreen(containerRef: RefObject<HTMLElement | null>) {
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const sync = () => setIsFullscreen(Boolean(document.fullscreenElement));
    sync();
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
      return;
    }
    try {
      void Promise.resolve(containerRef.current?.requestFullscreen?.()).catch(() => {
        /* Fullscreen can be refused by the browser or the embedding context. */
      });
    } catch {
      /* Older browsers may expose fullscreen without returning a promise. */
    }
  };

  return { isFullscreen, toggleFullscreen };
}
