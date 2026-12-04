import { supabase, isSupabaseConfigured, T } from './supabase';
import { adapterFor, IsolationError, type SaveSnapshot } from './saveAdapters';

export type SyncStatus = 'idle' | 'saving' | 'saved' | 'restoring' | 'restored' | 'offline' | 'error' | 'conflict' | 'unsupported';
export interface SaveResult {
  ok: boolean;
  error?: string;
  /** True only when this call wrote new progress to the cloud. A no-op
   *  success (nothing to save, or identical to the last upload) stays false so
   *  the player is never told progress was saved when it was not sent. */
  uploaded?: boolean;
  /** Why a successful call did not upload anything. */
  reason?: 'empty' | 'unchanged';
}
export interface RestoreResult extends SaveResult { restored: boolean }
export interface ResetResult extends SaveResult {
  /** A recovery copy was stored before the reset and can be restored for 30 days. */
  recoverable: boolean;
  snapshotId?: string;
}
export interface SaveSnapshotRecord {
  id: string;
  save_data: unknown;
  created_at: string;
  expires_at: string;
}
export interface SnapshotListResult extends SaveResult { data: SaveSnapshotRecord[] }

/** Hooks the player needs before a snapshot is read. Emulators write battery
 *  saves into their in-memory filesystem until asked to flush, so capture must
 *  coordinate with the live frame instead of racing it. */
export interface CloudSyncOptions {
  beforeCapture?: () => void | Promise<void>;
}

export interface CloudSaveHandle {
  restored: Promise<void>;
  close(): Promise<SaveResult>;
  dispose(): Promise<void>;
  saveNow(): Promise<SaveResult>;
  restore(): Promise<RestoreResult>;
  keepLocal(): Promise<SaveResult>;
  /** Reset only this game for this account, keeping a recoverable copy when possible. */
  reset(): Promise<ResetResult>;
  /** Recoverable copies kept for this game and account (30 days at most). */
  listSnapshots(): Promise<SnapshotListResult>;
  restoreSnapshot(id: string): Promise<RestoreResult>;
  /** Download this account's save as a JSON file; null when nothing is stored. */
  exportSave(): Promise<SaveResult & { json?: string }>;
  /** Import a previously exported save file and sync it to the cloud. */
  importSave(json: string): Promise<SaveResult>;
  getStatus(): SyncStatus;
  /** False when account isolation could not be established; launch must wait. */
  canLaunch(): boolean;
  launchPath: string;
  supported: boolean;
}

type Adapter = NonNullable<ReturnType<typeof adapterFor>>;
interface CloudRow { revision: string; epoch: string | null; save_data: unknown }
interface WriteReceipt { revision: string; epoch: string | null }
interface SaveRemote {
  read(): Promise<CloudRow | null>;
  write(snapshot: SaveSnapshot, revision: string | null, epoch: string | null): Promise<string | null>;
  /** Optional: a backend that cannot reset honestly reports reset as unsupported. */
  writeReset?(marker: unknown, revision: string | null, epoch: string | null, nextEpoch: string): Promise<WriteReceipt | null>;
  /**
   * Preferred: snapshot + tombstone in one server transaction. Returns null on
   * a clean revision conflict, so the caller can report it without guessing.
   */
  resetAtomic?(expectedRevision: string): Promise<{ revision: string; epoch: string; snapshotId?: string } | null>;
  createSnapshot?(saveData: unknown, createdAt?: string): Promise<string | null>;
  listSnapshots?(): Promise<SaveSnapshotRecord[]>;
  restoreSnapshot?(id: string, revision: string | null, epoch: string | null): Promise<WriteReceipt | null>;
}

// IndexedDB dumps (Unity IDBFS, Ruffle shared objects) are larger than plain
// key/value saves, so the limit accounts for base64-encoded binary data.
const MAX_SNAPSHOT_BYTES = 4 * 1024 * 1024;
const SYNC_INTERVAL_MS = 15_000;
const conflictMessage = 'Cloud progress changed on another device. Choose Restore from Cloud or Keep This Device.';
const resetMessage = 'This game’s progress was reset on another device. This device’s older progress was discarded.';
const resetUnavailable = 'Reset is unavailable for this game.';
const snapshotUnavailable = 'Recovery copies are unavailable until this server is upgraded. No progress was changed.';
// Isolation failures are the one condition that must stop a game from opening.
const isIsolationError = (error: unknown) => error instanceof IsolationError;
const success = { ok: true };
const describe = (error: unknown) => error instanceof Error ? error.message : 'Cloud sync failed.';

/** A reset leaves a tombstone instead of deleting the row, so a stale device
 *  can never re-create the old progress as a brand-new save. */
export function isResetMarker(data: unknown): boolean {
  return Boolean(data && typeof data === 'object' && (data as { geegleReset?: unknown }).geegleReset === true);
}

function isExpired(record: SaveSnapshotRecord, now = Date.now()): boolean {
  const expires = new Date(record.expires_at).getTime();
  return !Number.isFinite(expires) || expires <= now;
}

type RemoteError = { code?: string; message?: string };
const missingColumn = (error: RemoteError) => error.code === '42703' || error.code === 'PGRST204'
  || /column .*epoch.* does not exist|epoch.*schema cache/i.test(error.message ?? '');
const missingFunction = (error: RemoteError) => error.code === '42883' || error.code === 'PGRST202'
  || /function .* does not exist|could not find the function/i.test(error.message ?? '');
const missingRelation = (error: RemoteError) => error.code === '42P01' || error.code === 'PGRST205'
  || /relation .* does not exist|could not find the table/i.test(error.message ?? '');

function saveRemote(userId: string, gameId: string): SaveRemote {
  const identity = { user_id: userId, game_id: gameId, save_key: 'default' };
  const timeout = () => AbortSignal.timeout(10_000);
  // Migration 0018 adds `epoch`. A deployed database can legitimately lag the
  // client; revision-only saves keep working instead of turning every launch
  // into a permanent "cloud sync failed" banner. Reset stays unavailable there
  // because it must never resurrect progress without the epoch guard.
  let epochColumn = true;
  const readRow = () => supabase.from(T.saves)
    .select(epochColumn ? 'revision,epoch,save_data' : 'revision,save_data')
    .match(identity).abortSignal(timeout()).maybeSingle();
  return {
    async read() {
      let { data, error } = await readRow();
      if (error && epochColumn && missingColumn(error)) {
        epochColumn = false;
        ({ data, error } = await readRow());
      }
      if (error) throw new Error(error.message);
      const row = data as { revision: string; epoch?: string | null; save_data: unknown } | null;
      return row ? { revision: row.revision, epoch: row.epoch ?? null, save_data: row.save_data } : null;
    },
    async write(save_data, revision, epoch) {
      const write = () => {
        const table = supabase.from(T.saves);
        const query = revision === null
          ? table.insert({ ...identity, save_data })
          : table.update({ save_data }).match({ ...identity, revision, ...(epochColumn && epoch ? { epoch } : {}) });
        // A zero-row conditional update means the row moved on: it is a
        // conflict. Asking for a single object turns that into HTTP 406, so the
        // affected rows are read as a list and an empty list is a conflict
        // (PR #34).
        return query.select('revision').abortSignal(timeout());
      };
      let { data, error } = await write();
      if (error && epochColumn && missingColumn(error)) {
        epochColumn = false;
        ({ data, error } = await write());
      }
      if (error?.code === '23505' && revision === null) return null;
      if (error) throw new Error(error.message);
      return (data as { revision: string }[] | null)?.[0]?.revision ?? null;
    },
    async writeReset(marker, revision, epoch, nextEpoch) {
      if (!epochColumn) throw new Error(resetUnavailable);
      const table = supabase.from(T.saves);
      const query = revision === null
        ? table.insert({ ...identity, save_data: marker, epoch: nextEpoch })
        : table.update({ save_data: marker, epoch: nextEpoch })
          .match({ ...identity, revision, ...(epoch ? { epoch } : {}) });
      // Zero rows is a conflict, not a 406 (PR #34).
      const { data, error } = await query.select('revision,epoch').abortSignal(timeout());
      if (error?.code === '23505' && revision === null) return null;
      if (error) throw new Error(error.message);
      const row = (data as { revision: string; epoch?: string | null }[] | null)?.[0];
      return row ? { revision: row.revision, epoch: row.epoch ?? nextEpoch } : null;
    },
    async resetAtomic(expectedRevision) {
      const { data, error } = await supabase.rpc('geegle_reset_game_save', {
        p_game_id: gameId,
        p_save_key: 'default',
        p_expected_revision: expectedRevision,
      }).abortSignal(timeout()).maybeSingle();
      if (error) {
        if (/revision_conflict|save_not_found/i.test(error.message)) return null;
        if (missingFunction(error)) throw new Error(resetUnavailable);
        throw new Error(error.message);
      }
      if (!data) return null;
      const receipt = data as { revision: string; epoch: string; snapshot_id: string | null };
      return {
        revision: receipt.revision,
        epoch: receipt.epoch,
        snapshotId: receipt.snapshot_id ?? undefined,
      };
    },
    async createSnapshot(saveData) {
      // created_at/expires_at are database-authoritative; the RPC above is the
      // normal path. This fallback exists for backends without it.
      const { data, error } = await supabase.from(T.saveSnapshots)
        .insert({ ...identity, save_data: saveData, reason: 'reset' })
        .select('id').abortSignal(timeout()).maybeSingle();
      if (error && missingRelation(error)) throw new Error(snapshotUnavailable);
      if (error) throw new Error(error.message);
      return data?.id ?? null;
    },
    async listSnapshots() {
      const { data, error } = await supabase.from(T.saveSnapshots)
        .select('id,save_data,created_at,expires_at').match(identity)
        .order('created_at', { ascending: false }).limit(20).abortSignal(timeout());
      if (error && missingRelation(error)) throw new Error(snapshotUnavailable);
      if (error) throw new Error(error.message);
      // Expiry is disclosed to the player, so expired copies are hidden even
      // before the scheduled purge removes them.
      return (data ?? []).filter((row) => !isExpired(row as SaveSnapshotRecord));
    },
    async restoreSnapshot(id, revision, epoch) {
      if (!epochColumn) throw new Error(snapshotUnavailable);
      const snap = await supabase.from(T.saveSnapshots)
        .select('save_data,created_at,expires_at').match({ ...identity, id })
        .abortSignal(timeout()).maybeSingle();
      if (snap.error) throw new Error(snap.error.message);
      if (!snap.data) return null;
      if (isExpired(snap.data as SaveSnapshotRecord)) return null;
      const table = supabase.from(T.saves);
      const query = revision === null
        ? table.insert({ ...identity, save_data: snap.data.save_data })
        : table.update({ save_data: snap.data.save_data })
          .match({ ...identity, revision, ...(epoch ? { epoch } : {}) });
      // Zero rows is a conflict, not a 406 (PR #34).
      const { data, error } = await query.select('revision,epoch').abortSignal(timeout());
      if (error?.code === '23505' && revision === null) return null;
      if (error) throw new Error(error.message);
      const row = (data as { revision: string; epoch?: string | null }[] | null)?.[0];
      return row ? { revision: row.revision, epoch: row.epoch ?? null } : null;
    },
  };
}

interface Checkpoint { revision: string; epoch: string | null; digest: string | null }

export function createSaveSession(
  gameId: string,
  userId: string,
  adapter: Adapter,
  remote: SaveRemote,
  onStatus?: (s: SyncStatus) => void,
  options: CloudSyncOptions = {},
): CloudSaveHandle {
  const checkpointKey = `geegle-save-checkpoint:${gameId}:${userId}`;
  const checkpoint = (): Checkpoint | null => {
    try {
      const value = localStorage.getItem(checkpointKey);
      if (!value) return null;
      const parsed = JSON.parse(value) as Partial<Checkpoint>;
      return typeof parsed?.revision === 'string' ? { revision: parsed.revision, epoch: parsed.epoch ?? null, digest: parsed.digest ?? null } : null;
    } catch {
      return null;
    }
  };
  const digest = async (value: string | null) => value === null ? null
    : Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))))
      .map((byte) => byte.toString(16).padStart(2, '0')).join('');
  let revision: string | null = null;
  let epoch: string | null = null;
  let base: string | null = null;
  let canUpload = false;
  let status: SyncStatus = 'idle';
  let disposed = false;
  let queue: Promise<unknown> = Promise.resolve();
  let closing: Promise<SaveResult> | null = null;
  let conflictingRevision: string | null | undefined;
  const setStatus = (next: SyncStatus) => { status = next; onStatus?.(next); };
  const unavailable = () => navigator.onLine ? 'error' : 'offline';
  const serialize = (snapshot: SaveSnapshot | null) => snapshot ? JSON.stringify(snapshot) : null;
  const remember = async (remoteRevision: string | null, data: string | null, remoteEpoch: string | null) => {
    if (remoteRevision) {
      localStorage.setItem(checkpointKey, JSON.stringify({ revision: remoteRevision, epoch: remoteEpoch, digest: await digest(data) }));
    } else {
      localStorage.removeItem(checkpointKey);
    }
    revision = remoteRevision;
    epoch = remoteEpoch;
    base = data;
    canUpload = true;
    conflictingRevision = undefined;
  };
  const conflict = (remoteRevision: string | null): SaveResult => {
    canUpload = false;
    conflictingRevision = remoteRevision;
    setStatus('conflict');
    return { ok: false, error: conflictMessage };
  };
  const fail = (error: unknown): SaveResult => {
    setStatus(unavailable());
    return { ok: false, error: describe(error) };
  };
  const schedule = <T>(work: () => Promise<T>): Promise<T> => {
    const result = queue.then(work);
    queue = result.catch(() => undefined);
    return result;
  };

  interface CloudRead { revision: string | null; epoch: string | null; snapshot: SaveSnapshot | null; reset: boolean; raw: unknown }
  const read = async (): Promise<CloudRead> => {
    const row = await remote.read();
    const reset = isResetMarker(row?.save_data);
    return {
      revision: row?.revision ?? null,
      epoch: row?.epoch ?? null,
      raw: row?.save_data ?? null,
      reset,
      snapshot: row && !reset ? adapter.validate(row.save_data, userId) : null,
    };
  };

  let retryRead = false;
  let launchBlocked = false;
  const initialize = async (beforeLaunch: boolean) => {
    if (disposed) return;
    setStatus('restoring');
    try {
      // Isolation is established before the cloud read: a failed read must not
      // leave another account's local data visible to this one.
      if (beforeLaunch) await adapter.isolate(userId);
      if (disposed) return;
      const cloud = await read();
      if (disposed) return;
      const previous = checkpoint();
      const local = serialize(await adapter.capture(userId));
      // A reset tombstone, or a save written under a newer epoch, is
      // authoritative: a device that still holds pre-reset progress must adopt
      // it instead of opening a conflict. This is what stops an old device
      // from resurrecting progress the player already reset.
      const epochChanged = Boolean(previous?.epoch && cloud.epoch && previous.epoch !== cloud.epoch);
      retryRead = false;
      if (cloud.reset || epochChanged) {
        if (cloud.snapshot) await adapter.restore(userId, cloud.snapshot);
        else await adapter.clear(userId);
        await remember(cloud.revision, serialize(cloud.snapshot), cloud.epoch);
        setStatus(cloud.snapshot ? 'restored' : 'idle');
        return;
      }
      const cloudData = serialize(cloud.snapshot);
      if (!cloud.snapshot && previous && local) {
        conflict(cloud.revision);
        return;
      }
      const localUnchanged = previous && await digest(local) === previous.digest;
      if (local !== cloudData && previous?.revision !== cloud.revision) {
        if (local && !localUnchanged && (cloud.snapshot || previous)) {
          conflict(cloud.revision);
          return;
        }
        if (cloud.snapshot) {
          if (!beforeLaunch) {
            conflict(cloud.revision);
            return;
          }
          await adapter.restore(userId, cloud.snapshot);
        }
      } else if (cloud.snapshot && !local) {
        if (!beforeLaunch) {
          conflict(cloud.revision);
          return;
        }
        await adapter.restore(userId, cloud.snapshot);
      }
      await remember(cloud.revision, cloudData, cloud.epoch);
      setStatus(cloud.snapshot && (cloudData === local || !local || localUnchanged) ? 'restored' : 'idle');
    } catch (error) {
      retryRead = !navigator.onLine;
      fail(error);
      // Only an isolation failure blocks launch; a network failure leaves this
      // account's own data in place and can be retried.
      if (beforeLaunch) launchBlocked = isIsolationError(error);
    }
  };
  const restored = schedule(() => initialize(true));

  const adoptReset = async (cloud: CloudRead): Promise<SaveResult> => {
    canUpload = false;
    try {
      await adapter.clear(userId);
    } catch (error) {
      // A running game frame in this same tab holds its IndexedDB open, so the
      // database delete is blocked. The local keys are already gone and the
      // next launch clears the databases before the game opens; the reset is
      // still adopted, otherwise a stale page could keep writing old progress.
      if (!(error instanceof Error) || !/Close other tabs|blocked/i.test(error.message)) return fail(error);
    }
    try {
      await remember(cloud.revision, null, cloud.epoch);
      setStatus('idle');
    } catch (error) {
      return fail(error);
    }
    return { ok: false, error: resetMessage };
  };

  const upload = async (): Promise<SaveResult> => {
    if (disposed) return success;
    if (retryRead && navigator.onLine) await initialize(false);
    if (!canUpload) {
      return { ok: false, error: status === 'conflict' ? conflictMessage : 'Cloud restore has not succeeded. Retry Restore from Cloud before saving.' };
    }
    try {
      await options.beforeCapture?.();
      const snapshot = await adapter.capture(userId);
      if (!snapshot) return { ok: true, uploaded: false, reason: 'empty' };
      const body = JSON.stringify(snapshot);
      if (body === base) {
        if (status === 'offline' || status === 'error') setStatus(revision ? 'saved' : 'idle');
        return { ok: true, uploaded: false, reason: 'unchanged' };
      }
      if (!navigator.onLine) return fail(new Error('Offline. Your device still has its progress; sync will retry.'));
      if (new TextEncoder().encode(body).byteLength > MAX_SNAPSHOT_BYTES) {
        return fail(new Error('Save data exceeds the 4 MB limit.'));
      }
      setStatus('saving');
      const next = await remote.write(snapshot, revision, epoch);
      if (!next) {
        canUpload = false;
        const latest = await read();
        // A stale write against a reset must adopt the reset, never offer to
        // overwrite it with progress the player deliberately removed.
        if (latest.reset) return adoptReset(latest);
        if (serialize(latest.snapshot) !== body) return conflict(latest.revision);
        await remember(latest.revision, body, latest.epoch);
      } else {
        await remember(next, body, epoch);
      }
      setStatus('saved');
      return { ok: true, uploaded: true };
    } catch (error) {
      return fail(error);
    }
  };

  let pending: Promise<SaveResult> | null = null;
  const saveNow = () => {
    if (closing) return closing;
    if (!pending) pending = schedule(upload).finally(() => { pending = null; });
    return pending;
  };
  const timer = setInterval(() => { void saveNow(); }, SYNC_INTERVAL_MS);
  const close = (): Promise<SaveResult> => {
    if (!closing) {
      closing = schedule(async () => {
        // Capture again after a pending upload; the game may have saved during it.
        const result = await upload();
        if (result.ok) {
          disposed = true;
          clearInterval(timer);
        }
        return result;
      }).finally(() => { closing = null; });
    }
    return closing;
  };

  const restore = (): Promise<RestoreResult> => schedule(async () => {
    if (disposed) return { ok: false, restored: false, error: 'This game is closing.' };
    canUpload = false;
    setStatus('restoring');
    try {
      const cloud = await read();
      retryRead = false;
      if (cloud.snapshot) await adapter.restore(userId, cloud.snapshot);
      else if (cloud.reset) await adapter.clear(userId);
      await remember(cloud.revision, serialize(cloud.snapshot), cloud.epoch);
      setStatus(cloud.snapshot ? 'restored' : 'idle');
      return { ok: true, restored: Boolean(cloud.snapshot) };
    } catch (error) {
      return { ...fail(error), restored: false };
    }
  });

  const keepLocal = (): Promise<SaveResult> => schedule(async () => {
    if (disposed || status !== 'conflict' || conflictingRevision === undefined) return { ok: false, error: 'No cloud conflict to resolve.' };
    try {
      const cloud = await read();
      if (cloud.reset) return adoptReset(cloud);
      if (cloud.revision !== conflictingRevision) return conflict(cloud.revision);
      if (!(await adapter.capture(userId))) return { ok: false, error: 'No saved progress on this device.' };
      revision = cloud.revision;
      epoch = cloud.epoch;
      base = serialize(cloud.snapshot);
      canUpload = true;
      const result = await upload();
      if (!result.ok) canUpload = false;
      return result;
    } catch (error) {
      return fail(error);
    }
  });

  const reset = (): Promise<ResetResult> => schedule(async () => {
    const unavailableResult = { ok: false, recoverable: false, error: resetUnavailable };
    if (disposed) return { ok: false, recoverable: false, error: 'This game is closing.' };
    if (!remote.listSnapshots || !remote.restoreSnapshot || !adapter.clear) {
      return unavailableResult;
    }
    const resetAtomic = remote.resetAtomic;
    const writeReset = remote.writeReset;
    const createSnapshot = remote.createSnapshot;
    if (!resetAtomic && (!writeReset || !createSnapshot)) return unavailableResult;
    try {
      const cloud = await read();
      // Reset must act on the progress this session last saw. If another device
      // wrote since then, refuse instead of silently destroying its save.
      if (cloud.revision !== revision) {
        return { ok: false, recoverable: false, error: 'Cloud progress changed on another device. Reload the game and try again.' };
      }
      if (cloud.reset) {
        await adapter.clear(userId);
        await remember(cloud.revision, null, cloud.epoch);
        setStatus('idle');
        return { ok: true, recoverable: false };
      }
      if (resetAtomic && cloud.revision) {
        const receipt = await resetAtomic(cloud.revision);
        if (!receipt) {
          return { ok: false, recoverable: false, error: 'Cloud progress changed on another device. Reload the game and try again.' };
        }
        try {
          await adapter.clear(userId);
        } catch (error) {
          // The cloud reset is already committed. Local keys were removed first;
          // a running frame can block only the database delete, which the next
          // launch retries before the game opens.
          if (!(error instanceof Error) || !/Close other tabs|blocked/i.test(error.message)) throw error;
        }
        await remember(receipt.revision, null, receipt.epoch);
        setStatus('idle');
        return { ok: true, recoverable: Boolean(receipt.snapshotId), snapshotId: receipt.snapshotId };
      }
      const legacyWriteReset = writeReset;
      const legacyCreateSnapshot = createSnapshot;
      if (!legacyWriteReset || !legacyCreateSnapshot) {
        return { ok: false, recoverable: false, error: resetUnavailable };
      }
      let snapshotId: string | undefined;
      if (cloud.snapshot) {
        // Snapshot first: if the recovery copy cannot be stored, nothing is
        // reset and the existing progress stays exactly as it was.
        try {
          snapshotId = (await legacyCreateSnapshot(JSON.parse(JSON.stringify(cloud.raw)), new Date().toISOString())) ?? undefined;
        } catch (error) {
          return { ok: false, recoverable: false, error: `Could not keep a recovery copy: ${describe(error)}` };
        }
        if (!snapshotId) return { ok: false, recoverable: false, error: 'Could not keep a recovery copy, so nothing was reset.' };
      }
      const marker = { geegleReset: true, at: new Date().toISOString() };
      const written = await legacyWriteReset(marker, cloud.revision, cloud.epoch, crypto.randomUUID());
      if (!written) {
        return { ok: false, recoverable: Boolean(snapshotId), error: 'Cloud progress changed on another device. Reload the game and try again.' };
      }
      await adapter.clear(userId);
      await remember(written.revision, null, written.epoch);
      setStatus('idle');
      return { ok: true, recoverable: Boolean(snapshotId), snapshotId };
    } catch (error) {
      return { ok: false, recoverable: false, error: describe(error) };
    }
  });

  const listSnapshots = (): Promise<SnapshotListResult> => schedule(async () => {
    if (!remote.listSnapshots) return { ok: false, data: [], error: 'Recovery is unavailable for this game.' };
    try {
      const records = await remote.listSnapshots();
      const valid: SaveSnapshotRecord[] = [];
      for (const record of records) {
        if (isExpired(record) || isResetMarker(record.save_data)) continue;
        try {
          // Only copies that pass this game's and account's validation are
          // offered; a foreign or corrupted copy is never restored.
          adapter.validate(record.save_data, userId);
          valid.push(record);
        } catch {
          // Skip it rather than presenting an unrestorable copy.
        }
      }
      return { ok: true, data: valid };
    } catch (error) {
      return { ok: false, data: [], error: describe(error) };
    }
  });

  const restoreSnapshot = (id: string): Promise<RestoreResult> => schedule(async () => {
    const failed = (error: string) => ({ ok: false, restored: false, error });
    if (disposed) return failed('This game is closing.');
    if (!remote.restoreSnapshot || !remote.listSnapshots) return failed('Recovery is unavailable for this game.');
    try {
      const records = await remote.listSnapshots();
      const record = records.find((entry) => entry.id === id);
      if (!record || isExpired(record)) return failed('That recovery copy is no longer available.');
      const snapshot = adapter.validate(record.save_data, userId);
      const cloud = await read();
      const written = await remote.restoreSnapshot(id, cloud.revision, cloud.epoch);
      if (!written) return failed('Cloud progress changed on another device. Reload the game and try again.');
      await adapter.restore(userId, snapshot);
      await remember(written.revision, JSON.stringify(snapshot), written.epoch);
      setStatus('restored');
      return { ok: true, restored: true };
    } catch (error) {
      return { ...fail(error), restored: false };
    }
  });

  const exportSave = (): Promise<SaveResult & { json?: string }> => schedule(async () => {
    try {
      await options.beforeCapture?.();
      const snapshot = await adapter.capture(userId);
      if (!snapshot) return { ok: false, error: 'No saved progress on this device yet.' };
      return { ok: true, json: JSON.stringify(snapshot, null, 2) };
    } catch (error) {
      return { ok: false, error: describe(error) };
    }
  });

  const importSave = (json: string): Promise<SaveResult> => schedule(async () => {
    try {
      const snapshot = adapter.validate(JSON.parse(json), userId);
      if (!canUpload) {
        return { ok: false, error: 'Restore from the cloud (or resolve the conflict) before importing a save.' };
      }
      await adapter.restore(userId, snapshot);
      return upload();
    } catch (error) {
      return { ok: false, error: describe(error) };
    }
  });

  const dispose = () => {
    disposed = true;
    clearInterval(timer);
    return queue.then(() => undefined);
  };

  return {
    restored, close, saveNow, restore, keepLocal, reset, listSnapshots, restoreSnapshot,
    exportSave, importSave,
    getStatus: () => status, canLaunch: () => !launchBlocked,
    launchPath: adapter.launchPath(userId), supported: true, dispose,
  };
}

/**
 * Exports this account's cloud save without touching local game storage. Used
 * by the library information menu, so save management does not need a player
 * toolbar.
 */
export async function exportCloudSave(
  gameId: string,
  launchPath: string,
  userId: string | null,
): Promise<SaveResult & { json?: string }> {
  if (!userId || !isSupabaseConfigured) return { ok: false, error: 'Sign in to manage cloud saves.' };
  const adapter = adapterFor(gameId, launchPath);
  if (!adapter) return { ok: false, error: 'This game does not keep a Geegle save.' };
  try {
    const row = await saveRemote(userId, gameId).read();
    if (!row || isResetMarker(row.save_data)) {
      return { ok: false, error: 'No cloud save has been recorded for this game yet.' };
    }
    const snapshot = adapter.validate(row.save_data, userId);
    return { ok: true, json: JSON.stringify(snapshot, null, 2) };
  } catch (error) {
    return { ok: false, error: describe(error) };
  }
}

/**
 * Imports a Geegle save file into this account's cloud row. The file is
 * validated by the same adapter the player uses; local storage is untouched,
 * so a failed import can never destroy the device's progress.
 */
export async function importCloudSave(
  gameId: string,
  launchPath: string,
  userId: string | null,
  json: string,
  options: { confirmed?: boolean } = {},
): Promise<SaveResult> {
  if (!userId || !isSupabaseConfigured) return { ok: false, error: 'Sign in to manage cloud saves.' };
  const adapter = adapterFor(gameId, launchPath);
  if (!adapter) return { ok: false, error: 'This game does not keep a Geegle save.' };
  try {
    const snapshot = adapter.validate(JSON.parse(json), userId);
    const remote = saveRemote(userId, gameId);
    const row = await remote.read();
    // Never let an imported file resurrect progress the player reset. Import is
    // an explicit overwrite of the cloud row, but a tombstone is not a save.
    if (row && isResetMarker(row.save_data)) {
      return { ok: false, error: 'Cloud progress was reset. Open the game before importing a save.' };
    }
    // Import is the one menu action that overwrites a save the player cannot see.
    // Refusing until the caller has actually asked makes silence impossible: no
    // caller can replace real cloud progress by accident.
    if (row && !options.confirmed) {
      return { ok: false, error: 'Importing replaces the cloud save for this game. Confirm before importing.' };
    }
    const next = await remote.write(snapshot, row?.revision ?? null, row?.epoch ?? null);
    if (!next) return { ok: false, error: 'Cloud progress changed on another device. Reload and try again.' };
    return { ok: true, uploaded: true };
  } catch (error) {
    return { ok: false, error: describe(error) };
  }
}

/**
 * Uploads the progress currently on this device, without a player toolbar.
 *
 * This runs a real save session instead of writing straight to the row. The
 * revision in the row only protects the read→write window (milliseconds); it
 * cannot tell that *this device* is stale. Writing directly let device B, whose
 * progress had not changed since it last synced, overwrite device A's newer
 * progress with no conflict and no backup. The session compares the device
 * against its checkpoint and the cloud before it uploads, which is the same
 * rule the player follows — exactly one owner of that decision.
 */
export async function saveCloudNow(
  gameId: string,
  launchPath: string,
  userId: string | null,
): Promise<SaveResult> {
  if (!userId || !isSupabaseConfigured) return { ok: false, error: 'Sign in to manage cloud saves.' };
  const adapter = adapterFor(gameId, launchPath);
  if (!adapter) return { ok: false, error: 'This game does not keep a Geegle save.' };
  const offline: SaveResult = {
    ok: false,
    error: 'Offline. Your device still has its progress; sync will retry when you reconnect.',
  };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return offline;
  const remote = saveRemote(userId, gameId);
  try {
    // A reset tombstone is authoritative, and the session adopts one by clearing
    // this device's progress. That is right when a game launches, but a button
    // labelled "Save now" must never delete the progress it was asked to save,
    // so the menu refuses and leaves the reset to the game's own launch flow.
    const row = await remote.read();
    if (row && isResetMarker(row.save_data)) {
      return {
        ok: false,
        error: 'Cloud progress was reset. Open the game to start from a clean save — this device’s progress has not been changed.',
      };
    }
  } catch (error) {
    return { ok: false, error: describe(error) };
  }
  const session = createSaveSession(gameId, userId, adapter, remote);
  try {
    await session.restored;
    const result = await session.saveNow();
    if (!result.ok && session.getStatus() === 'conflict') {
      return {
        ok: false,
        error: 'Cloud progress changed on another device. Open the game to restore it or keep this device’s progress.',
      };
    }
    if (!result.ok && session.getStatus() === 'offline') return offline;
    return result;
  } catch (error) {
    return { ok: false, error: describe(error) };
  } finally {
    await session.dispose();
  }
}

/**
 * Restores the cloud snapshot into this device's account-scoped local storage.
 * The caller confirms first; a missing row or a reset tombstone is refused, so
 * a failed restore never clears the device's progress.
 */
export async function restoreCloudSave(
  gameId: string,
  launchPath: string,
  userId: string | null,
): Promise<RestoreResult> {
  const refused = (error: string): RestoreResult => ({ ok: false, restored: false, error });
  if (!userId || !isSupabaseConfigured) return refused('Sign in to manage cloud saves.');
  const adapter = adapterFor(gameId, launchPath);
  if (!adapter) return refused('This game does not keep a Geegle save.');
  try {
    const row = await saveRemote(userId, gameId).read();
    if (!row) return refused('No cloud save has been recorded for this game yet.');
    if (isResetMarker(row.save_data)) return refused('Cloud progress was reset; there is nothing to restore.');
    const snapshot = adapter.validate(row.save_data, userId);
    await adapter.restore(userId, snapshot);
    return { ok: true, restored: true };
  } catch (error) {
    return refused(describe(error));
  }
}

export function startCloudSync(
  gameId: string,
  launchPath: string,
  userId: string | null,
  onStatus?: (s: SyncStatus) => void,
  options: CloudSyncOptions = {},
): CloudSaveHandle {
  const adapter = adapterFor(gameId, launchPath);
  if (adapter && userId && isSupabaseConfigured) {
    return createSaveSession(gameId, userId, adapter, saveRemote(userId, gameId), onStatus, options);
  }
  const result = { ok: false, error: adapter ? 'Sign in to use cloud saves.' : 'Cloud saves are unavailable for this game.' };
  return {
    restored: Promise.resolve(), close: async () => success, saveNow: async () => result,
    restore: async () => ({ ...result, restored: false }),
    keepLocal: async () => result,
    reset: async () => ({ ...result, recoverable: false, error: adapter ? 'Sign in to reset game data.' : resetUnavailable }),
    listSnapshots: async () => ({ ...result, data: [] }),
    restoreSnapshot: async () => ({ ...result, restored: false }),
    exportSave: async () => result, importSave: async () => result,
    getStatus: () => userId ? 'unsupported' : 'idle', canLaunch: () => true,
    launchPath, supported: false, dispose: async () => {},
  };
}
