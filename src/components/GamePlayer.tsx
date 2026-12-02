// Game player with ACTIVE cloud saves.
//
// The persistent Geegle chrome is intentionally two controls: exit (top-left)
// and fullscreen (top-right). Save management, favourites, notes, sharing and
// reset live in the library information menu instead. Automatic cloud sync
// still restores before launch, saves every 15 seconds, and performs a final
// save on exit; only a genuine conflict or failure is surfaced.

import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react';
import type { GameEntry } from '../types';
import { startCloudSync, type CloudSaveHandle, type SyncStatus } from '../lib/cloudSaves';
import { assetUrl, IS_FILE_PROTOCOL } from '../lib/offline';
import { PlayerExitButton, PlayerFullscreenButton, PlayerNotice } from './PlayerControls';
import { usePlayerFullscreen } from '../hooks/usePlayerFullscreen';

export function GamePlayer({
  entry,
  proxy,
  userId,
  onExit,
  registerSaveHandle,
}: {
  entry: GameEntry | null;
  proxy: { url: string; title: string } | null;
  userId: string | null;
  onExit: () => void;
  /** Lets the app await the final save before logout (no timing guesses). */
  registerSaveHandle?: (handle: CloudSaveHandle | null) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const saveHandleRef = useRef<CloudSaveHandle | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [missingSource, setMissingSource] = useState(false);
  const [frameBlocked, setFrameBlocked] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [restoreReady, setRestoreReady] = useState(!entry);
  const [iframePath, setIframePath] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const fullscreen = usePlayerFullscreen(rootRef);

  const url = entry ? entry.path : proxy?.url;
  const title = entry ? entry.title : proxy?.title;
  const gameId = entry?.id ?? null;
  const launchPath = entry?.path ?? '';
  const isExternal = Boolean(url && /^https?:\/\//.test(url));

  /** A 404 means the catalog entry's file is genuinely absent. A network
   *  error is not proof of absence, so the game is still given a chance. */
  const sourceExists = async (): Promise<boolean> => {
    if (!entry || !launchPath.startsWith('/games/') || IS_FILE_PROTOCOL) return true;
    try {
      const response = await fetch(assetUrl(launchPath), { method: 'HEAD', cache: 'no-store' });
      return response.status !== 404;
    } catch {
      return true;
    }
  };

  useEffect(() => {
    if (!gameId) return;
    let cancelled = false;
    let release: (() => void) | undefined;
    const lockController = new AbortController();
    let handle: CloudSaveHandle | undefined;

    setRestoreReady(false);
    setFrameBlocked(false);
    setLoaded(false);
    setLoadFailed(false);
    setMissingSource(false);
    setSaveNotice(null);
    setSyncStatus('idle');

    const open = async () => {
      if (cancelled) return;
      // A local file has no service worker, no cloud session and no fetchable
      // origin. Open the bundled page directly and do not pretend a cloud save
      // exists.
      if (IS_FILE_PROTOCOL) {
        setIframePath(assetUrl(launchPath));
        setRestoreReady(true);
        return;
      }
      const sync = startCloudSync(gameId, launchPath, userId, (status) => {
        if (!cancelled) setSyncStatus(status);
      });
      handle = sync;
      saveHandleRef.current = sync;
      setIframePath(sync.launchPath);
      setSyncStatus(sync.getStatus());
      registerSaveHandle?.(sync);
      await sync.restored;
      if (cancelled) return;
      // Isolation failure is the one case where opening the game could show
      // another account's progress, so the frame stays closed.
      if (!sync.canLaunch()) {
        setSaveNotice('This account’s game storage could not be isolated. Close other tabs of this game and reload.');
        return;
      }
      if (!await sourceExists()) {
        if (!cancelled) setMissingSource(true);
        return;
      }
      if (!cancelled) setRestoreReady(true);
    };

    if (!IS_FILE_PROTOCOL && userId && navigator.locks && entry) {
      void navigator.locks.request(
        `geegle-game:${gameId}:${userId}`,
        { signal: lockController.signal },
        async () => {
          if (cancelled) return;
          const owned = new Promise<void>((resolve) => { release = resolve; });
          await open();
          await owned;
        },
      ).catch(() => {
        if (!cancelled) setSaveNotice('Could not open this account’s game storage.');
      });
    } else {
      void open();
    }

    return () => {
      cancelled = true;
      lockController.abort();
      void (handle?.dispose() ?? Promise.resolve()).finally(() => release?.());
      saveHandleRef.current = null;
      registerSaveHandle?.(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId, launchPath, userId]);

  // External sites that send X-Frame-Options/CSP frame-ancestors load the
  // iframe's about:blank error path; onLoad never fires. Detect it and offer an
  // honest fallback instead of an indefinite spinner.
  useEffect(() => {
    if (!isExternal || loaded || loadFailed) return;
    const timer = setTimeout(() => setFrameBlocked(true), 8000);
    return () => clearTimeout(timer);
  }, [isExternal, loaded, loadFailed, reloadNonce]);

  const reloadFrame = () => {
    setLoaded(false);
    setLoadFailed(false);
    setFrameBlocked(false);
    setMissingSource(false);
    setReloadNonce((nonce) => nonce + 1);
  };

  const retry = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (!await sourceExists()) {
        setMissingSource(true);
        return;
      }
      reloadFrame();
    } finally {
      setBusy(false);
    }
  };

  const restoreCloud = async () => {
    const saveHandle = saveHandleRef.current;
    if (busy || !saveHandle) return;
    if (!window.confirm('Load cloud progress? This device’s differing progress is kept as a local backup.')) return;
    setBusy(true);
    setRestoreReady(false);
    try {
      const result = await saveHandle.restore();
      setSaveNotice(result.restored ? 'Cloud save restored.' : result.error ?? 'No cloud save found for this game yet.');
      setLoaded(false);
      setLoadFailed(false);
      setReloadNonce((nonce) => nonce + 1);
    } finally {
      setBusy(false);
      setRestoreReady(true);
    }
  };

  const keepLocal = async () => {
    const saveHandle = saveHandleRef.current;
    if (busy || !saveHandle) return;
    if (!window.confirm('Replace the conflicting cloud version with this device’s progress?')) return;
    setBusy(true);
    try {
      const result = await saveHandle.keepLocal();
      setSaveNotice(result.ok ? 'This device’s progress is saved to the cloud.' : result.error ?? 'Save failed.');
    } finally {
      setBusy(false);
    }
  };

  const exit = async () => {
    if (busy) return;
    if (document.fullscreenElement) {
      await document.exitFullscreen?.().catch(() => undefined);
    }
    const handle = saveHandleRef.current;
    if (!handle) {
      onExit();
      return;
    }
    setBusy(true);
    try {
      const result = await handle.close();
      if (result.ok || window.confirm(`${result.error} Leave the game with progress kept on this device?`)) onExit();
      else setSaveNotice(result.error ?? null);
    } finally {
      setBusy(false);
    }
  };

  const loadingText = restoreReady ? `Loading ${title}…` : 'Preparing your save…';
  const frameSource = gameId ? iframePath : url;
  const conflict = syncStatus === 'conflict';

  return (
    <motion.div
      ref={rootRef}
      className="fixed inset-0 z-50 bg-neutral-950"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.15, ease: 'easeOut' }}
      data-game-player
      data-player-kind={entry?.kind ?? 'game'}
    >
      <div className="absolute inset-0">
        {!loaded && !loadFailed && !missingSource && !frameBlocked && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 bg-neutral-950 text-neutral-400">
            <Loader2 className="animate-spin" size={28} />
            <span className="text-sm">{loadingText}</span>
          </div>
        )}
        {frameBlocked && !loaded && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-neutral-950 p-6 text-center">
            <AlertTriangle size={28} className="text-neutral-400" />
            <p className="max-w-md text-sm text-neutral-300">{title} is not available inside Geegle right now.</p>
            <div className="flex gap-2">
              <button className="btn-secondary inline-flex items-center gap-1.5" onClick={() => void retry()} disabled={busy}>
                <RefreshCw size={14} /> Retry
              </button>
              <button className="btn-secondary" onClick={() => void exit()} disabled={busy}>Back to library</button>
            </div>
          </div>
        )}
        {missingSource && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-neutral-950 p-6 text-center">
            <AlertTriangle size={28} className="text-neutral-300" />
            <p className="text-sm text-neutral-300">{title} is missing from this library. Its game file could not be found.</p>
            <div className="flex gap-2">
              <button className="btn-secondary inline-flex items-center gap-1.5" onClick={() => void retry()} disabled={busy}>
                <RefreshCw size={14} /> Retry
              </button>
              <button className="btn-secondary" onClick={() => void exit()} disabled={busy}>Back to library</button>
            </div>
          </div>
        )}
        {loadFailed && !missingSource && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-neutral-950 p-6 text-center">
            <AlertTriangle size={28} className="text-neutral-300" />
            <p className="text-sm text-neutral-300">{title} failed to load.</p>
            <div className="flex gap-2">
              <button className="btn-secondary inline-flex items-center gap-1.5" onClick={() => void retry()} disabled={busy}>
                <RefreshCw size={14} /> Retry
              </button>
              <button className="btn-secondary" onClick={() => void exit()} disabled={busy}>Back to library</button>
            </div>
          </div>
        )}
        {restoreReady && frameSource && !missingSource && !frameBlocked && (
          <iframe
            ref={frameRef}
            key={`${frameSource}:${reloadNonce}`}
            src={assetUrl(frameSource)}
            referrerPolicy="no-referrer"
            title={title ?? 'Game'}
            className="h-full w-full border-0"
            onLoad={() => setLoaded(true)}
            onError={() => setLoadFailed(true)}
            allow="autoplay; fullscreen; gamepad; pointer-lock"
            allowFullScreen
          />
        )}
      </div>

      <div className="absolute left-3 top-3 z-20">
        <PlayerExitButton onClick={() => void exit()} disabled={busy} />
      </div>
      <div className="absolute right-3 top-3 z-20">
        <PlayerFullscreenButton isFullscreen={fullscreen.isFullscreen} onClick={() => void fullscreen.toggle()} />
      </div>

      {conflict && (
        <div
          role="alert"
          className="absolute bottom-4 left-1/2 z-30 w-[min(92vw,26rem)] -translate-x-1/2 rounded-lg border border-white/15 bg-neutral-900/90 px-3 py-2 text-center text-xs text-neutral-100 shadow-lg backdrop-blur-sm"
          data-cloud-conflict
        >
          <p>Cloud progress differs from this device.</p>
          <div className="mt-2 flex justify-center gap-2">
            <button className="btn-secondary py-1 text-xs" onClick={() => void restoreCloud()} disabled={busy}>Restore from Cloud</button>
            <button className="btn-secondary py-1 text-xs" onClick={() => void keepLocal()} disabled={busy}>Keep This Device</button>
          </div>
        </div>
      )}

      {(fullscreen.message || saveNotice) && (
        <PlayerNotice>{fullscreen.message ?? saveNotice ?? ''}</PlayerNotice>
      )}
    </motion.div>
  );
}
