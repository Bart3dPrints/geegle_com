// Notification centre: every notification links to its real destination.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bell, Check, Loader2 } from 'lucide-react';
import {
  loadNotifications,
  markAllNotifications,
  markNotification,
  NOTIFICATION_CATEGORIES,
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

  const refresh = useCallback(async () => {
    if (!userId) return;
    const result = await loadNotifications();
    if (!result.ok) {
      setError(result.error ?? 'Notifications could not be loaded.');
      setLoading(false);
      return;
    }
    setError(null);
    setItems(result.data ?? []);
    setLoading(false);
  }, [userId]);

  useEffect(() => {
    setItems([]);
    setLoading(Boolean(userId));
    if (userId) void refresh();
  }, [userId, refresh]);

  useEffect(() => {
    if (!userId) return;
    const timer = window.setInterval(() => void refresh(), 20_000);
    return () => window.clearInterval(timer);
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
      await markNotification(entry.id, true);
      setItems((current) =>
        current.map((row) => (row.id === entry.id ? { ...row, read: true } : row)),
      );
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
    const next = !entry.read;
    const ok = await markNotification(entry.id, next);
    if (ok) {
      setItems((current) =>
        current.map((row) => (row.id === entry.id ? { ...row, read: next } : row)),
      );
    }
  };

  return (
    <section aria-label="Notifications" data-tutorial="notifications" className="mx-auto w-full max-w-3xl">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto flex items-center gap-2 text-base font-semibold">
          <Bell size={16} /> Notifications
          {items.some((entry) => !entry.read) && (
            <span className="rounded-full bg-[var(--geegle-accent)] px-1.5 text-[10px] font-semibold text-[var(--geegle-accent-ink)]">
              {items.filter((entry) => !entry.read).length}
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
            if (await markAllNotifications()) {
              setItems((current) => current.map((row) => ({ ...row, read: true })));
            }
          }}
          disabled={!items.some((entry) => !entry.read)}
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
                className="rounded p-1 text-[var(--geegle-muted)] hover:bg-neutral-100 dark:hover:bg-neutral-800"
                onClick={() => void toggleRead(entry)}
                aria-label={entry.read ? 'Mark as unread' : 'Mark as read'}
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
