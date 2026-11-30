// Settings → Blocked accounts.
//
// This is the complete list of accounts the signed-in person has blocked, with
// the same server-authorised unblock call Friends uses. The database already
// refuses friend requests and private messages across a block; removing a block
// here restores only what the server allows again.

import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { loadSocial, unblockUser, type SocialBlocked } from '../lib/friends';

export function BlockedAccounts({ username }: { username: string | null }) {
  const [blocked, setBlocked] = useState<SocialBlocked[]>([]);
  const [loading, setLoading] = useState(Boolean(username));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!username) return;
    const result = await loadSocial();
    if (result.ok) {
      setBlocked(result.data?.blocked ?? []);
      setError(null);
    } else {
      setError(result.error ?? 'Blocked accounts could not be loaded.');
    }
    setLoading(false);
  }, [username]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function unblock(userId: string, name: string) {
    setBusy(userId);
    setNotice(null);
    const result = await unblockUser(userId);
    if (result.ok) {
      setBlocked((current) => current.filter((entry) => entry.userId !== userId));
      setNotice(`${name} was unblocked.`);
      setError(null);
    } else {
      setError(result.error ?? 'That account could not be unblocked.');
    }
    setBusy(null);
  }

  return (
    <section className="mb-6" aria-label="Blocked accounts" data-tutorial="settings-blocked">
      <h2 className="mb-1 text-sm font-semibold">Blocked accounts</h2>
      <p className="mb-2 text-xs text-[var(--geegle-muted)]">
        Blocked accounts cannot send you friend requests or start private messages.
      </p>
      {!username ? (
        <p className="text-xs text-[var(--geegle-muted)]">Sign in to see the accounts you blocked.</p>
      ) : loading ? (
        <p className="flex items-center gap-2 text-xs text-[var(--geegle-muted)]">
          <Loader2 size={13} className="animate-spin" /> Loading blocked accounts…
        </p>
      ) : blocked.length === 0 ? (
        <p className="text-xs text-[var(--geegle-muted)]" data-blocked-empty>
          You have not blocked anyone.
        </p>
      ) : (
        <ul className="divide-y divide-neutral-200 dark:divide-[var(--geegle-border)]" data-blocked-list>
          {blocked.map((entry) => (
            <li key={entry.userId} className="flex items-center justify-between gap-2 py-1.5" data-blocked={entry.userId}>
              <span className="min-w-0 truncate text-sm">{entry.username}</span>
              <button
                type="button"
                className="shrink-0 rounded-md border border-neutral-300 px-2 py-1 text-xs text-neutral-700 hover:bg-neutral-100 disabled:opacity-50 dark:border-[var(--geegle-border)]"
                disabled={busy !== null}
                onClick={() => void unblock(entry.userId, entry.username)}
              >
                {busy === entry.userId ? 'Unblocking…' : 'Unblock'}
              </button>
            </li>
          ))}
        </ul>
      )}
      {notice && (
        <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-400" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="mt-1 text-xs text-red-600 dark:text-red-400" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
