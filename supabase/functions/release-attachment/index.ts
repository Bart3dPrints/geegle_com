// Supabase Edge Function: release one chat attachment object.
//
// Why this exists: `storage.protect_delete` refuses every direct SQL delete on
// storage.objects, so the server cannot release an object from a trigger. The
// browser can delete its own upload, but a moderator unsending another account's
// picture must not depend on the uploader being online.
//
// This function performs the privileged delete server-side. The service key is
// read from the function's own environment and is never sent to the browser.
//
// Authorization is decided here, not by the caller:
//   * the caller must present a valid session;
//   * a queued release must exist for the path (the trigger or an authorized
//     queue call wrote it) and its message must no longer be visible;
//   * the caller must be the message author, the queued requester, or a manager
//     (public.geegle_is_manager() evaluated as that user, never with the
//     service key).
//
// Hardening added in Run 8.2 after reviewing Run 8.1:
//   * a path whose conversation prefix disagrees with the queued row is refused;
//   * an existing `released` row is never trusted: storage is checked again;
//   * a failed or ambiguous listing is a failure, never a success;
//   * a delete that leaves the object in place records a bounded backoff.
//
// Idempotency: a missing object counts as released. The Storage API reports 404
// after the first successful delete, so retrying a timed-out request, a
// duplicate request or a resumed pending release all converge on the same state.
//
// POST { path: string }
//   200 { released: true, already?: true, path, status: 'released' }
//   200 { released: false, pending: true, path, retryAfter }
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

  // Identity comes from the caller's own token, never from the body.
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

  // Service role for the privileged read/delete; the caller's client for the
  // authorization decision so manager status is evaluated with their own JWT.
  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: release, error: releaseError } = await admin
    .from('geegle_attachment_releases')
    .select('path, message_id, conversation_id, requested_by, status, attempts')
    .eq('path', path)
    .maybeSingle();
  if (releaseError) {
    console.error('release lookup failed:', releaseError.message);
    return json({ error: 'release_failed', detail: 'lookup_failed' }, 500);
  }
  if (!release) return json({ error: 'not_allowed' }, 403);

  const { data: message, error: messageError } = await admin
    .from('geegle_messages')
    .select('id, author_id, conversation_id, unsent_at, moderated_at')
    .eq('id', release.message_id)
    .maybeSingle();
  if (messageError) {
    console.error('message lookup failed:', messageError.message);
    return json({ error: 'release_failed', detail: 'lookup_failed' }, 500);
  }

  // The queue row names a conversation; a path from another conversation (or a
  // path built by hand) must not be releasable through it.
  const prefix = path.slice(0, path.indexOf('/'));
  const conversationId = release.conversation_id ?? message?.conversation_id ?? null;
  if (conversationId && prefix !== conversationId) {
    return json({ error: 'not_allowed' }, 403);
  }

  // A live message still shows this picture: never delete it through the
  // release path.
  if (message && message.unsent_at === null && message.moderated_at === null) {
    return json({ error: 'attachment_in_use' }, 409);
  }

  const { data: isManagerData, error: managerError } = await asCaller.rpc('geegle_is_manager');
  if (managerError) {
    console.error('manager check failed:', managerError.message);
    return json({ error: 'release_failed', detail: 'authorization_failed' }, 500);
  }
  const isManager = isManagerData === true;

  const isAuthor = message?.author_id === userId;
  const isRequester = release.requested_by === userId;
  if (!isManager && !isAuthor && !isRequester) return json({ error: 'not_allowed' }, 403);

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
    await admin
      .from('geegle_attachment_releases')
      .update({
        status: 'pending',
        last_error: 'verification_unavailable',
        last_attempt_at: new Date().toISOString(),
        next_attempt_at: retryAt(attempts),
      })
      .eq('path', path);
    return json(
      { released: false, pending: true, path, retryAfter: retryAt(attempts) },
      200,
    );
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
    return json({ released: true, already: true, path, status: 'released' });
  }

  const { data: removed, error: removeError } = await admin.storage
    .from(BUCKET)
    .remove([path]);

  if (removeError) {
    // A missing object is the desired end state, not a failure.
    const notFound = /not\s*found|does not exist|404/i.test(removeError.message ?? '');
    if (!notFound) {
      console.error('storage remove failed:', removeError.message);
      const attempts = (release.attempts ?? 0) + 1;
      await admin
        .from('geegle_attachment_releases')
        .update({
          last_error: (removeError.message ?? 'remove_failed').slice(0, 500),
          last_attempt_at: new Date().toISOString(),
          next_attempt_at: retryAt(attempts),
        })
        .eq('path', path);
      return json({ error: 'release_failed', detail: 'storage_remove_failed' }, 500);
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
      await admin
        .from('geegle_attachment_releases')
        .update({
          last_error: after === null ? 'verification_unavailable' : 'object_still_present',
          last_attempt_at: new Date().toISOString(),
          next_attempt_at: retryAt(attempts),
        })
        .eq('path', path);
      return json(
        { released: false, pending: true, path, retryAfter: retryAt(attempts) },
        200,
      );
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

  return json({ released: true, path, status: 'released' });
});
