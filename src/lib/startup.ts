// Entry-unlock hand-off for the startup animation.
//
// Run 4.3A owns the entry gate. Whatever form the gate takes, it calls
// entryGate.verifyEntryPassword; a successful verification marks the startup
// animation pending. The shell consumes that flag and plays the animation once
// per successful unlock (never on an ordinary reload of an already-unlocked
// session).

const PENDING_KEY = 'geegle-startup-pending';
const UNLOCK_EVENT = 'geegle:entry-unlocked';

export function markStartupPending(): void {
  try {
    sessionStorage.setItem(PENDING_KEY, '1');
  } catch {
    /* Storage may be disabled; the animation simply does not run. */
  }
  try {
    window.dispatchEvent(new Event(UNLOCK_EVENT));
  } catch {
    /* No window in a non-browser context. */
  }
}

/** Reads and clears the pending flag, so one unlock plays one animation. */
export function consumeStartupPending(): boolean {
  try {
    if (sessionStorage.getItem(PENDING_KEY) !== '1') return false;
    sessionStorage.removeItem(PENDING_KEY);
    return true;
  } catch {
    return false;
  }
}

/** Notifies the shell immediately when an unlock happens in this page. */
export function onEntryUnlock(handler: () => void): () => void {
  window.addEventListener(UNLOCK_EVENT, handler);
  return () => window.removeEventListener(UNLOCK_EVENT, handler);
}
