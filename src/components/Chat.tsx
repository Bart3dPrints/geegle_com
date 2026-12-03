// Chat: the public room, direct messages and groups in one compact surface.
//
// Everything a person can do is decided by the database: the three-dot menu
// only offers actions the server will accept, and the server refuses the rest
// even if the client asks. Guests are asked to sign in; nothing private is
// fetched until an account exists.

import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import {
  ArrowDown,
  ArrowLeft,
  Bell,
  Bookmark,
  BookmarkCheck,
  Check,
  CheckCheck,
  Copy,
  Forward,
  ImagePlus,
  Loader2,
  MessageSquare,
  MoreVertical,
  Palette,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Reply,
  Search,
  Send,
  Shield,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  acknowledgeMessages,
  amManager,
  amModerator,
  attachmentUrl,
  discardAttachment,
  releaseAttachment,
  retryPendingAttachmentReleases,
  prepareAttachment,
  sendImageMessage,
  uploadAttachment,
  backgroundImageUrl,
  createGroup,
  clampChatSidebarWidth,
  editMessage,
  managerUnsendMessage,
  forwardMessage,
  groupIconUrl,
  hideMessage,
  inviteToGroup,
  leaveGroup,
  loadBackground,
  loadGroupInvitations,
  loadMembers,
  loadModerationHistory,
  loadModerationQueue,
  loadConversations,
  loadMessages,
  compareMessages,
  mergeMessageWindow,
  loadPinnedMessages,
  loadSavedMessages,
  loadTyping,
  loadChatSidebarWidth,
  markConversationUnread,
  markRead,
  messageSeparator,
  messageTime,
  muteConversation,
  pinMessage,
  prepareGroupIcon,
  readChatSidebarWidth,
  reactToMessage,
  respondToInvitation,
  saveChatSidebarWidth,
  saveMessage,
  sendMessage,
  setTyping,
  setUnreadSummary,
  summarizeUnread,
  openDirectMessage,
  relativeStamp,
  muteUserAsModerator,
  removeMessageAsModerator,
  renameGroup,
  reportMessage,
  resolveReportAsModerator,
  setPinned as setConversationPinned,
  sortConversations,
  transferOwnership,
  unreadBadge,
  unsendMessage,
  uploadGroupIcon,
  watchChat,
  type ChatBackground,
  type ChatConversation,
  type ChatMessage,
  type GroupInvitation,
  type ModerationAction,
  type ModerationReport,
  type PinnedMessage,
  type PreparedAttachment,
  type SavedMessage,
  type TypingUser,
  DEFAULT_BACKGROUND,
} from '../lib/chat';
import { ChatAmbient, readThemeAmbient, useConversationAmbient } from '../theme/Ambient';
import { loadSocial, type SocialFriend } from '../lib/friends';
import { ChatBackgroundEditor } from './chat/ChatBackgroundEditor';
import { ForwardDialog } from './chat/ForwardDialog';
import { GameArt } from './GameArt';
import { Avatar } from './Avatar';
import { ProfileView } from './ProfileView';
import { parseSharedCollectionMessage, parseSharedGame } from '../lib/gameShare';
import {
  loadNotificationUnread,
  markNotificationsForConversation,
  setNotificationUnread,
} from '../lib/notifications';

/**
 * A shared game or collection renders as a real card with its artwork and name.
 * Clicking it opens the exact game (the shell listens for these events) so the
 * message never depends on a brittle URL. */
function SharedMessage({ body }: { body: string }) {
  const game = parseSharedGame(body);
  if (game) {
    return (
      <button
        type="button"
        data-shared-game={game.gameId}
        className="mt-1 flex w-full items-center gap-2 rounded border border-[var(--geegle-border)] bg-[var(--geegle-card)] p-1.5 text-left text-[var(--geegle-text)]"
        onClick={() => window.dispatchEvent(new CustomEvent('geegle:open-game', { detail: game.gameId }))}
      >
        <span className="flex h-10 w-16 shrink-0 items-center justify-center overflow-hidden rounded bg-neutral-200">
          <GameArt game={{ id: game.gameId, title: game.title, path: '', categories: [], kind: 'game' }} className="h-full w-full" />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium">{game.title}</span>
          <span className="block text-[11px] text-[var(--geegle-muted)]">Play game</span>
        </span>
      </button>
    );
  }
  const collection = parseSharedCollectionMessage(body);
  if (collection) {
    return (
      <button
        type="button"
        data-shared-collection={collection.collectionId}
        className="mt-1 flex w-full items-center gap-2 rounded border border-[var(--geegle-border)] bg-[var(--geegle-card)] p-2 text-left text-[var(--geegle-text)]"
        onClick={() => window.dispatchEvent(new CustomEvent('geegle:open-collection', { detail: collection.collectionId }))}
      >
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium">{collection.name}</span>
          <span className="block text-[11px] text-[var(--geegle-muted)]">Shared collection</span>
        </span>
      </button>
    );
  }
  return <span className="whitespace-pre-wrap">{body}</span>;
}


const iconButton =
  'rounded-md p-1.5 text-[var(--geegle-muted)] hover:bg-neutral-100 hover:text-neutral-800 disabled:opacity-40 dark:hover:bg-neutral-800 dark:hover:text-neutral-100';
const smallButton =
  'rounded-md border border-neutral-300 px-2 py-1 text-xs text-neutral-700 hover:bg-neutral-100 disabled:opacity-50 dark:border-[var(--geegle-border)] dark:text-neutral-200 dark:hover:bg-neutral-800';
const menuItem =
  'flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs hover:bg-neutral-100 dark:hover:bg-neutral-800';

const REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🎉'];

function kindLabel(conversation: ChatConversation): string {
  if (conversation.kind === 'public') return 'Public room';
  if (conversation.kind === 'group') return `${conversation.memberCount} members`;
  return 'Direct message';
}

interface PendingMessage {
  tempId: string;
  body: string;
  replyTo: ChatMessage | null;
  error: string | null;
}

function ForwardEmbed({
  message,
  onOpen,
  mine,
}: {
  message: ChatMessage;
  onOpen: () => void;
  mine?: boolean;
}) {
  const forwarded = message.forwarded;
  if (!forwarded) return null;
  const when = forwarded.createdAt ? messageTime(forwarded.createdAt) : '';
  return (
    <div
      data-forwarded={forwarded.available ? forwarded.messageId : 'unavailable'}
      className={`mb-1 rounded border-l-2 px-2 py-1 text-[11px] ${
        mine ? 'border-current/50 bg-white/15' : 'border-neutral-400 bg-black/5 dark:bg-white/10'
      }`}
    >
      <div className="mb-0.5 flex items-center gap-1 font-medium opacity-80">
        <Forward size={11} />{' '}
        {forwarded.available ? `Forwarded from ${forwarded.authorName}` : 'Forwarded message'}
        {when && <span className="font-normal opacity-80">· {when}</span>}
      </div>
      {forwarded.available ? (
        <button
          className="underline underline-offset-2 opacity-90 hover:opacity-100"
          onClick={onOpen}
          data-forward-original={forwarded.messageId}
        >
          View original
        </button>
      ) : (
        <span className="italic opacity-80">Original message is no longer available</span>
      )}
    </div>
  );
}

function ReplyEmbed({
  message,
  onOpen,
  mine,
}: {
  message: ChatMessage;
  onOpen: () => void;
  mine?: boolean;
}) {
  const reply = message.replyTo;
  if (!reply) return null;
  return (
    <button
      className={`mb-1 block w-full rounded border-l-2 px-2 py-1 text-left text-[11px] ${
        mine ? 'border-current/50 bg-white/15' : 'border-neutral-400 bg-black/5 dark:bg-white/10'
      } ${reply.available ? 'hover:opacity-100' : 'cursor-default'}`}
      onClick={() => {
        if (reply.available) onOpen();
      }}
      data-reply-to={reply.available ? reply.messageId : 'unavailable'}
      aria-label={reply.available ? `Reply to ${reply.authorName}` : 'Reply unavailable'}
    >
      <span className="mb-0.5 flex items-center gap-1 font-medium opacity-80">
        <Reply size={11} /> {reply.available ? reply.authorName : 'Original unavailable'}
      </span>
      {reply.available && (
        <span className="line-clamp-2 block opacity-90">{reply.body || 'Message'}</span>
      )}
    </button>
  );
}

function InvitationCard({
  message,
  status,
  busy,
  onRespond,
}: {
  message: ChatMessage;
  status: string | null;
  busy: boolean;
  onRespond: (invitationId: string, accept: boolean) => void;
}) {
  const payload = message.payload;
  if (!payload) return null;
  return (
    <div
      className="rounded-lg border border-neutral-300 bg-[var(--geegle-card)] p-2 text-xs dark:border-[var(--geegle-border)]"
      data-group-invitation={payload.invitationId}
    >
      <p className="font-medium">{payload.inviterName} invited you to {payload.title}</p>
      <p className="mt-0.5 text-[var(--geegle-muted)]">
        {status === 'accepted'
          ? 'Invitation accepted.'
          : status === 'declined'
            ? 'Invitation declined.'
            : status === 'expired' || status === 'revoked'
              ? 'This invitation is no longer valid.'
              : 'You are not a member until you accept.'}
      </p>
      {!status && (
        <div className="mt-1.5 flex gap-2">
          <button
            className="btn-primary px-2 py-1 text-xs"
            disabled={busy}
            onClick={() => onRespond(payload.invitationId, true)}
            data-invite-accept
          >
            Accept
          </button>
          <button
            className={smallButton}
            disabled={busy}
            onClick={() => onRespond(payload.invitationId, false)}
            data-invite-decline
          >
            Decline
          </button>
        </div>
      )}
    </div>
  );
}

// A picture is fetched through a short-lived signed link; until it resolves the
// bubble shows a placeholder of the right shape instead of collapsing.
function AttachmentImage({
  path,
  width,
  height,
  alt,
  onOpen,
}: {
  path: string;
  width: number;
  height: number;
  alt: string;
  onOpen: (url: string) => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    setUrl(null);
    setFailed(false);
    void attachmentUrl(path).then((next) => {
      if (!live) return;
      if (next) setUrl(next);
      else setFailed(true);
    });
    return () => {
      live = false;
    };
  }, [path]);

  const ratio = width > 0 && height > 0 ? Math.min(1.7, Math.max(0.55, width / height)) : 1;
  const box = { width: `${Math.round(240 * ratio)}px`, maxWidth: '100%' } as CSSProperties;

  if (failed) {
    return (
      <span className="text-xs italic text-[var(--geegle-muted)]" data-image-unavailable>
        Picture unavailable
      </span>
    );
  }
  if (!url) {
    return (
      <span
        className="block animate-pulse rounded bg-neutral-200/70 dark:bg-neutral-700/60"
        style={{ ...box, height: '9rem' }}
        aria-label="Loading picture"
        data-image-loading
      />
    );
  }
  return (
    <button type="button" className="block" onClick={() => onOpen(url)} aria-label={`Open ${alt}`}>
      <img
        src={url}
        alt={alt}
        style={box}
        className="max-h-64 rounded object-cover"
        loading="lazy"
        data-image={path}
        onError={() => setFailed(true)}
      />
    </button>
  );
}

function MessageRow({
  message,
  showAuthor,
  menuOpen,
  editing,
  editText,
  busy,
  highlighted,
  avatarUrlPath,
  showReceipt,
  onToggleMenu,
  onCloseMenu,
  onStartEdit,
  onEditText,
  onSaveEdit,
  onCancelEdit,
  onUnsend,
  canModerate,
  onModerate,
  onHide,
  onForward,
  onReport,
  onOpenOriginal,
  onOpenReply,
  onReply,
  onReact,
  onPin,
  onSave,
  onCopy,
  onProfile,
  invitationStatus,
  onRespondInvitation,
  onOpenImage,
}: {
  message: ChatMessage;
  onOpenImage: (url: string) => void;
  showAuthor: boolean;
  menuOpen: boolean;
  editing: boolean;
  editText: string;
  busy: boolean;
  highlighted: boolean;
  avatarUrlPath: string | null;
  showReceipt: boolean;
  onToggleMenu: () => void;
  onCloseMenu: () => void;
  onStartEdit: () => void;
  onEditText: (value: string) => void;
  onSaveEdit: () => void;
  onCancelEdit: () => void;
  onUnsend: () => void;
  canModerate: boolean;
  onModerate: () => void;
  onHide: () => void;
  onForward: () => void;
  onReport: () => void;
  onOpenOriginal: () => void;
  onOpenReply: () => void;
  onReply: () => void;
  onReact: (emoji: string) => void;
  onPin: () => void;
  onSave: () => void;
  onCopy: () => void;
  onProfile: () => void;
  invitationStatus: string | null;
  onRespondInvitation: (invitationId: string, accept: boolean) => void;
}) {
  const mine = message.mine;
  // The menu is ~15rem tall. Near the bottom of the thread it must open
  // upward, or the last messages' actions are clipped by the scroll surface
  // and the composer. Measure at open time; the panel height is stable.
  const menuAnchor = useRef<HTMLDivElement | null>(null);
  const [menuUp, setMenuUp] = useState(false);
  const toggleMenu = () => {
    if (!menuOpen) {
      const rect = menuAnchor.current?.getBoundingClientRect();
      if (rect) {
        const below = window.innerHeight - rect.bottom;
        const above = rect.top;
        // The menu is ~294 px tall. Open upward unless there is comfortably
        // more room below; a 288 px threshold left the tallest menus clipped.
        setMenuUp(below < 320 && above > below);
      }
    }
    onToggleMenu();
  };
  const canEdit = mine && !message.moderated && !message.forwarded && message.kind === 'text';
  const canUnsend = mine && !message.moderated;
  const canForward = !message.moderated && message.kind === 'text';
  const bubbleClass = mine
    ? 'bubble bubble-out rounded-br-md'
    : 'bubble bubble-in rounded-bl-md';
  const receipt = message.receipts;
  const receiptText = receipt?.seenAt ? 'Seen' : receipt?.deliveredAt ? 'Delivered' : 'Sent';

  const menu = (
    <div ref={menuAnchor} className="relative shrink-0 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 data-[open=true]:opacity-100" data-open={menuOpen ? 'true' : 'false'}>
      <button
        className={`${iconButton} h-6 w-6 p-0.5`}
        aria-label={`Message options for ${message.authorName}`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        onClick={toggleMenu}
        data-message-menu={message.id}
      >
        <MoreVertical size={14} />
      </button>
      {menuOpen && (
        <>
          <div className="fixed inset-0 z-10" onClick={onCloseMenu} aria-hidden="true" />
          <div
            className={`absolute z-20 w-48 overflow-hidden rounded-md border border-neutral-200 bg-[var(--geegle-card)] p-1 shadow-xl dark:border-[var(--geegle-border)] ${
              menuUp ? 'bottom-full mb-1' : 'top-full'
            } ${mine ? 'right-0' : 'left-0'}`}
            role="menu"
            data-menu-placement={menuUp ? 'up' : 'down'}
          >
            {message.kind === 'text' && (
              <button className={menuItem} role="menuitem" onClick={onReply}>
                <Reply size={12} /> Reply
              </button>
            )}
            {message.kind === 'text' && (
              <div className="flex flex-wrap gap-0.5 border-y border-neutral-200 px-1 py-1 dark:border-[var(--geegle-border)]" data-reaction-picker>
                {REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    className="rounded px-1 text-base leading-6 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                    aria-label={`React with ${emoji}`}
                    onClick={() => onReact(emoji)}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}
            <button className={menuItem} role="menuitem" onClick={onCopy}>
              <Copy size={12} /> Copy text
            </button>
            <button className={menuItem} role="menuitem" onClick={onSave}>
              {message.saved ? <BookmarkCheck size={12} /> : <Bookmark size={12} />}
              {message.saved ? 'Remove from saved' : 'Save privately'}
            </button>
            <button className={menuItem} role="menuitem" onClick={onPin}>
              {message.pinned ? <PinOff size={12} /> : <Pin size={12} />}
              {message.pinned ? 'Unpin message' : 'Pin message'}
            </button>
            {canEdit && (
              <button className={menuItem} role="menuitem" onClick={onStartEdit}>
                <Pencil size={12} /> Edit
              </button>
            )}
            {canUnsend && (
              <button className={menuItem} role="menuitem" onClick={onUnsend}>
                <X size={12} /> Unsend
              </button>
            )}
            {canModerate && (
              <button
                className={menuItem}
                role="menuitem"
                onClick={onModerate}
                data-message-moderate={message.id}
              >
                <Shield size={12} /> Remove as moderator
              </button>
            )}
            <button className={menuItem} role="menuitem" onClick={onHide}>
              <Trash2 size={12} /> Delete for me
            </button>
            {canForward && (
              <button className={menuItem} role="menuitem" onClick={onForward}>
                <Forward size={12} /> Forward
              </button>
            )}
            {!mine && (
              <button className={menuItem} role="menuitem" onClick={onReport}>
                <MessageSquare size={12} /> Report
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );

  return (
    <div
      className={`group flex w-full items-start gap-1.5 px-1 py-0.5 ${
        mine ? 'flex-row-reverse' : 'flex-row'
      } ${highlighted ? 'rounded-lg bg-amber-100/70 ring-1 ring-amber-400 dark:bg-amber-500/20' : ''}`}
      data-message={message.id}
      data-mine={mine ? 'true' : 'false'}
      data-saved={message.saved ? 'true' : 'false'}
      data-pinned={message.pinned ? 'true' : 'false'}
    >
      {!mine && showAuthor && (
        <button onClick={onProfile} className="mt-0.5" aria-label={`Open ${message.authorName}'s profile`}>
          <Avatar path={avatarUrlPath} name={message.authorName} size={24} />
        </button>
      )}
      <div className={`flex min-w-0 max-w-[75%] flex-col ${mine ? 'items-end' : 'items-start'}`}>
        {showAuthor && !mine && (
          <button
            className="mb-0.5 px-1 text-[11px] font-medium text-neutral-600 hover:underline dark:text-neutral-300"
            onClick={onProfile}
            data-author-profile={message.authorId ?? undefined}
          >
            {message.authorName}
          </button>
        )}

        {editing ? (
          <div className="w-[min(28rem,70vw)]">
            <textarea
              className="input w-full text-sm"
              rows={2}
              value={editText}
              maxLength={4000}
              aria-label="Edit message"
              onChange={(event) => onEditText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  onSaveEdit();
                }
                if (event.key === 'Escape') onCancelEdit();
              }}
            />
            <div className="mt-1 flex gap-1">
              <button className="btn-primary px-2 py-1 text-xs" onClick={onSaveEdit} disabled={busy}>
                Save
              </button>
              <button className={smallButton} onClick={onCancelEdit} disabled={busy}>
                Cancel
              </button>
            </div>
          </div>
        ) : message.moderated ? (
          <div className={`${bubbleClass} italic`} data-moderated="true">
            Removed by a moderator
          </div>
        ) : message.kind === 'image' ? (
          <div className={bubbleClass} data-bubble={mine ? 'out' : 'in'} data-image-message>
            <ReplyEmbed message={message} onOpen={onOpenReply} mine={mine} />
            {message.attachment ? (
              <AttachmentImage
                path={message.attachment.path}
                width={message.attachment.width}
                height={message.attachment.height}
                alt={`Picture from ${message.authorName}`}
                onOpen={onOpenImage}
              />
            ) : (
              <span className="italic">Picture unavailable</span>
            )}
            {message.body && (
              <p className="mt-1 whitespace-pre-wrap px-0.5" data-image-caption>
                {message.body}
              </p>
            )}
          </div>
        ) : message.kind === 'group_invite' ? (
          <InvitationCard
            message={message}
            status={invitationStatus}
            busy={busy}
            onRespond={onRespondInvitation}
          />
        ) : (
          <div className={bubbleClass} data-bubble={mine ? 'out' : 'in'}>
            <ReplyEmbed message={message} onOpen={onOpenReply} mine={mine} />
            <ForwardEmbed message={message} onOpen={onOpenOriginal} mine={mine} />
            {message.forwarded && !message.body ? (
              <span className="italic">Original message is no longer available</span>
            ) : (
              <SharedMessage body={message.body ?? ''} />
            )}
          </div>
        )}

        {message.reactions.length > 0 && (
          <div className="mt-0.5 flex flex-wrap gap-1" data-reactions>
            {message.reactions.map((reaction) => (
              <button
                key={reaction.emoji}
                className={`rounded-full border px-1.5 py-0.5 text-[11px] ${
                  reaction.mine
                    ? 'border-[var(--geegle-accent)] bg-[var(--geegle-selected)]'
                    : 'border-neutral-200 bg-[var(--geegle-card)] dark:border-[var(--geegle-border)]'
                }`}
                aria-label={`${reaction.count} ${reaction.emoji} reactions`}
                aria-pressed={reaction.mine}
                data-reaction={reaction.emoji}
                onClick={() => onReact(reaction.emoji)}
              >
                {reaction.emoji} {reaction.count}
              </button>
            ))}
          </div>
        )}

        <span className="mt-0.5 flex items-center gap-1 px-1 text-[10px] text-[var(--geegle-muted)]">
          {messageTime(message.createdAt)}
          {message.editedAt && !message.moderated && (
            <span title="This message was edited" data-edited="true">· edited</span>
          )}
          {message.pinned && <Pin size={9} aria-label="Pinned message" />}
          {showReceipt && mine && (
            <span data-receipt={receiptText.toLowerCase()} className="inline-flex items-center gap-0.5">
              {receiptText === 'Sent' ? <Check size={10} /> : <CheckCheck size={10} />}
              {receiptText}
            </span>
          )}
        </span>
      </div>
      {!editing && menu}
    </div>
  );
}

function BackgroundLayer({
  background,
  imageUrl,
}: {
  background: ChatBackground;
  imageUrl: string | null;
}) {
  if (background.kind === 'default') return null;
  const base =
    background.kind === 'image' && imageUrl
      ? { backgroundImage: `url("${imageUrl}")`, backgroundSize: 'cover', backgroundPosition: 'center' }
      : background.kind === 'image'
        ? { backgroundColor: '#3f3f46' }
        : { backgroundColor: background.color ?? '#3f3f46' };
  return (
    <div
      className="pointer-events-none absolute inset-0"
      aria-hidden="true"
      data-chat-background={background.kind}
      data-overlay={background.overlay}
    >
      <div className="absolute inset-0" style={base} />
      {background.overlay > 0 && (
        <div className="absolute inset-0 bg-neutral-950" style={{ opacity: background.overlay / 100 }} />
      )}
    </div>
  );
}

interface ChatMember {
  userId: string;
  username: string;
  role: 'owner' | 'member';
}

function initials(name: string): string {
  return name.slice(0, 1).toUpperCase() || '?';
}

function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/50 p-4"
      onClick={onClose}
    >
      <div
        className="card w-full max-w-sm p-4"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-sm font-semibold">{title}</h3>
          <button className="rounded p-1 hover:bg-neutral-100" onClick={onClose} aria-label="Close">
            <X size={14} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Chat({
  userId,
  onRequestSignIn,
  ambientEnabled = true,
  initialConversationId = null,
  initialMessageId = null,
}: {
  userId: string | null;
  onRequestSignIn: () => void;
  ambientEnabled?: boolean;
  initialConversationId?: string | null;
  initialMessageId?: string | null;
}) {
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [threadError, setThreadError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [olderLoading, setOlderLoading] = useState(false);
  const [draft, setDraft] = useState('');
  // A picture chosen in the composer: the prepared upload plus its local preview.
  const [attachment, setAttachment] = useState<{ prepared: PreparedAttachment; previewUrl: string } | null>(null);
  const [upload, setUpload] = useState<{ progress: number; error: string | null; path: string | null } | null>(null);
  const attachRef = useRef<HTMLInputElement>(null);
  const uploadAbort = useRef<AbortController | null>(null);
  const [imageView, setImageView] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [rowMenu, setRowMenu] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [replyTarget, setReplyTarget] = useState<ChatMessage | null>(null);
  const [forwardFor, setForwardFor] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [background, setBackground] = useState<ChatBackground>(DEFAULT_BACKGROUND);
  const [backgroundUrl, setBackgroundUrl] = useState<string | null>(null);
  const [previewBackground, setPreviewBackground] = useState<ChatBackground | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [backgroundOpen, setBackgroundOpen] = useState(false);
  const [picker, setPicker] = useState<'dm' | 'invite' | 'members' | 'renaming' | 'group' | 'saved' | 'pinned' | null>(null);
  const [friends, setFriends] = useState<SocialFriend[]>([]);
  const [members, setMembers] = useState<ChatMember[]>([]);
  const [membersBusy, setMembersBusy] = useState(false);
  const [memberQuery, setMemberQuery] = useState('');
  const [titleDraft, setTitleDraft] = useState('');
  const [moderator, setModerator] = useState(false);
  const [manager, setManager] = useState(false);
  const [modTarget, setModTarget] = useState<ChatMessage | null>(null);
  const [modReason, setModReason] = useState('');
  const [modWorking, setModWorking] = useState(false);
  const [modOpen, setModOpen] = useState(false);
  const [modQueue, setModQueue] = useState<ModerationReport[]>([]);
  const [modHistory, setModHistory] = useState<ModerationAction[]>([]);
  const [modBusy, setModBusy] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(readChatSidebarWidth);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [typingUsers, setTypingUsers] = useState<TypingUser[]>([]);
  const [pending, setPending] = useState<PendingMessage[]>([]);
  const [invitations, setInvitations] = useState<GroupInvitation[]>([]);
  const [invitationStatus, setInvitationStatus] = useState<Record<string, string>>({});
  const [pinned, setPinnedList] = useState<PinnedMessage[]>([]);
  const [saved, setSavedList] = useState<SavedMessage[]>([]);
  const [savedBusy, setSavedBusy] = useState(false);
  const [profileUser, setProfileUser] = useState<string | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [newBelow, setNewBelow] = useState(false);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [suggestionIndex, setSuggestionIndex] = useState(0);

  const sidebarWidthRef = useRef(sidebarWidth);
  sidebarWidthRef.current = sidebarWidth;
  const resizeStart = useRef<{ x: number; width: number } | null>(null);

  const threadRef = useRef<HTMLDivElement>(null);
  // Reading position is a ref as well as state: Realtime callbacks need the
  // current value without re-subscribing on every scroll event.
  const stickToBottom = useRef(true);
  const pendingAnchor = useRef<{ height: number; top: number } | null>(null);
  const stateRef = useRef({ selectedId, hasMore, loadedId, atBottom, picker, messages });
  stateRef.current = { selectedId, hasMore, loadedId, atBottom, picker, messages };
  // A message row changed even if the event did not carry every column.
  const messageDirty = useRef(false);
  // A message count alone cannot identify a change: hiding one row while a
  // new one arrives leaves the length identical. The newest row's id does
  // change in that case, so receipts are re-sent without polling on refocus.
  const lastMessageId = messages.length ? messages[messages.length - 1]?.id ?? '' : '';
  const threadTicket = useRef(0);
  const typingSentAt = useRef(0);


  useEffect(() => {
    let cancelled = false;
    if (!userId) return;
    void loadChatSidebarWidth(userId).then((width) => {
      if (!cancelled) setSidebarWidth(width);
    });
    void loadGroupInvitations().then((rows) => {
      if (!cancelled) setInvitations(rows);
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const selected = useMemo(
    () => conversations.find((entry) => entry.id === selectedId) ?? null,
    [conversations, selectedId],
  );

  const refreshConversations = useCallback(async (): Promise<ChatConversation[] | null> => {
    if (!userId) return null;
    const result = await loadConversations();
    if (!result.ok) {
      setError(result.error ?? 'Conversations could not be loaded.');
      setLoading(false);
      return null;
    }
    setError(null);
    setConversations(result.data ?? []);
    setLoading(false);
    return result.data ?? [];
  }, [userId]);

  // A block or a removed membership can leave a selection the server no
  // longer allows. Drop it once instead of retrying an unreadable id on every
  // reconciliation tick.
  const dropUnreadableConversation = useCallback((error: string | null): boolean => {
    if (!error || !/conversation_not_found|not_member/i.test(error)) return false;
    setSelectedId(null);
    setMessages([]);
    setLoadedId(null);
    setThreadError(null);
    void refreshConversations();
    return true;
  }, [refreshConversations]);

  const loadThread = useCallback(async (id: string) => {
    const ticket = ++threadTicket.current;
    const result = await loadMessages(id, null, 30);
    if (ticket !== threadTicket.current) return;
    if (!result.ok) {
      if (!dropUnreadableConversation(result.error ?? null)) {
        setThreadError(result.error ?? 'Messages could not be loaded.');
      }
      return;
    }
    const rows = result.data ?? [];
    // A reload of the same conversation must not discard earlier pages; a
    // switch to another conversation must not merge the two threads.
    const sameConversation = stateRef.current.loadedId === id;
    setMessages((current) => (sameConversation ? mergeMessageWindow(current, rows) : rows));
    setHasMore(rows.length === 30);
    setThreadError(null);
    setLoadedId(id);
  }, [dropUnreadableConversation]);

  // Re-reads the open thread without moving the reader: a removal must clear
  // text even when somebody is reading older messages. The server response is
  // authoritative; the scroll position is restored after the paint.
  const reconcileThread = useCallback(async (id: string) => {
    const element = threadRef.current;
    const top = element?.scrollTop ?? 0;
    const ticket = ++threadTicket.current;
    const result = await loadMessages(id, null, 30);
    if (!result.ok) {
      dropUnreadableConversation(result.error ?? null);
      return;
    }
    let rows = result.data ?? [];
    let completeHistory = rows.length < 30;
    // If the reader has paged back, fetch the pages that cover what is loaded:
    // a removal in older history must disappear too, and merging only the
    // newest page would leave it. The bound derives from the loaded row count
    // (plus two pages for rows removed since), so a deep removal is not hidden
    // behind a fixed cap.
    const oldestLoaded = stateRef.current.messages[0];
    const pageLimit = Math.ceil(stateRef.current.messages.length / 30) + 2;
    for (let page = 0; page < pageLimit && rows.length === 30 && oldestLoaded; page += 1) {
      if (!rows[0] || compareMessages(rows[0], oldestLoaded) <= 0) break;
      const older = await loadMessages(id, { createdAt: rows[0].createdAt, id: rows[0].id }, 30);
      if (!older.ok) break;
      if (!older.data?.length) {
        completeHistory = true;
        break;
      }
      rows = [...older.data, ...rows];
      if (older.data.length < 30) {
        completeHistory = true;
        break;
      }
    }
    if (ticket !== threadTicket.current) return;
    setMessages((current) => mergeMessageWindow(current, rows, completeHistory));
    setThreadError(null);
    setLoadedId(id);
    window.requestAnimationFrame(() => {
      if (threadRef.current) threadRef.current.scrollTop = top;
    });
  }, [dropUnreadableConversation]);

  useEffect(() => {
    setConversations([]);
    setMessages([]);
    setLoadedId(null);
    // Keep a deep-linked conversation: this reset runs again when the account
    // settles, and clearing it here is what dropped the reader back to the
    // lobby mid-navigation.
    setSelectedId(initialConversationId ?? null);
    setDraft('');
    setReplyTarget(null);
    setPending([]);
    setError(null);
    setThreadError(null);
    setBackground(DEFAULT_BACKGROUND);
    setBackgroundUrl(null);
    setModerator(false);
    setManager(false);
    setModTarget(null);
    setModOpen(false);
    setModQueue([]);
    setTypingUsers([]);
    setInvitations([]);
    setInvitationStatus({});
    setLoading(Boolean(userId));
    if (userId) {
      void refreshConversations();
      void loadGroupInvitations().then(setInvitations);
    } else setLoading(false);
  }, [userId, refreshConversations, initialConversationId]);

  useEffect(() => {
    if (!userId) return;
    let timer = 0;
    return watchChat(userId, (change) => {
      // A removal is privacy-critical and must not wait for the next thread
      // load: patch every loaded surface immediately, even when the reader is
      // scrolled up. The server list omits unsent rows; moderated rows stay as
      // an empty placeholder.
      if (change?.table === 'geegle_messages') {
        messageDirty.current = true;
        // Open pickers must not keep a row the server has purged, even when
        // the event does not identify which message changed.
        const pickerNow = stateRef.current;
        if (pickerNow.picker === 'saved') {
          void loadSavedMessages().then((result) => {
            if (result.ok) setSavedList(result.data ?? []);
          });
        }
        if (pickerNow.picker === 'pinned' && pickerNow.selectedId) {
          void loadPinnedMessages(pickerNow.selectedId).then(setPinnedList);
        }
      }
      if (change?.table === 'geegle_messages' && change.row?.id) {
        const removedId = change.row.id;
        const moderated = change.eventType !== 'DELETE' && Boolean(change.row.moderated_at);
        if (change.eventType === 'DELETE' || change.row.unsent_at || moderated) {
          setMessages((current) => current.flatMap((message) => {
            if (message.id === removedId) {
              return moderated ? [{ ...message, body: null, moderated: true }] : [];
            }
            const replyTo = message.replyTo?.messageId === removedId
              ? { messageId: '', authorName: 'Unknown', body: '', createdAt: '', available: false }
              : message.replyTo;
            const forwarded = message.forwarded?.messageId === removedId
              ? { messageId: '', conversationId: null, authorName: '', createdAt: '', available: false }
              : message.forwarded;
            return replyTo !== message.replyTo || forwarded !== message.forwarded
              ? [{ ...message, replyTo, forwarded }]
              : [message];
          }));
        }
      }
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const current = stateRef.current;
        // Only the reader who is already at the bottom is moved. Someone
        // reading earlier messages keeps their place and gets a badge instead;
        // the patch above has already removed any revoked text for them.
        if (current.selectedId && current.loadedId === current.selectedId) {
          // Follow new messages at the bottom only while there is no loaded
          // older history; otherwise reconcile the whole range so an older
          // removal cannot survive behind a partial newest-page merge.
          if (current.atBottom && current.messages.length <= 30) {
            void loadThread(current.selectedId);
          } else if (messageDirty.current) {
            // The event may not carry enough to patch by id; re-read the open
            // thread and keep the reader's scroll position.
            void reconcileThread(current.selectedId);
          }
        }
        messageDirty.current = false;
        void refreshConversations().then((rows) => {
          if (!rows) return;
          const now = stateRef.current;
          if (!now.selectedId || now.atBottom) return;
          const conversation = rows.find((entry) => entry.id === now.selectedId);
          if (conversation && conversation.unread > 0) setNewBelow(true);
        });
        if (current.selectedId) void loadTyping(current.selectedId).then(setTypingUsers);
      }, 250);
    });
  }, [userId, refreshConversations, loadThread, reconcileThread]);

  // Backstop for events the socket does not deliver: a row that becomes
  // unsent can disappear from the subscriber's visible set, so the removal
  // event never arrives. Re-read the open thread while it is visible; text
  // must not outlive its message just because a socket policy hid the change.
  useEffect(() => {
    if (!userId) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      // A hidden tab keeps the component mounted in some layouts; hidden
      // chat must not poll a conversation nobody can see.
      const element = threadRef.current;
      if (!element || element.getClientRects().length === 0) return;
      const current = stateRef.current;
      // An open picker is as visible as the thread; keep it reconciled even
      // when the removal event is not delivered.
      if (current.picker === 'saved') {
        void loadSavedMessages().then((result) => {
          if (result.ok) setSavedList(result.data ?? []);
        });
      }
      if (current.picker === 'pinned' && current.selectedId) {
        void loadPinnedMessages(current.selectedId).then(setPinnedList);
      }
      if (!current.selectedId || current.loadedId !== current.selectedId) return;
      // Reconcile the whole loaded range when the reader holds older pages.
      // Running the newest-page loader at the bottom would leave an older
      // removal in place, which is exactly what this backstop must prevent.
      if (current.messages.length > 30) void reconcileThread(current.selectedId);
      else void loadThread(current.selectedId);
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [userId, loadThread, reconcileThread]);

  useEffect(() => {
    setUnreadSummary(summarizeUnread(conversations));
  }, [conversations]);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void amModerator().then((value) => {
      if (!cancelled) setModerator(value);
    });
    // Manager status decides only whether the control is offered; the server
    // re-checks it on the action itself.
    void amManager().then((value) => {
      if (!cancelled) setManager(value);
    });
    // Finish any attachment release a previous visit could not: a closed tab, a
    // dropped connection or a failed delete leaves a pending record, and this
    // pass is what stops it becoming a permanent orphan.
    void retryPendingAttachmentReleases();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  useEffect(() => {
    // A deep link (notification, saved message, invitation) owns the first
    // selection: the lobby default must never replace it.
    if (selectedId || initialConversationId || conversations.length === 0) return;
    const first = conversations.find((entry) => entry.kind === 'public') ?? conversations[0];
    setSelectedId(first.id);
  }, [conversations, selectedId, initialConversationId]);

  useEffect(() => {
    // The list is the authority on what this account can still open. A stale
    // selection (blocked, removed from the group) must not fire a load.
    if (!selectedId || loading || conversations.length === 0) return;
    if (conversations.some((entry) => entry.id === selectedId)) return;
    setSelectedId(null);
    setMessages([]);
    setLoadedId(null);
  }, [conversations, selectedId, loading]);

  // A notification can open a specific conversation and message.
  useEffect(() => {
    if (!initialConversationId) return;
    // Re-applied rather than latched: an account or conversation refresh clears
    // the selection, and a one-shot guard would silently fall back to the
    // lobby instead of the conversation the reader asked for.
    setSelectedId(initialConversationId);
    if (initialMessageId) setFocusId(initialMessageId);
  }, [initialConversationId, initialMessageId]);

  useEffect(() => {
    if (!selectedId) return;
    setConversations((current) =>
      current.map((entry) => (entry.id === selectedId ? { ...entry, unread: 0 } : entry)),
    );
    threadTicket.current += 1;
    setMessages([]);
    setPending([]);
    setReplyTarget(null);
    setLoadedId(null);
    setHasMore(false);
    setThreadError(null);
    setTypingUsers([]);
    stickToBottom.current = true;
    pendingAnchor.current = null;
    setAtBottom(true);
    setNewBelow(false);
    void loadThread(selectedId);
    void loadTyping(selectedId).then(setTypingUsers);
    // Opening the conversation is reading it: clear the notifications that
    // pointed here even when the unread counter was already zero.
    void markNotificationsForConversation(selectedId)
      .then(() => loadNotificationUnread())
      .then(setNotificationUnread);
    // Members power the mention list as well as the member picker.
    void loadMembers(selectedId).then((result) => {
      if (result.ok) setMembers(result.data ?? []);
    });
  }, [selectedId, loadThread]);

  useEffect(() => {
    if (!selectedId || loadedId !== selectedId) return;
    const conversation = conversations.find((entry) => entry.id === selectedId);
    if (!conversation || conversation.unread === 0) return;
    void markRead(selectedId).then(async () => {
      await markNotificationsForConversation(selectedId);
      setNotificationUnread(await loadNotificationUnread());
      await refreshConversations();
    });
  }, [selectedId, loadedId, conversations, refreshConversations]);

  // Delivery means the recipient's session actually received the thread. A
  // message that arrives over the socket while the thread is already open is
  // still unacknowledged, so this must run again when the thread grows.
  useEffect(() => {
    if (!selectedId || loadedId !== selectedId || selected?.kind !== 'dm') return;
    void acknowledgeMessages(selectedId, false);
  }, [selectedId, loadedId, selected?.kind, lastMessageId]);

  // Realtime is the primary receipt transport. When the deployment has no
  // Realtime service (or the socket is down), refresh the open thread while a
  // genuinely unacknowledged outgoing message remains, so Seen still reflects
  // the recipient's server-side acknowledgement rather than a timer.
  useEffect(() => {
    if (!selectedId || loadedId !== selectedId || selected?.kind !== 'dm') return;
    const awaiting = messages.some(
      (message) => message.authorId === userId && message.kind === 'text' && !message.receipts?.seenAt,
    );
    if (!awaiting) return;
    const timer = window.setInterval(() => {
      // Never replace the list under a reader who has scrolled up: their
      // position would shift. Receipts catch up when they return to the end.
      if (document.visibilityState === 'visible' && stickToBottom.current) void loadThread(selectedId);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [selectedId, loadedId, selected?.kind, messages, loadThread, userId]);

  // Seen means the thread is open and the page is actually visible/focused.
  useEffect(() => {
    if (!selectedId || loadedId !== selectedId || selected?.kind !== 'dm') return;
    const ack = () => {
      if (document.visibilityState !== 'visible') return;
      void acknowledgeMessages(selectedId, true);
    };
    ack();
    document.addEventListener('visibilitychange', ack);
    window.addEventListener('focus', ack);
    return () => {
      document.removeEventListener('visibilitychange', ack);
      window.removeEventListener('focus', ack);
    };
    // A live message in an already-open, visible thread is seen immediately;
    // without this the sender kept "Delivered" until the reader refocused.
  }, [selectedId, loadedId, selected?.kind, lastMessageId]);

  const backgroundConversationId =
    selected?.kind === 'dm' || selected?.kind === 'public' ? selected.id : null;
  useEffect(() => {
    let cancelled = false;
    setBackground(DEFAULT_BACKGROUND);
    setBackgroundUrl(null);
    setPreviewBackground(null);
    setPreviewUrl(null);
    setBackgroundOpen(false);
    if (!backgroundConversationId) return;
    void loadBackground(backgroundConversationId).then(async (result) => {
      if (cancelled || !result.ok || !result.data) return;
      setBackground(result.data);
      if (result.data.kind === 'image' && result.data.imagePath) {
        let url = await backgroundImageUrl(result.data.imagePath);
        if (!url) {
          await new Promise((resolve) => window.setTimeout(resolve, 600));
          url = await backgroundImageUrl(result.data.imagePath);
        }
        if (!cancelled) setBackgroundUrl(url);
        if (!url && !cancelled) setError('Your background picture could not be loaded. Open the background editor to replace it.');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [backgroundConversationId]);

  // Scroll policy, in one place:
  //  * a prepended page keeps the reader's anchor (distance from the bottom),
  //  * a new message only follows when the reader is already at the bottom,
  //  * a jump target is positioned by its own effect.
  useLayoutEffect(() => {
    const element = threadRef.current;
    if (!element) return;
    const anchor = pendingAnchor.current;
    if (anchor) {
      pendingAnchor.current = null;
      element.scrollTop = anchor.top + (element.scrollHeight - anchor.height);
      return;
    }
    if (focusId) return;
    if (stickToBottom.current) element.scrollTop = element.scrollHeight;
  }, [messages, focusId]);

  // After jumping to a message, it is the newest one we render.
  useEffect(() => {
    if (!focusId || !messages.some((message) => message.id === focusId)) return;
    const element = threadRef.current?.querySelector(`[data-message="${focusId}"]`);
    element?.scrollIntoView({ block: 'center' });
    const timer = window.setTimeout(() => setFocusId(null), 2600);
    return () => window.clearTimeout(timer);
  }, [focusId, messages]);

  // Realtime delivers typing rows; this slower pass is only a fallback for a
  // socket that is down, and it expires indicators the server has dropped.
  useEffect(() => {
    if (!selectedId) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void loadTyping(selectedId).then(setTypingUsers);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [selectedId]);

  // Leaving a composer stops the indicator immediately.
  useEffect(() => {
    return () => {
      if (stateRef.current.selectedId) void setTyping(stateRef.current.selectedId, false);
    };
  }, [selectedId]);

  const shownBackground = previewBackground ?? background;
  const shownBackgroundUrl = previewBackground ? previewUrl : backgroundUrl;
  const themeAmbient = readThemeAmbient();
  const chatAmbient = useConversationAmbient({
    kind: shownBackground.kind,
    color: shownBackground.color,
    imageUrl: shownBackgroundUrl,
    themeAmbient,
  });
  const threadReady = Boolean(selected) && loadedId === selected?.id;
  const showSeparators = selected?.kind !== 'public';
  // Public chat is always the first row, including while filtering unread.
  const visibleConversations = sortConversations(
    unreadOnly ? conversations.filter((entry) => entry.unread > 0) : conversations,
  );

  const mentionCandidates = useMemo(() => {
    if (mentionQuery === null) return [];
    const term = mentionQuery.toLowerCase();
    const names = new Map<string, string>();
    for (const member of members) names.set(member.username, member.username);
    for (const friend of friends) names.set(friend.username, friend.username);
    return [...names.values()]
      .filter((name) => name.toLowerCase().startsWith(term))
      .slice(0, 6);
  }, [mentionQuery, members, friends]);

  const lastMineId = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index].mine) return messages[index].id;
    }
    return null;
  }, [messages]);

  if (!userId) {
    return (
      <section aria-label="Chat" className="mx-auto w-full max-w-md">
        <div className="card p-6 text-center">
          <h2 className="mb-1 text-base font-semibold">Chat</h2>
          <p className="mb-4 text-sm text-[var(--geegle-muted)]">
            Sign in to join the public room and message your friends.
          </p>
          <button className="btn-primary" onClick={onRequestSignIn}>
            Sign in
          </button>
        </div>
      </section>
    );
  }

  const run = async (tag: string, action: () => Promise<{ ok: boolean; error?: string }>) => {
    if (busy) return false;
    setBusy(tag);
    setError(null);
    try {
      const result = await action();
      if (!result.ok) {
        setError(result.error ?? 'That did not work.');
        return false;
      }
      return true;
    } finally {
      setBusy(null);
    }
  };

  const submit = async () => {
    const body = draft.trim();
    if (!body && !attachment) return;
    if (attachment) {
      await submitAttachment(body);
      return;
    }
    if (!selectedId) return;
    const id = selectedId;
    const reply = replyTarget;
    const tempId = `pending-${Date.now()}`;
    setPending((current) => [...current, { tempId, body, replyTo: reply, error: null }]);
    setDraft('');
    setReplyTarget(null);
    setMentionQuery(null);
    void setTyping(id, false);
    setNotice(null);
    const result = await sendMessage(id, body, reply?.id ?? null);
    if (!result.ok) {
      setPending((current) =>
        current.map((entry) =>
          entry.tempId === tempId ? { ...entry, error: result.error ?? 'Not sent.' } : entry,
        ),
      );
      return;
    }
    setPending((current) => current.filter((entry) => entry.tempId !== tempId));
    stickToBottom.current = true;
    setNewBelow(false);
    await loadThread(id);
    await refreshConversations();
  };

  /** Validates and previews a chosen picture; nothing is uploaded yet. */
  const pickAttachment = async (file: File) => {
    const prepared = await prepareAttachment(file);
    if (!prepared.ok || !prepared.attachment) {
      setError(prepared.error ?? 'That picture could not be used.');
      return;
    }
    if (attachment) URL.revokeObjectURL(attachment.previewUrl);
    if (upload?.path) void discardAttachment(upload.path);
    setAttachment({
      prepared: prepared.attachment,
      previewUrl: URL.createObjectURL(prepared.attachment.blob),
    });
    setUpload(null);
    setError(null);
  };

  const clearAttachment = () => {
    uploadAbort.current?.abort();
    uploadAbort.current = null;
    if (upload?.path) void discardAttachment(upload.path);
    if (attachment) URL.revokeObjectURL(attachment.previewUrl);
    setAttachment(null);
    setUpload(null);
  };

  /** Uploads with progress, then attaches the object to a new message. */
  const submitAttachment = async (caption: string) => {
    if (!attachment || !selectedId) return;
    const id = selectedId;
    const reply = replyTarget;
    let path = upload?.path ?? null;

    if (!path) {
      const controller = new AbortController();
      uploadAbort.current = controller;
      setUpload({ progress: 0, error: null, path: null });
      const uploaded = await uploadAttachment(id, attachment.prepared, {
        onProgress: (progress) =>
          setUpload((current) => (current ? { ...current, progress } : current)),
        signal: controller.signal,
      });
      uploadAbort.current = null;
      if (!uploaded.ok || !uploaded.data) {
        setUpload({
          progress: 0,
          error: uploaded.error ?? 'That picture could not be uploaded.',
          path: null,
        });
        return;
      }
      path = uploaded.data;
      setUpload({ progress: 100, error: null, path });
    }

    const sent = await sendImageMessage(id, { ...attachment.prepared, path }, caption, reply?.id ?? null);
    if (!sent.ok) {
      // The upload succeeded, so a retry re-sends the same object instead of
      // uploading a second copy.
      setUpload({ progress: 100, error: sent.error ?? 'Not sent.', path });
      return;
    }

    URL.revokeObjectURL(attachment.previewUrl);
    setAttachment(null);
    setUpload(null);
    setDraft('');
    setReplyTarget(null);
    setMentionQuery(null);
    void setTyping(id, false);
    stickToBottom.current = true;
    setNewBelow(false);
    await loadThread(id);
    await refreshConversations();
  };

  const retryPending = async (entry: PendingMessage) => {
    if (!selectedId) return;
    setPending((current) => current.filter((row) => row.tempId !== entry.tempId));
    const result = await sendMessage(selectedId, entry.body, entry.replyTo?.id ?? null);
    if (!result.ok) {
      setPending((current) => [
        ...current,
        { ...entry, error: result.error ?? 'Not sent.' },
      ]);
      return;
    }
    stickToBottom.current = true;
    setNewBelow(false);
    await loadThread(selectedId);
    await refreshConversations();
  };

  const loadOlder = async () => {
    if (!selectedId || olderLoading || messages.length === 0) return;
    setOlderLoading(true);
    const element = threadRef.current;
    const oldest = messages[0];
    const result = await loadMessages(selectedId, { createdAt: oldest.createdAt, id: oldest.id }, 30);
    if (!result.ok) setThreadError(result.error ?? 'Earlier messages could not be loaded.');
    else {
      const rows = result.data ?? [];
      const fresh = rows.filter((row) => !messages.some((m) => m.id === row.id));
      if (fresh.length === 0) {
        setHasMore(false);
      } else {
        // Record the anchor before React commits the longer list; the layout
        // effect restores it in the same paint, so nothing visibly jumps.
        pendingAnchor.current = element
          ? { height: element.scrollHeight, top: element.scrollTop }
          : null;
        setMessages((current) => [
          ...fresh.filter((row) => !current.some((m) => m.id === row.id)),
          ...current,
        ]);
        setHasMore(rows.length === 30);
      }
    }
    setOlderLoading(false);
  };

  /** Finds an older message by paging upwards, then highlights it. */
  const jumpToMessage = async (messageId: string) => {
    if (messages.some((message) => message.id === messageId)) {
      setFocusId(messageId);
      return;
    }
    if (!selectedId) return;
    let oldest = messages[0];
    let found = false;
    for (let page = 0; page < 5 && oldest; page += 1) {
      const result = await loadMessages(
        selectedId,
        { createdAt: oldest.createdAt, id: oldest.id },
        30,
      );
      if (!result.ok || (result.data?.length ?? 0) === 0) break;
      const rows = result.data ?? [];
      setMessages((current) => [
        ...rows.filter((row) => !current.some((m) => m.id === row.id)),
        ...current,
      ]);
      if (rows.some((row) => row.id === messageId)) {
        found = true;
        break;
      }
      oldest = rows[0];
    }
    if (found) {
      setHasMore(true);
      window.setTimeout(() => setFocusId(messageId), 60);
    } else {
      setNotice('That original message is no longer available.');
    }
  };

  const startEdit = (message: ChatMessage) => {
    setMenuFor(null);
    setEditingId(message.id);
    setEditText(message.body ?? '');
  };

  const saveEdit = async () => {
    if (!editingId || !selectedId) return;
    const body = editText.trim();
    if (!body) return;
    const ok = await run('edit', () => editMessage(editingId, body));
    if (ok) {
      setEditingId(null);
      setEditText('');
      await loadThread(selectedId);
    }
  };

  const unsend = async (message: ChatMessage) => {
    setMenuFor(null);
    if (!selectedId) return;
    const attachmentPath = message.attachment?.path ?? null;
    const ok = await run('unsend', () => unsendMessage(message.id));
    if (ok) {
      // The message disappears first, then the stored picture is released by the
      // server function (or, when it is not deployed, by the Storage API under
      // the bucket policy). A direct SQL delete is refused by the storage guard,
      // so skipping this step would leave a live signed link behind.
      if (attachmentPath) await releaseAttachment(attachmentPath);
      setMessages((current) => current.filter((row) => row.id !== message.id));
      await refreshConversations();
    }
  };

  const hide = async (message: ChatMessage) => {
    setMenuFor(null);
    if (!selectedId) return;
    const ok = await run('hide', () => hideMessage(message.id));
    if (ok) {
      setMessages((current) => current.filter((row) => row.id !== message.id));
      await refreshConversations();
    }
  };

  const report = async (message: ChatMessage) => {
    setMenuFor(null);
    const reason = window.prompt('Report this message to the site owner. What is wrong with it?');
    if (!reason || !reason.trim()) return;
    const ok = await run('report', () => reportMessage(message.id, reason.trim()));
    if (ok) setNotice('Report sent. Thank you.');
  };

  const forward = async (targetId: string) => {
    if (!forwardFor) return;
    const sourceId = forwardFor;
    setForwardFor(null);
    const ok = await run('forward', () => forwardMessage(sourceId, targetId));
    if (ok) {
      setSelectedId(targetId);
      await refreshConversations();
    }
  };

  const openOriginal = (message: ChatMessage) => {
    const forwarded = message.forwarded;
    if (!forwarded?.conversationId || !forwarded.available) return;
    setSelectedId(forwarded.conversationId);
    setFocusId(forwarded.messageId);
  };

  const react = async (message: ChatMessage, emoji: string) => {
    setMenuFor(null);
    if (!selectedId) return;
    const ok = await run('react', () => reactToMessage(message.id, emoji));
    if (ok) await loadThread(selectedId);
  };

  const togglePin = async (message: ChatMessage) => {
    setMenuFor(null);
    if (!selectedId) return;
    const ok = await run('pin-message', () => pinMessage(message.id, !message.pinned));
    if (ok) await loadThread(selectedId);
  };

  const toggleSave = async (message: ChatMessage) => {
    setMenuFor(null);
    if (!selectedId) return;
    const ok = await run('save', () => saveMessage(message.id, !message.saved));
    if (ok) {
      setNotice(message.saved ? 'Removed from saved messages.' : 'Saved privately.');
      await loadThread(selectedId);
    }
  };

  const copyMessage = async (message: ChatMessage) => {
    setMenuFor(null);
    const body = message.body ?? '';
    if (!body) return;
    try {
      await navigator.clipboard.writeText(body);
      setNotice('Message copied.');
    } catch {
      setNotice('Copying is not available in this browser.');
    }
  };

  const openSaved = async () => {
    setPicker('saved');
    setSavedBusy(true);
    const result = await loadSavedMessages();
    if (result.ok) setSavedList(result.data ?? []);
    else setError(result.error ?? null);
    setSavedBusy(false);
  };

  const openPinned = async () => {
    if (!selectedId) return;
    setPicker('pinned');
    setPinnedList(await loadPinnedMessages(selectedId));
  };

  const openFriends = async (mode: 'dm' | 'invite') => {
    setPicker(mode);
    const [social, memberResult] = await Promise.all([
      loadSocial(),
      selected ? loadMembers(selected.id) : Promise.resolve({ ok: false, data: [] as ChatMember[] }),
    ]);
    if (social.ok && social.data) setFriends(social.data.friends);
    else setFriends([]);
    if (memberResult.ok) setMembers(memberResult.data ?? []);
  };

  const startDirectMessage = async (friend: SocialFriend) => {
    const ok = await run('dm', async () => {
      const result = await openDirectMessage(friend.userId);
      if (!result.ok) return { ok: false, error: result.error };
      setPicker(null);
      await refreshConversations();
      setSelectedId(result.data?.conversationId ?? null);
      return { ok: true };
    });
    if (!ok) setPicker(null);
  };

  const submitGroup = async () => {
    const title = titleDraft.trim();
    if (!title) return;
    const ok = await run('group', async () => {
      const result = await createGroup(title);
      if (!result.ok) return { ok: false, error: result.error };
      setPicker(null);
      setTitleDraft('');
      await refreshConversations();
      setSelectedId(result.data?.conversationId ?? null);
      return { ok: true };
    });
    if (!ok) setPicker(null);
  };

  const submitRename = async () => {
    const title = titleDraft.trim();
    if (!title || !selected) return;
    const ok = await run('rename', () => renameGroup(selected.id, title));
    if (ok) {
      setPicker(null);
      setTitleDraft('');
      await refreshConversations();
    }
  };

  const invite = async (friendId: string) => {
    if (!selected) return;
    const ok = await run('invite', () => inviteToGroup(selected.id, friendId));
    if (ok) {
      setPicker(null);
      setNotice('Invitation sent. They join only after accepting.');
      await refreshConversations();
    }
  };

  const openMembers = async () => {
    if (!selected) return;
    setPicker('members');
    setMemberQuery('');
    setMembersBusy(true);
    try {
      const result = await loadMembers(selected.id);
      setMembers(result.ok ? result.data ?? [] : []);
      if (!result.ok) setError(result.error ?? null);
    } finally {
      setMembersBusy(false);
    }
  };

  const makeOwner = async (member: ChatMember) => {
    if (!selected) return;
    const ok = await run('transfer', () => transferOwnership(selected.id, member.userId));
    if (ok) await refreshConversations();
  };

  const leave = async () => {
    if (!selected) return;
    const ok = await run('leave', () => leaveGroup(selected.id));
    if (ok) {
      setSelectedId(null);
      setMessages([]);
      await refreshConversations();
    }
  };

  const toggleConversationPin = async (conversation: ChatConversation) => {
    setRowMenu(null);
    const ok = await run('pin', () => setConversationPinned(conversation.id, !conversation.pinned));
    if (ok) await refreshConversations();
  };

  const toggleConversationMute = async (conversation: ChatConversation) => {
    setRowMenu(null);
    const ok = await run('mute', () => muteConversation(conversation.id, !conversation.muted));
    if (ok) await refreshConversations();
  };

  const markUnread = async (conversation: ChatConversation) => {
    setRowMenu(null);
    const ok = await run('unread', () => markConversationUnread(conversation.id));
    if (ok) await refreshConversations();
  };

  const respondInvite = async (invitationId: string, accept: boolean) => {
    const ok = await run('invitation', () => respondToInvitation(invitationId, accept));
    if (!ok) return;
    setInvitationStatus((current) => ({ ...current, [invitationId]: accept ? 'accepted' : 'declined' }));
    setInvitations((current) => current.filter((entry) => entry.invitationId !== invitationId));
    if (accept) {
      await refreshConversations();
      const invitation = invitations.find((entry) => entry.invitationId === invitationId);
      if (invitation) setSelectedId(invitation.conversationId);
    }
    if (selectedId) await loadThread(selectedId);
  };

  const changeGroupIcon = async (file: File | null) => {
    if (!file || !selected) return;
    setBusy('icon');
    try {
      const prepared = await prepareGroupIcon(file);
      if (!prepared.ok || !prepared.blob) {
        setError(prepared.error ?? 'That image could not be used.');
        return;
      }
      const uploaded = await uploadGroupIcon(selected.id, prepared.blob);
      if (!uploaded.ok) {
        setError(uploaded.error ?? 'That icon could not be saved.');
        return;
      }
      setNotice('Group icon updated.');
      await refreshConversations();
    } finally {
      setBusy(null);
    }
  };

  const onDraftChange = (value: string) => {
    setDraft(value);
    if (!selectedId) return;
    const match = /(?:^|\s)@([a-zA-Z0-9_]{0,20})$/.exec(value);
    setMentionQuery(match ? match[1] : null);
    setSuggestionIndex(0);
    const now = Date.now();
    if (value.trim() && now - typingSentAt.current > 4000) {
      typingSentAt.current = now;
      void setTyping(selectedId, true);
    }
    if (!value.trim()) {
      typingSentAt.current = 0;
      void setTyping(selectedId, false);
    }
  };

  const insertMention = (username: string) => {
    setDraft((current) => current.replace(/@([a-zA-Z0-9_]{0,20})$/, `@${username} `));
    setMentionQuery(null);
  };

  const openManagerUnsend = (message: ChatMessage) => {
    setMenuFor(null);
    setModTarget(message);
    setModReason('Removed by a moderator');
  };

  const confirmManagerUnsend = async () => {
    if (!modTarget) return;
    const reason = modReason.trim();
    if (reason.length < 3) {
      setError('Give a short reason (at least 3 characters) so the removal is auditable.');
      return;
    }
    setModWorking(true);
    try {
      const result = await managerUnsendMessage(modTarget.id, reason);
      // The server removed the message and queued its picture; releasing the
      // bytes does not need the uploader to be online.
      const path = result.attachmentPath ?? modTarget.attachment?.path ?? null;
      if (path) await releaseAttachment(path);
      setNotice('Message removed for everyone and its picture released.');
      setModTarget(null);
      setModReason('');
      if (selectedId) await loadThread(selectedId);
      await refreshConversations();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'That message could not be removed.');
    } finally {
      setModWorking(false);
    }
  };

  const openModeration = async () => {
    setModOpen(true);
    setModBusy(true);
    try {
      const [queue, history] = await Promise.all([loadModerationQueue(), loadModerationHistory()]);
      if (queue.ok) setModQueue(queue.data ?? []);
      else setError(queue.error ?? null);
      if (history.ok) setModHistory(history.data ?? []);
    } finally {
      setModBusy(false);
    }
  };

  const refreshModeration = async () => {
    const [queue, history] = await Promise.all([loadModerationQueue(), loadModerationHistory()]);
    if (queue.ok) setModQueue(queue.data ?? []);
    if (history.ok) setModHistory(history.data ?? []);
  };

  const moderateRemove = async (report: ModerationReport) => {
    const reason = window.prompt('Reason for removing this public message. The author will not be told who reported it.');
    if (!reason || !reason.trim()) return;
    setModBusy(true);
    try {
      const result = await removeMessageAsModerator(report.messageId, reason.trim(), report.reportId);
      if (!result.ok) setError(result.error ?? null);
      else setNotice('Message removed and the report resolved.');
      await refreshModeration();
      await refreshConversations();
      if (selectedId) await loadThread(selectedId);
    } finally {
      setModBusy(false);
    }
  };

  const moderateDismiss = async (report: ModerationReport) => {
    setModBusy(true);
    try {
      const result = await resolveReportAsModerator(report.reportId, 'dismissed');
      if (!result.ok) setError(result.error ?? null);
      else setNotice('Report dismissed.');
      await refreshModeration();
    } finally {
      setModBusy(false);
    }
  };

  const moderateMute = async (report: ModerationReport) => {
    const minutes = Number(window.prompt('Pause this account from public chat for how many minutes?', '60'));
    if (!Number.isFinite(minutes) || minutes < 1) return;
    setModBusy(true);
    try {
      if (!report.authorId) {
        setError('Muting applies to public messages only.');
        return;
      }
      const result = await muteUserAsModerator(report.authorId, minutes, 'Reported public message');
      if (!result.ok) setError(result.error ?? null);
      else setNotice('Public chat paused for that account.');
      await refreshModeration();
    } finally {
      setModBusy(false);
    }
  };

  const friendIds = new Set(members.map((member) => member.userId));
  void groupIconUrl;
  const filteredMembers = members.filter((member) =>
    member.username.toLowerCase().includes(memberQuery.trim().toLowerCase()),
  );
  const typingLabel =
    typingUsers.length === 0
      ? null
      : typingUsers.length === 1
        ? `${typingUsers[0].name} is typing…`
        : `${typingUsers.map((user) => user.name).join(', ')} are typing…`;

  return (
    <section
      aria-label="Chat"
      className="relative flex min-h-0 w-full flex-1 flex-col"
      data-tutorial="chat-panel"
    >
      {ambientEnabled && <ChatAmbient palette={chatAmbient} enabled />}
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <button className={smallButton} onClick={() => void openFriends('dm')} disabled={Boolean(busy)}>
          <MessageSquare size={13} className="mr-1 inline" /> New message
        </button>
        <button
          className={smallButton}
          onClick={() => {
            setTitleDraft('');
            setPicker('group');
          }}
          disabled={Boolean(busy)}
        >
          <Plus size={13} className="mr-1 inline" /> New group
        </button>
        <button className={smallButton} onClick={() => void openSaved()} data-saved-messages>
          <Bookmark size={13} className="mr-1 inline" /> Saved
        </button>
        {(moderator || manager) && (
          <button className={smallButton} onClick={() => void openModeration()} data-moderation-open>
            <Shield size={13} className="mr-1 inline" /> Moderation
          </button>
        )}
        {invitations.length > 0 && (
          <span className="rounded-full bg-[var(--geegle-selected)] px-2 py-0.5 text-[11px]" data-pending-invitations>
            {invitations.length} group invitation{invitations.length === 1 ? '' : 's'}
          </span>
        )}
        {error && (
          <p className="ml-auto text-xs text-red-600 dark:text-red-400" role="alert" data-chat-error>
            {error}
            <button
              className="ml-2 underline underline-offset-2"
              onClick={() => {
                setError(null);
                void refreshConversations();
              }}
            >
              Retry
            </button>
          </p>
        )}
      </div>

      {loading && conversations.length === 0 ? (
        <div className="card flex items-center justify-center gap-2 p-8 text-sm text-[var(--geegle-muted)]">
          <Loader2 size={15} className="animate-spin" /> Loading chat…
        </div>
      ) : error && conversations.length === 0 ? (
        <div className="card p-6 text-center" role="alert" data-chat-failed>
          <p className="mb-3 text-sm text-neutral-600">{error}</p>
          <button className="btn-primary" onClick={() => void refreshConversations()}>
            Retry
          </button>
        </div>
      ) : (
        <div
          className="card flex min-h-0 flex-1 overflow-hidden p-0"
          style={{ '--chat-sidebar-width': `${sidebarWidth}px` } as CSSProperties}
        >
          <div
            data-tutorial="chat-sidebar"
            className={`w-full shrink-0 flex-col border-r border-neutral-200 bg-[var(--geegle-chat)] transition-colors dark:border-[var(--geegle-border)] md:flex md:w-[var(--chat-sidebar-width)] ${              selectedId ? 'hidden md:flex' : 'flex'
            }`}
            aria-label="Conversations"
          >
            <div className="flex items-center gap-1 border-b border-neutral-200 px-2 py-1.5 dark:border-[var(--geegle-border)]">
              <label className="flex items-center gap-1 text-[11px]">
                <input
                  type="checkbox"
                  checked={unreadOnly}
                  onChange={(event) => setUnreadOnly(event.target.checked)}
                  data-unread-filter
                />
                Unread only
              </label>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
              {visibleConversations.length === 0 ? (
                <p className="p-3 text-xs text-[var(--geegle-muted)]">
                  {unreadOnly ? 'No unread conversations.' : 'No conversations yet. Start one from the buttons above.'}
                </p>
              ) : (
                visibleConversations.map((conversation) => {
                  const last = conversation.lastMessage;
                  const preview = last
                    ? `${last.mine ? 'You: ' : ''}${last.forwarded ? 'Forwarded message' : last.body ?? ''}`
                    : 'No messages yet';
                  const selectedRow = conversation.id === selectedId;
                  return (
                    <div
                      key={conversation.id}
                      className={`group/row relative mb-0.5 flex items-stretch rounded ${
                        selectedRow
                          ? 'bg-[var(--geegle-selected)]'
                          : 'hover:bg-[var(--geegle-hover)]'
                      }`}
                      data-conversation={conversation.id}
                      data-conversation-kind={conversation.kind}
                      data-pinned={conversation.pinned ? 'true' : 'false'}
                    >
                      <button
                        className="flex min-w-0 flex-1 items-start gap-2 rounded px-2 py-1.5 text-left"
                        onClick={() => {
                          setSelectedId(conversation.id);
                          setMenuFor(null);
                          setRowMenu(null);
                        }}
                        aria-current={selectedRow ? 'true' : undefined}
                      >
                        <Avatar
                          path={conversation.kind === 'group' ? conversation.iconPath : conversation.otherAvatarPath}
                          name={conversation.title}
                          size={28}
                          group={conversation.kind === 'group'}
                          className="mt-0.5"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline justify-between gap-1">
                            <span className="flex min-w-0 items-center gap-1">
                              <span className="truncate text-sm font-medium">{conversation.title}</span>
                              {conversation.pinned && (
                                <Pin size={10} className="shrink-0 text-neutral-400" aria-label="Pinned" />
                              )}
                              {conversation.muted && (
                                <span className="text-[9px] uppercase text-[var(--geegle-muted)]">muted</span>
                              )}
                            </span>
                            <span className="shrink-0 text-[10px] text-neutral-400">
                              {relativeStamp(conversation.lastActivityAt)}
                            </span>
                          </span>
                          <span className="flex items-center justify-between gap-1">
                            <span className="truncate text-xs text-[var(--geegle-muted)]">{preview}</span>
                            {conversation.unread > 0 && conversation.kind === 'public' && (
                              <span
                                className="h-2 w-2 shrink-0 rounded-full bg-[var(--geegle-accent)]"
                                aria-label="Unread public messages"
                                data-unread-dot="true"
                              />
                            )}
                            {conversation.unread > 0 && conversation.kind !== 'public' && (
                              <span
                                className="shrink-0 rounded-full bg-[var(--geegle-accent)] px-1.5 text-[10px] font-semibold leading-4 text-[var(--geegle-accent-ink)]"
                                aria-label={`${conversation.unread} unread`}
                                data-unread={conversation.unread}
                              >
                                {unreadBadge(conversation.unread)}
                              </span>
                            )}
                          </span>
                        </span>
                      </button>
                      {conversation.kind !== 'public' && (
                        <button
                          className={`${iconButton} my-auto mr-1 h-6 w-6 shrink-0 p-0.5 opacity-0 focus:opacity-100 group-hover/row:opacity-100`}
                          aria-label={`Options for ${conversation.title}`}
                          aria-haspopup="menu"
                          aria-expanded={rowMenu === conversation.id}
                          data-conversation-menu={conversation.id}
                          onClick={() => setRowMenu(rowMenu === conversation.id ? null : conversation.id)}
                        >
                          <MoreVertical size={12} />
                        </button>
                      )}
                      {rowMenu === conversation.id && (
                        <>
                          <div className="fixed inset-0 z-10" onClick={() => setRowMenu(null)} aria-hidden="true" />
                          <div className="absolute right-1 top-full z-20 w-40 rounded-md border border-neutral-200 bg-[var(--geegle-card)] p-1 shadow-lg dark:border-[var(--geegle-border)]" role="menu">
                            <button className={menuItem} role="menuitem" onClick={() => void toggleConversationPin(conversation)}>
                              {conversation.pinned ? <PinOff size={12} /> : <Pin size={12} />}
                              {conversation.pinned ? 'Unpin conversation' : 'Pin conversation'}
                            </button>
                            <button className={menuItem} role="menuitem" onClick={() => void toggleConversationMute(conversation)}>
                              <BellIcon muted={conversation.muted} />
                              {conversation.muted ? 'Unmute' : 'Mute conversation'}
                            </button>
                            <button className={menuItem} role="menuitem" onClick={() => void markUnread(conversation)}>
                              <MessageSquare size={12} /> Mark as unread
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize conversations"
            aria-valuenow={sidebarWidth}
            aria-valuemin={200}
            aria-valuemax={420}
            tabIndex={0}
            data-chat-resizer
            data-tutorial="chat-resizer"
            className="hidden w-1.5 shrink-0 cursor-col-resize touch-none select-none border-r border-neutral-200 bg-[var(--geegle-chat)] hover:bg-[var(--geegle-selected)] focus-visible:bg-[var(--geegle-selected)] md:block dark:border-[var(--geegle-border)]"
            onPointerDown={(event) => {
              event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
              resizeStart.current = { x: event.clientX, width: sidebarWidthRef.current };
            }}
            onPointerMove={(event) => {
              if (!resizeStart.current) return;
              setSidebarWidth(clampChatSidebarWidth(resizeStart.current.width + event.clientX - resizeStart.current.x));
            }}
            onPointerUp={(event) => {
              if (!resizeStart.current) return;
              resizeStart.current = null;
              event.currentTarget.releasePointerCapture(event.pointerId);
              void saveChatSidebarWidth(userId, sidebarWidthRef.current);
            }}
            onPointerCancel={() => {
              resizeStart.current = null;
            }}
            onDoubleClick={() => {
              setSidebarWidth(256);
              void saveChatSidebarWidth(userId, 256);
            }}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
              event.preventDefault();
              const next = clampChatSidebarWidth(sidebarWidthRef.current + (event.key === 'ArrowLeft' ? -16 : 16));
              setSidebarWidth(next);
              void saveChatSidebarWidth(userId, next);
            }}
          />

          <div className={`min-w-0 flex-1 flex-col md:flex ${selectedId ? 'flex' : 'hidden md:flex'}`}>
            {!selected ? (
              <div className="flex h-full items-center justify-center p-6 text-sm text-[var(--geegle-muted)]">
                Choose a conversation.
              </div>
            ) : (
              <>
                <div className="flex items-center gap-1.5 border-b border-neutral-200 px-2 py-1.5 dark:border-[var(--geegle-border)]">
                  <button
                    className={`${iconButton} md:hidden`}
                    onClick={() => setSelectedId(null)}
                    aria-label="Back to conversations"
                  >
                    <ArrowLeft size={15} />
                  </button>
                  {selected.kind === 'group' && (
                    <label className="relative cursor-pointer" title="Change group icon">
                      <Avatar path={selected.iconPath} name={selected.title} size={28} group />
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="sr-only"
                        data-group-icon-input
                        onChange={(event) => void changeGroupIcon(event.target.files?.[0] ?? null)}
                      />
                      <span className="absolute -bottom-0.5 -right-0.5 rounded-full bg-[var(--geegle-card)] p-0.5 shadow">
                        <ImagePlus size={10} />
                      </span>
                    </label>
                  )}
                  <div className="min-w-0 flex-1">
                    {selected.kind === 'dm' && selected.otherUserId ? (
                      <button
                        className="block max-w-full truncate text-left text-sm font-semibold hover:underline"
                        data-chat-title
                        onClick={() => setProfileUser(selected.otherUserId)}
                      >
                        {selected.title}
                      </button>
                    ) : (
                      <h2 className="truncate text-sm font-semibold" data-chat-title>
                        {selected.title}
                      </h2>
                    )}
                    <p className="truncate text-[11px] text-[var(--geegle-muted)]" data-typing>
                      {typingLabel ?? kindLabel(selected)}
                    </p>
                  </div>
                  <button className={iconButton} aria-label="Pinned messages" data-pinned-messages onClick={() => void openPinned()}>
                    <Pin size={15} />
                  </button>
                  {(selected.kind === 'dm' || selected.kind === 'public') && (
                    <button
                      className={iconButton}
                      aria-label="Message background"
                      data-background-editor
                      aria-expanded={backgroundOpen}
                      onClick={() => setBackgroundOpen((open) => !open)}
                    >
                      <Palette size={15} />
                    </button>
                  )}
                  {selected.kind === 'group' && (
                    <>
                      <button className={iconButton} aria-label="Group members" data-group-members onClick={() => void openMembers()}>
                        <Users size={15} />
                      </button>
                      <button
                        className={iconButton}
                        aria-label="Group options"
                        aria-haspopup="menu"
                        aria-expanded={menuFor === 'header'}
                        onClick={() => setMenuFor(menuFor === 'header' ? null : 'header')}
                      >
                        <MoreVertical size={15} />
                      </button>
                      {menuFor === 'header' && (
                        <>
                          <div className="fixed inset-0 z-10" onClick={() => setMenuFor(null)} aria-hidden="true" />
                          <div
                            className="absolute right-2 top-16 z-20 w-40 rounded-md border border-neutral-200 bg-[var(--geegle-card)] p-1 shadow-lg dark:border-[var(--geegle-border)]"
                            role="menu"
                          >
                            <button
                              className={menuItem}
                              role="menuitem"
                              onClick={() => {
                                setMenuFor(null);
                                setTitleDraft(selected.title);
                                setPicker('renaming');
                              }}
                            >
                              <Pencil size={12} /> Rename group
                            </button>
                            <button
                              className={menuItem}
                              role="menuitem"
                              onClick={() => {
                                setMenuFor(null);
                                void openFriends('invite');
                              }}
                            >
                              <UserPlus size={12} /> Invite
                            </button>
                            <button
                              className={menuItem}
                              role="menuitem"
                              onClick={() => {
                                setMenuFor(null);
                                void leave();
                              }}
                            >
                              <X size={12} /> Leave group
                            </button>
                          </div>
                        </>
                      )}
                    </>
                  )}
                </div>

                <div className="relative min-h-0 flex-1" data-chat-surface>
                  {(selected.kind === 'dm' || selected.kind === 'public') && (
                    <BackgroundLayer background={shownBackground} imageUrl={shownBackgroundUrl} />
                  )}
                  <div
                    ref={threadRef}
                    className="relative h-full overflow-y-auto px-2 py-2"
                    data-chat-thread
                    onScroll={(event) => {
                      const element = event.currentTarget;
                      const bottom =
                        element.scrollHeight - element.scrollTop - element.clientHeight < 80;
                      stickToBottom.current = bottom;
                      setAtBottom(bottom);
                      if (bottom) setNewBelow(false);
                    }}
                  >
                    {backgroundOpen && (selected.kind === 'dm' || selected.kind === 'public') && (
                      <ChatBackgroundEditor
                        conversationId={selected.id}
                        userId={userId}
                        background={background}
                        imageUrl={backgroundUrl}
                        onPreview={(next, url) => {
                          setPreviewBackground(next);
                          setPreviewUrl(url);
                        }}
                        onSaved={(next, url) => {
                          setBackground(next);
                          setBackgroundUrl(url);
                          setPreviewBackground(null);
                          setPreviewUrl(null);
                        }}
                        onClose={() => setBackgroundOpen(false)}
                        onError={(message) => setError(message)}
                      />
                    )}
                    {hasMore && (
                      <div className="mb-2 text-center">
                        <button
                          className="text-xs text-[var(--geegle-muted)] underline-offset-2 hover:underline disabled:opacity-50"
                          onClick={() => void loadOlder()}
                          disabled={olderLoading}
                        >
                          {olderLoading ? 'Loading…' : 'Load earlier messages'}
                        </button>
                      </div>
                    )}
                    {threadError && messages.length === 0 ? (
                      <div className="p-3 text-center" role="alert" data-thread-error>
                        <p className="mb-2 text-xs text-neutral-600">{threadError}</p>
                        <button className="btn-primary px-3 py-1 text-xs" onClick={() => void loadThread(selected.id)}>
                          Retry
                        </button>
                      </div>
                    ) : !threadReady ? (
                      <div className="py-6" aria-hidden="true" />
                    ) : messages.length === 0 && pending.length === 0 ? (
                      <p className="py-8 text-center text-xs text-[var(--geegle-muted)]" data-empty-thread>
                        No messages yet.
                      </p>
                    ) : (
                      messages.map((message, index) => {
                        const previous = messages[index - 1];
                        const separator = showSeparators
                          ? messageSeparator(previous?.createdAt ?? null, message.createdAt)
                          : null;
                        const showAuthor =
                          Boolean(separator) ||
                          !previous ||
                          previous.authorId !== message.authorId ||
                          previous.moderated !== message.moderated;
                        return (
                          <Fragment key={message.id}>
                            {separator && (
                              <div
                                className="my-2 text-center text-[10px] uppercase tracking-wide text-[var(--geegle-muted)]"
                                data-chat-separator={separator.kind}
                              >
                                {separator.kind === 'date' ? separator.label : `— ${separator.label} —`}
                              </div>
                            )}
                            <MessageRow
                              message={message}
                              showAuthor={showAuthor}
                              menuOpen={menuFor === message.id}
                              editing={editingId === message.id}
                              editText={editText}
                              busy={Boolean(busy)}
                              highlighted={focusId === message.id}
                              avatarUrlPath={message.authorAvatarPath}
                              showReceipt={message.id === lastMineId}
                              onOpenImage={setImageView}
                              onToggleMenu={() => setMenuFor(menuFor === message.id ? null : message.id)}
                              onCloseMenu={() => setMenuFor(null)}
                              onStartEdit={() => startEdit(message)}
                              onEditText={setEditText}
                              onSaveEdit={() => void saveEdit()}
                              onCancelEdit={() => {
                                setEditingId(null);
                                setEditText('');
                              }}
                              onUnsend={() => void unsend(message)}
                              canModerate={manager && !message.mine && !message.moderated}
                              onModerate={() => openManagerUnsend(message)}
                              onHide={() => void hide(message)}
                              onForward={() => {
                                setMenuFor(null);
                                setForwardFor(message.id);
                              }}
                              onReport={() => void report(message)}
                              onOpenOriginal={() => openOriginal(message)}
                              onOpenReply={() => {
                                if (message.replyTo?.available) void jumpToMessage(message.replyTo.messageId);
                              }}
                              onReply={() => {
                                setMenuFor(null);
                                setReplyTarget(message);
                              }}
                              onReact={(emoji) => void react(message, emoji)}
                              onPin={() => void togglePin(message)}
                              onSave={() => void toggleSave(message)}
                              onCopy={() => void copyMessage(message)}
                              onProfile={() => {
                                if (message.authorId) setProfileUser(message.authorId);
                              }}
                              invitationStatus={
                                message.payload
                                  ? invitationStatus[message.payload.invitationId] ?? null
                                  : null
                              }
                              onRespondInvitation={(id, accept) => void respondInvite(id, accept)}
                            />
                          </Fragment>
                        );
                      })
                    )}
                    {pending.map((entry) => (
                      <div key={entry.tempId} className="flex flex-row-reverse items-start gap-1.5 px-1 py-0.5" data-pending={entry.tempId}>
                        <div className="flex max-w-[75%] flex-col items-end">
                          <div className="bubble bubble-out rounded-br-md opacity-80">
                            <span className="whitespace-pre-wrap">{entry.body}</span>
                          </div>
                          <span className="mt-0.5 px-1 text-[10px] text-[var(--geegle-muted)]" data-pending-state={entry.error ? 'failed' : 'sending'}>
                            {entry.error ? (
                              <>
                                Failed · {entry.error}{' '}
                                <button className="underline underline-offset-2" onClick={() => void retryPending(entry)} data-retry>
                                  Retry
                                </button>
                              </>
                            ) : (
                              'Sending…'
                            )}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                  {!atBottom && (
                    <button
                      className="absolute bottom-2 right-2 flex items-center gap-1 rounded-full border border-neutral-200 bg-[var(--geegle-card)] px-2 py-1.5 text-[11px] shadow-md dark:border-[var(--geegle-border)]"
                      aria-label={newBelow ? 'Jump to latest messages' : 'Jump to latest message'}
                      data-jump-latest
                      data-new-below={newBelow ? 'true' : 'false'}
                      onClick={() => {
                        const element = threadRef.current;
                        if (element) element.scrollTop = element.scrollHeight;
                        stickToBottom.current = true;
                        setNewBelow(false);
                      }}
                    >
                      <ArrowDown size={15} />
                      {newBelow && (
                        <span className="flex items-center gap-1">
                          <span className="h-1.5 w-1.5 rounded-full bg-[var(--geegle-accent)]" />
                          New
                        </span>
                      )}
                    </button>
                  )}
                </div>

                <form
                  data-tutorial="chat-composer"
                  className="border-t border-neutral-200 p-2 dark:border-[var(--geegle-border)]"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void submit();
                  }}
                >
                  {replyTarget && (
                    <div className="mb-1 flex items-start gap-2 rounded border-l-2 border-[var(--geegle-accent)] bg-[var(--geegle-selected)] px-2 py-1 text-[11px]" data-reply-composer>
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">Replying to {replyTarget.authorName}</span>
                        <span className="block truncate text-[var(--geegle-muted)]">{replyTarget.body}</span>
                      </span>
                      <button type="button" onClick={() => setReplyTarget(null)} aria-label="Cancel reply">
                        <X size={12} />
                      </button>
                    </div>
                  )}
                  {attachment && (
                    <div
                      className="mb-1 flex items-center gap-2 rounded border border-neutral-200 bg-[var(--geegle-selected)] p-1.5 dark:border-[var(--geegle-border)]"
                      data-attachment-preview
                    >
                      <img
                        src={attachment.previewUrl}
                        alt="Selected picture"
                        className="h-14 w-14 rounded object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-medium">Picture ready</p>
                        {upload?.error ? (
                          <p className="text-[11px] text-red-600 dark:text-red-400" data-upload-error>
                            {upload.error}{' '}
                            <button
                              type="button"
                              className="underline underline-offset-2"
                              onClick={() => void submitAttachment(draft.trim())}
                              data-upload-retry
                            >
                              Retry
                            </button>
                          </p>
                        ) : upload ? (
                          <div className="mt-1 h-1 w-full overflow-hidden rounded bg-neutral-200 dark:bg-neutral-700">
                            <div
                              className="h-1 rounded bg-[var(--geegle-accent)] transition-all"
                              style={{ width: `${upload.progress}%` }}
                              data-upload-progress={upload.progress}
                            />
                          </div>
                        ) : (
                          <p className="text-[11px] text-[var(--geegle-muted)]">
                            Sent with your next message
                          </p>
                        )}
                      </div>
                      <button type="button" onClick={clearAttachment} aria-label="Cancel picture" data-attachment-cancel>
                        <X size={13} />
                      </button>
                    </div>
                  )}
                  <div className="flex items-end gap-1.5">
                  <div className="relative flex min-w-0 flex-1 items-end gap-1.5">
                    {mentionQuery !== null && mentionCandidates.length > 0 && (
                      <div className="absolute bottom-full left-0 z-20 mb-1 w-56 rounded-md border border-neutral-200 bg-[var(--geegle-card)] p-1 shadow-lg dark:border-[var(--geegle-border)]" role="listbox" data-mentions>
                        {mentionCandidates.map((name, index) => (
                          <button
                            key={name}
                            type="button"
                            className={`${menuItem} ${index === suggestionIndex ? 'bg-[var(--geegle-selected)]' : ''}`}
                            onClick={() => insertMention(name)}
                          >
                            @{name}
                          </button>
                        ))}
                      </div>
                    )}
                    {selected.kind !== 'public' && (
                      <>
                        <input
                          ref={attachRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="hidden"
                          data-attachment-input
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            event.target.value = '';
                            if (file) void pickAttachment(file);
                          }}
                        />
                        <button
                          type="button"
                          className="btn-ghost h-[34px] px-2"
                          aria-label="Attach a picture"
                          title="Attach a picture"
                          onClick={() => attachRef.current?.click()}
                          disabled={upload !== null && upload.error === null}
                          data-attach-button
                        >
                          <ImagePlus size={15} />
                        </button>
                      </>
                    )}
                    <textarea
                      className="input max-h-24 min-h-[34px] flex-1 resize-none py-1.5 text-sm"
                      rows={1}
                      value={draft}
                      maxLength={4000}
                      placeholder={`Message ${selected.title}`}
                      aria-label="Message text"
                      onChange={(event) => onDraftChange(event.target.value)}
                      onKeyDown={(event) => {
                        if (mentionQuery !== null && mentionCandidates.length > 0) {
                          if (event.key === 'ArrowDown') {
                            event.preventDefault();
                            setSuggestionIndex((index) => (index + 1) % mentionCandidates.length);
                            return;
                          }
                          if (event.key === 'ArrowUp') {
                            event.preventDefault();
                            setSuggestionIndex((index) => (index - 1 + mentionCandidates.length) % mentionCandidates.length);
                            return;
                          }
                          if (event.key === 'Tab' || event.key === 'Enter') {
                            event.preventDefault();
                            insertMention(mentionCandidates[suggestionIndex]);
                            return;
                          }
                        }
                        if (event.key === 'Enter' && !event.shiftKey) {
                          event.preventDefault();
                          void submit();
                        }
                        if (event.key === 'Escape') setReplyTarget(null);
                      }}
                    />
                    <button
                      className="btn-primary px-3 py-1.5"
                      type="submit"
                      disabled={!draft.trim() && !attachment}
                      aria-label="Send message"
                    >
                      {busy === 'send' ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
                    </button>
                  </div>
                  </div>
                </form>
              </>
            )}
          </div>
        </div>
      )}

      {notice && (
        <p className="mt-2 text-xs text-emerald-700 dark:text-emerald-400" role="status" data-chat-notice>
          {notice}
        </p>
      )}

      {forwardFor && selected && (
        <ForwardDialog
          conversations={conversations}
          sourceId={selected.id}
          busy={Boolean(busy)}
          onPick={(conversationId) => void forward(conversationId)}
          onClose={() => setForwardFor(null)}
        />
      )}

      {imageView && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-label="Picture"
          data-image-viewer
          onClick={() => setImageView(null)}
        >
          <img src={imageView} alt="Full size picture" className="max-h-full max-w-full rounded" />
          <button
            type="button"
            className="absolute right-3 top-3 rounded-full bg-black/60 p-2 text-white"
            aria-label="Close picture"
            onClick={() => setImageView(null)}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {profileUser && (
        <Modal title="Profile" onClose={() => setProfileUser(null)}>
          <ProfileView
            userId={profileUser}
            onMessage={(other) => {
              setProfileUser(null);
              setPicker('dm');
              void loadSocial().then((result) => {
                if (!result.ok || !result.data) return;
                setFriends(result.data.friends);
                const friend = result.data.friends.find((entry) => entry.userId === other);
                if (friend) void startDirectMessage(friend);
              });
            }}
          />
        </Modal>
      )}

      {modTarget && (
        <Modal title="Remove message for everyone" onClose={() => setModTarget(null)}>
          <p className="mb-2 text-xs text-[var(--geegle-muted)]">
            {modTarget.authorName}’s message is removed for every member. Its picture is
            released by the server, so the uploader does not need to be online.
          </p>
          <label className="mb-1 block text-xs font-medium" htmlFor="moderation-reason">
            Reason (kept in the moderation history)
          </label>
          <textarea
            id="moderation-reason"
            className="input mb-2 w-full text-sm"
            rows={2}
            maxLength={500}
            value={modReason}
            onChange={(event) => setModReason(event.target.value)}
          />
          <div className="flex justify-end gap-2">
            <button className={smallButton} onClick={() => setModTarget(null)}>
              Cancel
            </button>
            <button
              className={smallButton}
              disabled={modWorking}
              onClick={() => void confirmManagerUnsend()}
              data-confirm-moderation
            >
              {modWorking ? 'Removing…' : 'Remove for everyone'}
            </button>
          </div>
        </Modal>
      )}

      {modOpen && (
        <Modal title="Moderation" onClose={() => setModOpen(false)}>
          <p className="mb-2 text-xs text-[var(--geegle-muted)]">
            Public messages only. Private reports show what was reported and who reported
            it, never the message itself.
          </p>
          {modBusy && (
            <p className="mb-2 flex items-center gap-1 text-xs text-[var(--geegle-muted)]">
              <Loader2 size={12} className="animate-spin" /> Working
            </p>
          )}
          <div className="mb-3 max-h-64 space-y-2 overflow-y-auto" data-moderation-queue>
            {modQueue.length === 0 ? (
              <p className="text-xs text-[var(--geegle-muted)]">No open reports.</p>
            ) : (
              modQueue.map((report) => (
                <div key={report.reportId} className="rounded-md border border-neutral-200 p-2 text-xs dark:border-[var(--geegle-border)]" data-report={report.reportId}>
                  <p className="font-medium">
                    {report.conversationTitle} · {report.authorName}
                  </p>
                  <p className="text-[var(--geegle-muted)]">
                    Reported by {report.reporter}: “{report.reason}”
                  </p>
                  {report.body !== null ? (
                    <p className="mt-1 whitespace-pre-wrap break-words rounded bg-neutral-100 p-1.5 dark:bg-neutral-800">
                      {report.body}
                    </p>
                  ) : (
                    <p className="mt-1 italic text-[var(--geegle-muted)]">
                      {report.alreadyRemoved ? 'Message already removed.' : 'Private message — content withheld.'}
                    </p>
                  )}
                  {moderator ? (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {report.kind === 'public' && !report.alreadyRemoved && (
                        <button className={smallButton} disabled={modBusy} onClick={() => void moderateRemove(report)}>
                          Remove message
                        </button>
                      )}
                      {report.kind === 'public' && (
                        <button className={smallButton} disabled={modBusy} onClick={() => void moderateMute(report)}>
                          Pause author
                        </button>
                      )}
                      <button className={smallButton} disabled={modBusy} onClick={() => void moderateDismiss(report)}>
                        Dismiss
                      </button>
                    </div>
                  ) : (
                    <p className="mt-1.5 text-[11px] text-[var(--geegle-muted)]">
                      Reports are actioned by chat moderators. Your removals are recorded in
                      the history below.
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
          <p className="mb-1 text-xs font-medium">Recent moderation</p>
          <ul className="max-h-40 space-y-1 overflow-y-auto text-[11px] text-[var(--geegle-muted)]">
            {modHistory.length === 0 ? (
              <li>Nothing yet.</li>
            ) : (
              modHistory.map((entry) => (
                <li key={entry.id} data-moderation-action={entry.id}>
                  {new Date(entry.createdAt).toLocaleString()} · {entry.action}
                  {entry.targetUser ? ' · ' + entry.targetUser : ''}
                  {entry.reason ? ' — ' + entry.reason : ''}
                </li>
              ))
            )}
          </ul>
        </Modal>
      )}

      {picker === 'dm' && (
        <Modal title="New direct message" onClose={() => setPicker(null)}><div data-picker>
          {friends.length === 0 ? (
            <p className="text-xs text-[var(--geegle-muted)]">
              Direct messages need an accepted friend. Add one from the Friends tab first.
            </p>
          ) : (
            <div className="max-h-64 overflow-y-auto">
              {friends.map((friend) => (
                <button
                  key={friend.userId}
                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-50"
                  disabled={Boolean(busy)}
                  onClick={() => void startDirectMessage(friend)}
                  data-start-dm={friend.userId}
                >
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-neutral-200 text-xs">
                    {initials(friend.alias ?? friend.username)}
                  </span>
                  <span className="truncate">{friend.alias ?? friend.username}</span>
                </button>
              ))}
            </div>
          )}
        </div></Modal>
      )}

      {(picker === 'group' || picker === 'renaming') && (
        <Modal title={picker === 'renaming' ? 'Rename group' : 'New group'} onClose={() => setPicker(null)}>
          <label className="label" htmlFor="chat-group-title">
            Group name
          </label>
          <input
            id="chat-group-title"
            className="input mb-3"
            value={titleDraft}
            maxLength={60}
            autoFocus
            onChange={(event) => setTitleDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void (picker === 'renaming' ? submitRename() : submitGroup());
              }
            }}
          />
          <button
            className="btn-primary w-full"
            disabled={!titleDraft.trim() || Boolean(busy)}
            onClick={() => void (picker === 'renaming' ? submitRename() : submitGroup())}
          >
            {picker === 'renaming' ? 'Save name' : 'Create group'}
          </button>
        </Modal>
      )}

      {picker === 'invite' && (
        <Modal title="Invite to group" onClose={() => setPicker(null)}>
          {friends.filter((friend) => !friendIds.has(friend.userId)).length === 0 ? (
            <p className="text-xs text-[var(--geegle-muted)]">
              Every friend is already in this group.
            </p>
          ) : (
            <div className="max-h-64 overflow-y-auto">
              {friends
                .filter((friend) => !friendIds.has(friend.userId))
                .map((friend) => (
                  <button
                    key={friend.userId}
                    className="flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-sm hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-50"
                    disabled={Boolean(busy)}
                    onClick={() => void invite(friend.userId)}
                    data-invite={friend.userId}
                  >
                    <span className="truncate">{friend.alias ?? friend.username}</span>
                    <UserPlus size={13} />
                  </button>
                ))}
            </div>
          )}
          <p className="mt-2 text-[11px] text-[var(--geegle-muted)]">
            Invitations are cards in your private conversation. Nobody joins until they accept.
          </p>
        </Modal>
      )}

      {picker === 'members' && (
        <Modal title="Group members" onClose={() => setPicker(null)}>
          <label className="sr-only" htmlFor="member-search">Search members</label>
          <div className="relative mb-2">
            <Search size={13} className="absolute left-2 top-1/2 -translate-y-1/2 text-[var(--geegle-muted)]" />
            <input
              id="member-search"
              className="input pl-7"
              placeholder="Search members"
              value={memberQuery}
              onChange={(event) => setMemberQuery(event.target.value)}
              data-member-search
            />
          </div>
          <div className="mb-2 max-h-64 overflow-y-auto">
            {membersBusy && members.length === 0 ? (
              <p className="text-xs text-[var(--geegle-muted)]">Loading members…</p>
            ) : filteredMembers.length === 0 ? (
              <p className="text-xs text-[var(--geegle-muted)]">No members found.</p>
            ) : (
              filteredMembers.map((member) => (
                <div
                  key={member.userId}
                  className="flex items-center justify-between gap-2 border-b border-neutral-200 py-1.5 text-sm last:border-0 dark:border-[var(--geegle-border)]"
                  data-member={member.userId}
                >
                  <span className="truncate">
                    {member.username}
                    {member.role === 'owner' && (
                      <span className="ml-1 text-[10px] uppercase tracking-wide text-[var(--geegle-muted)]">
                        owner
                      </span>
                    )}
                  </span>
                  {selected?.role === 'owner' && member.role !== 'owner' && (
                    <button
                      className={smallButton}
                      disabled={Boolean(busy)}
                      onClick={() => void makeOwner(member)}
                    >
                      Make owner
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
          <button className={smallButton} onClick={() => void openFriends('invite')}>
            <UserPlus size={12} className="mr-1 inline" /> Invite a friend
          </button>
        </Modal>
      )}

      {picker === 'saved' && (
        <Modal title="Saved messages" onClose={() => setPicker(null)}>
          {savedBusy ? (
            <p className="text-xs text-[var(--geegle-muted)]">Loading…</p>
          ) : saved.length === 0 ? (
            <p className="text-xs text-[var(--geegle-muted)]">No saved messages.</p>
          ) : (
            <div className="max-h-72 space-y-1 overflow-y-auto">
              {saved.map((entry) => (
                <button
                  key={entry.messageId}
                  className="block w-full rounded border border-neutral-200 p-2 text-left text-xs hover:bg-neutral-100 dark:border-[var(--geegle-border)] dark:hover:bg-neutral-800"
                  onClick={() => {
                    setPicker(null);
                    setSelectedId(entry.conversationId);
                    void jumpToMessage(entry.messageId);
                  }}
                  data-saved-message={entry.messageId}
                >
                  <span className="font-medium">{entry.authorName} · {entry.conversationTitle}</span>
                  <span className="mt-0.5 block line-clamp-2 text-[var(--geegle-muted)]">{entry.body}</span>
                </button>
              ))}
            </div>
          )}
        </Modal>
      )}

      {picker === 'pinned' && (
        <Modal title="Pinned messages" onClose={() => setPicker(null)}>
          {pinned.length === 0 ? (
            <p className="text-xs text-[var(--geegle-muted)]">No pinned messages.</p>
          ) : (
            <div className="max-h-72 space-y-1 overflow-y-auto">
              {pinned.map((entry) => (
                <button
                  key={entry.messageId}
                  className="block w-full rounded border border-neutral-200 p-2 text-left text-xs hover:bg-neutral-100 dark:border-[var(--geegle-border)] dark:hover:bg-neutral-800"
                  onClick={() => {
                    setPicker(null);
                    void jumpToMessage(entry.messageId);
                  }}
                  data-pinned-message={entry.messageId}
                >
                  <span className="font-medium">{entry.authorName}</span>
                  <span className="mt-0.5 block line-clamp-2 text-[var(--geegle-muted)]">{entry.body}</span>
                </button>
              ))}
            </div>
          )}
        </Modal>
      )}

      {invitations.length > 0 && picker !== 'saved' && picker !== 'pinned' && (
        <div className="fixed bottom-4 left-1/2 z-40 w-[min(28rem,92vw)] -translate-x-1/2 rounded-md border border-[var(--geegle-border)] bg-[var(--geegle-card)] p-2 shadow-xl" data-invitation-banner>
          <div className="flex items-start gap-2 text-xs">
            <Users size={14} className="mt-0.5 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="font-medium">{invitations[0].inviterName} invited you to {invitations[0].title}</p>
              <p className="text-[var(--geegle-muted)]">Open the private conversation to respond.</p>
            </div>
            <button
              className="underline underline-offset-2"
              onClick={() => {
                const invitation = invitations[0];
                setSelectedId(invitation.messageId ? selectedId : invitation.conversationId);
                setInvitations((current) => current.slice(1));
              }}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function BellIcon({ muted }: { muted: boolean }) {
  return muted ? <Bell size={12} /> : <Bell size={12} />;
}
