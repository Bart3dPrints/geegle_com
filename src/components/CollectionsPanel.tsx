// Personal and shared collections.
//
// Owners can rename, change visibility, delete (recoverable for 30 days) and
// manage contributors. Contributors can view and change the game list. Every
// mutation is re-checked by the database; this UI only offers what the policy
// allows.

import { useEffect, useMemo, useState } from 'react';
import { Globe2, Lock, Share2, Trash2, UserPlus, X } from 'lucide-react';
import type { GameEntry } from '../types';
import type { CollectionListEntry } from '../lib/libraryData';
import { can, type CollectionMember } from '../lib/collections';
import { useDialogDismiss } from '../lib/useDialogDismiss';
import { GameArt } from './GameArt';

export function CollectionsPanel({
  signedIn,
  userId,
  entries,
  gamesById,
  friends,
  membersFor,
  onLoadMembers,
  onCreate,
  onUpdate,
  onSetGames,
  onDelete,
  onRestore,
  onAddMember,
  onRemoveMember,
  onShare,
  onClose,
}: {
  signedIn: boolean;
  userId: string | null;
  entries: CollectionListEntry[];
  gamesById: Map<string, GameEntry>;
  friends: { userId: string; username: string }[];
  membersFor: (collectionId: string) => CollectionMember[];
  onLoadMembers: (collectionId: string) => Promise<void>;
  onCreate: (name: string, description: string, visibility: 'private' | 'friends') => Promise<string | null>;
  onUpdate: (id: string, name: string, description: string, visibility: 'private' | 'friends') => Promise<void>;
  onSetGames: (id: string, games: string[]) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onRestore: (id: string) => Promise<void>;
  onAddMember: (id: string, userId: string) => Promise<void>;
  onRemoveMember: (id: string, userId: string) => Promise<void>;
  onShare: (entry: CollectionListEntry) => void;
  onClose: () => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(entries[0]?.collection.id ?? null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<'private' | 'friends'>('private');
  const [newName, setNewName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [friendId, setFriendId] = useState('');
  useDialogDismiss(onClose);

  const selected = entries.find((entry) => entry.collection.id === selectedId) ?? null;

  useEffect(() => {
    if (!selectedId && entries[0]) setSelectedId(entries[0].collection.id);
  }, [entries, selectedId]);

  useEffect(() => {
    if (!selected) {
      setName('');
      setDescription('');
      setVisibility('private');
      return;
    }
    setName(selected.collection.name);
    setDescription(selected.collection.description);
    setVisibility(selected.collection.visibility);
    void onLoadMembers(selected.collection.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.collection.id, selected?.collection.name, selected?.collection.description, selected?.collection.visibility]);

  const active = useMemo(() => entries.filter((entry) => !entry.collection.deletedAt), [entries]);
  const deleted = useMemo(() => entries.filter((entry) => Boolean(entry.collection.deletedAt)), [entries]);
  const members = selected ? membersFor(selected.collection.id) : [];
  // Owner and contributor rights are decided by the same pure policy the
  // database enforces. The list RPC reports every viewer as a contributor, so
  // its `role` field is never used as a grant.
  const isOwner = Boolean(selected && userId && selected.collection.ownerId === userId);
  const canEditGames = selected ? can(selected.collection, members, userId, 'edit-games') : false;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'That change could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  if (!signedIn) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/60 p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label="Collections">
        <div className="card w-full max-w-md p-5" onClick={(event) => event.stopPropagation()}>
          <h2 className="mb-2">Collections</h2>
          <p className="mb-4 text-sm text-[var(--geegle-muted)]">Sign in to create collections and share them with friends.</p>
          <button type="button" className="btn-secondary w-full" onClick={onClose}>Close</button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/60 p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label="Collections">
      <div className="card flex max-h-[85vh] w-full max-w-3xl flex-col p-4" onClick={(event) => event.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2>Collections</h2>
          <button type="button" onClick={onClose} aria-label="Close collections">
            <X size={18} />
          </button>
        </div>

        {error && <p className="mb-2 text-sm text-red-600 dark:text-red-400" role="alert">{error}</p>}

        <div className="flex min-h-0 flex-1 flex-col gap-4 sm:flex-row">
          <div className="flex w-full shrink-0 flex-col sm:w-56">
            <form
              className="mb-2 flex gap-1"
              onSubmit={(event) => {
                event.preventDefault();
                const clean = newName.trim();
                if (!clean) return;
                void run(async () => {
                  await onCreate(clean, '', 'private');
                  setNewName('');
                });
              }}
            >
              <input className="input py-1 text-sm" value={newName} maxLength={60} placeholder="New collection" onChange={(event) => setNewName(event.target.value)} aria-label="New collection name" />
              <button type="submit" className="btn-primary px-2 py-1 text-xs" disabled={busy}>Add</button>
            </form>
            <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto" aria-label="Your collections">
              {active.map((entry) => (
                <li key={entry.collection.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(entry.collection.id)}
                    className={`flex w-full items-center gap-1.5 rounded px-2 py-1.5 text-left text-sm ${
                      selectedId === entry.collection.id ? 'accent-surface' : 'hover:bg-[var(--geegle-elevated)]'
                    }`}
                  >
                    {entry.collection.visibility === 'friends' ? <Globe2 size={13} /> : <Lock size={13} />}
                    <span className="min-w-0 flex-1 truncate">{entry.collection.name}</span>
                    <span className="text-[10px] opacity-70">{entry.collection.games.length}</span>
                  </button>
                </li>
              ))}
              {active.length === 0 && <li className="px-2 py-2 text-xs text-[var(--geegle-muted)]">No collections yet.</li>}
            </ul>
            {deleted.length > 0 && (
              <div className="mt-2 border-t border-[var(--geegle-border)] pt-2">
                <p className="mb-1 text-[11px] uppercase tracking-wide text-[var(--geegle-muted)]">Recently deleted</p>
                {deleted.map((entry) => (
                  <div key={entry.collection.id} className="flex items-center gap-1 py-0.5 text-xs">
                    <span className="min-w-0 flex-1 truncate">{entry.collection.name}</span>
                    <button type="button" className="underline underline-offset-2" onClick={() => void run(() => onRestore(entry.collection.id))}>
                      Restore
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1 overflow-y-auto">
            {selected ? (
              <div className="space-y-3">
                <div>
                  <label className="label" htmlFor="collection-name">Name</label>
                  <input
                    id="collection-name"
                    className="input"
                    value={name}
                    maxLength={60}
                    disabled={!isOwner}
                    onChange={(event) => setName(event.target.value)}
                  />
                </div>
                <div>
                  <label className="label" htmlFor="collection-description">Description</label>
                  <textarea
                    id="collection-description"
                    className="input min-h-[56px]"
                    value={description}
                    maxLength={280}
                    disabled={!isOwner}
                    onChange={(event) => setDescription(event.target.value)}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1 text-sm">
                    <input
                      type="checkbox"
                      checked={visibility === 'friends'}
                      disabled={!isOwner}
                      onChange={(event) => setVisibility(event.target.checked ? 'friends' : 'private')}
                    />
                    Share with friends
                  </label>
                  {isOwner && (
                    <button
                      type="button"
                      className="btn-secondary py-1 text-xs"
                      disabled={busy}
                      onClick={() => void run(() => onUpdate(selected.collection.id, name, description, visibility))}
                    >
                      Save changes
                    </button>
                  )}
                  <button type="button" className="btn-secondary py-1 text-xs" onClick={() => onShare(selected)}>
                    <Share2 size={13} /> Share to chat
                  </button>
                  {isOwner && (
                    <button
                      type="button"
                      className="btn-secondary py-1 text-xs"
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm(`Delete “${selected.collection.name}”? It stays recoverable for 30 days.`)) {
                          void run(() => onDelete(selected.collection.id));
                        }
                      }}
                    >
                      <Trash2 size={13} /> Delete
                    </button>
                  )}
                </div>

                {isOwner && (
                  <div className="rounded border border-[var(--geegle-border)] p-2">
                    <p className="mb-1 text-xs text-[var(--geegle-muted)]">Collaborators (friends)</p>
                    <div className="mb-1 flex flex-wrap gap-1">
                      {members.filter((member) => member.role === 'contributor').map((member) => {
                        const friend = friends.find((entry) => entry.userId === member.userId);
                        return (
                          <span key={member.userId} className="badge border border-[var(--geegle-border)]">
                            {friend?.username ?? 'Friend'}
                            <button type="button" aria-label={`Remove ${friend?.username ?? 'collaborator'}`} onClick={() => void run(() => onRemoveMember(selected.collection.id, member.userId))}>
                              <X size={11} />
                            </button>
                          </span>
                        );
                      })}
                      {members.filter((member) => member.role === 'contributor').length === 0 && (
                        <span className="text-xs text-[var(--geegle-muted)]">No collaborators yet.</span>
                      )}
                    </div>
                    <div className="flex gap-1">
                      <select className="input py-1 text-xs" value={friendId} onChange={(event) => setFriendId(event.target.value)} aria-label="Choose a friend">
                        <option value="">Choose a friend…</option>
                        {friends.map((friend) => (
                          <option key={friend.userId} value={friend.userId}>{friend.username}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn-secondary px-2 py-1 text-xs"
                        disabled={!friendId || busy}
                        onClick={() => void run(async () => {
                          await onAddMember(selected.collection.id, friendId);
                          setFriendId('');
                        })}
                      >
                        <UserPlus size={13} /> Add
                      </button>
                    </div>
                  </div>
                )}

                <div>
                  <p className="mb-1 text-xs text-[var(--geegle-muted)]">
                    {selected.collection.games.length} {selected.collection.games.length === 1 ? 'game' : 'games'}
                    {canEditGames ? ' · you can edit this list' : ''}
                  </p>
                  <ul className="space-y-1">
                    {selected.collection.games.map((gameId) => {
                      const game = gamesById.get(gameId);
                      return (
                        <li key={gameId} className="flex items-center gap-2 rounded border border-[var(--geegle-border)] p-1">
                          <span className="flex h-8 w-12 shrink-0 items-center justify-center overflow-hidden rounded bg-neutral-200">
                            {game && <GameArt game={game} className="h-full w-full" />}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-sm">{game?.title ?? gameId}</span>
                          {canEditGames && (
                            <button
                              type="button"
                              className="rounded p-1 text-xs hover:bg-[var(--geegle-elevated)]"
                              aria-label={`Remove ${game?.title ?? gameId} from the collection`}
                              onClick={() => void run(() => onSetGames(selected.collection.id, selected.collection.games.filter((id) => id !== gameId)))}
                            >
                              <X size={13} />
                            </button>
                          )}
                        </li>
                      );
                    })}
                    {selected.collection.games.length === 0 && (
                      <li className="text-xs text-[var(--geegle-muted)]">Add games from a card's details menu.</li>
                    )}
                  </ul>
                </div>
              </div>
            ) : (
              <p className="text-sm text-[var(--geegle-muted)]">Select or create a collection.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
