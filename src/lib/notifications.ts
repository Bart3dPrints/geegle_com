// Notification centre data, chat preferences and active sessions.
//
// Every read is an RPC that scopes itself to the session's account. Nothing is
// trusted from the browser: the server decides which notifications exist.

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

export async function loadNotifications(): Promise<OpResult<AppNotification[]>> {
  if (!isSupabaseConfigured) return unavailable();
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
