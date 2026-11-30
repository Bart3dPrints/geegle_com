// Bounded concurrent artwork loading.
//
// Catalog artwork is small but there are thousands of files. Only a handful of
// HTTP/1.1 connections (and a limited decode budget on a weak Chromebook) are
// useful at once, so image elements start in small batches instead of all at
// the same time. A slot is released when the image reports load/error, when its
// card unmounts (the request is dropped before it starts), or after a timeout so
// one stalled file can never starve the rest.

const MAX_CONCURRENT = 8;
/** A file that never reports still releases its slot, so the queue drains. */
const SLOT_TIMEOUT_MS = 5000;

let active = 0;
const waiting: Array<() => void> = [];

function pump(): void {
  while (active < MAX_CONCURRENT && waiting.length > 0) {
    const start = waiting.shift();
    if (start) start();
  }
}

/**
 * Runs `start` as soon as a slot is free. Returns `done` (release the slot) and
 * `cancel` (abandon a still-queued request).
 */
export function scheduleArtworkLoad(start: () => void): { done: () => void; cancel: () => void } {
  let started = false;
  let released = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const release = () => {
    if (!started || released) return;
    released = true;
    if (timer !== undefined) clearTimeout(timer);
    active = Math.max(0, active - 1);
    pump();
  };

  const begin = () => {
    if (started || released) return;
    started = true;
    active += 1;
    timer = setTimeout(release, SLOT_TIMEOUT_MS);
    start();
  };

  if (active < MAX_CONCURRENT) begin();
  else waiting.push(begin);
  pump();

  return {
    done: release,
    cancel: () => {
      if (started) {
        release();
        return;
      }
      released = true;
      const index = waiting.indexOf(begin);
      if (index >= 0) waiting.splice(index, 1);
    },
  };
}

/** Test hook: how many loads are in flight. */
export function activeArtworkLoads(): number {
  return active;
}
