// The owner's one-time announcement about the social features.
//
// The text is exact owner copy: do not rewrite punctuation, capitals or the
// smiley. Dismissals are versioned, so a later announcement with a new version
// appears again even for a browser that chose "Never show again" for this one.
//
// Two scopes:
//   - Close       -> this tab session (sessionStorage), a reload keeps it shut,
//                    a new tab shows it again.
//   - Never show  -> this browser (localStorage), survives reloads and restarts.

export const OWNER_ANNOUNCEMENT_VERSION = 'owner-2026-12';

export const OWNER_ANNOUNCEMENT_TEXT =
  "hi guys :) if ygs arent gonna use chat notifs or friends ima remove it cus it lowk adds like 3 gb's of code and it takes me ages to clone the github repo. if you want it kept, send a message in the public channel.";

const NEVER_KEY = `geegle-owner-announcement:${OWNER_ANNOUNCEMENT_VERSION}`;
const SESSION_KEY = `geegle-owner-announcement-session:${OWNER_ANNOUNCEMENT_VERSION}`;
const NEVER_VALUE = 'never';

function read(store: Storage | null, key: string): string | null {
  try {
    return store?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function write(store: Storage | null, key: string, value: string): void {
  try {
    store?.setItem(key, value);
  } catch {
    // Storage can be disabled or full. The caller still closes the dialog for
    // this visit; a browser that cannot remember simply asks again later.
  }
}

/** True when this browser chose "Never show again" for this version. */
export function ownerAnnouncementDismissed(): boolean {
  if (typeof localStorage === 'undefined') return false;
  return read(localStorage, NEVER_KEY) === NEVER_VALUE;
}

/** True when this tab already used Close for this version. */
export function ownerAnnouncementClosedThisSession(): boolean {
  if (typeof sessionStorage === 'undefined') return false;
  return read(sessionStorage, SESSION_KEY) === 'closed';
}

export function neverShowOwnerAnnouncement(): void {
  if (typeof localStorage === 'undefined') return;
  write(localStorage, NEVER_KEY, NEVER_VALUE);
}

export function closeOwnerAnnouncementForSession(): void {
  if (typeof sessionStorage === 'undefined') return;
  write(sessionStorage, SESSION_KEY, 'closed');
}

/** Used by tests and by a future "show announcements again" control. */
export function resetOwnerAnnouncementDismissal(): void {
  try {
    localStorage?.removeItem(NEVER_KEY);
    sessionStorage?.removeItem(SESSION_KEY);
  } catch {
    // Nothing to clear when storage is unavailable.
  }
}
