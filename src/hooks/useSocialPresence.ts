// One presence view for the whole library.
//
// Every authenticated signal comes from the server. The signed-in visitor
// count and the individual friend online list are read from `geegle_presence`,
// a table written only by `geegle_presence_ping()` from the verified account in
// the JWT. The client never sends who it is, cannot write the table, and cannot
// choose a presence key that claims to be another account. A friend is
// disclosed only while the caller's friendship is active, so presence never
// leaks to strangers. Tabs, devices and reconnects collapse into one row per
// account, and a row expires shortly after its last heartbeat.
//
// Guests have no verified identity, so they are counted through the anonymous
// Realtime channel. That number is an estimate of sessions, not of people, and
// it is labelled that way in the interface.
//
// The channel is still joined for everyone, because a signed-in visitor also
// wants to see how many anonymous sessions are around. Keys beginning with `u`
// are ignored by the guest count; the authenticated total comes from the
// database.
//
// Lifecycle rules: the connection lives in this module (React 18 mounts effects
// twice), the old join is retired with a bounded await before a new key joins,
// event listeners and every timer are owned by one detach function, and a
// failed heartbeat, poll or channel marks presence unavailable instead of
// leaving a stale green dot. A stale status is never shown as online or
// offline: the view becomes `unavailable` once the last success is too old.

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
/** Friend joins/leaves are re-read at most this often (channel sync is chatty). */
const FRIEND_REFRESH_MS = 2_500;
/** Older than the database window, so the count is never stale-green. */
const STALE_MS = 110_000;

export interface SocialPresence {
  status: PresenceStatus;
  /** Presence keys currently connected (used only for the guest estimate). */
  onlineKeys: Set<string>;
  /** Friends the server reports as connected; empty when unknown. */
  onlineFriendIds: Set<string>;
  /** People connected, including this visitor; null while unknown. */
  visitors: number | null;
  /** Verified authenticated visitors, as counted by the database. */
  authenticated: number | null;
}

let channel: RealtimeChannel | null = null;
let currentKey: string | null = null;
let currentUserId: string | null = null;
let generation = 0;
let running: Promise<void> | null = null;
let heartbeatTimer: number | null = null;
let staleTimer: number | null = null;
let pollTimer: number | null = null;
let detach: (() => void) | null = null;
let lastLiveAt = 0;
let lastFriendRefreshAt = 0;
// Generation that owns the in-flight friend refresh, so a late reply from a
// previous account can neither block nor clear the current account's refresh.
let friendRefreshInFlight: number | null = null;
let friendRefreshTimer: number | null = null;
let heartbeatRetryTimer: number | null = null;
let heartbeatFailures = 0;
let state: SocialPresence = {
  status: 'connecting',
  onlineKeys: new Set(),
  onlineFriendIds: new Set(),
  visitors: null,
  authenticated: null,
};
const listeners = new Set<() => void>();

function sameSet(a: Set<string>, b: Set<string>): boolean {
  return a === b || (a.size === b.size && [...b].every((value) => a.has(value)));
}

function publish(next: Partial<SocialPresence>) {
  const previous = state;
  const merged = { ...state, ...next };
  if (
    previous.status === merged.status &&
    previous.visitors === merged.visitors &&
    previous.authenticated === merged.authenticated &&
    sameSet(previous.onlineKeys, merged.onlineKeys) &&
    sameSet(previous.onlineFriendIds, merged.onlineFriendIds)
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

/** Unknown is not offline: clear every live-looking value. */
function unavailable() {
  publish({
    status: 'unavailable',
    onlineKeys: new Set(),
    onlineFriendIds: new Set(),
    visitors: null,
    authenticated: null,
  });
}

function clearTimers() {
  for (const timer of [heartbeatTimer, staleTimer, pollTimer]) {
    if (timer !== null) window.clearInterval(timer);
  }
  heartbeatTimer = null;
  staleTimer = null;
  pollTimer = null;
  if (friendRefreshTimer !== null) window.clearTimeout(friendRefreshTimer);
  friendRefreshTimer = null;
  if (heartbeatRetryTimer !== null) window.clearTimeout(heartbeatRetryTimer);
  heartbeatRetryTimer = null;
  heartbeatFailures = 0;
  friendRefreshInFlight = null;
  detach?.();
  detach = null;
}

function friendIdsFrom(data: unknown): Set<string> {
  const raw = (data as { friends?: unknown } | null)?.friends;
  if (!Array.isArray(raw)) return new Set();
  return new Set(raw.filter((value): value is string => typeof value === 'string'));
}

function scheduleHeartbeatRetry(myGeneration: number) {
  if (heartbeatRetryTimer !== null) return;
  heartbeatRetryTimer = window.setTimeout(() => {
    heartbeatRetryTimer = null;
    if (generation === myGeneration && currentUserId) void heartbeat(myGeneration);
  }, 2_500);
}

async function heartbeat(myGeneration: number): Promise<boolean> {
  // A timer or an in-flight retry can outlive the session that scheduled it
  // (sign-out, account switch). Do not send an authenticated RPC that would
  // fail 401 between the clear and the new sign-in; getSession is local.
  if (generation !== myGeneration || !currentUserId) return true;
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session?.access_token) return true;
  const { data, error } = await supabase.rpc('geegle_presence_ping');
  if (generation !== myGeneration) return true;
  if (error || !data) {
    heartbeatFailures += 1;
    // One failed ping is not proof that everyone vanished. Keep the last
    // server-verified count while it is inside its liveness window and retry
    // shortly; a signed-in visit used to flash a dash on a single REST error.
    const insideWindow = lastLiveAt > 0 && Date.now() - lastLiveAt <= STALE_MS;
    if ((state.status === 'connecting' || insideWindow) && heartbeatFailures <= 3) {
      scheduleHeartbeatRetry(myGeneration);
      return false;
    }
    if (insideWindow) return false;
    unavailable();
    return false;
  }
  heartbeatFailures = 0;
  lastLiveAt = Date.now();
  const authenticated = Number((data as { authenticated?: number }).authenticated ?? 0);
  publish({
    status: 'live',
    authenticated,
    onlineFriendIds: friendIdsFrom(data),
  });
  recompute('live');
  return true;
}

/**
 * Re-reads the server's accepted-friend presence after somebody joins or
 * leaves the shared channel. Without this a friend who came online stayed a
 * grey dot until the next 40-second heartbeat (the reported stale dot).
 */
async function refreshFriendPresence(myGeneration: number): Promise<void> {
  if (!currentUserId || generation !== myGeneration) return;
  if (friendRefreshInFlight === myGeneration) return;
  if (Date.now() - lastFriendRefreshAt < FRIEND_REFRESH_MS) return;
  friendRefreshInFlight = myGeneration;
  try {
    const { data, error } = await supabase.rpc('geegle_presence_online');
    if (generation !== myGeneration || error || !data) return;
    lastFriendRefreshAt = Date.now();
    lastLiveAt = Date.now();
    const authenticated = Number((data as { authenticated?: number }).authenticated ?? 0);
    publish({
      status: state.status === 'unavailable' ? 'live' : state.status,
      authenticated,
      onlineFriendIds: friendIdsFrom(data),
    });
    recompute();
  } finally {
    // Do not clear a newer account's refresh that started while this one ran.
    if (friendRefreshInFlight === myGeneration) friendRefreshInFlight = null;
  }
}

async function pollPublicCount(myGeneration: number): Promise<void> {
  const { data, error } = await supabase.rpc('geegle_visitor_count');
  if (generation !== myGeneration) return;
  if (error || !data) {
    if (lastLiveAt === 0 || Date.now() - lastLiveAt > STALE_MS) unavailable();
    return;
  }
  lastLiveAt = Date.now();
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
    // A channel sync is some visitor joining or leaving; if it was a friend,
    // the dot must change now rather than on the next heartbeat. A join can be
    // observed microseconds before that visitor's heartbeat row is written, so
    // re-read once more after the throttle window as well.
    if (currentUserId) {
      void refreshFriendPresence(myGeneration);
      if (friendRefreshTimer === null) {
        friendRefreshTimer = window.setTimeout(() => {
          friendRefreshTimer = null;
          void refreshFriendPresence(myGeneration);
        }, FRIEND_REFRESH_MS + 150);
      }
    }
  });
  // A reconnect re-joins the topic; the server forgets the old track, so the
  // visitor announces itself again and the guest count stays truthful. A
  // channel failure clears the live-looking state instead of leaving it green.
  next.on('system', {}, (payload: { status?: string }) => {
    if (generation !== myGeneration || channel !== next) return;
    if (payload?.status === 'ok') {
      void next.track({ v: 1 });
      if (currentUserId) void heartbeat(myGeneration);
      return;
    }
    // A socket failure is not evidence that the people are gone. The
    // authenticated count comes from a server heartbeat, so keep the last
    // verified number while it is still inside the liveness window and
    // re-verify now; only a failed heartbeat may mark presence unavailable.
    // Wiping it here is what turned a Realtime hiccup into the reported grey
    // dot for up to a heartbeat interval.
    if (currentUserId && lastLiveAt > 0 && Date.now() - lastLiveAt <= STALE_MS) {
      void heartbeat(myGeneration);
      return;
    }
    unavailable();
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
  if (!enabled || !isSupabaseConfigured) {
    clearTimers();
    generation += 1;
    const previous = channel;
    channel = null;
    currentKey = null;
    currentUserId = null;
    lastLiveAt = 0;
    retire(previous);
    unavailable();
    return;
  }

  const key = await presenceKeyFor(userId);
  // Reusing a healthy connection must not tear down its timers or listeners.
  // Only a key change (sign-in, sign-out, account switch) starts a new one.
  if (channel && currentKey === key && (state.status === 'live' || state.status === 'connecting')) {
    currentUserId = userId;
    return;
  }

  clearTimers();
  generation += 1;
  const myGeneration = generation;
  const previous = channel;
  channel = null;
  currentKey = key;
  currentUserId = userId;
  lastLiveAt = 0;
  lastFriendRefreshAt = 0;
  heartbeatFailures = 0;
  publish({ status: 'connecting', visitors: null });

  // One topic is shared by every visitor, so the old join has to be closed
  // before the new key joins; otherwise the two joins close each other.
  await retire(previous);
  if (generation !== myGeneration) return;

  // The signed-in count is server-verified and does not need the socket. Ask
  // for it before joining: a deployment whose Realtime service is slow or
  // absent used to show a dash for the whole join retry window (up to ~33 s)
  // even though the heartbeat had already answered.
  if (userId) {
    await heartbeat(myGeneration);
    if (generation !== myGeneration) return;
  }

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
      if (!userId) unavailable();
    }
  }
  if (generation !== myGeneration) return;

  if (userId) {
    heartbeatTimer = window.setInterval(() => {
      if (generation !== myGeneration) return;
      if (document.visibilityState === 'visible') void heartbeat(myGeneration);
    }, HEARTBEAT_MS);

    // If no heartbeat has succeeded inside the liveness window, show unknown
    // and try once more. A recovery flips the view back to live.
    staleTimer = window.setInterval(() => {
      if (generation !== myGeneration) return;
      if (Date.now() - lastLiveAt > STALE_MS) {
        unavailable();
        void heartbeat(myGeneration);
      }
    }, STALE_MS);

    // Visibility changes are the best moment to refresh: a background tab is
    // throttled by the browser, so its heartbeat can be late without being dead.
    const onVisible = () => {
      if (document.visibilityState === 'visible') void heartbeat(myGeneration);
    };
    const onOnline = () => void heartbeat(myGeneration);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    detach = () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
    };
    return;
  }

  // Guests cannot heartbeat. They poll the public authenticated total, which is
  // the only part of the count a server can vouch for.
  await pollPublicCount(myGeneration);
  if (generation !== myGeneration) return;
  pollTimer = window.setInterval(() => {
    if (generation !== myGeneration) return;
    if (document.visibilityState === 'visible') void pollPublicCount(myGeneration);
  }, POLL_MS);
}

function ensure(userId: string | null, enabled: boolean) {
  running = (running ?? Promise.resolve())
    .then(() => connect(userId, enabled))
    .catch(() => unavailable());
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
    const listener = () => setSnapshot({ ...state });
    listeners.add(listener);
    listener();
    void ensure(userId, enabled);
    return () => {
      listeners.delete(listener);
    };
  }, [userId, enabled]);

  return snapshot;
}

/**
 * Re-reads the server's presence now. A friendship can be created while the
 * page is open: the heartbeat that populated `onlineFriendIds` ran before the
 * friendship existed, so the new friend stayed a grey dot until the next
 * 40-second beat. Callers that just learned a relationship changed use this.
 */
export function refreshPresenceNow(): void {
  if (!currentUserId) return;
  void heartbeat(generation);
}

/** Test hook: forget the module state between cases. */
export function resetPresenceForTests() {
  clearTimers();
  listeners.clear();
  state = {
    status: 'connecting',
    onlineKeys: new Set(),
    onlineFriendIds: new Set(),
    visitors: null,
    authenticated: null,
  };
  channel = null;
  currentKey = null;
  currentUserId = null;
  running = null;
  lastLiveAt = 0;
  lastFriendRefreshAt = 0;
  friendRefreshInFlight = null;
  if (friendRefreshTimer !== null) window.clearTimeout(friendRefreshTimer);
  friendRefreshTimer = null;
  generation = 0;
}
