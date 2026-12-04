// Notification centre data, chat preferences and active sessions.
//
// Every read is an RPC that scopes itself to the session's account. Nothing is
// trusted from the browser: the server decides which notifications exist.

import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from './supabase';
import type { OpResult } from '../types';

export type NotificationCategory =
  | 'message'
  | 'friend_request'
  | 'group_invite'
  | 'mention'
  | 'login'
  | 'update'
  | 'feedback'
  | 'report';

export const NOTIFICATION_CATEGORIES: { key: NotificationCategory; label: string }[] = [
  { key: 'message', label: 'Messages' },
  { key: 'mention', label: 'Mentions' },
  { key: 'friend_request', label: 'Friend requests' },
  { key: 'group_invite', label: 'Group invitations' },
  { key: 'login', label: 'Sign-ins' },
  { key: 'update', label: 'Website updates' },
  { key: 'feedback', label: 'Feedback' },
  { key: 'report', label: 'Reports' },
];

export interface AppNotification {
  id: string;
  category: NotificationCategory;
  title: string;
  body: string | null;
  conversationId: string | null;
  messageId: string | null;
  link: { tab?: string; conversationId?: string; messageId?: string; settingsTab?: string } | null;
  createdAt: string;
  read: boolean;
}

export interface ChatPreferences {
  showBlockedPublic: boolean;
  showBlockedGroup: boolean;
  dnd: boolean;
  previews: boolean;
  mutedCategories: NotificationCategory[];
}

export const DEFAULT_CHAT_PREFERENCES: ChatPreferences = {
  showBlockedPublic: false,
  showBlockedGroup: false,
  dnd: false,
  previews: true,
  mutedCategories: [],
};

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object';

function unavailable<T>(): OpResult<T> {
  return { ok: false, error: 'Notifications need an account on this deployment.' };
}

const KNOWN = new Set(NOTIFICATION_CATEGORIES.map((entry) => entry.key));

export function parseNotification(value: unknown): AppNotification | null {
  if (!isObject(value)) return null;
  const id = text(value.id);
  const category = text(value.category) as NotificationCategory;
  if (!id || !KNOWN.has(category)) return null;
  return {
    id,
    category,
    title: text(value.title) || 'Notification',
    body: text(value.body) || null,
    conversationId: text(value.conversationId) || null,
    messageId: text(value.messageId) || null,
    link: isObject(value.link)
      ? (Object.fromEntries(
          Object.entries({
            tab: text(value.link.tab),
            conversationId: text(value.link.conversationId),
            messageId: text(value.link.messageId),
            settingsTab: text(value.link.settingsTab),
          }).filter(([, entry]) => entry.length > 0),
        ) as AppNotification['link'])
      : null,
    createdAt: text(value.createdAt),
    read: value.read === true,
  };
}

/** Newest first, one row per id, bounded to the page the panel shows. */
export function mergeNotifications(
  current: AppNotification[],
  incoming: AppNotification[],
  limit = 50,
): AppNotification[] {
  const byId = new Map<string, AppNotification>();
  for (const entry of [...current, ...incoming]) byId.set(entry.id, entry);
  return [...byId.values()]
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
    .slice(0, limit);
}

export async function loadNotifications(): Promise<OpResult<AppNotification[]>> {
  if (!isSupabaseConfigured) return unavailable();
  // The badge comes from the server counter, not from this page, so the list
  // only needs the page the panel renders.
  const { data, error } = await supabase.rpc('geegle_notifications', { p_limit: 50 });
  if (error) return { ok: false, error: 'Notifications could not be loaded.' };
  const rows = Array.isArray(data) ? data : [];
  return {
    ok: true,
    data: rows
      .map(parseNotification)
      .filter((entry): entry is AppNotification => Boolean(entry)),
  };
}

export async function markNotification(id: string, read: boolean): Promise<boolean> {
  if (!isSupabaseConfigured) return false;
  const { error } = await supabase.rpc('geegle_notification_mark', { p_id: id, p_read: read });
  return !error;
}

export async function markAllNotifications(): Promise<boolean> {
  if (!isSupabaseConfigured) return false;
  const { error } = await supabase.rpc('geegle_notifications_mark_all');
  return !error;
}

function isMissingFunction(error: { message?: string; code?: string }): boolean {
  if (error?.code === 'PGRST202' || error?.code === 'PGRST205') return true;
  const raw = (error?.message ?? '').toLowerCase();
  return raw.includes('schema cache') || raw.includes('could not find the function');
}

// --- unread counter -------------------------------------------------------
//
// One number, owned here: the tab badge and the notification list read the same
// store, so marking something read in either place cannot leave the other stale.

let notificationUnread = 0;
const notificationUnreadListeners = new Set<() => void>();

export function getNotificationUnread(): number {
  return notificationUnread;
}

export function setNotificationUnread(next: number): void {
  const value = Math.max(0, Math.trunc(Number.isFinite(next) ? next : 0));
  if (value === notificationUnread) return;
  notificationUnread = value;
  for (const listener of notificationUnreadListeners) listener();
}

export function watchNotificationUnread(listener: () => void): () => void {
  notificationUnreadListeners.add(listener);
  return () => {
    notificationUnreadListeners.delete(listener);
  };
}

export async function loadNotificationUnread(): Promise<number> {
  if (!isSupabaseConfigured) return 0;
  const { data, error } = await supabase.rpc('geegle_notifications_unread');
  if (!error && typeof data === 'number') return data;
  if (error && !isMissingFunction(error)) return getNotificationUnread();
  // Deployment without 0020: derive from the same list the UI shows.
  const fallback = await loadNotifications();
  if (!fallback.ok) return getNotificationUnread();
  return (fallback.data ?? []).filter((entry) => !entry.read).length;
}

/** Clears the notifications that point at a conversation the reader just opened. */
export async function markNotificationsForConversation(conversationId: string): Promise<void> {
  if (!isSupabaseConfigured || !conversationId) return;
  const { error } = await supabase.rpc('geegle_notifications_mark_conversation', {
    p_conversation: conversationId,
  });
  if (error && !isMissingFunction(error)) {
    console.error('[geegle] clearing conversation notifications failed:', error.message);
  }
}

// --- live counter reconciliation ------------------------------------------
//
// The badge is a single server number, so it is reconciled by re-reading that
// number rather than by streaming notification rows. Measured on the isolated
// stack with three accounts (docs/run10/B/realtime-probe-after.log):
//
//   * no Geegle table is in the Realtime publication any more (migration 0028),
//     so neither the application nor a malicious direct subscription can obtain
//     a private row over `postgres_changes`;
//   * the authenticated private broadcast at `geegle:notifications:<uid>` is
//     authorized per topic, and its payload is `{at, id}` only. Another account
//     is refused at join, and so is the same account naming someone else's id.
//
// The hint makes the common case immediate; the panel still reads every row
// through the RLS-scoped RPC, and the 15-second interval is the backstop for a
// dropped socket or a deployment without the hint trigger.

const SYNC_MS = 15_000;
let syncTimer: number | null = null;
let syncUser: string | null = null;
let syncDetach: (() => void) | null = null;
let notificationQueue: Promise<void> = Promise.resolve();
const notificationListeners = new Set<() => void>();

function notifyNotificationListeners(): void {
  for (const listener of notificationListeners) listener();
}

/** The badge re-reads the counter now (a message or social event just landed). */
export function refreshNotificationsNow(): void {
  if (notificationListeners.size > 0) notifyNotificationListeners();
}

let hintChannel: RealtimeChannel | null = null;

/** Stops the polling timer, the page listeners and the private hint channel. */
function stopSync(): void {
  if (syncTimer !== null) window.clearInterval(syncTimer);
  syncTimer = null;
  syncDetach?.();
  syncDetach = null;
  const channel = hintChannel;
  hintChannel = null;
  if (channel) void supabase.removeChannel(channel);
}

/**
 * An authenticated private broadcast that carries timing only.
 *
 * Migration 0028 installs a trigger that sends `{at}` to
 * `geegle:notifications:<account id>` and a `realtime.messages` policy that
 * lets an account read only its own topic. The probe shows another account,
 * and the same account naming someone else's id, are refused at join time. No
 * notification body, sender, conversation or message id travels here; the
 * panel still reads every row through the RLS-scoped RPC.
 */
function connectHintChannel(userId: string): void {
  const previous = hintChannel;
  hintChannel = null;
  if (previous) void supabase.removeChannel(previous);
  const channel = supabase.channel(`geegle:notifications:${userId}`, {
    config: { private: true },
  });
  channel.on('broadcast', { event: 'geegle_notification' }, () => {
    if (document.visibilityState === 'visible') notifyNotificationListeners();
  });
  channel.subscribe((status) => {
    // Reconcile once the private join is authorized: a notification that landed
    // between the first read and the join must not be missed.
    if (status === 'SUBSCRIBED') notifyNotificationListeners();
  });
  hintChannel = channel;
}

function connectNotifications(userId: string): void {
  notificationQueue = notificationQueue.then(async () => {
    if (syncUser === userId && syncTimer !== null) return;
    stopSync();
    syncUser = userId;
    connectHintChannel(userId);
    const resync = () => {
      if (document.visibilityState === 'visible') notifyNotificationListeners();
    };
    syncTimer = window.setInterval(resync, SYNC_MS);
    document.addEventListener('visibilitychange', resync);
    window.addEventListener('focus', resync);
    window.addEventListener('online', resync);
    syncDetach = () => {
      document.removeEventListener('visibilitychange', resync);
      window.removeEventListener('focus', resync);
      window.removeEventListener('online', resync);
    };
  });
}

export function disconnectNotifications(): void {
  notificationQueue = notificationQueue.then(async () => {
    stopSync();
    syncUser = null;
  });
}

/** Subscribes to this account's counter changes; returns an unsubscribe function. */
export function watchNotifications(userId: string | null, onChange: () => void): () => void {
  notificationListeners.add(onChange);
  if (userId) connectNotifications(userId);
  else stopSync();
  return () => {
    notificationListeners.delete(onChange);
  };
}

export async function loadChatPreferences(): Promise<ChatPreferences> {
  if (!isSupabaseConfigured) return { ...DEFAULT_CHAT_PREFERENCES };
  const { data, error } = await supabase.rpc('geegle_chat_prefs');
  if (error || !isObject(data)) return { ...DEFAULT_CHAT_PREFERENCES };
  const muted = Array.isArray(data.mutedCategories)
    ? (data.mutedCategories as unknown[]).filter(
        (entry): entry is NotificationCategory => typeof entry === 'string' && KNOWN.has(entry as NotificationCategory),
      )
    : [];
  return {
    showBlockedPublic: data.showBlockedPublic === true,
    showBlockedGroup: data.showBlockedGroup === true,
    dnd: data.dnd === true,
    previews: data.previews !== false,
    mutedCategories: muted,
  };
}

export async function saveChatPreferences(next: ChatPreferences): Promise<boolean> {
  if (!isSupabaseConfigured) return false;
  const { error } = await supabase.rpc('geegle_chat_set_prefs', {
    p_show_blocked_public: next.showBlockedPublic,
    p_show_blocked_group: next.showBlockedGroup,
    p_dnd: next.dnd,
    p_previews: next.previews,
    p_muted_categories: next.mutedCategories,
  });
  return !error;
}

// --- sessions -------------------------------------------------------------

export interface ActiveSession {
  id: string;
  createdAt: string;
  lastSeenAt: string;
  notAfter: string | null;
  userAgent: string | null;
  ip: string | null;
}

export function describeUserAgent(agent: string | null): string {
  if (!agent) return 'Unknown browser';
  const ua = agent.toLowerCase();
  const browser =
    ua.includes('edg/') ? 'Edge'
      : ua.includes('chrome/') && !ua.includes('chromium') ? 'Chrome'
        : ua.includes('firefox/') ? 'Firefox'
          : ua.includes('safari/') && !ua.includes('chrome') ? 'Safari'
            : 'Browser';
  const platform =
    ua.includes('iphone') ? 'iPhone'
      : ua.includes('ipad') ? 'iPad'
        : ua.includes('android') ? 'Android'
          : ua.includes('mac os') ? 'macOS'
            : ua.includes('windows') ? 'Windows'
              : ua.includes('linux') ? 'Linux'
                : 'device';
  return `${browser} on ${platform}`;
}

export async function loadActiveSessions(): Promise<OpResult<ActiveSession[]>> {
  if (!isSupabaseConfigured) return unavailable();
  const { data, error } = await supabase.rpc('geegle_active_sessions');
  if (error) {
    const raw = (error.message ?? '').toLowerCase();
    if (raw.includes('could not find') || raw.includes('schema cache')) {
      return { ok: true, data: [] };
    }
    return { ok: false, error: 'Sessions could not be loaded.' };
  }
  const rows = Array.isArray(data) ? data : [];
  return {
    ok: true,
    data: rows
      .map((entry) => {
        if (!isObject(entry)) return null;
        const id = text(entry.id);
        if (!id) return null;
        return {
          id,
          createdAt: text(entry.createdAt),
          lastSeenAt: text(entry.lastSeenAt),
          notAfter: text(entry.notAfter) || null,
          userAgent: text(entry.userAgent) || null,
          ip: text(entry.ip) || null,
        } as ActiveSession;
      })
      .filter((entry): entry is ActiveSession => Boolean(entry)),
  };
}
