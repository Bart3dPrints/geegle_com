// Supabase Edge Function: release chat attachment objects.
//
// Two modes, decided by the bearer token, never by the request body:
//
//   user mode    A signed-in account releases one queued path it is allowed to
//                release. The browser triggers this after unsend/moderation.
//   worker mode  The service key claims a batch of due queue rows and releases
//                them without any browser session. This is the unattended path;
//                production scheduling is an owner action (docs/run10/A1).
//
// Why this exists: `storage.protect_delete` refuses every direct SQL delete on
// storage.objects, so the server cannot release an object from a trigger. A
// moderator unsending another account's picture must not depend on the uploader
// being online.
//
// Authorization is decided here, not by the caller:
//   * a user must present a valid session;
//   * a queued release must exist for the path and its message must no longer be
//     visible;
//   * the caller must be the message author, the queued requester, or a manager
//     (public.geegle_is_manager() evaluated as that user, never with the service
//     key);
//   * the worker is authorized by the service key only, and only processes rows
//     the claim RPC leased to it.
//
// Hardening:
//   * a path whose conversation prefix disagrees with the queued row is refused;
//   * an existing `released` row is never trusted: storage is checked again;
//   * a failed or ambiguous listing is a failure, never a success;
//   * a delete that leaves the object in place records a bounded backoff;
//   * failures increment `attempts`, so the retry delay actually grows.
//
// Idempotency: a missing object counts as released. The Storage API reports 404
// after the first successful delete, so retrying a timed-out request, a
// duplicate request or a resumed pending release all converge on the same state.
//
// POST { path: string }        user mode
// POST { limit?: number }      worker mode (service key)
//   200 { released: true, already?: true, path, status: 'released' }
//   200 { released: false, pending: true, path, retryAfter }
//   200 { mode: 'worker', processed, results }        worker mode
//   401 { error: 'unauthorized' }
//   403 { error: 'not_allowed' }
//   400 { error: 'invalid_path' }
//   409 { error: 'attachment_in_use' }
//   500 { error: 'release_failed', detail }

import { createClient } from 'jsr:@supabase/supabase-js@2';

const BUCKET = 'geegle-chat-attachments';
const MAX_PATH = 300;
const PATH_SHAPE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[^/]+$/;
const RETRY_BASE_SECONDS = 30;
const RETRY_MAX_SECONDS = 6 * 60 * 60;

const corsHeaders = {
  'Access-Control-Allow-Origin': Deno.env.get('ALLOWED_ORIGIN') ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/** A stored name is `<conversation uuid>/<random>.<ext>`; reject anything else. */
function validPath(path: string): boolean {
  return (
    path.length > 0 &&
    path.length <= MAX_PATH &&
    !path.startsWith('/') &&
    !path.includes('..') &&
    PATH_SHAPE.test(path)
  );
}

function retryAt(attempts: number): string {
  const seconds = Math.min(
    RETRY_MAX_SECONDS,
    RETRY_BASE_SECONDS * 2 ** Math.min(attempts, 10),
  );
  return new Date(Date.now() + seconds * 1000).toISOString();
}

type Admin = ReturnType<typeof createClient>;

interface ReleaseResult {
  status: number;
  body: Record<string, unknown>;
}

/**
 * Release one queued path. The caller has already established either a user
 * identity allowed to act, or service-key authority from the worker mode.
 */
async function releasePath(
  admin: Admin,
  path: string,
  callerId: string | null,
  isManager: boolean,
): Promise<ReleaseResult> {
  // A queue update that silently fails would report a retry state that was
  // never recorded. Surface it instead of returning a misleading 200.
  const recordFailure = async (values: Record<string, unknown>): Promise<boolean> => {
    const { error } = await admin
      .from('geegle_attachment_releases')
      .update(values)
      .eq('path', path);
    if (error) {
      console.error('release record update failed:', error.message);
      return false;
    }
    return true;
  };

  if (!validPath(path)) {
    await recordFailure({
      last_error: 'invalid_path',
      last_attempt_at: new Date().toISOString(),
    });
    return { status: 400, body: { error: 'invalid_path', path } };
  }

  const { data: release, error: releaseError } = await admin
    .from('geegle_attachment_releases')
    .select('path, message_id, conversation_id, requested_by, status, attempts')
    .eq('path', path)
    .maybeSingle();
  if (releaseError) {
    console.error('release lookup failed:', releaseError.message);
    return { status: 500, body: { error: 'release_failed', detail: 'lookup_failed', path } };
  }
  if (!release) return { status: 403, body: { error: 'not_allowed', path } };

  const { data: message, error: messageError } = await admin
    .from('geegle_messages')
    .select('id, author_id, conversation_id, unsent_at, moderated_at')
    .eq('id', release.message_id)
    .maybeSingle();
  if (messageError) {
    console.error('message lookup failed:', messageError.message);
    return { status: 500, body: { error: 'release_failed', detail: 'lookup_failed', path } };
  }

  // The queue row names a conversation; a path from another conversation (or a
  // path built by hand) must not be releasable through it.
  const prefix = path.slice(0, path.indexOf('/'));
  const conversationId = release.conversation_id ?? message?.conversation_id ?? null;
  if (conversationId && prefix !== conversationId) {
    return { status: 403, body: { error: 'not_allowed', path } };
  }

  // A live message still shows this picture: never delete it through the
  // release path, even if a stale row says it is due.
  if (message && message.unsent_at === null && message.moderated_at === null) {
    return { status: 409, body: { error: 'attachment_in_use', path } };
  }

  // The queue row names the old message. Another live message may already point
  // at the same object (an old client, or a reuse raced the trigger). Never
  // delete bytes that a visible message still renders.
  const { count: liveUses, error: liveError } = await admin
    .from('geegle_messages')
    .select('id', { count: 'exact', head: true })
    .eq('attachment_path', path)
    .is('unsent_at', null)
    .is('moderated_at', null);
  if (liveError) {
    console.error('live-use check failed:', liveError.message);
    return { status: 500, body: { error: 'release_failed', detail: 'lookup_failed', path } };
  }
  if ((liveUses ?? 0) > 0) {
    return { status: 409, body: { error: 'attachment_in_use', path } };
  }

  if (callerId !== null && !isManager) {
    const isAuthor = message?.author_id === callerId;
    const isRequester = release.requested_by === callerId;
    if (!isAuthor && !isRequester) {
      return { status: 403, body: { error: 'not_allowed', path } };
    }
  }

  // A released row is terminal. The queue already removed the original bytes,
  // and a later upload at this retired path is not a release target. Returning
  // idempotent success avoids sweeping Storage again for an old path.
  if (release.status === 'released') {
    return { status: 200, body: { released: true, already: true, path, status: 'released' } };
  }

  const directory = path.slice(0, path.lastIndexOf('/'));
  const name = path.slice(path.lastIndexOf('/') + 1);

  // Authoritative check: is the object still there? `list` returns the entry
  // when it exists. An error is NOT "gone"; it is unknown, so fail closed and
  // let a later attempt decide.
  const stillStored = async (): Promise<boolean | null> => {
    const { data: listing, error } = await admin.storage
      .from(BUCKET)
      .list(directory, { limit: 100, search: name });
    if (error) return null;
    if (!Array.isArray(listing)) return null;
    return listing.some((entry) => entry.name === name);
  };

  const present = await stillStored();
  if (present === null) {
    console.error('storage listing failed; treating the release as unverified', { path });
    const attempts = (release.attempts ?? 0) + 1;
    const recorded = await recordFailure({
      status: 'pending',
      attempts,
      last_error: 'verification_unavailable',
      last_attempt_at: new Date().toISOString(),
      next_attempt_at: retryAt(attempts),
    });
    if (!recorded) {
      return { status: 500, body: { error: 'release_failed', detail: 'record_update_failed', path } };
    }
    return {
      status: 200,
      body: { released: false, pending: true, path, retryAfter: retryAt(attempts) },
    };
  }

  // Already gone: report success. A `released` row is only returned after this
  // check, so a false claim made by an older client cannot hide an object.
  if (!present) {
    await admin
      .from('geegle_attachment_releases')
      .update({
        status: 'released',
        released_at: new Date().toISOString(),
        last_attempt_at: new Date().toISOString(),
        last_error: null,
        next_attempt_at: null,
      })
      .eq('path', path);
    return { status: 200, body: { released: true, already: true, path, status: 'released' } };
  }

  const { data: removed, error: removeError } = await admin.storage.from(BUCKET).remove([path]);

  if (removeError) {
    // A missing object is the desired end state, not a failure.
    const notFound = /not\s*found|does not exist|404/i.test(removeError.message ?? '');
    if (!notFound) {
      console.error('storage remove failed:', removeError.message);
      const attempts = (release.attempts ?? 0) + 1;
      const recorded = await recordFailure({
        attempts,
        last_error: (removeError.message ?? 'remove_failed').slice(0, 500),
        last_attempt_at: new Date().toISOString(),
        next_attempt_at: retryAt(attempts),
      });
      if (!recorded) {
        return { status: 500, body: { error: 'release_failed', detail: 'record_update_failed', path } };
      }
      return { status: 500, body: { error: 'release_failed', detail: 'storage_remove_failed', path } };
    }
  }

  const removedPaths = new Set(
    (Array.isArray(removed) ? removed : [])
      .map((entry) => (entry && typeof entry === 'object' ? entry.name : ''))
      .filter((value): value is string => typeof value === 'string' && value.length > 0),
  );

  // Verify the object is actually gone before claiming a release. Two signals
  // count as proof: the Storage API named this path as removed, or the listing
  // now omits it. Anything else is unverified.
  if (!removedPaths.has(name)) {
    const after = await stillStored();
    if (after === null || after) {
      console.error('object unverified after remove', { path, after });
      const attempts = (release.attempts ?? 0) + 1;
      const recorded = await recordFailure({
        attempts,
        last_error: after === null ? 'verification_unavailable' : 'object_still_present',
        last_attempt_at: new Date().toISOString(),
        next_attempt_at: retryAt(attempts),
      });
      if (!recorded) {
        return { status: 500, body: { error: 'release_failed', detail: 'record_update_failed', path } };
      }
      return {
        status: 200,
        body: { released: false, pending: true, path, retryAfter: retryAt(attempts) },
      };
    }
  }

  const { error: updateError } = await admin
    .from('geegle_attachment_releases')
    .update({
      status: 'released',
      released_at: new Date().toISOString(),
      last_attempt_at: new Date().toISOString(),
      last_error: null,
      next_attempt_at: null,
    })
    .eq('path', path);
  if (updateError) {
    // The bytes are gone; the record can be reconciled on the next pass.
    console.error('release record update failed:', updateError.message);
  }

  return { status: 200, body: { released: true, path, status: 'released' } };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const authorization = req.headers.get('Authorization') ?? '';
  if (!authorization.toLowerCase().startsWith('bearer ')) {
    return json({ error: 'unauthorized' }, 401);
  }

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anonKey || !serviceKey) {
    return json({ error: 'not_configured' }, 503);
  }

  const token = authorization.slice(7).trim();
  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // ---- Worker mode: service key only, no user session ---------------------
  if (token === serviceKey) {
    let requested = 20;
    try {
      const body = await req.json();
      if (body && Number.isInteger(body.limit)) requested = body.limit;
    } catch {
      // An empty body is a valid worker invocation.
    }

    const { data: claimed, error: claimError } = await admin.rpc(
      'geegle_claim_attachment_releases',
      { p_limit: Math.min(Math.max(requested, 1), 100) },
    );
    if (claimError) {
      console.error('claim failed:', claimError.message);
      return json({ error: 'release_failed', detail: 'claim_failed' }, 500);
    }

    const results: Array<Record<string, unknown>> = [];
    for (const entry of Array.isArray(claimed) ? claimed : []) {
      const path = typeof entry?.path === 'string' ? entry.path : '';
      if (!path) continue;
      const result = await releasePath(admin, path, null, true);
      results.push({ path, status: result.status, ...result.body });
    }
    return json({ mode: 'worker', processed: results.length, results });
  }

  // ---- User mode ----------------------------------------------------------
  const asCaller = createClient(url, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false },
  });
  const { data: userData, error: userError } = await asCaller.auth.getUser();
  if (userError || !userData?.user) return json({ error: 'unauthorized' }, 401);
  const userId = userData.user.id;

  let body: { path?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'invalid_json' }, 400);
  }

  const path = typeof body.path === 'string' ? body.path.trim() : '';
  if (!validPath(path)) return json({ error: 'invalid_path' }, 400);

  const { data: isManagerData, error: managerError } = await asCaller.rpc('geegle_is_manager');
  if (managerError) {
    console.error('manager check failed:', managerError.message);
    return json({ error: 'release_failed', detail: 'authorization_failed' }, 500);
  }

  const result = await releasePath(admin, path, userId, isManagerData === true);
  return json(result.body, result.status);
});
