// Dedicated player for external applications and proxy pages.
//
// This is intentionally separate from GamePlayer (which owns cloud saves and is
// coordinated with Run 7D). External content has no Geegle save, no Geegle
// storage bridge and no address bar: it renders one destination in one iframe
// that fills the viewport.
//
// Minimal player chrome (Run 9.1): exactly two controls stay on screen — EXIT at
// the top left and FULLSCREEN at the top right. Destination name, host and
// source attribution are not repeated inside the player; they stay available in
// the library's information menu. Reload, open-in-a-new-tab and favourite are
// secondary actions that appear only while the pointer is over the player (or
// when they receive keyboard focus), so they never sit on top of the
// destination's own controls.

import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  ExternalLink,
  Loader2,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  RefreshCw,
  Star,
} from 'lucide-react';
import type { GameEntry } from '../types';
import {
  externalFramePolicy,
  openExternalDestination,
  resolveGustAppUrl,
} from '../lib/externalFrame';
import { resolvePublicPath } from '../lib/localFile';
import {
  answerGustRequest,
  asGustRequest,
  destinationOrigin,
  isGustFrameMessage,
} from '../lib/gustBridge';
import {
  playerControl,
  playerSecondary,
  playerSecondaryOpen,
  playerToolsDock,
  playerToolsTrigger,
} from '../lib/playerChrome';
import { usePlayerFullscreen } from '../lib/usePlayerFullscreen';
import { usePlayerHistory } from '../lib/usePlayerHistory';

const clusterButton = playerControl;

export function ExternalAppPlayer({
  entry,
  proxy,
  onExit,
  onToggleFavorite,
  isFavorite,
}: {
  entry: GameEntry | null;
  proxy: { url: string; title: string } | null;
  onExit: () => void;
  onToggleFavorite?: () => void;
  isFavorite?: boolean;
}) {
  const rawUrl = resolveGustAppUrl(entry?.path ?? proxy?.url ?? '');
  const title = entry?.title ?? proxy?.title ?? 'External app';
  const policy = externalFramePolicy(rawUrl);
  /**
   * A bundled GUST page still on Geegle's own origin cannot boot. The notice
   * keeps a way through: the page is mounted when the visitor asks for it, so
   * the default build does not remove an interface main still offered.
   */
  const needsOwnOrigin = Boolean(policy && !policy.canBoot);
  const [tryAnyway, setTryAnyway] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const toolsRef = useRef<HTMLDivElement>(null);
  const [nonce, setNonce] = useState(0);
  /**
   * The bundled pages fetch nothing themselves: each request is posted to the
   * parent as `{ t: 'q' }` and waits, measured at 45 s, for a reply. Answer
   * it, so the page gets real bytes (Everythingle's tiles are delivered this
   * way). Measured in the built player, the sender is a nested window inside
   * the application, not the top frame, so the reply goes back to that exact
   * window and acceptance is the destination's own origin — the host
   * allowlist keeps this from becoming a fetch proxy. The asset path keeps
   * the app's own host on Geegle's origin: the host does not answer CORS, so
   * a direct fetch from here cannot read it.
   */
  const destination = destinationOrigin(policy?.src ?? '');
  const gustAssetOrigin =
    import.meta.env.VITE_GUST_ASSET_ORIGIN || (import.meta.env.DEV ? '/gust-assets' : '');

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!isGustFrameMessage(event, frameRef.current, destination)) return;
      const request = asGustRequest(event.data);
      if (!request) return;
      const source = event.source as Window | null;
      void answerGustRequest(request, {
        assetOrigin: gustAssetOrigin || undefined,
      }).then((reply) => source?.postMessage(reply, '*'));
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [gustAssetOrigin, destination]);
  const [loaded, setLoaded] = useState(false);
  const [slow, setSlow] = useState(false);
  const [probeFailed, setProbeFailed] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const { isFullscreen, toggleFullscreen } = usePlayerFullscreen(containerRef);
  // Browser Back closes the player onto the library, like EXIT.
  usePlayerHistory(onExit);

  // Close the tools when the player moves on: a tap elsewhere in Geegle, or a
  // click/tap that focuses the destination iframe. The second case is why
  // window blur is watched too — pointer events inside a cross-origin frame
  // never reach this document.
  useEffect(() => {
    if (!toolsOpen) return;
    const close = (event: PointerEvent) => {
      if (!toolsRef.current?.contains(event.target as Node)) setToolsOpen(false);
    };
    const blur = () => setToolsOpen(false);
    document.addEventListener('pointerdown', close, true);
    window.addEventListener('blur', blur);
    return () => {
      document.removeEventListener('pointerdown', close, true);
      window.removeEventListener('blur', blur);
    };
  }, [toolsOpen]);

  useEffect(() => {
    setTryAnyway(false);
  }, [policy?.src]);

  useEffect(() => {
    setLoaded(false);
    setSlow(false);
    setProbeFailed(false);
    // Bundled GUST pages are hash-tested before they ship, so the iframe load
    // event is the only useful signal. A HEAD probe here would fetch the 3.6 MB
    // document a second time, uncached, before the frame even starts. Keep the
    // probe for remote destinations, whose error pages still fire load.
    if (!policy?.remote) return;

    // A cross-origin frame fires load even for the browser's error page. Probe
    // the destination separately (no-cors, metadata only) so a network failure
    // produces an honest fallback instead of a silent browser error page.
    let cancelled = false;
    const controller = new AbortController();
    const probeTimer = window.setTimeout(() => controller.abort(), 4000);
    void fetch(policy.src, {
      method: 'HEAD',
      mode: 'no-cors',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: controller.signal,
    })
      .catch(() => {
        if (!cancelled) setProbeFailed(true);
      })
      .finally(() => window.clearTimeout(probeTimer));

    return () => {
      cancelled = true;
      controller.abort();
      window.clearTimeout(probeTimer);
    };
  }, [policy?.src, policy?.remote, nonce]);

  useEffect(() => {
    if (loaded) return;
    const timer = window.setTimeout(() => setSlow(true), 9000);
    return () => window.clearTimeout(timer);
  }, [policy?.src, nonce, loaded]);

  if (!policy || (needsOwnOrigin && !tryAnyway)) {
    return (
      <motion.div
        className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-neutral-950 p-6 text-center"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.15 }}
        data-external-player
        data-frame-kind={policy && needsOwnOrigin ? 'needs-own-origin' : 'invalid-address'}
      >
        <p className="max-w-md text-sm text-neutral-300">
          {policy
            ? `${title} normally runs from its own web origin. Its proxy engine reads browser storage while it boots, and Geegle will not give a page it hosts itself that access without exposing your account data. This deployment does not configure that second origin, so the application can only start if your browser lets its player keep its own storage.`
            : `${title} has an address Geegle cannot open safely.`}
        </p>
        {policy && (
          <button className="btn-secondary" onClick={() => setTryAnyway(true)}>
            Try anyway
          </button>
        )}
        <button className="btn-secondary" onClick={onExit}>
          Back to library
        </button>
      </motion.div>
    );
  }

  const reload = () => {
    setLoaded(false);
    setSlow(false);
    setProbeFailed(false);
    setNonce((value) => value + 1);
  };

  return (
    <motion.div
      ref={containerRef}
      className="fixed inset-0 z-50 bg-neutral-950"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.15, ease: 'easeOut' }}
      data-external-player
      data-frame-kind={policy.remote ? 'remote' : 'bundled'}
    >
      <div className="absolute inset-0">
        <iframe
          ref={frameRef}
          key={`${policy.src}:${nonce}`}
          src={resolvePublicPath(policy.src)}
          title={title}
          className="h-full w-full border-0 bg-white"
          sandbox={policy.sandbox}
          referrerPolicy="no-referrer"
          allow="autoplay; fullscreen; gamepad"
          allowFullScreen
          onLoad={() => {
            setLoaded(true);
            // A slow destination can trip the short probe while its frame is
            // still on the way; a real load proves the failure was transient.
            setProbeFailed(false);
          }}
          onError={() => setSlow(true)}
        />
      </div>

      <div className="pointer-events-none absolute inset-0 z-20">
        <div className="pointer-events-auto absolute left-3 top-3 flex items-center gap-1.5">
          <button
            className={clusterButton}
            onClick={onExit}
            aria-label="Back to library"
            title="Back to library"
          >
            <ArrowLeft size={18} />
          </button>
        </div>

        <div className="pointer-events-auto absolute right-3 top-3 flex items-center gap-1.5">
          <button
            className={clusterButton}
            onClick={toggleFullscreen}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            aria-pressed={isFullscreen}
            title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          >
            {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        </div>

        <div
          ref={toolsRef}
          className={playerToolsDock}
          onPointerEnter={(event) => {
            if (event.pointerType === 'mouse') setToolsOpen(true);
          }}
          onPointerLeave={(event) => {
            if (event.pointerType === 'mouse') setToolsOpen(false);
          }}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setToolsOpen(false);
          }}
        >
          <div
            className={`${playerSecondary} ${toolsOpen ? playerSecondaryOpen : ''}`}
            data-player-secondary
          >
            {entry && onToggleFavorite && (
              <button
                className={clusterButton}
                onClick={onToggleFavorite}
                aria-label="Toggle favorite"
                aria-pressed={isFavorite}
                title="Favorite"
              >
                <Star size={16} className={isFavorite ? 'fill-white text-white' : ''} />
              </button>
            )}
            <button className={clusterButton} onClick={reload} aria-label="Reload" title="Reload">
              <RefreshCw size={16} />
            </button>
            {policy.remote && (
              <button
                className={clusterButton}
                onClick={() => {
                  // A popup blocker can refuse this; do not reload the application
                  // as a misleading fallback for a separate action.
                  openExternalDestination(policy.src);
                }}
                aria-label="Open in a new tab"
                title="Open in a new tab"
              >
                <ExternalLink size={16} />
              </button>
            )}
          </div>
          <button
            type="button"
            className={playerToolsTrigger}
            aria-label="Player tools"
            aria-expanded={toolsOpen}
            title="Player tools"
            onClick={(event) => {
              // Keyboard activation arrives as detail 0 and focus already opened
              // the cluster; a real tap/click toggles it.
              if (event.detail > 0) setToolsOpen((open) => !open);
            }}
            onFocus={(event) => {
              if (event.currentTarget.matches(':focus-visible')) setToolsOpen(true);
            }}
          >
            <MoreHorizontal size={16} />
          </button>
        </div>
      </div>

      {!loaded && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-neutral-950">
          <div className="flex flex-col items-center gap-3 text-neutral-400">
            <Loader2 className="animate-spin" size={28} />
            <span className="text-sm">Loading {title}…</span>
          </div>
        </div>
      )}

      {(probeFailed || (slow && !loaded)) && (
        <div className="absolute inset-x-3 bottom-3 z-20 mx-auto max-w-xl rounded-lg border border-white/15 bg-neutral-900/95 p-3 text-center text-sm text-neutral-200 shadow-lg">
          <p>{probeFailed ? `${title} did not answer.` : `${title} is taking longer than expected.`}</p>
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            <button className="btn-secondary" onClick={reload}>Retry</button>
            {policy.remote && (
              <button
                className="btn-secondary"
                onClick={() => {
                  openExternalDestination(policy.src);
                }}
              >
                Open in a new tab
              </button>
            )}
            <button className="btn-secondary" onClick={onExit}>Back to library</button>
          </div>
        </div>
      )}
    </motion.div>
  );
}
