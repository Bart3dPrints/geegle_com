import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

/**
 * True browser fullscreen for the player container. The iframe is never the
 * fullscreen element, so Geegle's exit control stays reachable and Escape uses
 * the browser's native exit behaviour. A rejected request surfaces a short
 * notice instead of pretending the player entered fullscreen.
 */
export function usePlayerFullscreen(ref: RefObject<HTMLElement | null>) {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    const update = () =>
      setIsFullscreen(Boolean(document.fullscreenElement) && document.fullscreenElement === ref.current);
    update();
    document.addEventListener('fullscreenchange', update);
    return () => {
      document.removeEventListener('fullscreenchange', update);
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, [ref]);

  // Browser-native Escape usually exits fullscreen before the page sees the
  // key. This listener makes the behaviour explicit and also covers browsers
  // and automation where the key reaches the document first.
  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      void document.exitFullscreen?.().catch(() => undefined);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen]);

  const notify = useCallback((text: string) => {
    setMessage(text);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMessage(null), 4500);
  }, []);

  const toggle = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen?.();
        return;
      }
      const element = ref.current;
      if (!element || typeof element.requestFullscreen !== 'function' || document.fullscreenEnabled === false) {
        notify('Fullscreen is not available in this browser.');
        return;
      }
      await element.requestFullscreen();
    } catch {
      // A denied request (permissions policy, embedded context, user gesture
      // requirement) must never leave a fake "fullscreen" state.
      notify('Fullscreen was refused. Press Esc or use the browser control.');
    }
  }, [notify, ref]);

  return { isFullscreen, toggle, message, clearMessage: () => setMessage(null) };
}
