// Shared registration state for the per-account storage shim.
//
// main.tsx starts the registration before React renders; the player waits on
// the *same* promise. An earlier check called getRegistration() on its own,
// which could resolve undefined while registration was still in flight and
// skip the shim wait on the first launch after a deploy.

let registration: Promise<ServiceWorkerRegistration | null> | null = null;

/** Best-effort registration; a failed or unsupported context resolves null. */
export function registerStorageWorker(): void {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  registration = navigator.serviceWorker.register('/geegle-sw.js').catch(() => null);
}

/**
 * Wait (briefly) for the shim to control this page before a game mounts.
 * Returns immediately when this app never registered a worker (dev/static QA)
 * or when the worker already controls the page. The bounded waits stay for the
 * first load after a deploy, where the registration exists but activation is
 * still in progress.
 */
export async function waitForStorageWorker(): Promise<void> {
  if (!('serviceWorker' in navigator) || !registration) return;
  if (navigator.serviceWorker.controller) return;

  const registered = await Promise.race([
    registration,
    new Promise<undefined>((resolve) => setTimeout(resolve, 1500)),
  ]);
  // A failed or blocked registration resolves null; there is no worker to
  // wait for, so mounting must not pay the remaining bounded waits. undefined
  // means the race timed out and the registration may still be starting.
  if (registered === null) return;
  if (navigator.serviceWorker.controller) return;

  await Promise.race([
    navigator.serviceWorker.ready,
    new Promise((resolve) => setTimeout(resolve, 1500)),
  ]);
  if (navigator.serviceWorker.controller) return;

  await new Promise<void>((resolve) => {
    let timer = 0;
    const done = () => {
      window.clearTimeout(timer);
      resolve();
    };
    timer = window.setTimeout(done, 700);
    navigator.serviceWorker.addEventListener('controllerchange', done, { once: true });
  });
}
