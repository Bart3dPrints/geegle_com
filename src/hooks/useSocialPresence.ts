// One presence view for the whole library.
//
// Authenticated visitors are counted by the server: this module sends a small
// heartbeat through `geegle_presence_ping()`, and the row it writes is keyed by
// the verified account id inside a security-definer function. A client cannot
// mark another account online or invent authenticated visitors, because the
// identity never comes from the request body and the table is not writable by
// ordinary roles. Tabs, devices and reconnects collapse into one row per
// account, and a row expires shortly after its last heartbeat.
//
// Guests have no verified identity, so they are counted through the anonymous
// Realtime channel. That number is an estimate of sessions, not of people, and
// it is labelled that way in the interface.
//
// The channel is still joined for everyone, because a signed-in visitor also
// wants to see how many anonymous sessions are around. Signed-in presence keys
// are ignored when counting guests; the authenticated total comes from the
// database.
//
// Teardown and identity rules from Run 4.1 are unchanged: the connection lives
// in this module (React 18 mounts effects twice), the old join is retired with
// a bounded await before a new key joins, and a failed join is retried a
// bounded number of times. A stale status is never shown as green: the view
// becomes `unavailable` once the last successful heartbeat or sync is old.

import { useEffect, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { countGuestVisitors, presenceKeyFor } from '../lib/friends';

export type PresenceStatus = 'connecting' | 'live' | 'unavailable';

const CHANNEL = 'geegle:presence';
const SUBSCRIBE_TIMEOUT_MS = 10_000;
const RETRY_DELAY_MS = 1_500;
const MAX_ATTEMPTS = 3;
const HEARTBEAT_MS = 40_000;
const POLL_MS = 45_000;
/** Older than the database window, so the count is never stale-green. */
const STALE_MS = 110_000;

export interface SocialPresence {
  status: PresenceStatus;
  /** Presence keys currently connected. */
  onlineKeys: Set<string>;
  /** People connected, including this visitor; null while unknown. */
  visitors: number | null;
  /** Verified authenticated visitors, as counted by the database. */
  authenticated: number | null;
}

let channel: RealtimeChannel | null = null;
let currentKey: string | null = null;
let generation = 0;
let running: Promise<void> | null = null;
let heartbeats: number[] = [];
let state: SocialPresence = {
  status: 'connecting',
  onlineKeys: new Set(),
  visitors: null,
  authenticated: null,
};
const listeners = new Set<() => void>();

function publish(next: Partial<SocialPresence>) {
  const previous = state;
  const merged = { ...state, ...next };
  const sameKeys =
    previous.onlineKeys === merged.onlineKeys ||
    (previous.onlineKeys.size === merged.onlineKeys.size &&
      [...merged.onlineKeys].every((key) => previous.onlineKeys.has(key)));
  if (
    previous.status === merged.status &&
    previous.visitors === merged.visitors &&
    previous.authenticated === merged.authenticated &&
    sameKeys
  ) {
    return;
  }
  state = merged;
  for (const listener of listeners) listener();
}

/** Recomputes the visitor total from the two independent sources. */
function recompute(status: PresenceStatus = state.status) {
  const guests = countGuestVisitors(Object.fromEntries(
    [...state.onlineKeys].map((key) => [key, [] as unknown[]]),
  ));
  const authenticated = state.authenticated;
  publish({
    status,
    visitors: authenticated === null ? null : authenticated + guests,
  });
}

function clearTimers() {
  for (const timer of heartbeats) window.clearInterval(timer);
  heartbeats = [];
}

async function heartbeat(myGeneration: number): Promise<boolean> {
  const { data, error } = await supabase.rpc('geegle_presence_ping');
  if (generation !== myGeneration) return true;
  if (error || !data) {
    publish({ status: 'unavailable', visitors: null });
    return false;
  }
  const authenticated = Number((data as { authenticated?: number }).authenticated ?? 0);
  publish({ status: 'live', authenticated });
  recompute('live');
  return true;
}

async function pollPublicCount(myGeneration: number): Promise<void> {
  const { data, error } = await supabase.rpc('geegle_visitor_count');
  if (generation !== myGeneration || error || !data) return;
  const authenticated = Number((data as { authenticated?: number }).authenticated ?? 0);
  publish({ authenticated });
  recompute(state.status === 'connecting' ? 'live' : state.status);
}

/** Leaves a channel, bounded, so one slow teardown cannot block the next join. */
async function retire(previous: RealtimeChannel | null): Promise<void> {
  if (!previous) return;
  const leave = (async () => {
    await previous.untrack().catch(() => undefined);
    await previous.unsubscribe().catch(() => undefined);
    await supabase.removeChannel(previous).catch(() => undefined);
  })();
  await Promise.race([
    leave,
    new Promise<void>((resolve) => window.setTimeout(resolve, 2_000)),
  ]);
}

function watch(next: RealtimeChannel, myGeneration: number) {
  next.on('presence', { event: 'sync' }, () => {
    if (generation !== myGeneration || channel !== next) return;
    const presence = next.presenceState() as Record<string, unknown[]>;
    publish({ onlineKeys: new Set(Object.keys(presence)) });
    recompute();
  });
  // A reconnect re-joins the topic; the server forgets the old track, so the
  // visitor announces itself again and the guest count stays truthful.
  next.on('system', {}, (payload: { status?: string }) => {
    if (generation !== myGeneration || channel !== next) return;
    if (payload?.status === 'ok') void next.track({ v: 1 });
  });
}

function join(key: string, myGeneration: number): Promise<boolean> {
  return new Promise((resolve) => {
    const next = supabase.channel(CHANNEL, { config: { presence: { key } } });
    channel = next;
    watch(next, myGeneration);
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(ok);
    };
    const timer = window.setTimeout(() => finish(false), SUBSCRIBE_TIMEOUT_MS);

    next.subscribe((status) => {
      if (generation !== myGeneration) {
        finish(false);
        return;
      }
      if (status === 'SUBSCRIBED') {
        void next.track({ v: 1 });
        finish(true);
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        finish(false);
      }
    });
  });
}

async function connect(userId: string | null, enabled: boolean) {
  clearTimers();
  if (!enabled || !isSupabaseConfigured) {
    generation += 1;
    const previous = channel;
    channel = null;
    currentKey = null;
    retire(previous);
    publish({ status: 'unavailable', onlineKeys: new Set(), visitors: null, authenticated: null });
    return;
  }

  const key = await presenceKeyFor(userId);
  if (channel && currentKey === key && (state.status === 'live' || state.status === 'connecting')) {
    return;
  }

  generation += 1;
  const myGeneration = generation;
  const previous = channel;
  channel = null;
  currentKey = key;
  publish({ status: 'connecting', visitors: null });

  // One topic is shared by every visitor, so the old join has to be closed
  // before the new key joins; otherwise the two joins close each other.
  await retire(previous);
  if (generation !== myGeneration) return;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    if (generation !== myGeneration) return;
    const joined = await join(key, myGeneration);
    if (generation !== myGeneration) return;
    if (joined) break;
    await retire(channel);
    channel = null;
    if (attempt < MAX_ATTEMPTS) {
      publish({ status: 'connecting', visitors: null });
      await new Promise((resolve) => window.setTimeout(resolve, RETRY_DELAY_MS * attempt));
    } else if (generation === myGeneration) {
      // The guest channel is best effort; a signed-in count can still be live.
      if (!userId) publish({ status: 'unavailable', visitors: null });
    }
  }
  if (generation !== myGeneration) return;

  if (userId) {
    await heartbeat(myGeneration);
    const beat = window.setInterval(() => {
      if (document.visibilityState === 'visible') void heartbeat(myGeneration);
    }, HEARTBEAT_MS);
    // Visibility changes are the best moment to refresh: a background tab is
    // throttled by the browser, so its heartbeat can be late without being dead.
    const onVisible = () => {
      if (document.visibilityState === 'visible') void heartbeat(myGeneration);
    };
    const onOnline = () => void heartbeat(myGeneration);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    heartbeats.push(beat);
    heartbeats.push(window.setInterval(() => {
      if (generation !== myGeneration) return;
      if (state.status === 'live' && state.authenticated === null) return;
      void heartbeat(myGeneration).then((ok) => {
        if (!ok) publish({ status: 'unavailable', visitors: null });
      });
    }, STALE_MS));
    return;
  }

  // Guests cannot heartbeat. They poll the public authenticated total, which is
  // the only part of the count a server can vouch for.
  await pollPublicCount(myGeneration);
  heartbeats.push(window.setInterval(() => {
    if (document.visibilityState === 'visible') void pollPublicCount(myGeneration);
  }, POLL_MS));
}

function ensure(userId: string | null, enabled: boolean) {
  running = (running ?? Promise.resolve())
    .then(() => connect(userId, enabled))
    .catch(() => publish({ status: 'unavailable', visitors: null }));
  return running;
}

export function useSocialPresence({
  userId,
  enabled,
}: {
  userId: string | null;
  enabled: boolean;
}): SocialPresence {
  const [snapshot, setSnapshot] = useState<SocialPresence>(state);

  useEffect(() => {
    const listener = () => setSnapshot(state);
    listeners.add(listener);
    listener();
    void ensure(userId, enabled);
    return () => {
      listeners.delete(listener);
    };
  }, [userId, enabled]);

  return snapshot;
}

/** Test hook: forget the module state between cases. */
export function resetPresenceForTests() {
  clearTimers();
  listeners.clear();
  state = { status: 'connecting', onlineKeys: new Set(), visitors: null, authenticated: null };
  channel = null;
  currentKey = null;
  running = null;
  generation = 0;
}
