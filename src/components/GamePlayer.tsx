// Game player with ACTIVE cloud saves: awaits the real restore-before-launch
// promise (no timers), syncs every 15s, saves on exit, exposes manual save and
// restore, per-game reset with a 30-day recovery copy, and a retry for a game
// that did not open.

import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { motion } from 'motion/react';
import {
  Star,
  ArrowLeft,
  MoreHorizontal,
  Maximize2,
  Minimize2,
  Loader2,
  Check,
  Info,
  X,
  UploadCloud,
  DownloadCloud,
  FileDown,
  FileUp,
  AlertTriangle,
  RotateCcw,
  Undo2,
  RefreshCw,
} from 'lucide-react';
import type { GameEntry } from '../types';
import { attemptsAutomaticSave, saveSupportFor } from '../lib/saveManifest';
import { MISSING_GAME_FILES } from '../lib/resetCapability';
import { isFileProtocol, resolvePublicPath } from '../lib/localFile';
import {
  playerControl,
  playerSecondary,
  playerSecondaryOpen,
  playerToolsDock,
  playerToolsTrigger,
} from '../lib/playerChrome';
import { usePlayerFullscreen } from '../lib/usePlayerFullscreen';
import { tutorialStep } from '../lib/tutorialSteps';
import { usePlayerHistory } from '../lib/usePlayerHistory';
import {
  startCloudSync,
  type CloudSaveHandle,
  type SyncStatus,
} from '../lib/cloudSaves';

const anchor = (id: string) => ({ 'data-tutorial': id });

type NoticeTone = 'info' | 'success' | 'warning' | 'error';
interface Notice { id: number; text: string; tone: NoticeTone; ttl: number }

/** Same-origin EmulatorJS exposes the live core so the player can flush its
 *  battery save before the cloud adapter reads IndexedDB. Cross-origin frames
 *  simply fail the property read and fall back to ordinary capture. */
/** The service worker injects the per-account storage shim at response
 *  time. Wait (briefly) for it to control this page before mounting a game,
 *  otherwise the first launch after a deploy can write unscoped keys that
 *  cloud capture cannot see. */
async function waitForStorageWorker(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  try {
    // No registration means this origin never installs the shim (vite dev or
    // a QA static server). `ready` would never settle, so the old code always
    // burned its full 1.5 s + 0.7 s budget before every launch. Check first.
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) return;
    if (navigator.serviceWorker.controller) return;
    await Promise.race([
      navigator.serviceWorker.ready,
      new Promise((resolve) => setTimeout(resolve, 1500)),
    ]);
    if (navigator.serviceWorker.controller) return;
    await new Promise<void>((resolve) => {
      let timer = 0;
      const done = () => {
        window.clearTimeout(timer);
        resolve();
      };
      timer = window.setTimeout(done, 700);
      navigator.serviceWorker.addEventListener('controllerchange', done, { once: true });
    });
  } catch { /* storage falls back to the local-only path */ }
}

type EmulatorWindow = Window & {
  EJS_emulator?: {
    gameManager?: {
      saveSaveFiles?: () => void;
      FS?: { syncfs?: (populate: boolean, done: () => void) => void };
    };
    Module?: { FS?: { syncfs?: (populate: boolean, done: () => void) => void } };
  };
};

export function GamePlayer({
  entry,
  proxy,
  userId,
  onExit,
  onToggleFavorite,
  isFavorite,
  registerSaveHandle,
}: {
  entry: GameEntry | null;
  proxy: { url: string; title: string } | null;
  userId: string | null;
  onExit: () => void;
  onToggleFavorite: () => void;
  isFavorite: boolean;
  /** Lets the app await the final save before logout (no timing guesses). */
  registerSaveHandle?: (handle: CloudSaveHandle | null) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const toolsRef = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [missingSource, setMissingSource] = useState(false);
  const [frameBlocked, setFrameBlocked] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('idle');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [lockWaiting, setLockWaiting] = useState(false);
  const [errorDismissed, setErrorDismissed] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const { isFullscreen, toggleFullscreen } = usePlayerFullscreen(containerRef);

  // Close the tools when the player moves on: a tap elsewhere in Geegle, or a
  // click/tap that focuses the game iframe. The second case is why window blur
  // is watched too — pointer events inside a cross-origin frame never reach
  // this document.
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
  // Browser Back closes the player onto the library, like EXIT.
  usePlayerHistory(onExit);
  const saveHandleRef = useRef<CloudSaveHandle | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const noticeIdRef = useRef(0);
  const frameCleanupRef = useRef<(() => void) | null>(null);

  const showNotice = useCallback((text: string, tone: NoticeTone = 'info', ttl = 3200) => {
    noticeIdRef.current += 1;
    setNotice({ id: noticeIdRef.current, text, tone, ttl });
  }, []);

  const url = entry ? entry.path : proxy?.url;
  const title = entry ? entry.title : proxy?.title;
  const gameId = entry?.id ?? null;
  const launchPath = entry?.path ?? '';
  const isExternal = Boolean(url && /^https?:\/\//.test(url));

  // The iframe mounts only when restoreReady is true — restore-before-launch
  // is awaited for real (no arbitrary delay).
  const [restoreReady, setRestoreReady] = useState(!gameId);
  const [iframePath, setIframePath] = useState<string | null>(null);
  const [supported, setSupported] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [recoverySnapshotId, setRecoverySnapshotId] = useState<string | null>(null);

  // Routine results disappear on their own; only actionable failures set ttl
  // to 0 and stay until the player dismisses or resolves them.
  useEffect(() => {
    if (!notice || notice.ttl <= 0) return;
    const timer = window.setTimeout(() => {
      setNotice((current) => current?.id === notice.id ? null : current);
    }, notice.ttl);
    return () => window.clearTimeout(timer);
  }, [notice]);

  /** EmulatorJS keeps battery saves in its in-memory FS and flushes them to
   *  IndexedDB asynchronously. Ask it to write and sync before any capture or
   *  frame teardown so the last minutes of play are not lost. */
  async function flushActiveFrame(): Promise<void> {
    const frame = frameRef.current;
    if (!frame) return;
    let win: EmulatorWindow | null = null;
    try { win = frame.contentWindow as EmulatorWindow | null; } catch { return; }
    const manager = win?.EJS_emulator?.gameManager;
    if (!manager) return;
    try { manager.saveSaveFiles?.(); } catch { /* core not started */ }
    const fs = manager.FS ?? win?.EJS_emulator?.Module?.FS;
    const syncfs = fs?.syncfs;
    if (!fs || typeof syncfs !== 'function') return;
    const runSyncfs = syncfs.bind(fs);
    await new Promise<void>((resolve) => {
      let done = false;
      let timer = 0;
      const finish = () => {
        if (done) return;
        done = true;
        window.clearTimeout(timer);
        resolve();
      };
      timer = window.setTimeout(finish, 900);
      try { runSyncfs(false, finish); } catch { finish(); }
    });
  }

  function attachFrameLifecycle(): void {
    frameCleanupRef.current?.();
    let win: EmulatorWindow | null = null;
    try { win = frameRef.current?.contentWindow as EmulatorWindow | null; } catch { return; }
    if (!win) return;
    const flush = () => {
      try { win?.EJS_emulator?.gameManager?.saveSaveFiles?.(); } catch { /* not an emulator */ }
    };
    try {
      win.addEventListener('pagehide', flush);
      win.addEventListener('beforeunload', flush);
    } catch { return; }
    frameCleanupRef.current = () => {
      try {
        win?.removeEventListener('pagehide', flush);
        win?.removeEventListener('beforeunload', flush);
      } catch { /* frame is already gone */ }
    };
  }

  useEffect(() => () => {
    frameCleanupRef.current?.();
    if (document.fullscreenElement === frameRef.current) void document.exitFullscreen().catch(() => undefined);
  }, []);

  /** A 404 means the catalog entry's file is genuinely absent. A network
   *  error is not proof of absence, so the game is still given a chance. */
  const sourceExists = async (): Promise<boolean> => {
    if (!entry || !launchPath.startsWith('/games/')) return true;
    // A static host may answer an absent /games/*.html path with its SPA shell
    // and a 200, so the audited manifest is authoritative for known gaps.
    if (MISSING_GAME_FILES.has(entry.id)) return false;
    // A file:// document cannot fetch another file: the scheme is rejected.
    // The local copy is an explicit opt-in, so give the game its chance.
    if (isFileProtocol()) return true;
    try {
      const response = await fetch(launchPath, { method: 'HEAD', cache: 'no-store' });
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

    const hadFrame = loaded;
    setRestoreReady(false);
    setNotice(null);
    setErrorDismissed(false);
    setLockWaiting(false);
    setSyncStatus('idle');
    setFrameBlocked(false);
    setLoaded(false);
    setLoadFailed(false);
    setMissingSource(false);
    setRecoverySnapshotId(null);

    const open = async () => {
      if (cancelled) return;
      // Switching games remounts the iframe in the same component. Give the
      // previous document the same flush window as an explicit reload.
      if (hadFrame) await new Promise((resolve) => setTimeout(resolve, 600));
      if (cancelled) return;
      setLockWaiting(false);
      setNotice(null);
      const sync = startCloudSync(gameId, launchPath, userId, (status) => {
        if (!cancelled) setSyncStatus(status);
      }, { beforeCapture: flushActiveFrame });
      handle = sync;
      saveHandleRef.current = sync;
      // Buttons and status only appear when this game really is captured by
      // the shim; the session can exist for any /games/* path.
      setSupported(sync.supported && (!entry || attemptsAutomaticSave(saveSupportFor(entry))));
      setIframePath(sync.launchPath);
      setSyncStatus(sync.getStatus());
      registerSaveHandle?.(sync);
      await sync.restored;
      if (cancelled) return;
      // Isolation failure is the one case where opening the game could show
      // another account's progress, so the frame stays closed.
      if (!sync.canLaunch()) {
        showNotice('This account’s game storage could not be isolated. Close other tabs of this game and reload.', 'error', 0);
        return;
      }
      // A file the audited manifest already lists as missing is known before
      // any request; everything else is probed WHILE the frame starts, not
      // before it. The old order held the game back for one full round trip
      // (HEAD, no-store) on every launch, on top of the restore work.
      if (entry && MISSING_GAME_FILES.has(entry.id)) {
        setMissingSource(true);
        return;
      }
      void sourceExists().then((exists) => {
        if (!cancelled && !exists) setMissingSource(true);
      });
      if (sync.supported) await waitForStorageWorker();
      if (cancelled) return;
      setRestoreReady(true);
      // Recovery copies outlive the reset that created them, so offer the most
      // recent one after a reload as well. Unsupported backends stay silent.
      void sync.listSnapshots().then((snapshots) => {
        if (!cancelled && snapshots.ok && snapshots.data[0]) setRecoverySnapshotId(snapshots.data[0].id);
      });
    };

    if (userId && navigator.locks && entry && attemptsAutomaticSave(saveSupportFor(entry))) {
      setLockWaiting(true);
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
        if (!cancelled) {
          setLockWaiting(false);
          showNotice('Could not open this account’s game storage. Close other tabs and reload.', 'error', 0);
        }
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

  const lastStatusRef = useRef<SyncStatus>('idle');
  useEffect(() => {
    const previous = lastStatusRef.current;
    lastStatusRef.current = syncStatus;
    if (!supported) return;
    if (syncStatus === 'saved' && previous !== 'saved') showNotice('Saved to cloud', 'success', 2400);
    else if (syncStatus === 'offline' && previous !== 'offline') showNotice('Offline — progress kept on this device', 'warning', 6000);
    else if (syncStatus === 'error') setErrorDismissed(false);
  }, [syncStatus, supported, showNotice]);

  const reloadGame = async () => {
    if (busy) return;
    setBusy(true);
    try {
      // Unmount first and let the old core finish its IndexedDB flush. Mounting
      // a second core in the same tick races that flush and can erase the save.
      await flushActiveFrame();
      await releaseGameFrame();
      reloadFrame();
    } finally {
      setRestoreReady(true);
      setBusy(false);
    }
  };

  // External sites that send X-Frame-Options/CSP frame-ancestors load the
  // iframe's about:blank error path; onLoad never fires. Detect it and offer
  // the external-open fallback instead of an indefinite spinner.
  useEffect(() => {
    if (!isExternal || loaded || loadFailed) return;
    const timer = setTimeout(() => {
      setFrameBlocked(true);
    }, 8000);
    return () => clearTimeout(timer);
  }, [isExternal, loaded, loadFailed, reloadNonce]);

  /**
   * Removing the frame closes the game's own IndexedDB connections. Reset and
   * recovery delete/replace databases, so they must not run while the game
   * still holds them open or the browser reports the delete as blocked.
   */
  const releaseGameFrame = async () => {
    flushSync(() => setRestoreReady(false));
    // EmulatorJS writes a 32 KB battery file and syncs IndexedDB on unload.
    // Remounting before that completes lets the new core overwrite it.
    await new Promise((resolve) => setTimeout(resolve, 600));
  };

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

  const manualSave = async () => {
    setNotice(null);
    const result = await saveHandleRef.current?.saveNow();
    if (!result) return;
    if (!result.ok) {
      showNotice(result.error ?? 'Save failed.', 'error', 0);
      return;
    }
    if (result.uploaded) showNotice('Saved to cloud', 'success', 2400);
    else if (result.reason === 'empty') showNotice('Nothing to save yet — play a little first.', 'info');
    else showNotice('Already up to date.', 'success', 2600);
  };

  const manualRestore = async () => {
    const handle = saveHandleRef.current;
    if (busy || !handle || !window.confirm('Load cloud progress? If it differs, this device’s current save will be kept as a local backup.')) return;
    setBusy(true);
    setNotice(null);
    try {
      await releaseGameFrame();
      const result = await handle.restore();
      if (result.restored) {
        showNotice('Cloud save restored.', 'success', 3000);
        setLoaded(false);
        setLoadFailed(false);
        setReloadNonce((nonce) => nonce + 1);
      } else {
        showNotice(result.error ?? 'No cloud save found for this game yet.', result.ok ? 'info' : 'error', result.ok ? 4000 : 0);
      }
    } finally {
      setBusy(false);
      setRestoreReady(true);
    }
  };

  /**
   * Reset only this game for the signed-in account. The cloud row becomes a
   * reset marker with a new epoch, so another device cannot upload the old
   * progress over it. A recovery copy is offered when the game is capturable.
   */
  const manualReset = async () => {
    const handle = saveHandleRef.current;
    if (busy || !handle || !supported) return;
    const note = 'A recovery copy is kept for 30 days and can be restored from this player.';
    if (!window.confirm(`Reset ${title} for this account? This clears progress for this game only. ${note}`)) return;
    setBusy(true);
    setNotice(null);
    try {
      await releaseGameFrame();
      const result = await handle.reset();
      if (!result.ok) {
        showNotice(result.error ?? 'Reset failed.', 'error', 0);
        return;
      }
      setRecoverySnapshotId(result.snapshotId ?? null);
      showNotice(result.recoverable
        ? 'Game progress reset. Previous progress can be restored for 30 days.'
        : 'Game progress reset. This game starts from scratch.', 'success', 5000);
      reloadFrame();
    } finally {
      setBusy(false);
      setRestoreReady(true);
    }
  };

  const restorePrevious = async () => {
    const handle = saveHandleRef.current;
    if (busy || !handle || !recoverySnapshotId) return;
    if (!window.confirm('Restore the progress from just before this reset? The current progress for this game is replaced.')) return;
    setBusy(true);
    try {
      await releaseGameFrame();
      const result = await handle.restoreSnapshot(recoverySnapshotId);
      if (result.ok) {
        setRecoverySnapshotId(null);
        showNotice('Previous progress restored.', 'success', 3000);
        reloadFrame();
      } else {
        showNotice(result.error ?? 'Could not restore that recovery copy.', 'error', 0);
      }
    } finally {
      setBusy(false);
      setRestoreReady(true);
    }
  };

  const manualExport = async () => {
    const result = await saveHandleRef.current?.exportSave();
    if (!result) return;
    if (!result.ok || !result.json) {
      showNotice(result.error ?? 'Nothing to export yet.', 'warning', 5000);
      return;
    }
    const blob = new Blob([result.json], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${gameId ?? 'game'}-save.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    showNotice('Save file downloaded.', 'success', 3000);
  };

  const manualImport = async (file: File | undefined) => {
    if (!file) return;
    const handle = saveHandleRef.current;
    if (!handle) return;
    setBusy(true);
    try {
      // The game holds its databases open; close the frame before replacing them.
      await releaseGameFrame();
      const result = await handle.importSave(await file.text());
      if (result.ok) {
        showNotice('Save file imported and synced to the cloud.', 'success', 3000);
        reloadFrame();
      } else {
        showNotice(result.error ?? 'Import failed.', 'error', 0);
      }
    } finally {
      setBusy(false);
      setRestoreReady(true);
    }
  };

  const keepLocal = async () => {
    if (busy || !window.confirm('Replace the conflicting cloud version with this device’s progress?')) return;
    setBusy(true);
    try {
      await flushActiveFrame();
      const result = await saveHandleRef.current?.keepLocal();
      if (result) {
        if (result.ok) showNotice('This device’s progress is saved to the cloud.', 'success', 3000);
        else showNotice(result.error ?? 'Save failed.', 'error', 0);
      }
    } finally {
      setBusy(false);
    }
  };

  const exit = async () => {
    if (busy) return;
    const handle = saveHandleRef.current;
    setBusy(true);
    try {
      const result = await handle?.close();
      if (!result || result.ok || window.confirm(`${result.error} Leave the game with progress kept on this device?`)) onExit();
      else showNotice(result.error ?? 'Could not save progress.', 'error', 0);
    } finally {
      setBusy(false);
    }
  };

  // One compact indicator replaces the old opaque banner. Routine results
  // expire; only a conflict or a failure the player can act on stays put.
  const conflict = supported && syncStatus === 'conflict';
  const failure = supported && syncStatus === 'error' && !errorDismissed;
  const saving = supported && syncStatus === 'saving';
  const chipText = notice?.text ?? (conflict
    ? 'Cloud progress differs. Restore or keep this device.'
    : failure
      ? 'Cloud save failed. Progress is on this device.'
      : saving ? 'Saving…' : null);
  const chipTone: NoticeTone = notice?.tone ?? (conflict || failure ? 'error' : 'info');
  const chipBorder = chipTone === 'error'
    ? 'border-red-300/40'
    : chipTone === 'warning'
      ? 'border-amber-300/40'
      : chipTone === 'success' ? 'border-emerald-300/40' : 'border-white/20';

  const clusterButton = playerControl;
  const chipAction =
    'pointer-events-auto rounded-full bg-white/10 px-2 py-0.5 font-medium text-white transition-colors hover:bg-white/20 disabled:opacity-50';
  const isGame = entry?.kind === 'game';

  const backButton = (
    <button
      className={clusterButton}
      onClick={() => void exit()}
      disabled={busy}
      aria-label="Back to library"
      title="Back to library"
      {...anchor('launch-game')}
    >
      <ArrowLeft size={16} />
    </button>
  );

  const fullscreenButton = (
    <button
      className={clusterButton}
      onClick={toggleFullscreen}
      aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
      aria-pressed={isFullscreen}
      title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
    >
      {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
    </button>
  );

  const reloadButton = (
    <button
      className={clusterButton}
      onClick={() => void reloadGame()}
      disabled={busy}
      aria-label="Reload game"
      title="Reload"
    >
      <RefreshCw size={16} />
    </button>
  );

  const saveControls = supported ? (
    <>
      <button
        className={clusterButton}
        onClick={() => void manualSave()}
        aria-label="Save progress to cloud"
        title={tutorialStep('cloud-save')?.title ?? 'Save to Cloud'}
        {...anchor('cloud-save')}
      >
        <UploadCloud size={16} />
      </button>
      <button
        className={clusterButton}
        onClick={() => void manualRestore()}
        disabled={busy}
        aria-label="Restore progress from cloud"
        title="Restore from Cloud"
        {...anchor('save-sync')}
      >
        <DownloadCloud size={16} />
      </button>
      <button
        className={clusterButton}
        onClick={() => void manualExport()}
        disabled={busy}
        aria-label="Export this save as a file"
        title="Export save file"
      >
        <FileDown size={16} />
      </button>
      <button
        className={clusterButton}
        onClick={() => importInputRef.current?.click()}
        disabled={busy}
        aria-label="Import a save file"
        title="Import save file"
      >
        <FileUp size={16} />
      </button>
      <input
        ref={importInputRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          void manualImport(file);
        }}
      />
      {userId && (
        <button
          className={clusterButton}
          onClick={() => void manualReset()}
          disabled={busy}
          aria-label="Reset this game's progress"
          title="Reset Game"
          {...anchor('reset-game')}
        >
          <RotateCcw size={16} />
        </button>
      )}
      {recoverySnapshotId && (
        <button
          className={clusterButton}
          onClick={() => void restorePrevious()}
          disabled={busy}
          aria-label="Restore progress from before the reset"
          title="Restore Previous Progress"
          {...anchor('restore-save')}
        >
          <Undo2 size={16} />
        </button>
      )}
      {syncStatus === 'conflict' && (
        <button className={clusterButton} disabled={busy} onClick={() => void keepLocal()} title="Keep this device's progress">
          Keep This Device
        </button>
      )}
    </>
  ) : null;

  const loadingText = restoreReady
    ? `Loading ${title}…`
    : lockWaiting
      ? 'Waiting for this game in another tab. Close it there to continue.'
      : 'Preparing your save…';

  return (
    <motion.div
      ref={containerRef}
      data-game-player
      className="fixed inset-0 z-50 bg-neutral-950"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.15, ease: 'easeOut' }}
    >
      <div className="absolute inset-0">
        {!loaded && !loadFailed && !missingSource && !frameBlocked && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-neutral-950 text-neutral-400">
            <Loader2 className="animate-spin" size={28} />
            <span className="text-sm">{loadingText}</span>
          </div>
        )}
        {frameBlocked && !loaded && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-neutral-950 p-6 text-center">
            <AlertTriangle size={28} className="text-neutral-400" />
            <p className="max-w-md text-sm text-neutral-300">
              {title} is not available inside Geegle right now.
            </p>
            <div className="flex gap-2">
              <button className="btn-secondary inline-flex items-center gap-1.5" onClick={() => void retry()} disabled={busy} {...anchor('recover-error')}>
                <RefreshCw size={14} /> Retry
              </button>
              <button className="btn-secondary" onClick={() => void exit()} disabled={busy}>
                Back to library
              </button>
            </div>
          </div>
        )}
        {missingSource && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-neutral-950 p-6 text-center">
            <AlertTriangle size={28} className="text-neutral-300" />
            <p className="text-sm text-neutral-300">
              {title} is missing from this library. Its game file could not be found.
            </p>
            <div className="flex gap-2">
              <button className="btn-secondary inline-flex items-center gap-1.5" onClick={() => void retry()} disabled={busy} {...anchor('recover-error')}>
                <RefreshCw size={14} /> Retry
              </button>
              <button className="btn-secondary" onClick={() => void exit()} disabled={busy}>
                Back to library
              </button>
            </div>
          </div>
        )}
        {loadFailed && !missingSource && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-neutral-950 p-6 text-center">
            <AlertTriangle size={28} className="text-neutral-300" />
            <p className="text-sm text-neutral-300">
              {title} failed to load.
            </p>
            <div className="flex gap-2">
              <button className="btn-secondary inline-flex items-center gap-1.5" onClick={() => void retry()} disabled={busy} {...anchor('recover-error')}>
                <RefreshCw size={14} /> Retry
              </button>
              <button className="btn-secondary" onClick={() => void exit()} disabled={busy}>
                Back to library
              </button>
            </div>
          </div>
        )}
        {restoreReady && (gameId ? iframePath : url) && !missingSource && !frameBlocked && (
          <iframe
            ref={frameRef}
            key={`${iframePath ?? url}:${reloadNonce}`}
            src={resolvePublicPath(gameId ? iframePath : url) || undefined}
            referrerPolicy="no-referrer"
            title={title ?? 'Game'}
            className="h-full w-full border-0"
            onLoad={() => {
              setLoaded(true);
              attachFrameLifecycle();
              // Keyboard games listen on the frame's window; focus it after the
              // player's own overlay buttons have had their turn.
              requestAnimationFrame(() => {
                try { frameRef.current?.focus(); } catch { /* cross-origin */ }
              });
            }}
            onError={() => setLoadFailed(true)}
            allow="autoplay; fullscreen; gamepad"
          />
        )}
      </div>

      {/* Minimal chrome: EXIT top-left and FULLSCREEN top-right are the only
          persistent controls. Favourite, reload and the save-management
          controls sit in the bottom-right cluster, which opens from that
          corner's small tools target (or keyboard focus) — hovering the game
          itself never paints Geegle buttons over it. */}
      <div className="pointer-events-none absolute inset-0 z-20">
        <div className="pointer-events-auto absolute left-3 top-3 flex items-center gap-1.5">
          {backButton}
        </div>
        <div className="pointer-events-auto absolute right-3 top-3 flex items-center gap-1.5">
          {fullscreenButton}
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
            {entry && (
              <button
                className={clusterButton}
                onClick={onToggleFavorite}
                aria-label="Toggle favorite"
                aria-pressed={isFavorite}
                title="Favorite"
              >
                <Star size={16} className={isFavorite ? 'fill-neutral-100 text-neutral-100' : ''} />
              </button>
            )}
            {isGame && saveControls}
            {reloadButton}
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

      {chipText && (
        <div
          role={conflict || failure ? 'alert' : 'status'}
          aria-live={conflict || failure ? 'assertive' : 'polite'}
          className={`pointer-events-none absolute inset-x-3 bottom-3 z-10 mx-auto flex w-fit max-w-[min(26rem,calc(100vw-1.5rem))] flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-full border bg-neutral-950/35 px-3 py-1.5 text-[11px] leading-tight text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.9)] ${chipBorder}`}
        >
          {saving && !notice ? <Loader2 className="shrink-0 animate-spin" size={12} />
            : chipTone === 'success' ? <Check className="shrink-0" size={12} />
              : chipTone === 'error' || chipTone === 'warning' ? <AlertTriangle className="shrink-0" size={12} />
                : <Info className="shrink-0" size={12} />}
          <span className="min-w-0 text-center">{chipText}</span>
          {conflict && (
            <>
              <button className={chipAction} onClick={() => void manualRestore()} disabled={busy}>Restore</button>
              <button className={chipAction} onClick={() => void keepLocal()} disabled={busy}>Keep device</button>
            </>
          )}
          {failure && (
            <>
              <button className={chipAction} onClick={() => void manualSave()} disabled={busy}>Retry</button>
              <button className="pointer-events-auto rounded-full p-1 text-white/80 hover:bg-white/10 hover:text-white" aria-label="Dismiss save warning" onClick={() => setErrorDismissed(true)}>
                <X size={12} />
              </button>
            </>
          )}
        </div>
      )}

    </motion.div>
  );
}
