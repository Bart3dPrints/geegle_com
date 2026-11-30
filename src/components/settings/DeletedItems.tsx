// Deleted tab: user-owned items kept for 30 days. Restoration is server-checked
// for ownership and expiry; nothing here can revive another account's item.

import { useCallback, useEffect, useState } from 'react';
import { Loader2, RotateCcw, Trash2 } from 'lucide-react';
import {
  loadDeletedItems,
  purgeDeletedItem,
  RECOVERY_LABELS,
  restoreDeletedItem,
  type DeletedItem,
} from '../../lib/recovery';

export function DeletedItems({
  userId,
  onRestored,
}: {
  userId: string | null;
  onRestored?: (item: DeletedItem) => void | Promise<void>;
}) {
  const [items, setItems] = useState<DeletedItem[]>([]);
  const [loading, setLoading] = useState(Boolean(userId));
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    const result = await loadDeletedItems();
    if (result.ok) {
      setItems(result.data ?? []);
      setError(null);
    } else {
      setError(result.error ?? 'Deleted items could not be loaded.');
    }
    setLoading(false);
  }, [userId]);

  useEffect(() => {
    setItems([]);
    if (userId) void refresh();
    else setLoading(false);
  }, [userId, refresh]);

  if (!userId) {
    return <p className="text-sm text-[var(--geegle-muted)]">Sign in to use recovery.</p>;
  }

  const restore = async (item: DeletedItem) => {
    setBusy(item.id);
    setError(null);
    const result = await restoreDeletedItem(item.id);
    if (result.ok && result.data) {
      setNotice(`${item.name} restored.`);
      await onRestored?.(result.data);
      await refresh();
    } else {
      setError(result.error ?? 'That item could not be restored.');
    }
    setBusy(null);
  };

  const purge = async (item: DeletedItem) => {
    if (!window.confirm(`Permanently delete “${item.name}”? This cannot be undone.`)) return;
    setBusy(item.id);
    if (await purgeDeletedItem(item.id)) {
      setNotice('Deleted permanently.');
      await refresh();
    } else {
      setError('That item could not be deleted.');
    }
    setBusy(null);
  };

  return (
    <section aria-labelledby="settings-deleted" data-deleted-tab>
      <h3 id="settings-deleted" className="mb-1 text-sm font-medium">Deleted</h3>
      <p className="mb-3 text-xs text-[var(--geegle-muted)]">
        Items you delete stay here for 30 days. Expired items are removed permanently.
      </p>

      {notice && <p className="mb-2 text-xs text-emerald-700 dark:text-emerald-400" role="status">{notice}</p>}
      {error && <p className="mb-2 text-xs text-red-600 dark:text-red-400" role="alert">{error}</p>}

      {loading ? (
        <p className="flex items-center gap-2 text-sm text-[var(--geegle-muted)]">
          <Loader2 size={14} className="animate-spin" /> Loading…
        </p>
      ) : items.length === 0 ? (
        <p className="card p-6 text-center text-sm text-[var(--geegle-muted)]" data-empty-deleted>
          Nothing deleted in the last 30 days.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {items.map((item) => (
            <li
              key={item.id}
              className="rounded-md border border-neutral-200 p-2 text-sm dark:border-[var(--geegle-border)]"
              data-deleted-item={item.id}
              data-item-type={item.itemType}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 truncate font-medium">{item.name}</span>
                <span className="shrink-0 text-[10px] uppercase tracking-wide text-[var(--geegle-muted)]">
                  {RECOVERY_LABELS[item.itemType]}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--geegle-muted)]">
                Deleted {new Date(item.deletedAt).toLocaleDateString()} · expires{' '}
                {new Date(item.expiresAt).toLocaleDateString()}
              </p>
              <div className="mt-1.5 flex gap-2">
                <button
                  className="btn-secondary px-2 py-1 text-xs"
                  disabled={busy === item.id}
                  onClick={() => void restore(item)}
                  data-restore={item.id}
                >
                  {busy === item.id ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}
                  Restore
                </button>
                <button
                  className="text-xs text-[var(--geegle-muted)] underline underline-offset-2 hover:text-red-600"
                  disabled={busy === item.id}
                  onClick={() => void purge(item)}
                  data-purge={item.id}
                >
                  <Trash2 size={12} className="mr-1 inline" /> Permanent delete
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
