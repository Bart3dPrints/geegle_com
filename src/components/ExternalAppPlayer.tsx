// Dedicated player for external applications and proxy pages.
//
// External content gets the whole viewport. The only persistent Geegle chrome
// is an exit control (bottom-left, where external sites commonly keep their own
// top-left navigation) and a fullscreen toggle (top-right). Title, destination
// and source attribution live in the library information menu. Failure panels
// keep Retry and Open in a new tab because those are genuine error recovery,
// not routine chrome.

import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Loader2 } from 'lucide-react';
import type { GameEntry } from '../types';
import { externalFramePolicy, openExternalDestination } from '../lib/externalFrame';
import { assetUrl, IS_FILE_PROTOCOL } from '../lib/offline';
import { PlayerExitButton, PlayerFullscreenButton, PlayerNotice } from './PlayerControls';
import { usePlayerFullscreen } from '../hooks/usePlayerFullscreen';

export function ExternalAppPlayer({
  entry,
  proxy,
  onExit,
}: {
  entry: GameEntry | null;
  proxy: { url: string; title: string } | null;
  onExit: () => void;
}) {
  const rawUrl = entry?.path ?? proxy?.url ?? '';
  const title = entry?.title ?? proxy?.title ?? 'External app';
  const policy = externalFramePolicy(rawUrl);
  const rootRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [nonce, setNonce] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [slow, setSlow] = useState(false);
  const [probeFailed, setProbeFailed] = useState(false);
  const fullscreen = usePlayerFullscreen(rootRef);
  const frameSource = policy ? assetUrl(policy.src) : '';

  useEffect(() => {
    setLoaded(false);
    setSlow(false);
    setProbeFailed(false);
    if (!policy?.remote || IS_FILE_PROTOCOL) return;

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
        <p className="max-w-md text-sm text-neutral-300">{title} has an address Geegle cannot open safely.</p>
        <button className="btn-secondary" onClick={onExit}>Back to library</button>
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
      ref={rootRef}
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
          key={`${frameSource}:${nonce}`}
          src={frameSource}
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

      <div className="absolute bottom-3 left-3 z-20">
        <PlayerExitButton onClick={onExit} />
      </div>
      <div className="absolute right-3 top-3 z-20">
        <PlayerFullscreenButton isFullscreen={fullscreen.isFullscreen} onClick={() => void fullscreen.toggle()} />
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
        <div className="absolute inset-x-3 bottom-16 z-20 mx-auto max-w-xl rounded-lg border border-white/15 bg-neutral-900/95 p-3 text-center text-sm text-neutral-200 shadow-lg">
          <p>{probeFailed ? `${title} did not answer.` : `${title} is taking longer than expected.`}</p>
          <div className="mt-2 flex flex-wrap justify-center gap-2">
            <button className="btn-secondary" onClick={reload}>Retry</button>
            {policy.remote && (
              <button className="btn-secondary" onClick={() => { openExternalDestination(policy.src); }}>
                Open in a new tab
              </button>
            )}
            <button className="btn-secondary" onClick={onExit}>Back to library</button>
          </div>
        </div>
      )}

      {fullscreen.message && <PlayerNotice>{fullscreen.message}</PlayerNotice>}
    </motion.div>
  );
}
