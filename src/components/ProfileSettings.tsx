import { useEffect, useRef, useState } from 'react';
import { Camera, Loader2, Trash2 } from 'lucide-react';
import {
  avatarUrl,
  changeUsername,
  deleteAvatar,
  loadProfile,
  prepareAvatar,
  saveProfile,
  uploadAvatar,
  type Profile,
} from '../lib/profile';

/**
 * Profile tab: alias, bio, avatar and the canonical username are editable. A
 * username change moves the synthetic sign-in address in the same server
 * transaction, so the account UUID and all its data stay put.
 */
export function ProfileSettings({ userId }: { userId: string | null }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [alias, setAlias] = useState('');
  const [bio, setBio] = useState('');
  const [picture, setPicture] = useState<string | null>(null);
  const [handle, setHandle] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    if (!userId) {
      setLoading(false);
      return;
    }
    void (async () => {
      const result = await loadProfile();
      if (cancelled) return;
      setLoading(false);
      if (!result.ok) {
        setStatus({ kind: 'err', text: result.error });
        return;
      }
      setProfile(result.data);
      setAlias(result.data.alias ?? '');
      setBio(result.data.bio ?? '');
      setHandle(result.data.username);
      if (result.data.avatarPath) {
        setPicture(await avatarUrl(result.data.avatarPath));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (!userId) {
    return (
      <p className="text-sm text-[var(--geegle-muted)]" data-profile-settings>
        Sign in to set up your profile.
      </p>
    );
  }

  const save = async () => {
    setBusy(true);
    setStatus(null);
    const result = await saveProfile(alias, bio);
    setBusy(false);
    setStatus(
      result.ok
        ? { kind: 'ok', text: 'Profile saved.' }
        : { kind: 'err', text: result.error },
    );
  };

  const choosePicture = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setStatus(null);
    const prepared = await prepareAvatar(file);
    if (!prepared.ok || !prepared.blob) {
      setBusy(false);
      setStatus({ kind: 'err', text: prepared.error ?? 'That picture could not be read.' });
      return;
    }
    const previous = profile?.avatarPath ?? null;
    const uploaded = await uploadAvatar(userId, prepared.blob);
    setBusy(false);
    if (!uploaded.ok) {
      setStatus({ kind: 'err', text: uploaded.error });
      return;
    }
    setProfile((current) => (current ? { ...current, avatarPath: uploaded.data } : current));
    setPicture(await avatarUrl(uploaded.data));
    if (previous) await deleteAvatar(previous, userId);
    setStatus({ kind: 'ok', text: 'Profile picture updated.' });
  };

  const removePicture = async () => {
    const path = profile?.avatarPath;
    if (!path) return;
    setBusy(true);
    await deleteAvatar(path, userId);
    setProfile((current) => (current ? { ...current, avatarPath: null } : current));
    setPicture(null);
    setBusy(false);
    setStatus({ kind: 'ok', text: 'Profile picture removed.' });
  };

  return (
    <section aria-labelledby="settings-profile" className="space-y-5" data-profile-settings>
      <h3 id="settings-profile" className="text-sm font-medium">
        Profile
      </h3>

      {loading ? (
        <p className="flex items-center gap-2 text-sm text-[var(--geegle-muted)]">
          <Loader2 size={14} className="animate-spin" /> Loading your profile…
        </p>
      ) : (
        <>
          <div className="flex items-center gap-4">
            <span
              className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-neutral-200 bg-[var(--geegle-soft)] dark:border-[var(--geegle-border)]"
              data-profile-avatar
            >
              {picture ? (
                <img src={picture} alt="Your profile picture" className="h-full w-full object-cover" />
              ) : (
                <Camera size={22} className="text-[var(--geegle-muted)]" />
              )}
            </span>
            <div className="space-y-2">
              <input
                ref={fileInput}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="sr-only"
                aria-label="Choose a profile picture"
                onChange={(event) => void choosePicture(event.target.files?.[0])}
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="btn-secondary text-xs"
                  disabled={busy}
                  onClick={() => fileInput.current?.click()}
                >
                  {profile?.avatarPath ? 'Change picture' : 'Add a picture'}
                </button>
                {profile?.avatarPath && (
                  <button
                    type="button"
                    className="btn-secondary inline-flex items-center gap-1 text-xs"
                    disabled={busy}
                    onClick={() => void removePicture()}
                  >
                    <Trash2 size={12} /> Remove
                  </button>
                )}
              </div>
              <p className="text-xs text-[var(--geegle-muted)]">
                Square JPEG, resized in your browser. Only you and your friends can load it.
              </p>
            </div>
          </div>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              const next = handle.trim().toLowerCase();
              if (!next || next === profile?.username || busy) return;
              setBusy(true);
              setStatus(null);
              void changeUsername(next).then((result) => {
                setBusy(false);
                if (result.ok) {
                  setProfile((current) => (current ? { ...current, username: result.data } : current));
                  setStatus({ kind: 'ok', text: 'Username changed. Use it next time you sign in.' });
                } else {
                  setStatus({ kind: 'err', text: result.error });
                }
              });
            }}
          >
            <label className="mb-1 block text-xs text-neutral-600" htmlFor="profile-username">
              Username
            </label>
            <div className="flex gap-2">
              <input
                id="profile-username"
                className="input flex-1"
                value={handle}
                maxLength={20}
                pattern="[A-Za-z0-9_]{3,20}"
                onChange={(event) => setHandle(event.target.value)}
                data-profile-username-input
              />
              <button
                className="btn-secondary text-xs"
                disabled={busy || !handle.trim() || handle.trim().toLowerCase() === profile?.username}
                data-profile-username-save
              >
                Change
              </button>
            </div>
            <span className="mt-1 block text-xs text-[var(--geegle-muted)]">
              Your sign-in name. Changing it keeps your account, saves, friends and messages.
            </span>
          </form>

          <label className="block">
            <span className="mb-1 block text-xs text-neutral-600">Display name</span>
            <input
              className="input w-full"
              value={alias}
              maxLength={32}
              placeholder={profile?.username ?? 'Optional alias'}
              onChange={(event) => setAlias(event.target.value)}
              data-profile-alias
            />
            <span className="mt-1 block text-xs text-[var(--geegle-muted)]">
              Shown instead of your username. Leave empty to use the username.
            </span>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs text-neutral-600">Bio</span>
            <textarea
              className="input w-full resize-y"
              rows={3}
              value={bio}
              maxLength={280}
              placeholder="A sentence about you."
              onChange={(event) => setBio(event.target.value)}
              data-profile-bio
            />
            <span className="mt-1 block text-right text-xs text-[var(--geegle-muted)]">
              {bio.length}/280
            </span>
          </label>

          <div className="flex items-center gap-3">
            <button
              type="button"
              className="btn-primary text-sm"
              disabled={busy}
              onClick={() => void save()}
            >
              {busy ? 'Saving…' : 'Save profile'}
            </button>
            {status && (
              <p
                className={`text-sm ${status.kind === 'ok' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}
                role="status"
                data-profile-status
              >
                {status.text}
              </p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
