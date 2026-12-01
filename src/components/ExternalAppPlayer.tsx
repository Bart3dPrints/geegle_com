// Dedicated player for external applications and proxy pages.
//
// This is intentionally separate from GamePlayer (which owns cloud saves and is
// coordinated with Run 7D). External content has no Geegle save, no Geegle
// storage bridge and no address bar: it renders one destination in one iframe,
// with a minimal way back, reload, fullscreen and (for remote sites) open in a
// new tab. The component mounts only for the active destination.

import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  ExternalLink,
  Loader2,
  Maximize2,
  RefreshCw,
  ShieldCheck,
  Star,
} from 'lucide-react';
import type { GameEntry } from '../types';
import {
  externalFramePolicy,
  openExternalDestination,
} from '../lib/externalFrame';

const clusterButton =
  'inline-flex h-9 w-9 items-center justify-center rounded-md border border-white/15 bg-black/60 text-white/90 backdrop-blur transition-colors hover:bg-black/80 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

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
  const rawUrl = entry?.path ?? proxy?.url ?? '';
  const title = entry?.title ?? proxy?.title ?? 'External app';
  const policy = externalFramePolicy(rawUrl);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [nonce, setNonce] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [slow, setSlow] = useState(false);
  const [probeFailed, setProbeFailed] = useState(false);

  useEffect(() => {
    setLoaded(false);
    setSlow(false);
    setProbeFailed(false);
    if (!policy?.remote) return;

    // A cross-origin frame fires load even for the browser's error page. Probe
    // the destination separately (no-cors, metadata only) so a network failure
    // produces an honest fallback instead of a silent browser error page.
    let cancelled = false;
    const controller = new AbortController();
    const probeTimer = window.setTimeout(() => controller.abort(), 12000);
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

  if (!policy) {
    return (
      <motion.div
        className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-neutral-950 p-6 text-center"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.15 }}
      >
        <p className="max-w-md text-sm text-neutral-300">
          {title} has an address Geegle cannot open safely.
        </p>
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

  const fullscreen = () => {
    try {
      void frameRef.current?.requestFullscreen?.().catch(() => {
        /* Fullscreen can be refused by the browser or the embedding context. */
      });
    } catch {
      /* Older browsers may expose fullscreen without returning a promise. */
    }
  };

  return (
    <motion.div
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
          src={policy.src}
          title={title}
          className="h-full w-full border-0 bg-white"
          sandbox={policy.sandbox}
          referrerPolicy="no-referrer"
          allow="autoplay; fullscreen; gamepad; pointer-lock"
          allowFullScreen
          onLoad={() => setLoaded(true)}
          onError={() => setSlow(true)}
        />
      </div>

      <div className="absolute bottom-3 left-3 z-20 flex min-w-0 max-w-[calc(100%-12rem)] items-center gap-2">
        <button
          className={clusterButton}
          onClick={onExit}
          aria-label="Back to library"
          title="Back to library"
        >
          <ArrowLeft size={18} />
        </button>
        <div className="min-w-0 rounded-md border border-white/15 bg-black/60 px-3 py-1.5 text-white backdrop-blur">
          <p className="max-w-[42vw] truncate text-sm font-medium sm:max-w-[32rem]">{title}</p>
          <p className="flex items-center gap-1 truncate text-[11px] text-white/70">
            <ShieldCheck size={12} aria-hidden="true" />
            {policy.remote ? `External site · ${policy.host}` : 'Bundled app · isolated from your session'}
          </p>
        </div>
      </div>

      <div className="absolute bottom-3 right-3 z-20 flex shrink-0 items-center gap-1.5">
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
        <button className={clusterButton} onClick={fullscreen} aria-label="Fullscreen" title="Fullscreen">
          <Maximize2 size={16} />
        </button>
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
