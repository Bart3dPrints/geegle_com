// Account switching, active sessions and privacy preferences.
//
// The refresh token is held in the same storage Supabase uses for its own
// session; no password is ever stored. Switching reloads the page so every
// cache, subscription and pending request belongs to exactly one account.

import { useEffect, useState } from 'react';
import { Check, Loader2, LogIn, Plus, RefreshCw, Trash2, UserRound } from 'lucide-react';
import {
  AccountSwitchError,
  forgetSavedAccount,
  listSavedAccounts,
  switchToAccount,
  type SavedAccount,
} from '../../lib/accounts';
import {
  DEFAULT_CHAT_PREFERENCES,
  describeUserAgent,
  loadActiveSessions,
  loadChatPreferences,
  NOTIFICATION_CATEGORIES,
  saveChatPreferences,
  type ActiveSession,
  type ChatPreferences,
  type NotificationCategory,
} from '../../lib/notifications';
import { supabase } from '../../lib/supabase';

export function AccountPanel({
  userId,
  username,
  onSignedOut,
}: {
  userId: string;
  username: string | null;
  onSignedOut: () => Promise<void>;
}) {
  const [accounts, setAccounts] = useState<SavedAccount[]>([]);
  const [sessions, setSessions] = useState<ActiveSession[]>([]);
  const [prefs, setPrefs] = useState<ChatPreferences>(DEFAULT_CHAT_PREFERENCES);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    setAccounts(listSavedAccounts());
    void loadActiveSessions().then((result) => {
      if (result.ok) setSessions(result.data ?? []);
    });
    void loadChatPreferences().then(setPrefs);
  }, [userId]);

  const switchAccount = async (account: SavedAccount) => {
    if (account.userId === userId) return;
    setBusy(account.userId);
    setError(null);
    try {
      await switchToAccount(account.userId);
      window.location.reload();
    } catch (cause) {
      setError(cause instanceof AccountSwitchError ? cause.message : 'That account could not be opened.');
      setAccounts(listSavedAccounts());
    } finally {
      setBusy(null);
    }
  };

  const addAccount = async () => {
    setBusy('add');
    setError(null);
    try {
      // Local scope only: the saved account's refresh token stays valid for a
      // later switch. Nothing is revoked remotely.
      await supabase.auth.signOut({ scope: 'local' });
      window.location.assign('/?addAccount=1');
    } catch {
      setError('Another account could not be started.');
      setBusy(null);
    }
  };

  const updatePrefs = async (next: ChatPreferences) => {
    setPrefs(next);
    const ok = await saveChatPreferences(next);
    if (!ok) {
      setError('Those preferences could not be saved.');
      setPrefs(await loadChatPreferences());
    } else {
      setNotice('Preferences saved.');
    }
  };

  const toggleCategory = (category: NotificationCategory) => {
    const muted = prefs.mutedCategories.includes(category)
      ? prefs.mutedCategories.filter((entry) => entry !== category)
      : [...prefs.mutedCategories, category];
    void updatePrefs({ ...prefs, mutedCategories: muted });
  };

  return (
    <div className="space-y-5" data-account-panel data-tutorial="settings-accounts">
      <section aria-labelledby="settings-accounts">
        <h3 id="settings-accounts" className="mb-2 text-sm font-medium">Switch accounts</h3>
        <p className="mb-2 text-xs text-[var(--geegle-muted)]">
          Switching signs this tab into another saved account. Passwords are never stored.
        </p>
        <div className="space-y-1.5" data-saved-accounts>
          {accounts.length === 0 ? (
            <p className="text-xs text-[var(--geegle-muted)]">No other saved accounts.</p>
          ) : (
            accounts.map((account) => {
              const active = account.userId === userId;
              return (
                <div
                  key={account.userId}
                  className={`flex items-center gap-2 rounded-md border p-2 text-sm ${
                    active
                      ? 'border-[var(--geegle-accent)] bg-[var(--geegle-selected)]'
                      : 'border-neutral-200 dark:border-[var(--geegle-border)]'
                  }`}
                  data-saved-account={account.userId}
                  data-active={active ? 'true' : 'false'}
                >
                  <UserRound size={15} className="shrink-0 text-[var(--geegle-muted)]" />
                  <span className="min-w-0 flex-1 truncate">
                    {account.username}
                    {active && <span className="ml-2 text-[10px] uppercase">current</span>}
                  </span>
                  {active ? (
                    <Check size={15} />
                  ) : (
                    <button
                      className="btn-secondary px-2 py-1 text-xs"
                      disabled={Boolean(busy)}
                      onClick={() => void switchAccount(account)}
                    >
                      {busy === account.userId ? (
                        <Loader2 size={13} className="animate-spin" />
                      ) : (
                        'Switch'
                      )}
                    </button>
                  )}
                  {!active && (
                    <button
                      className="rounded p-1 text-[var(--geegle-muted)] hover:text-red-600"
                      aria-label={`Remove ${account.username} from saved accounts`}
                      onClick={() => {
                        forgetSavedAccount(account.userId);
                        setAccounts(listSavedAccounts());
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
        <button
          className="btn-secondary mt-2 w-full"
          onClick={() => void addAccount()}
          disabled={Boolean(busy)}
          data-add-account
        >
          {busy === 'add' ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}
          Add another account
        </button>
      </section>

      <section aria-labelledby="settings-sessions">
        <h3 id="settings-sessions" className="mb-2 text-sm font-medium">Active sessions</h3>
        <p className="mb-2 text-xs text-[var(--geegle-muted)]">
          Sessions signed in to this account. Signing out elsewhere is not offered here.
        </p>
        <ul className="space-y-1 text-xs" data-sessions>
          {sessions.length === 0 ? (
            <li className="text-[var(--geegle-muted)]">No session details available.</li>
          ) : (
            sessions.map((session) => (
              <li
                key={session.id}
                className="flex items-center justify-between gap-2 rounded border border-neutral-200 px-2 py-1.5 dark:border-[var(--geegle-border)]"
                data-session={session.id}
              >
                <span className="min-w-0">
                  <span className="block truncate">{describeUserAgent(session.userAgent)}</span>
                  <span className="text-[10px] text-[var(--geegle-muted)]">
                    Last active {session.lastSeenAt ? new Date(session.lastSeenAt).toLocaleString() : 'unknown'}
                  </span>
                </span>
                <RefreshCw size={12} className="shrink-0 text-[var(--geegle-muted)]" />
              </li>
            ))
          )}
        </ul>
      </section>

      <section aria-labelledby="settings-notifications">
        <h3 id="settings-notifications" className="mb-2 text-sm font-medium">Notifications</h3>
        <div className="space-y-2 text-sm">
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={prefs.dnd}
              onChange={(event) => void updatePrefs({ ...prefs, dnd: event.target.checked })}
            />
            <span>
              Do Not Disturb
              <span className="block text-xs text-[var(--geegle-muted)]">
                Silences notifications. Messages still arrive and you still appear online.
              </span>
            </span>
          </label>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={prefs.previews}
              onChange={(event) => void updatePrefs({ ...prefs, previews: event.target.checked })}
            />
            <span>
              Show message previews in notifications
            </span>
          </label>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={prefs.showBlockedPublic}
              onChange={(event) => void updatePrefs({ ...prefs, showBlockedPublic: event.target.checked })}
            />
            <span>Show messages from blocked accounts in public chat</span>
          </label>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              checked={prefs.showBlockedGroup}
              onChange={(event) => void updatePrefs({ ...prefs, showBlockedGroup: event.target.checked })}
            />
            <span>Show messages from blocked accounts in group chats</span>
          </label>
        </div>
        <p className="mt-3 mb-1 text-xs font-medium">Mute categories</p>
        <div className="flex flex-wrap gap-1" data-muted-categories>
          {NOTIFICATION_CATEGORIES.map((category) => {
            const muted = prefs.mutedCategories.includes(category.key);
            return (
              <button
                key={category.key}
                type="button"
                className={muted ? 'chip-active' : 'chip'}
                aria-pressed={muted}
                onClick={() => toggleCategory(category.key)}
              >
                {category.label}
              </button>
            );
          })}
        </div>
      </section>

      {notice && <p className="text-xs text-emerald-700 dark:text-emerald-400" role="status">{notice}</p>}
      {error && <p className="text-xs text-red-600 dark:text-red-400" role="alert">{error}</p>}

      <section aria-label="Sign out">
        <p className="mb-3 text-sm text-[var(--geegle-muted)]">
          Signed in as <b className="text-neutral-900 dark:text-neutral-100">{username}</b>.
        </p>
        <button className="btn-secondary w-full" onClick={() => void onSignedOut()} data-sign-out>
          <LogIn size={16} /> Sign out
        </button>
      </section>
    </div>
  );
}
