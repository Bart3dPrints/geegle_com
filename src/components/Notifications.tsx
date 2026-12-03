// Notification centre: live delivery, one unread counter, real destinations.

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Bell, Check, Loader2 } from 'lucide-react';
import {
  getNotificationUnread,
  loadNotificationUnread,
  loadNotifications,
  markAllNotifications,
  markNotification,
  NOTIFICATION_CATEGORIES,
  setNotificationUnread,
  watchNotificationUnread,
  watchNotifications,
  type AppNotification,
  type NotificationCategory,
} from '../lib/notifications';

const itemClass =
  'flex w-full items-start gap-2 rounded-md border border-neutral-200 p-2 text-left text-sm hover:bg-[var(--geegle-hover)] dark:border-[var(--geegle-border)]';

function relative(iso: string): string {
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return '';
  const seconds = Math.max(0, Math.round((Date.now() - time) / 1000));
  if (seconds < 60) return 'now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h`;
  if (seconds < 604_800) return `${Math.floor(seconds / 86_400)}d`;
  return new Date(iso).toLocaleDateString();
}

export function Notifications({
  userId,
  onRequestSignIn,
  onNavigate,
}: {
  userId: string | null;
  onRequestSignIn: () => void;
  onNavigate: (target: { tab: string; conversationId?: string; messageId?: string; settingsTab?: string }) => void;
}) {
  const [items, setItems] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(Boolean(userId));
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<NotificationCategory | 'all'>('all');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  // The header badge and the tab badge are the same number, owned by the
  // shared store. Deriving it from `items` made a capped page disagree with
  // the server count (the reported "3 unread, badge says 2").
  const unreadTotal = useSyncExternalStore(
    watchNotificationUnread,
    getNotificationUnread,
    getNotificationUnread,
  );
  // Only the newest request may write the list: an event refresh and the
  // 15-second timer can overlap, and the slower old response must not replace
  // a newer page.
  const refreshTicket = useRef(0);

  const refresh = useCallback(async () => {
    if (!userId) return;
    const ticket = ++refreshTicket.current;
    const result = await loadNotifications();
    if (ticket !== refreshTicket.current) return;
    if (!result.ok) {
      setError(result.error ?? 'Notifications could not be loaded.');
      setLoading(false);
      return;
    }
    setError(null);
    // The server list is authoritative. A row that was removed on the server
    // (unsent/moderated message, deleted notification) must disappear even if
    // this panel loaded it earlier; a row that lands mid-request is picked up
    // by the next event or the 15-second reconciliation. A union merge kept a
    // purged preview on screen and left the badge disagreeing with the list.
    setItems(result.data ?? []);
    setLoading(false);
    const unread = await loadNotificationUnread();
    if (ticket === refreshTicket.current) setNotificationUnread(unread);
  }, [userId]);

  useEffect(() => {
    // Invalidate a response for the previous account before clearing.
    refreshTicket.current += 1;
    setItems([]);
    setLoading(Boolean(userId));
    setError(null);
    if (userId) void refresh();
  }, [userId, refresh]);

  // One shared counter, one reconciliation timer in the notification store.
  // This panel only subscribes; it does not add its own duplicate listeners.
  useEffect(() => {
    if (!userId) return;
    return watchNotifications(userId, () => void refresh());
  }, [userId, refresh]);

  const shown = useMemo(
    () =>
      items.filter(
        (entry) =>
          (filter === 'all' || entry.category === filter) && (!unreadOnly || !entry.read),
      ),
    [items, filter, unreadOnly],
  );

  if (!userId) {
    return (
      <section aria-label="Notifications" className="mx-auto w-full max-w-md">
        <div className="card p-6 text-center">
          <h2 className="mb-1 text-base font-semibold">Notifications</h2>
          <p className="mb-4 text-sm text-[var(--geegle-muted)]">
            Sign in to see messages, invitations and account activity.
          </p>
          <button className="btn-primary" onClick={onRequestSignIn}>
            Sign in
          </button>
        </div>
      </section>
    );
  }

  const open = async (entry: AppNotification) => {
    if (!entry.read) {
      const ok = await markNotification(entry.id, true);
      if (ok) {
        setItems((current) =>
          current.map((row) => (row.id === entry.id ? { ...row, read: true } : row)),
        );
        // Re-read the server counter instead of decrementing the local one: a
        // message that lands between the mark and this line is a new unread,
        // and a decrement would swallow it (the reported "3 unread, badge 2").
        setNotificationUnread(await loadNotificationUnread());
      } else {
        setError('That notification could not be marked as read.');
      }
    }
    const link = entry.link ?? {};
    if (entry.conversationId || link.conversationId) {
      onNavigate({
        tab: 'chat',
        conversationId: entry.conversationId ?? link.conversationId,
        messageId: entry.messageId ?? link.messageId,
      });
      return;
    }
    onNavigate({
      tab: link.tab ?? 'notifications',
      settingsTab: link.settingsTab,
    });
  };

  const toggleRead = async (entry: AppNotification) => {
    if (busy === entry.id) return;
    const next = !entry.read;
    setBusy(entry.id);
    const ok = await markNotification(entry.id, next);
    setBusy(null);
    if (!ok) {
      setError('That notification could not be updated.');
      return;
    }
    setError(null);
    setItems((current) =>
      current.map((row) => (row.id === entry.id ? { ...row, read: next } : row)),
    );
    setNotificationUnread(await loadNotificationUnread());
  };

  const unreadCount = unreadTotal;

  return (
    <section aria-label="Notifications" data-tutorial="notifications" className="mx-auto w-full max-w-3xl">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto flex items-center gap-2 text-base font-semibold">
          <Bell size={16} /> Notifications
          {unreadCount > 0 && (
            <span
              className="rounded-full bg-[var(--geegle-accent)] px-1.5 text-[10px] font-semibold text-[var(--geegle-accent-ink)]"
              data-notifications-unread
            >
              {unreadCount}
            </span>
          )}
        </h2>
        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={unreadOnly}
            onChange={(event) => setUnreadOnly(event.target.checked)}
          />
          Unread only
        </label>
        <button
          className="btn-secondary px-2 py-1 text-xs"
          onClick={async () => {
            if (busy === 'all') return;
            setBusy('all');
            const ok = await markAllNotifications();
            setBusy(null);
            if (!ok) {
              setError('Notifications could not all be marked as read.');
              return;
            }
            setError(null);
            setItems((current) => current.map((row) => ({ ...row, read: true })));
            // A notification can arrive while "mark all" is in flight; the
            // authoritative count is the server's, not a forced zero.
            setNotificationUnread(await loadNotificationUnread());
          }}
          disabled={unreadCount === 0 || busy === 'all'}
          data-mark-all-read
        >
          <Check size={13} className="mr-1 inline" /> Mark all as read
        </button>
      </div>

      <div className="mb-3 flex flex-wrap gap-1">
        <button
          className={filter === 'all' ? 'chip-active' : 'chip'}
          onClick={() => setFilter('all')}
        >
          All
        </button>
        {NOTIFICATION_CATEGORIES.map((entry) => (
          <button
            key={entry.key}
            className={filter === entry.key ? 'chip-active' : 'chip'}
            onClick={() => setFilter(entry.key)}
          >
            {entry.label}
          </button>
        ))}
      </div>

      {error && <p className="mb-2 text-xs text-red-600 dark:text-red-400" role="alert">{error}</p>}

      {loading ? (
        <p className="flex items-center gap-2 text-sm text-[var(--geegle-muted)]">
          <Loader2 size={14} className="animate-spin" /> Loading notifications…
        </p>
      ) : shown.length === 0 ? (
        <p className="card p-6 text-center text-sm text-[var(--geegle-muted)]" data-empty-notifications>
          Nothing here.
        </p>
      ) : (
        <div className="space-y-1.5">
          {shown.map((entry) => (
            <div
              key={entry.id}
              className={`${itemClass} ${entry.read ? 'opacity-70' : 'border-l-2 border-l-[var(--geegle-accent)]'}`}
              data-notification={entry.id}
              data-category={entry.category}
              data-read={entry.read ? 'true' : 'false'}
            >
              <button className="min-w-0 flex-1 text-left" onClick={() => void open(entry)}>
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate font-medium">{entry.title}</span>
                  <span className="shrink-0 text-[10px] text-[var(--geegle-muted)]">
                    {relative(entry.createdAt)}
                  </span>
                </span>
                {entry.body && (
                  <span className="mt-0.5 block whitespace-pre-wrap break-words text-xs text-[var(--geegle-muted)]">
                    {entry.body}
                  </span>
                )}
                <span className="mt-1 block text-[10px] uppercase tracking-wide text-[var(--geegle-muted)]">
                  {NOTIFICATION_CATEGORIES.find((category) => category.key === entry.category)?.label}
                </span>
              </button>
              <button
                className="rounded p-1 text-[var(--geegle-muted)] hover:bg-neutral-100 disabled:opacity-50 dark:hover:bg-neutral-800"
                onClick={() => void toggleRead(entry)}
                aria-label={entry.read ? 'Mark as unread' : 'Mark as read'}
                disabled={busy === entry.id}
              >
                <Check size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
