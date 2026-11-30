// An individual profile screen: picture, alias, canonical handle, bio and the
// relationship controls that actually apply to the viewer. The server answers
// the relationship; this surface never guesses it.

import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Check, Loader2, MessageSquare, ShieldOff, UserMinus, UserPlus, X } from 'lucide-react';
import { Avatar } from './Avatar';
import { changeUsername, loadProfileCard, type ProfileCard } from '../lib/profile';
import {
  cancelRequest,
  removeFriend,
  respondToRequest,
  sendFriendRequest,
  unblockUser,
  blockUser,
} from '../lib/friends';

export function ProfileView({
  userId,
  onClose,
  onMessage,
  onEditProfile,
}: {
  userId: string;
  /** Absent means the screen is the page itself (own profile). */
  onClose?: () => void;
  onMessage?: (userId: string) => void;
  onEditProfile?: () => void;
}) {
  const [card, setCard] = useState<ProfileCard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [handleDraft, setHandleDraft] = useState('');

  const refresh = useCallback(async () => {
    setLoading(true);
    const result = await loadProfileCard(userId);
    if (result.ok) {
      setCard(result.data);
      setHandleDraft(result.data?.username ?? '');
      setError(null);
    } else {
      setError(result.error ?? 'That profile could not be loaded.');
    }
    setLoading(false);
  }, [userId]);

  useEffect(() => {
    setCard(null);
    void refresh();
  }, [refresh]);

  const act = async (action: () => Promise<{ ok: boolean; error?: string }>, message: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await action();
      if (!result.ok) setError(result.error ?? 'That did not work.');
      else {
        setNotice(message);
        await refresh();
      }
    } finally {
      setBusy(false);
    }
  };

  if (loading && !card) {
    return (
      <section className="card flex items-center justify-center gap-2 p-8 text-sm text-[var(--geegle-muted)]">
        <Loader2 size={15} className="animate-spin" /> Loading profile…
      </section>
    );
  }

  if (!card) {
    return (
      <section className="card p-6 text-center" role="alert">
        <p className="mb-3 text-sm">{error ?? 'That profile is not available.'}</p>
        {onClose && (
          <button className="btn-secondary" onClick={onClose}>
            Back
          </button>
        )}
      </section>
    );
  }

  const display = card.alias ?? card.username;

  return (
    <section className="card overflow-hidden" data-profile={card.userId} data-relation={card.relation} data-tutorial="profile-screen">
      <div className="flex items-center gap-2 border-b border-neutral-200 px-3 py-2 dark:border-[var(--geegle-border)]">
        {onClose ? (
          <button
            className="rounded-md p-1.5 text-[var(--geegle-muted)] hover:bg-neutral-100 dark:hover:bg-neutral-800"
            onClick={onClose}
            aria-label="Back"
          >
            <ArrowLeft size={16} />
          </button>
        ) : null}
        <h2 className="text-sm font-semibold">Profile</h2>
      </div>

      <div className="p-5">
        <div className="flex flex-col items-center gap-3 text-center sm:flex-row sm:items-start sm:text-left">
          <Avatar path={card.avatarPath} name={display} size={96} className="text-2xl" />
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-xl font-semibold" data-profile-name>
              {display}
            </h3>
            <p className="text-sm text-[var(--geegle-muted)]" data-profile-username>
              @{card.username}
            </p>
            {card.bio && (
              <p className="mt-2 whitespace-pre-wrap break-words text-sm" data-profile-bio>
                {card.bio}
              </p>
            )}
            <p className="mt-1 text-xs text-[var(--geegle-muted)]" data-profile-relation>
              {card.relation === 'friend'
                ? 'Friends'
                : card.relation === 'request_received'
                  ? 'Sent you a friend request'
                  : card.relation === 'request_sent'
                    ? 'Friend request pending'
                    : card.relation === 'blocked'
                      ? 'Blocked'
                      : card.relation === 'self'
                        ? 'This is you'
                        : 'Not friends yet'}
            </p>
          </div>
        </div>

        {card.relation === 'self' ? (
          <div className="mt-5 space-y-3">
            <button className="btn-secondary" onClick={onEditProfile}>
              Edit profile
            </button>
            <form
              className="rounded-md border border-neutral-200 p-3 dark:border-[var(--geegle-border)]"
              onSubmit={(event) => {
                event.preventDefault();
                const next = handleDraft.trim().toLowerCase();
                if (!next || next === card.username) return;
                void act(
                  async () => {
                    const result = await changeUsername(next);
                    return result.ok ? { ok: true } : result;
                  },
                  'Username changed. Sign in with the new username next time.',
                );
              }}
            >
              <label className="label" htmlFor="profile-username">
                Username
              </label>
              <div className="flex gap-2">
                <input
                  id="profile-username"
                  className="input flex-1"
                  value={handleDraft}
                  maxLength={20}
                  pattern="[A-Za-z0-9_]{3,20}"
                  onChange={(event) => setHandleDraft(event.target.value)}
                />
                <button
                  className="btn-secondary"
                  disabled={busy || handleDraft.trim().toLowerCase() === card.username}
                >
                  {busy ? <Loader2 size={15} className="animate-spin" /> : 'Change'}
                </button>
              </div>
              <p className="mt-1 text-xs text-[var(--geegle-muted)]">
                Your account, saves, friends and messages stay the same. Password unchanged.
              </p>
            </form>
          </div>
        ) : (
          <div className="mt-5 flex flex-wrap justify-center gap-2 sm:justify-start">
            {card.canMessage && onMessage && (
              <button
                className="btn-primary"
                onClick={() => onMessage(card.userId)}
                data-profile-message
              >
                <MessageSquare size={15} className="mr-1 inline" /> Message
              </button>
            )}
            {card.relation === 'none' && (
              <button
                className="btn-primary"
                disabled={busy}
                onClick={() =>
                  void act(() => sendFriendRequest(card.userId), 'Friend request sent.')
                }
                data-profile-add
              >
                <UserPlus size={15} className="mr-1 inline" /> Add friend
              </button>
            )}
            {card.relation === 'request_sent' && card.requestId && (
              <button
                className="btn-secondary"
                disabled={busy}
                onClick={() =>
                  void act(() => cancelRequest(card.requestId as string), 'Request cancelled.')
                }
              >
                <X size={15} className="mr-1 inline" /> Cancel request
              </button>
            )}
            {card.relation === 'request_received' && card.requestId && (
              <>
                <button
                  className="btn-primary"
                  disabled={busy}
                  onClick={() =>
                    void act(
                      () => respondToRequest(card.requestId as string, true),
                      'Friend request accepted.',
                    )
                  }
                  data-profile-accept
                >
                  <Check size={15} className="mr-1 inline" /> Accept
                </button>
                <button
                  className="btn-secondary"
                  disabled={busy}
                  onClick={() =>
                    void act(
                      () => respondToRequest(card.requestId as string, false),
                      'Friend request declined.',
                    )
                  }
                >
                  Decline
                </button>
              </>
            )}
            {card.relation === 'friend' && (
              <button
                className="btn-secondary"
                disabled={busy}
                onClick={() => void act(() => removeFriend(card.userId), 'Friend removed.')}
              >
                <UserMinus size={15} className="mr-1 inline" /> Remove friend
              </button>
            )}
            {card.relation === 'blocked' ? (
              <button
                className="btn-secondary"
                disabled={busy}
                onClick={() => void act(() => unblockUser(card.userId), 'Account unblocked.')}
              >
                <ShieldOff size={15} className="mr-1 inline" /> Unblock
              </button>
            ) : (
              <button
                className="text-xs text-[var(--geegle-muted)] underline underline-offset-2"
                disabled={busy}
                onClick={() => void act(() => blockUser(card.userId), 'Account blocked.')}
              >
                Block
              </button>
            )}
          </div>
        )}

        {notice && (
          <p className="mt-3 text-xs text-emerald-700 dark:text-emerald-400" role="status">
            {notice}
          </p>
        )}
        {error && (
          <p className="mt-3 text-xs text-red-600 dark:text-red-400" role="alert">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
