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
//   * the caller must be the message author, the queued requester, or a manager
//     (public.geegle_is_manager() evaluated as that user, not with the service
//     key).
//
// Idempotency: a missing object counts as released. The Storage API reports 404
// after the first successful delete, so retrying a timed-out request, a
// duplicate request or a resumed pending release all converge on the same state.
//
// POST { path: string, reason?: string }
//   200 { released: true, already?: true, path, status: 'released' }
//   401 { error: 'unauthorized' }
//   403 { error: 'not_allowed' }
//   400 { error: 'invalid_path' }
//   500 { error: 'release_failed', detail }

import { createClient } from 'jsr:@supabase/supabase-js@2';

const BUCKET = 'geegle-chat-attachments';
const MAX_PATH = 300;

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
    path.includes('/')
  );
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

  let body: { path?: unknown; reason?: unknown };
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

  const { data: message, error: messageError } = await admin
    .from('geegle_messages')
    .select('id, author_id, conversation_id')
    .eq('attachment_path', path)
    .maybeSingle();
  if (messageError) {
    console.error('message lookup failed:', messageError.message);
    return json({ error: 'release_failed', detail: 'lookup_failed' }, 500);
  }

  const { data: release } = await admin
    .from('geegle_attachment_releases')
    .select('path, message_id, requested_by, status')
    .eq('path', path)
    .maybeSingle();

  if (!message && !release) return json({ error: 'not_allowed' }, 403);

  const { data: isManagerData, error: managerError } = await asCaller.rpc('geegle_is_manager');
  if (managerError) {
    console.error('manager check failed:', managerError.message);
    return json({ error: 'release_failed', detail: 'authorization_failed' }, 500);
  }
  const isManager = isManagerData === true;

  const isAuthor = message?.author_id === userId;
  const isRequester = release?.requested_by === userId;
  if (!isManager && !isAuthor && !isRequester) return json({ error: 'not_allowed' }, 403);

  // Release is a one-way transition. A row already marked released means an
  // earlier attempt succeeded (or the object was already gone); report success
  // without touching storage again so a retry can never resurrect work.
  if (release?.status === 'released') {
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
      await admin
        .from('geegle_attachment_releases')
        .update({
          last_error: (removeError.message ?? 'remove_failed').slice(0, 500),
          last_attempt_at: new Date().toISOString(),
        })
        .eq('path', path);
      return json({ error: 'release_failed', detail: 'storage_remove_failed' }, 500);
    }
  }

  // Verify the object is actually gone before claiming a release. A metadata
  // response that leaves the object in place must not be reported as deleted.
  const { data: listing, error: listError } = await admin.storage
    .from(BUCKET)
    .list(path.slice(0, path.lastIndexOf('/')), {
      limit: 100,
      search: path.slice(path.lastIndexOf('/') + 1),
    });
  const stillPresent =
    !listError &&
    Array.isArray(listing) &&
    listing.some((entry) => `${path.slice(0, path.lastIndexOf('/'))}/${entry.name}` === path);

  if (stillPresent || (listError && !removed)) {
    console.error('object still present after remove', { path, listError: listError?.message });
    await admin
      .from('geegle_attachment_releases')
      .update({
        last_error: 'object_still_present',
        last_attempt_at: new Date().toISOString(),
      })
      .eq('path', path);
    return json({ error: 'release_failed', detail: 'object_still_present' }, 500);
  }

  if (release?.path) {
    const { error: updateError } = await admin
      .from('geegle_attachment_releases')
      .update({
        status: 'released',
        released_at: new Date().toISOString(),
        last_attempt_at: new Date().toISOString(),
        last_error: null,
      })
      .eq('path', path);
    if (updateError) {
      // The bytes are gone; the record can be reconciled on the next pass.
      console.error('release record update failed:', updateError.message);
    }
  }

  return json({ released: true, path, status: 'released' });
});
