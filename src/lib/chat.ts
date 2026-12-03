// Chat: public room, direct messages, groups, forwarding, edits, unsending,
// private per-account backgrounds and live updates.
//
// Every mutation is an RPC that derives the caller from the session; the client
// never sends "who am I". Responses are untrusted input, so only the fields the
// interface uses are kept. Database failures are translated into short, honest
// messages: a deployment without the chat migration says so instead of showing
// an empty room.

import type { RealtimeChannel } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase, supabaseAnonKey, supabaseUrl } from './supabase';
import { updateSettings } from './userData';
import type { OpResult } from '../types';

export type ChatKind = 'public' | 'dm' | 'group';

export interface ChatLastMessage {
  id: string;
  authorName: string;
  body: string | null;
  unsent: boolean;
  forwarded: boolean;
  createdAt: string;
  mine: boolean;
}

export interface ChatConversation {
  id: string;
  kind: ChatKind;
  title: string;
  otherUserId: string | null;
  role: 'owner' | 'member';
  /** Pinned by this account; public chat is always first by rule. */
  pinned: boolean;
  /** Notifications for this conversation are suppressed. */
  muted: boolean;
  /** Private group icon path (never a public URL). */
  iconPath: string | null;
  /** The other member's avatar in a direct message. */
  otherAvatarPath: string | null;
  memberCount: number;
  lastActivityAt: string;
  lastMessage: ChatLastMessage | null;
  unread: number;
}

export interface ForwardPreview {
  messageId: string;
  conversationId: string | null;
  authorName: string;
  createdAt: string;
  available: boolean;
}

export interface MessageReply {
  messageId: string;
  authorName: string;
  body: string;
  createdAt: string;
  available: boolean;
}

export interface MessageReaction {
  emoji: string;
  count: number;
  mine: boolean;
}

export interface MessageReceipts {
  deliveredAt: string | null;
  seenAt: string | null;
}

export interface InvitationPayload {
  invitationId: string;
  conversationId: string;
  title: string;
  inviterName: string;
}

export interface MessageAttachment {
  /** Storage object path: <conversation id>/<random>.<ext>. Never a public URL. */
  path: string;
  mime: string;
  bytes: number;
  width: number;
  height: number;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  kind: 'text' | 'group_invite' | 'image';
  attachment: MessageAttachment | null;
  payload: InvitationPayload | null;
  body: string | null;
  createdAt: string;
  editedAt: string | null;
  unsent: boolean;
  /** Removed by a moderator; the text is gone for everyone. */
  moderated: boolean;
  authorId: string | null;
  authorName: string;
  authorUsername: string | null;
  authorAvatarPath: string | null;
  mine: boolean;
  forwarded: ForwardPreview | null;
  replyTo: MessageReply | null;
  reactions: MessageReaction[];
  pinned: boolean;
  saved: boolean;
  receipts: MessageReceipts | null;
}

export interface SavedMessage {
  messageId: string;
  conversationId: string;
  conversationKind: ChatKind;
  conversationTitle: string;
  authorName: string;
  body: string;
  createdAt: string;
}

export interface GroupInvitation {
  invitationId: string;
  conversationId: string;
  title: string;
  inviterName: string;
  messageId: string | null;
  createdAt: string;
  expiresAt: string;
}

export interface PinnedMessage {
  messageId: string;
  authorName: string;
  body: string;
  createdAt: string;
}

export interface TypingUser {
  userId: string;
  name: string;
}

export interface ChatMember {
  userId: string;
  username: string;
  role: 'owner' | 'member';
}

export type BackgroundKind = 'default' | 'solid' | 'color' | 'image';

export interface ChatBackground {
  kind: BackgroundKind;
  color: string | null;
  imagePath: string | null;
  overlay: number;
}

export const DEFAULT_BACKGROUND: ChatBackground = {
  kind: 'default',
  color: null,
  imagePath: null,
  overlay: 0,
};

export const SOLID_PRESETS = [
  '#1f2937',
  '#3b0764',
  '#0c4a6e',
  '#14532d',
  '#7c2d12',
  '#4c0519',
];

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const nullableText = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 ? value : null;

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object';
}

const KINDS: ChatKind[] = ['public', 'dm', 'group'];

export function parseConversation(value: unknown): ChatConversation | null {
  if (!isObject(value)) return null;
  const id = text(value.id);
  const kind = text(value.kind) as ChatKind;
  if (!id || !KINDS.includes(kind)) return null;
  const last = isObject(value.lastMessage) ? value.lastMessage : null;
  return {
    id,
    kind,
    title: text(value.title) || 'Conversation',
    otherUserId: nullableText(value.otherUserId),
    role: text(value.role) === 'owner' ? 'owner' : 'member',
    pinned: value.pinned === true,
    muted: value.muted === true,
    iconPath: nullableText(value.iconPath),
    otherAvatarPath: nullableText(value.otherAvatarPath),
    memberCount: num(value.memberCount),
    lastActivityAt: text(value.lastActivityAt),
    lastMessage: last
      ? {
          id: text(last.id),
          authorName: text(last.authorName) || 'Unknown',
          body: nullableText(last.body),
          unsent: last.unsent === true,
          forwarded: last.forwarded === true,
          createdAt: text(last.createdAt),
          mine: last.mine === true,
        }
      : null,
    unread: num(value.unread),
  };
}

export function parseConversations(value: unknown): ChatConversation[] {
  if (!Array.isArray(value)) return [];
  return value.map(parseConversation).filter((entry): entry is ChatConversation => Boolean(entry));
}

export function parseMessage(value: unknown): ChatMessage | null {
  if (!isObject(value)) return null;
  const id = text(value.id);
  const conversationId = text(value.conversationId);
  if (!id || !conversationId) return null;
  const forwarded = isObject(value.forwarded) ? value.forwarded : null;
  const reply = isObject(value.replyTo) ? value.replyTo : null;
  const receipts = isObject(value.receipts) ? value.receipts : null;
  const payload = isObject(value.payload) ? value.payload : null;
  const attachment = isObject(value.attachment) ? value.attachment : null;
  const attachmentPath = attachment ? text(attachment.path) : '';
  return {
    id,
    conversationId,
    kind:
      value.kind === 'group_invite' ? 'group_invite' : value.kind === 'image' ? 'image' : 'text',
    attachment:
      attachment && attachmentPath && text(attachment.mime).startsWith('image/')
        ? {
            path: attachmentPath,
            mime: text(attachment.mime),
            bytes: Math.max(0, num(attachment.bytes)),
            width: Math.max(0, num(attachment.width)),
            height: Math.max(0, num(attachment.height)),
          }
        : null,
    payload: payload && text(payload.invitationId)
      ? {
          invitationId: text(payload.invitationId),
          conversationId: text(payload.conversationId),
          title: text(payload.title) || 'Group',
          inviterName: text(payload.inviterName) || 'Someone',
        }
      : null,
    body: nullableText(value.body),
    createdAt: text(value.createdAt),
    editedAt: nullableText(value.editedAt),
    unsent: value.unsent === true,
    moderated: value.moderated === true,
    authorId: nullableText(value.authorId),
    authorName: text(value.authorName) || 'Deleted account',
    authorUsername: nullableText(value.authorUsername),
    authorAvatarPath: nullableText(value.authorAvatarPath),
    mine: value.mine === true,
    // An unavailable reply/forward must not carry identity or text, even if a
    // server bug sends them: the client drops everything but the flag.
    replyTo: reply
      ? reply.available === true
        ? {
            messageId: text(reply.messageId),
            authorName: text(reply.authorName) || 'Unknown',
            body: text(reply.body),
            createdAt: text(reply.createdAt),
            available: true,
          }
        : { messageId: '', authorName: 'Unknown', body: '', createdAt: '', available: false }
      : null,
    reactions: Array.isArray(value.reactions)
      ? value.reactions
          .map((entry) => {
            if (!isObject(entry)) return null;
            const emoji = text(entry.emoji);
            if (!emoji) return null;
            return {
              emoji,
              count: Math.max(0, num(entry.count)),
              mine: entry.mine === true,
            };
          })
          .filter((entry): entry is MessageReaction => Boolean(entry))
      : [],
    pinned: value.pinned === true,
    saved: value.saved === true,
    receipts: receipts
      ? {
          deliveredAt: nullableText(receipts.deliveredAt),
          seenAt: nullableText(receipts.seenAt),
        }
      : null,
    forwarded: forwarded
      ? forwarded.available === true
        ? {
            messageId: text(forwarded.messageId),
            conversationId: nullableText(forwarded.conversationId),
            authorName: text(forwarded.authorName) || 'Unknown',
            createdAt: text(forwarded.createdAt),
            available: true,
          }
        : { messageId: '', conversationId: null, authorName: 'Unknown', createdAt: '', available: false }
      : null,
  };
}

/** The thread and the pagination key both order by (created_at, id). */
export function compareMessages(a: ChatMessage, b: ChatMessage): number {
  return a.createdAt === b.createdAt
    ? a.id.localeCompare(b.id)
    : a.createdAt.localeCompare(b.createdAt);
}

export function parseMessages(value: unknown): ChatMessage[] {
  if (!Array.isArray(value)) return [];
  return value
    .map(parseMessage)
    .filter((entry): entry is ChatMessage => Boolean(entry))
    // The database returns newest first; the thread reads oldest first.
    .sort(compareMessages);
}

export function parseBackground(value: unknown): ChatBackground {
  if (!isObject(value)) return { ...DEFAULT_BACKGROUND };
  const kind = text(value.kind) as BackgroundKind;
  if (!['default', 'solid', 'color', 'image'].includes(kind)) return { ...DEFAULT_BACKGROUND };
  return {
    kind,
    color: nullableText(value.color),
    imagePath: nullableText(value.imagePath),
    overlay: Math.min(Math.max(num(value.overlay), 0), 90),
  };
}

const CHAT_ERRORS: Record<string, string> = {
  not_authenticated: 'Sign in to chat.',
  rate_limited: 'You are sending messages too quickly. Wait a moment.',
  invalid_target: 'That account cannot be used here.',
  not_friends: 'Direct messages need an accepted friend.',
  blocked: 'That account cannot be contacted.',
  conversation_not_found: 'That conversation is no longer available.',
  message_not_found: 'That message is no longer available.',
  message_empty: 'Write something first.',
  message_too_long: 'That message is too long (4,000 characters).',
  message_unsent: 'That message was unsent.',
  not_author: 'You can only change your own messages.',
  title_required: 'Give the group a name.',
  title_too_long: 'Keep the group name under 60 characters.',
  owner_only: 'Only the group owner can do that.',
  not_a_group: 'That is not a group.',
  not_a_member: 'You are not in that group.',
  group_full: 'That group is full (25 members).',
  forward_not_allowed: 'That message cannot be forwarded there.',
  not_a_dm: 'Backgrounds are only available in direct messages.',
  invalid_color: 'Use a hex colour such as #1f2937.',
  invalid_image: 'That image could not be used.',
  invalid_background: 'That background is not supported.',
  reason_required: 'Describe the problem first.',
  not_pinnable: 'The public room is always first and cannot be pinned.',
  forward_not_editable: 'A forwarded message cannot be edited.',
  muted: 'A moderator has paused your public chat. You can still use direct messages.',
  not_moderator: 'That tool is only available to moderators.',
  not_public: 'Only public messages can be removed.',
  report_not_found: 'That report was already handled.',
  duplicate: 'That request is already pending.',
  social_restricted: 'Social features are paused for this account. Games and saves still work.',
  edit_window_expired: 'Messages can only be edited within one hour.',
  reply_unavailable: 'That message can no longer be replied to.',
  message_expired: 'Public messages expire after 72 hours.',
  invitation_not_found: 'That invitation is no longer available.',
  invitation_revoked: 'That invitation was withdrawn.',
  invalid_emoji: 'That reaction is not supported.',
  invalid_service: 'Choose a server to report.',
  not_manager: 'That tool is only available to authorized accounts.',
  images_not_allowed: 'Pictures can only be sent in direct and group chats.',
  attachment_type_not_allowed: 'Choose a PNG, JPEG or WebP picture.',
  attachment_too_large: 'That picture is too large (8 MB maximum).',
  attachment_invalid: 'That picture could not be attached.',
  attachment_missing: 'The upload did not finish. Try sending it again.',
};

/** A deployment whose database has not been migrated reports it plainly. */
function missingSchema(raw: string, code: string): boolean {
  return (
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    /schema cache/i.test(raw) ||
    /Could not find the (table|function)/i.test(raw)
  );
}

function failure(error: { message?: string; code?: string } | null): string {
  const raw = (error?.message ?? '').trim();
  const code = error?.code ?? '';
  if (missingSchema(raw, code)) {
    return 'Chat is not available on this deployment yet. Try again later.';
  }
  if (code === '42501' || /permission denied/i.test(raw)) {
    return 'You do not have access to that.';
  }
  return CHAT_ERRORS[raw] ?? (raw || 'Something went wrong.');
}

function unavailable<T>(): OpResult<T> {
  return { ok: false, error: 'Chat needs an account on this deployment.' };
}

async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<OpResult<T>> {
  if (!isSupabaseConfigured) return unavailable<T>();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) return { ok: false, error: failure(error) };
  return { ok: true, data: data as T };
}

/**
 * Public chat is the lobby: it is always the first entry, even when a private
 * conversation is newer, unread or pinned. The database orders the same way
 * from migration 0016 onward; this keeps deployments on the older schema
 * correct without a manual rearrangement feature.
 */
export function sortConversations(conversations: ChatConversation[]): ChatConversation[] {
  return conversations
    .filter((conversation, index, all) => all.findIndex((other) => other.id === conversation.id) === index)
    .sort((a, b) => Number(b.kind === 'public') - Number(a.kind === 'public'));
}

export async function loadConversations(): Promise<OpResult<ChatConversation[]>> {
  const result = await call<unknown>('geegle_chat_overview');
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true, data: sortConversations(parseConversations(result.data)) };
}

export async function loadMessages(
  conversationId: string,
  before?: { createdAt: string; id: string } | null,
  limit = 30,
): Promise<OpResult<ChatMessage[]>> {
  const result = await call<unknown>('geegle_chat_messages', {
    p_conversation: conversationId,
    p_before: before?.createdAt ?? null,
    p_before_id: before?.id ?? null,
    p_limit: limit,
  });
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true, data: parseMessages(result.data) };
}

/**
 * Merges a freshly fetched newest page into an already loaded thread.
 *
 * Rows older than the fetched window are kept (the reader may have paged back),
 * rows inside the window that the server no longer returns are removed (an
 * unsent or moderated message must not survive), and fresh rows replace their
 * older copies. Replacing the whole array with the newest 30 silently deleted
 * every earlier page on each reconciliation.
 */
export function mergeMessageWindow(
  current: ChatMessage[],
  fresh: ChatMessage[],
  completeHistory = false,
): ChatMessage[] {
  if (fresh.length === 0) return [];
  const freshIds = new Set(fresh.map((message) => message.id));
  const oldest = fresh[0];
  // A partial window keeps anything older that was not fetched. A complete
  // history (the server returned its last page) is authoritative: any current
  // row absent from it was removed, including the last loaded row.
  const kept = completeHistory
    ? []
    : current.filter(
        (message) => !freshIds.has(message.id) && compareMessages(message, oldest) < 0,
      );
  const merged = [...kept, ...fresh];
  merged.sort(compareMessages);
  return merged;
}

export const openDirectMessage = (userId: string) =>
  call<{ conversationId: string }>('geegle_chat_open_dm', { p_other: userId });

export const createGroup = (title: string) =>
  call<{ conversationId: string }>('geegle_chat_create_group', { p_title: title });

export const renameGroup = (conversationId: string, title: string) =>
  call<{ status: string }>('geegle_chat_rename_group', { p_conversation: conversationId, p_title: title });

export const inviteToGroup = (conversationId: string, userId: string) =>
  call<{ status: string }>('geegle_chat_invite', { p_conversation: conversationId, p_user: userId });

export const leaveGroup = (conversationId: string) =>
  call<{ status: string }>('geegle_chat_leave_group', { p_conversation: conversationId });

export const transferOwnership = (conversationId: string, userId: string) =>
  call<{ status: string }>('geegle_chat_transfer_ownership', {
    p_conversation: conversationId,
    p_user: userId,
  });

/**
 * A database that predates migration 0016 exposes `geegle_chat_send(uuid, text)`. PostgREST
 * cannot match the newer three-argument call, so it answers PGRST202 naming `p_reply_to`.
 * Detecting that exact shape lets a plain message still send instead of failing the room.
 */
export function isLegacySendSignature(
  error: { message?: string; code?: string } | null | undefined,
): boolean {
  // Only PostgREST's "function not in the schema cache" answer is a real
  // signature mismatch. Permission, policy and validation errors must never be
  // retried: doing so would duplicate a send or hide a security failure.
  if (error?.code !== 'PGRST202') return false;
  const raw = error?.message ?? '';
  return /geegle_chat_send/i.test(raw) && /p_reply_to/i.test(raw);
}

/**
 * A legacy retry is safe only when the caller did not ask for a reply: the old
 * signature has no place for p_reply_to, so retrying a reply would either drop
 * the link or (worse) send a second, unattached message.
 */
export function legacySendRetryIsSafe(replyTo: string | null): boolean {
  return replyTo === null;
}

export async function sendMessage(
  conversationId: string,
  body: string,
  replyTo: string | null = null,
): Promise<OpResult<{ messageId: string }>> {
  if (!isSupabaseConfigured) return unavailable<{ messageId: string }>();
  const { data, error } = await supabase.rpc('geegle_chat_send', {
    p_conversation: conversationId,
    p_body: body,
    p_reply_to: replyTo,
  });
  if (!error) return { ok: true, data: data as { messageId: string } };

  // Backward compatibility: a database that predates the reply argument can
  // still accept a plain message. When the caller asked for a reply there is no
  // compatible call: retrying without p_reply_to would silently discard the
  // reply link, so report the incompatibility instead.
  if (isLegacySendSignature(error)) {
    if (!legacySendRetryIsSafe(replyTo)) {
      return {
        ok: false,
        error: 'Replies need the newer chat schema on this deployment.',
      };
    }
    const legacy = await supabase.rpc('geegle_chat_send', {
      p_conversation: conversationId,
      p_body: body,
    });
    if (!legacy.error) return { ok: true, data: legacy.data as { messageId: string } };
    return { ok: false, error: failure(legacy.error) };
  }

  return { ok: false, error: failure(error) };
}

export const reactToMessage = (messageId: string, emoji: string) =>
  call<{ added: boolean; emoji: string }>('geegle_chat_react', { p_message: messageId, p_emoji: emoji });

export const pinMessage = (messageId: string, pinned: boolean) =>
  call<{ pinned: boolean }>('geegle_chat_pin_message', { p_message: messageId, p_pinned: pinned });

export const saveMessage = (messageId: string, saved: boolean) =>
  call<{ saved: boolean }>('geegle_save_message', { p_message: messageId, p_saved: saved });

export const acknowledgeMessages = (conversationId: string, seen: boolean) =>
  call<{ acknowledged: number }>('geegle_chat_acknowledge', {
    p_conversation: conversationId,
    p_seen: seen,
  });

export const markConversationUnread = (conversationId: string) =>
  call<{ status: string }>('geegle_chat_mark_unread', { p_conversation: conversationId });

export const muteConversation = (conversationId: string, muted: boolean) =>
  call<{ muted: boolean }>('geegle_chat_set_muted', {
    p_conversation: conversationId,
    p_muted: muted,
  });

export const setTyping = (conversationId: string, typing: boolean) =>
  call<{ typing: boolean }>('geegle_chat_set_typing', {
    p_conversation: conversationId,
    p_typing: typing,
  });

export async function loadTyping(conversationId: string): Promise<TypingUser[]> {
  const result = await call<unknown>('geegle_chat_typing', { p_conversation: conversationId });
  if (!result.ok || !Array.isArray(result.data)) return [];
  return result.data
    .map((entry) => {
      if (!isObject(entry)) return null;
      const userId = text(entry.userId);
      if (!userId) return null;
      return { userId, name: text(entry.name) || 'Someone' };
    })
    .filter((entry): entry is TypingUser => Boolean(entry));
}

export async function loadSavedMessages(): Promise<OpResult<SavedMessage[]>> {
  const result = await call<unknown>('geegle_saved_messages');
  if (!result.ok) return { ok: false, error: result.error };
  const rows = Array.isArray(result.data) ? result.data : [];
  return {
    ok: true,
    data: rows
      .map((entry) => {
        if (!isObject(entry)) return null;
        const messageId = text(entry.messageId);
        const conversationId = text(entry.conversationId);
        if (!messageId || !conversationId) return null;
        const kind = text(entry.conversationKind) as ChatKind;
        return {
          messageId,
          conversationId,
          conversationKind: KINDS.includes(kind) ? kind : 'dm',
          conversationTitle: text(entry.conversationTitle) || 'Conversation',
          authorName: text(entry.authorName) || 'Unknown',
          body: text(entry.body),
          createdAt: text(entry.createdAt),
        } as SavedMessage;
      })
      .filter((entry): entry is SavedMessage => Boolean(entry)),
  };
}

export async function loadPinnedMessages(conversationId: string): Promise<PinnedMessage[]> {
  const result = await call<unknown>('geegle_chat_pinned_messages', { p_conversation: conversationId });
  if (!result.ok || !Array.isArray(result.data)) return [];
  return result.data
    .map((entry) => {
      if (!isObject(entry)) return null;
      const messageId = text(entry.messageId);
      if (!messageId) return null;
      return {
        messageId,
        authorName: text(entry.authorName) || 'Unknown',
        body: text(entry.body),
        createdAt: text(entry.createdAt),
      };
    })
    .filter((entry): entry is PinnedMessage => Boolean(entry));
}

export async function loadGroupInvitations(): Promise<GroupInvitation[]> {
  const result = await call<unknown>('geegle_group_invitations');
  if (!result.ok || !Array.isArray(result.data)) return [];
  return result.data
    .map((entry) => {
      if (!isObject(entry)) return null;
      const invitationId = text(entry.invitationId);
      const conversationId = text(entry.conversationId);
      if (!invitationId || !conversationId) return null;
      return {
        invitationId,
        conversationId,
        title: text(entry.title) || 'Group',
        inviterName: text(entry.inviterName) || 'Someone',
        messageId: nullableText(entry.messageId),
        createdAt: text(entry.createdAt),
        expiresAt: text(entry.expiresAt),
      };
    })
    .filter((entry): entry is GroupInvitation => Boolean(entry));
}

export const respondToInvitation = (invitationId: string, accept: boolean) =>
  call<{ status: string; conversationId?: string }>('geegle_group_invitation_respond', {
    p_invitation: invitationId,
    p_accept: accept,
  });

export const editMessage = (messageId: string, body: string) =>
  call<{ status: string }>('geegle_chat_edit', { p_message: messageId, p_body: body });

export const unsendMessage = (messageId: string) =>
  call<{ status: string }>('geegle_chat_unsend', { p_message: messageId });

export const hideMessage = (messageId: string) =>
  call<{ status: string }>('geegle_chat_hide', { p_message: messageId });

export const reportMessage = (messageId: string, reason: string) =>
  call<{ status: string }>('geegle_chat_report', { p_message: messageId, p_reason: reason });

export const markRead = (conversationId: string) =>
  call<{ status: string }>('geegle_chat_mark_read', { p_conversation: conversationId });

export const forwardMessage = (messageId: string, conversationId: string) =>
  call<{ messageId: string }>('geegle_chat_forward', {
    p_message: messageId,
    p_conversation: conversationId,
  });

export async function loadMembers(conversationId: string): Promise<OpResult<ChatMember[]>> {
  const result = await call<unknown>('geegle_chat_members', { p_conversation: conversationId });
  if (!result.ok) return { ok: false, error: result.error };
  const rows = Array.isArray(result.data) ? result.data : [];
  return {
    ok: true,
    data: rows
      .map((entry) => {
        if (!isObject(entry)) return null;
        const userId = text(entry.userId);
        const username = text(entry.username);
        if (!userId || !username) return null;
        return { userId, username, role: text(entry.role) === 'owner' ? 'owner' : 'member' } as ChatMember;
      })
      .filter((entry): entry is ChatMember => Boolean(entry)),
  };
}

export async function loadBackground(conversationId: string): Promise<OpResult<ChatBackground>> {
  const result = await call<unknown>('geegle_chat_background', { p_conversation: conversationId });
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true, data: parseBackground(result.data) };
}

export async function saveBackground(
  conversationId: string,
  background: ChatBackground,
): Promise<OpResult<ChatBackground>> {
  const result = await call<unknown>('geegle_chat_set_background', {
    p_conversation: conversationId,
    p_kind: background.kind,
    p_color: background.color,
    p_image_path: background.imagePath,
    p_overlay: background.overlay,
  });
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true, data: parseBackground(result.data) };
}

// --- live updates ---------------------------------------------------------
//
// One channel per account for the whole app, owned here rather than by a
// component: React mounts effects twice in development, and two channels on
// one topic fight each other. RLS decides which rows each account receives.

let chatChannel: RealtimeChannel | null = null;
let chatChannelUser: string | null = null;
let chatQueue: Promise<void> = Promise.resolve();
const chatListeners = new Set<(change?: ChatChange) => void>();

/** A refresh hint from the shared channel. Never used as trusted content. */
export interface ChatChange {
  table?: string;
  eventType?: string;
  row?: { id?: string; unsent_at?: string | null; moderated_at?: string | null } | null;
}

function hint(payload: { table?: string; eventType?: string; new?: unknown; old?: unknown }): ChatChange {
  const row = (payload.new ?? payload.old) as ChatChange['row'];
  return {
    table: payload.table,
    eventType: payload.eventType,
    row: row && typeof row === 'object' ? row : null,
  };
}

function notifyChat(change: ChatChange = {}) {
  for (const listener of chatListeners) listener(change);
}

function connectChat(userId: string) {
  chatQueue = chatQueue.then(async () => {
    if (chatChannelUser === userId && chatChannel) return;
    const previous = chatChannel;
    chatChannel = null;
    if (previous) await supabase.removeChannel(previous);
    chatChannelUser = userId;
    const channel = supabase
      .channel(`geegle:chat:${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'geegle_messages' }, (payload) => notifyChat(hint(payload)))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'geegle_conversations' }, (payload) => notifyChat(hint(payload)))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'geegle_conversation_members' }, (payload) => notifyChat(hint(payload)))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'geegle_message_reactions' }, (payload) => notifyChat(hint(payload)))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'geegle_message_receipts' }, (payload) => notifyChat(hint(payload)))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'geegle_typing' }, (payload) => notifyChat(hint(payload)));
    chatChannel = channel;
    // Reconcile after (re)subscribe: a message that landed between the initial
    // read and the live subscription was lost, and a reconnect has the same
    // gap. Without this the open thread and the conversation list stay behind
    // until the next unrelated event.
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') notifyChat({ eventType: 'SUBSCRIBED' });
    });
  });
  return chatQueue;
}

/** Subscribes to chat changes; returns an unsubscribe function. */
export function watchChat(userId: string | null, onChange: (change?: ChatChange) => void): () => void {
  chatListeners.add(onChange);
  if (userId && isSupabaseConfigured) void connectChat(userId);
  return () => {
    chatListeners.delete(onChange);
  };
}

// --- DM background images -------------------------------------------------

export const BACKGROUND_BUCKET = 'geegle-chat-backgrounds';
const MAX_SOURCE_BYTES = 15 * 1024 * 1024;
const TARGET_MAX_DIMENSION = 1600;
const TARGET_QUALITY = 0.85;
const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

async function decode(file: File): Promise<{ width: number; height: number; draw: (canvas: HTMLCanvasElement) => void; close: () => void }> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    return {
      width: bitmap.width,
      height: bitmap.height,
      draw: (canvas) => canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height),
      close: () => bitmap.close(),
    };
  }
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('invalid_image'));
      element.src = url;
    });
    return {
      width: image.naturalWidth,
      height: image.naturalHeight,
      draw: (canvas) => canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height),
      close: () => undefined,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Validates, downscales and re-encodes a background picture in the browser, so
 * the upload is small and can never carry an unexpected format.
 */
export async function prepareBackgroundImage(
  file: File,
): Promise<{ ok: boolean; blob?: Blob; error?: string }> {
  if (!ALLOWED_TYPES.includes(file.type)) {
    return { ok: false, error: 'Choose a PNG, JPEG or WebP image.' };
  }
  if (file.size > MAX_SOURCE_BYTES) {
    return { ok: false, error: 'That image is too large (15 MB maximum).' };
  }
  try {
    const source = await decode(file);
    const scale = Math.min(1, TARGET_MAX_DIMENSION / Math.max(source.width, source.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(source.width * scale));
    canvas.height = Math.max(1, Math.round(source.height * scale));
    source.draw(canvas);
    source.close();
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/jpeg', TARGET_QUALITY);
    });
    if (!blob) return { ok: false, error: 'That image could not be processed.' };
    if (blob.size > 3 * 1024 * 1024) {
      return { ok: false, error: 'That image is still too large after resizing.' };
    }
    return { ok: true, blob };
  } catch {
    return { ok: false, error: 'That image could not be read.' };
  }
}

export async function uploadBackgroundImage(
  conversationId: string,
  userId: string,
  blob: Blob,
): Promise<OpResult<string>> {
  if (!isSupabaseConfigured) return unavailable<string>();
  const path = `${userId}/${conversationId}/${Date.now()}.jpg`;
  const { error } = await supabase.storage
    .from(BACKGROUND_BUCKET)
    .upload(path, blob, { contentType: 'image/jpeg', upsert: true });
  if (error) {
    const raw = (error.message ?? '').toLowerCase();
    if (raw.includes('bucket') || raw.includes('not found')) {
      return { ok: false, error: 'Image backgrounds are not available on this deployment yet.' };
    }
    if (raw.includes('policy') || raw.includes('unauthorized') || raw.includes('row-level')) {
      return { ok: false, error: 'That picture could not be saved for your account.' };
    }
    return { ok: false, error: 'That picture could not be uploaded.' };
  }
  return { ok: true, data: path };
}

/** A short-lived signed link; the bucket itself is private. */
export async function backgroundImageUrl(path: string): Promise<string | null> {
  if (!isSupabaseConfigured) return null;
  const { data, error } = await supabase.storage
    .from(BACKGROUND_BUCKET)
    .createSignedUrl(path, 60 * 60);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

/** Removes one of this account's own background pictures. */
export async function deleteBackgroundImage(path: string, userId: string): Promise<void> {
  if (!isSupabaseConfigured) return;
  if (!path.startsWith(`${userId}/`)) return;
  await supabase.storage.from(BACKGROUND_BUCKET).remove([path]);
}

// --- group icons ----------------------------------------------------------

export const GROUP_ICON_BUCKET = 'geegle-group-icons';

/** Reuses the avatar pipeline's square JPEG output for a group icon. */
export async function prepareGroupIcon(
  file: File,
): Promise<{ ok: boolean; blob?: Blob; error?: string }> {
  if (!ALLOWED_TYPES.includes(file.type)) {
    return { ok: false, error: 'Choose a PNG, JPEG or WebP image.' };
  }
  if (file.size > 15 * 1024 * 1024) {
    return { ok: false, error: 'That image is too large (15 MB maximum).' };
  }
  try {
    const bitmap = await createImageBitmap(file);
    const side = Math.min(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const context = canvas.getContext('2d');
    if (!context) return { ok: false, error: 'That image could not be processed.' };
    context.drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      256,
      256,
    );
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/jpeg', 0.9);
    });
    return blob ? { ok: true, blob } : { ok: false, error: 'That image could not be processed.' };
  } catch {
    return { ok: false, error: 'That image could not be read.' };
  }
}

export async function uploadGroupIcon(
  conversationId: string,
  blob: Blob,
): Promise<OpResult<string>> {
  if (!isSupabaseConfigured) return unavailable<string>();
  const path = `${conversationId}/${Date.now()}.jpg`;
  const { error } = await supabase.storage
    .from(GROUP_ICON_BUCKET)
    .upload(path, blob, { contentType: 'image/jpeg', upsert: true });
  if (error) return { ok: false, error: 'That group icon could not be uploaded.' };
  const saved = await call<{ iconPath: string | null }>('geegle_chat_set_icon', {
    p_conversation: conversationId,
    p_path: path,
  });
  if (!saved.ok) return { ok: false, error: saved.error };
  return { ok: true, data: path };
}

export async function groupIconUrl(path: string): Promise<string | null> {
  if (!isSupabaseConfigured) return null;
  const { data, error } = await supabase.storage
    .from(GROUP_ICON_BUCKET)
    .createSignedUrl(path, 60 * 60);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

// --- message pictures ------------------------------------------------------

/** Private bucket: there is no public URL, only short-lived signed links. */
export const ATTACHMENT_BUCKET = 'geegle-chat-attachments';
export const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
const MAX_ATTACHMENT_SOURCE_BYTES = 20 * 1024 * 1024;
const ATTACHMENT_MAX_DIMENSION = 1600;
const ATTACHMENT_QUALITY = 0.85;

export interface PreparedAttachment {
  blob: Blob;
  width: number;
  height: number;
  mime: string;
  bytes: number;
}

/**
 * Validates and re-encodes a picture before it is uploaded. Re-encoding keeps
 * the upload small and drops camera metadata (EXIF/GPS) that a client could
 * otherwise publish to everyone in the conversation.
 */
export async function prepareAttachment(
  file: File,
): Promise<{ ok: boolean; attachment?: PreparedAttachment; error?: string }> {
  if (!ALLOWED_TYPES.includes(file.type)) {
    return { ok: false, error: 'Choose a PNG, JPEG or WebP picture.' };
  }
  if (file.size > MAX_ATTACHMENT_SOURCE_BYTES) {
    return { ok: false, error: 'That picture is too large (20 MB maximum).' };
  }
  try {
    const source = await decode(file);
    const scale = Math.min(
      1,
      ATTACHMENT_MAX_DIMENSION / Math.max(source.width, source.height),
    );
    const width = Math.max(1, Math.round(source.width * scale));
    const height = Math.max(1, Math.round(source.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return { ok: false, error: 'That picture could not be processed.' };
    // A white base keeps transparent PNGs readable once encoded as JPEG.
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    source.draw(canvas);
    source.close();
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, 'image/jpeg', ATTACHMENT_QUALITY);
    });
    if (!blob) return { ok: false, error: 'That picture could not be processed.' };
    if (blob.size > MAX_ATTACHMENT_BYTES) {
      return { ok: false, error: 'That picture is still too large after resizing.' };
    }
    return {
      ok: true,
      attachment: { blob, width, height, mime: 'image/jpeg', bytes: blob.size },
    };
  } catch {
    return { ok: false, error: 'That picture could not be read.' };
  }
}

/**
 * Uploads through the storage REST endpoint instead of the client library so
 * the composer can show real progress and cancel a stalled upload.
 */
export async function uploadAttachment(
  conversationId: string,
  attachment: PreparedAttachment,
  options: { onProgress?: (percent: number) => void; signal?: AbortSignal } = {},
): Promise<OpResult<string>> {
  if (!isSupabaseConfigured) return unavailable<string>();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { ok: false, error: 'Sign in to send pictures.' };

  const path = `${conversationId}/${crypto.randomUUID()}.jpg`;
  const endpoint = `${supabaseUrl}/storage/v1/object/${ATTACHMENT_BUCKET}/${path}`;
  return new Promise((resolve) => {
    const request = new XMLHttpRequest();
    let settled = false;
    const finish = (result: OpResult<string>) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    request.open('POST', endpoint, true);
    request.setRequestHeader('authorization', `Bearer ${token}`);
    request.setRequestHeader('apikey', supabaseAnonKey);
    request.setRequestHeader('content-type', attachment.mime);
    request.setRequestHeader('cache-control', '3600');
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        options.onProgress?.(Math.min(100, Math.round((event.loaded / event.total) * 100)));
      }
    };
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        options.onProgress?.(100);
        finish({ ok: true, data: path });
        return;
      }
      const raw = `${request.responseText ?? ''}`.toLowerCase();
      if (request.status === 413 || raw.includes('maximum')) {
        finish({ ok: false, error: 'That picture is too large (8 MB maximum).' });
      } else if (request.status === 415 || raw.includes('mime')) {
        finish({ ok: false, error: 'Choose a PNG, JPEG or WebP picture.' });
      } else if (request.status === 401 || request.status === 403) {
        finish({ ok: false, error: 'That picture could not be saved for your account.' });
      } else if (request.status === 404) {
        finish({ ok: false, error: 'Pictures are not available on this deployment yet.' });
      } else {
        finish({ ok: false, error: 'That picture could not be uploaded.' });
      }
    };
    request.onerror = () => finish({ ok: false, error: 'That picture could not be uploaded.' });
    request.onabort = () => finish({ ok: false, error: 'Upload cancelled.' });
    if (options.signal) {
      if (options.signal.aborted) {
        finish({ ok: false, error: 'Upload cancelled.' });
        return;
      }
      options.signal.addEventListener('abort', () => request.abort(), { once: true });
    }
    request.send(attachment.blob);
  });
}

/** Attaches an already-uploaded picture to a new message. */
export async function sendImageMessage(
  conversationId: string,
  attachment: PreparedAttachment & { path: string },
  caption = '',
  replyTo: string | null = null,
): Promise<OpResult<{ messageId: string }>> {
  if (!isSupabaseConfigured) return unavailable<{ messageId: string }>();
  const { data, error } = await supabase.rpc('geegle_chat_send_image', {
    p_conversation: conversationId,
    p_path: attachment.path,
    p_mime: attachment.mime,
    p_bytes: attachment.bytes,
    p_width: attachment.width,
    p_height: attachment.height,
    p_caption: caption.trim() || null,
    p_reply_to: replyTo,
  });
  if (error) return { ok: false, error: failure(error) };
  return { ok: true, data: data as { messageId: string } };
}

// Signed links are short-lived and shared across renders of the same picture.
const attachmentUrls = new Map<string, { url: string; expires: number }>();

export async function attachmentUrl(path: string): Promise<string | null> {
  if (!isSupabaseConfigured) return null;
  const cached = attachmentUrls.get(path);
  if (cached && cached.expires > Date.now() + 60_000) return cached.url;
  const { data, error } = await supabase.storage
    .from(ATTACHMENT_BUCKET)
    .createSignedUrl(path, 60 * 60);
  if (error || !data?.signedUrl) return null;
  attachmentUrls.set(path, { url: data.signedUrl, expires: Date.now() + 55 * 60_000 });
  return data.signedUrl;
}

/** Drops an upload that was cancelled or never attached to a message. */
export async function discardAttachment(path: string): Promise<void> {
  if (!isSupabaseConfigured) return;
  attachmentUrls.delete(path);
  await supabase.storage.from(ATTACHMENT_BUCKET).remove([path]);
}

export interface PendingAttachmentRelease {
  path: string;
  messageId: string | null;
  conversationId: string | null;
  attempts: number;
  lastError: string | null;
  /** Set while the release is waiting for its next bounded retry. */
  nextAttemptAt: string | null;
}

/** Records that one stored picture still owes a release. Idempotent. */
export async function queueAttachmentRelease(path: string): Promise<void> {
  if (!isSupabaseConfigured) return;
  await call<unknown>('geegle_queue_attachment_release', { p_path: path });
}

/**
 * Reports the outcome of one release attempt. Idempotent in both directions.
 *
 * With an error the server records the failure and its bounded backoff. Without
 * one the server does NOT take the claim on trust: it reads storage.objects and
 * reports `released` only when the object is verifiably gone. The answer is the
 * verified status, so the client never shows a release the server could not
 * confirm.
 */
export async function completeAttachmentRelease(
  path: string,
  error?: string,
): Promise<'released' | 'pending' | 'unknown'> {
  if (!isSupabaseConfigured) return 'pending';
  const result = await call<{ status?: unknown }>(
    'geegle_complete_attachment_release',
    { p_path: path, p_error: error ?? null },
  );
  if (!result.ok) return 'pending';
  const status = text(result.data?.status);
  if (status === 'released') return 'released';
  if (status === 'unknown') return 'unknown';
  return 'pending';
}

/** Everything this account (or a manager) still owes a release for. */
export async function pendingAttachmentReleases(): Promise<PendingAttachmentRelease[]> {
  if (!isSupabaseConfigured) return [];
  const result = await call<unknown>('geegle_pending_attachment_releases');
  if (!result.ok) return [];
  const rows = Array.isArray(result.data) ? result.data : [];
  return rows
    .map((entry) => {
      if (!isObject(entry)) return null;
      const path = text(entry.path);
      if (!path) return null;
      return {
        path,
        messageId: nullableText(entry.messageId),
        conversationId: nullableText(entry.conversationId),
        attempts: Number(entry.attempts ?? 0),
        lastError: nullableText(entry.lastError),
        nextAttemptAt: nullableText(entry.nextAttemptAt),
      };
    })
    .filter((entry): entry is PendingAttachmentRelease => Boolean(entry));
}

// One release per page and object at a time: a retry loop, a reconnect and a
// manual unsend must not race each other into duplicate deletes.
const releasing = new Map<string, Promise<'released' | 'pending'>>();

/**
 * Releases one stored picture and records the outcome.
 *
 * The privileged path is the `release-attachment` edge function, which
 * authorizes the caller server-side and deletes with a key the browser never
 * sees. When the function is not deployed the Storage API is used directly:
 * the storage policy still decides, so an uploader and a manager can delete and
 * nobody else can. Either way the object is actually removed, and a failure is
 * recorded as pending so the next sign-in retries it rather than pretending it
 * worked.
 */
export async function releaseAttachment(path: string): Promise<'released' | 'pending'> {
  if (!isSupabaseConfigured) return 'pending';
  const inFlight = releasing.get(path);
  if (inFlight) return inFlight;

  const work = (async (): Promise<'released' | 'pending'> => {
    attachmentUrls.delete(path);

    let serverAttempted = false;
    let serverReleased = false;
    try {
      const { data, error } = await supabase.functions.invoke('release-attachment', {
        body: { path },
      });
      serverAttempted = true;
      serverReleased =
        !error &&
        isObject(data) &&
        (data as { released?: unknown }).released === true;
    } catch {
      // A missing function or an offline runtime falls through to the Storage
      // API. Nothing is claimed released on this branch alone.
      serverAttempted = false;
    }

    if (serverReleased) return 'released';
    // The function answered `pending`: it either recorded the retry itself or
    // refused the path. Do not loop against it from here.
    if (serverAttempted) return 'pending';

    // Direct Storage API delete: server-enforced by the bucket policy. The
    // outcome is verified server-side by completeAttachmentRelease; a 2xx delete
    // response alone is never reported to the reader as proof.
    const { error } = await supabase.storage.from(ATTACHMENT_BUCKET).remove([path]);
    if (!error) {
      const verified = await completeAttachmentRelease(path);
      return verified === 'released' ? 'released' : 'pending';
    }

    await completeAttachmentRelease(path, error.message || 'release_failed');
    return 'pending';
  })();

  releasing.set(path, work);
  try {
    return await work;
  } finally {
    releasing.delete(path);
  }
}

/**
 * Resumes every release this account still owes. Called after sign-in and when
 * the chat opens, so an interrupted unsend (closed tab, dropped connection,
 * failed delete) finishes on the next visit instead of leaving an orphan and a
 * live signed link behind. Returns how many were settled.
 */
export async function retryPendingAttachmentReleases(): Promise<number> {
  const pending = await pendingAttachmentReleases();
  let released = 0;
  for (const entry of pending) {
    if (entry.attempts >= 20) continue;
    if ((await releaseAttachment(entry.path)) === 'released') released += 1;
  }
  return released;
}

/** Moderator removal of another account's message (authorized server-side). */
export async function managerUnsendMessage(
  messageId: string,
  reason?: string,
): Promise<{ status: string; attachmentPath: string | null }> {
  const result = await call<{ status?: unknown; attachmentPath?: unknown }>(
    'geegle_manager_unsend_message',
    { p_message: messageId, p_reason: reason ?? null },
  );
  if (!result.ok) throw new Error(result.error);
  return {
    status: text(result.data?.status) || 'moderated',
    attachmentPath: nullableText(result.data?.attachmentPath),
  };
}

// --- presentation helpers --------------------------------------------------

/** Local wall-clock time for one message. */
export function messageTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

/** A stable local calendar key, e.g. 2026-11-28, for day separators. */
export function dayKey(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** "Today", "Yesterday" or a written date for a day separator. */
export function dayLabel(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const today = dayKey(now.toISOString());
  const key = dayKey(iso);
  if (key === today) return 'Today';
  const yesterday = new Date(now.getTime() - 86_400_000);
  if (key === dayKey(yesterday.toISOString())) return 'Yesterday';
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * A same-day pause this long is treated as a new conversational section, so a
 * time separator is shown even though the calendar day has not changed. Kept
 * here as the single testable rule instead of a number in the JSX.
 */
export const SEPARATOR_INACTIVITY_MS = 30 * 60 * 1000;

export type MessageSeparator = { kind: 'date' | 'time'; label: string } | null;

/**
 * The separator to render before `currentIso`, given the previous message.
 * Date changes always separate; a same-day gap of at least the inactivity
 * threshold separates by time. Invalid timestamps never produce a separator.
 */
export function messageSeparator(
  previousIso: string | null,
  currentIso: string,
  now = new Date(),
): MessageSeparator {
  const current = new Date(currentIso).getTime();
  if (Number.isNaN(current)) return null;
  if (!previousIso) return { kind: 'date', label: dayLabel(currentIso, now) };
  const previous = new Date(previousIso).getTime();
  if (Number.isNaN(previous)) return null;
  if (dayKey(previousIso) !== dayKey(currentIso)) {
    return { kind: 'date', label: dayLabel(currentIso, now) };
  }
  if (current - previous >= SEPARATOR_INACTIVITY_MS) {
    return { kind: 'time', label: messageTime(currentIso) };
  }
  return null;
}

/** Short "3m", "2h", "4d" stamp for the conversation list. */
export function relativeStamp(iso: string, now = Date.now()): string {
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return '';
  const seconds = Math.max(0, Math.round((now - time) / 1000));
  if (seconds < 60) return 'now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h`;
  if (seconds < 604_800) return `${Math.floor(seconds / 86_400)}d`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

// --- conversation list width ----------------------------------------------
//
// The resizable sidebar is an account preference, so it follows the user to
// another device. The local cache is written first (instant, offline-safe) and
// the account copy is best-effort: a failed sync never loses the local width.

export const CHAT_SIDEBAR_KEY = 'geegle-chat-sidebar-width';
export const CHAT_SIDEBAR_MIN = 200;
export const CHAT_SIDEBAR_MAX = 420;
export const CHAT_SIDEBAR_DEFAULT = 256;

export function clampChatSidebarWidth(value: unknown): number {
  const width = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(width)) return CHAT_SIDEBAR_DEFAULT;
  return Math.min(CHAT_SIDEBAR_MAX, Math.max(CHAT_SIDEBAR_MIN, Math.round(width)));
}

export function readChatSidebarWidth(): number {
  try {
    const raw = localStorage.getItem(CHAT_SIDEBAR_KEY);
    return raw ? clampChatSidebarWidth(raw) : CHAT_SIDEBAR_DEFAULT;
  } catch {
    return CHAT_SIDEBAR_DEFAULT;
  }
}

export async function loadChatSidebarWidth(userId: string | null): Promise<number> {
  const local = readChatSidebarWidth();
  if (!userId || !isSupabaseConfigured) return local;
  try {
    const { data, error } = await supabase
      .from('geegle_user_settings')
      .select('settings')
      .eq('id', userId)
      .maybeSingle();
    if (error || !data) return local;
    const settings = data.settings;
    const remote = settings && typeof settings === 'object'
      ? (settings as Record<string, unknown>).chatSidebarWidth
      : null;
    return typeof remote === 'number' || typeof remote === 'string'
      ? clampChatSidebarWidth(remote)
      : local;
  } catch {
    return local;
  }
}

export async function saveChatSidebarWidth(userId: string | null, value: number): Promise<boolean> {
  const width = clampChatSidebarWidth(value);
  try {
    localStorage.setItem(CHAT_SIDEBAR_KEY, String(width));
  } catch {
    /* local storage may be unavailable; the account copy is still attempted */
  }
  if (!userId || !isSupabaseConfigured) return true;
  try {
    // The shared conditional write retries if another tab changed settings at
    // the same moment, so resizing the chat cannot erase a theme or preference.
    const result = await updateSettings(userId, (settings) => ({ ...settings, chatSidebarWidth: width }));
    return result.ok;
  } catch {
    return false;
  }
}

// --- unread summary -------------------------------------------------------
//
// The Chat tab badge is derived from the same conversation list the sidebar
// shows, so it cannot drift from it. Public chat contributes a dot; private
// and group conversations contribute a combined count capped at 99+.

export interface ChatUnreadSummary {
  publicUnread: number;
  privateUnread: number;
}

const EMPTY_UNREAD: ChatUnreadSummary = { publicUnread: 0, privateUnread: 0 };

let unreadSummary: ChatUnreadSummary = EMPTY_UNREAD;
const unreadListeners = new Set<() => void>();

export function summarizeUnread(conversations: ChatConversation[]): ChatUnreadSummary {
  let publicUnread = 0;
  let privateUnread = 0;
  for (const conversation of conversations) {
    const unread = Math.max(0, conversation.unread);
    if (conversation.kind === 'public') publicUnread += unread;
    else privateUnread += unread;
  }
  return { publicUnread, privateUnread };
}

export function setUnreadSummary(next: ChatUnreadSummary): void {
  if (next.publicUnread === unreadSummary.publicUnread && next.privateUnread === unreadSummary.privateUnread) {
    return;
  }
  unreadSummary = next;
  for (const listener of unreadListeners) listener();
}

export function getUnreadSummary(): ChatUnreadSummary {
  return unreadSummary;
}

export function watchUnreadSummary(listener: () => void): () => void {
  unreadListeners.add(listener);
  return () => {
    unreadListeners.delete(listener);
  };
}

/** `99+` is the only cap; the stored number stays exact. */
export function unreadBadge(count: number): string | null {
  if (count <= 0) return null;
  return count > 99 ? '99+' : String(count);
}

// --- pins -----------------------------------------------------------------

export const setPinned = (conversationId: string, pinned: boolean) =>
  call<{ pinned: boolean }>('geegle_chat_set_pinned', {
    p_conversation: conversationId,
    p_pinned: pinned,
  });

// --- moderation -----------------------------------------------------------
//
// Moderator status is never inferred from the client: the database answers
// whether this account holds the grant, and every action re-checks it.

export interface ModerationReport {
  reportId: string;
  reason: string;
  createdAt: string;
  reporter: string;
  kind: ChatKind;
  conversationTitle: string;
  messageId: string;
  authorName: string;
  /** Only ever populated for public messages. */
  authorId: string | null;
  /** Only ever populated for public messages. */
  body: string | null;
  alreadyRemoved: boolean;
}

export interface ModerationAction {
  id: string;
  action: string;
  moderator: string;
  targetUser: string | null;
  targetMessage: string | null;
  reportId: string | null;
  reason: string | null;
  createdAt: string;
}

export async function amModerator(): Promise<boolean> {
  if (!isSupabaseConfigured) return false;
  const { data, error } = await supabase.rpc('geegle_is_moderator');
  return !error && data === true;
}

/**
 * Whether this account holds the manager grant. Asked of the database with the
 * account's own session; the interface never infers it. The server re-checks it
 * on every privileged action, so hiding a control is ergonomics, not security.
 */
export async function amManager(): Promise<boolean> {
  if (!isSupabaseConfigured) return false;
  const { data, error } = await supabase.rpc('geegle_is_manager');
  return !error && data === true;
}

export async function loadModerationQueue(): Promise<OpResult<ModerationReport[]>> {
  const result = await call<unknown>('geegle_mod_queue');
  if (!result.ok) return { ok: false, error: result.error };
  const rows = Array.isArray(result.data) ? result.data : [];
  return {
    ok: true,
    data: rows
      .map((entry) => {
        if (!isObject(entry)) return null;
        const kind = text(entry.kind) as ChatKind;
        if (!KINDS.includes(kind)) return null;
        const reportId = text(entry.reportId);
        const messageId = text(entry.messageId);
        if (!reportId || !messageId) return null;
        return {
          reportId,
          messageId,
          kind,
          reason: text(entry.reason),
          createdAt: text(entry.createdAt),
          reporter: text(entry.reporter) || 'Unknown',
          conversationTitle: text(entry.conversationTitle) || 'Conversation',
          authorName: text(entry.authorName) || 'Deleted account',
          authorId: nullableText(entry.authorId),
          body: nullableText(entry.body),
          alreadyRemoved: entry.alreadyRemoved === true,
        } as ModerationReport;
      })
      .filter((entry): entry is ModerationReport => Boolean(entry)),
  };
}

export const removeMessageAsModerator = (messageId: string, reason: string, reportId: string | null) =>
  call<{ status: string }>('geegle_mod_remove_message', {
    p_message: messageId,
    p_reason: reason,
    p_report: reportId,
  });

export const muteUserAsModerator = (userId: string, minutes: number, reason: string) =>
  call<{ until: string }>('geegle_mod_mute', {
    p_user: userId,
    p_minutes: minutes,
    p_reason: reason,
  });

export const resolveReportAsModerator = (reportId: string, resolution: 'removed' | 'dismissed') =>
  call<{ status: string }>('geegle_mod_resolve_report', {
    p_report: reportId,
    p_resolution: resolution,
  });

export async function loadModerationHistory(): Promise<OpResult<ModerationAction[]>> {
  const result = await call<unknown>('geegle_mod_history');
  if (!result.ok) return { ok: false, error: result.error };
  const rows = Array.isArray(result.data) ? result.data : [];
  return {
    ok: true,
    data: rows
      .map((entry) => {
        if (!isObject(entry)) return null;
        const id = text(entry.id);
        if (!id) return null;
        return {
          id,
          action: text(entry.action),
          moderator: text(entry.moderator) || 'Unknown',
          targetUser: nullableText(entry.targetUser),
          targetMessage: nullableText(entry.targetMessage),
          reportId: nullableText(entry.reportId),
          reason: nullableText(entry.reason),
          createdAt: text(entry.createdAt),
        } as ModerationAction;
      })
      .filter((entry): entry is ModerationAction => Boolean(entry)),
  };
}
