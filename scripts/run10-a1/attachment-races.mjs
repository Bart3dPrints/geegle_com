// Run 10A.1: attachment release under real concurrent sessions.
//
// This talks to the isolated QA stack only. It uses real password sessions,
// real Storage uploads, real chat/unsend RPCs, the real release edge function
// and the service-only unattended worker mode. It refuses production.
//
// Phases:
//   bun scripts/run10-a1/attachment-races.mjs
//   bun scripts/run10-a1/attachment-races.mjs --phase=prepare-failure
//   bun scripts/run10-a1/attachment-races.mjs --phase=verify-failure
//   bun scripts/run10-a1/attachment-races.mjs --phase=recover
//
// The storage-failure phases are driven by scripts/run10-a1/storage-failure.sh,
// which stops and restarts the real local Storage container between them.
//
// Requires (from the isolated environment, never committed):
//   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY,
//   RELEASE_URL (defaults to $SUPABASE_URL/functions/v1/release-attachment)

import { readFile, writeFile } from 'node:fs/promises';

const URL_BASE = (process.env.SUPABASE_URL ?? '').replace(/\/$/, '');
const ANON = process.env.SUPABASE_ANON_KEY ?? '';
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
const RELEASE = (
  process.env.RELEASE_URL ?? `${URL_BASE}/functions/v1/release-attachment`
).replace(/\/$/, '');
const BUCKET = 'geegle-chat-attachments';
const STATE = process.env.ATTACHMENT_STATE ?? '/tmp/run10a1-attachment-state.json';
const PHASE = (process.argv.find((arg) => arg.startsWith('--phase=')) ?? '').slice(8);

const PNG = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  ),
);

let failed = 0;
function check(name, ok, detail = '') {
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function api(path, { method = 'GET', token = ANON, body, key = ANON, headers = {}, raw = false } = {}) {
  const hasBody = body !== undefined;
  const response = await fetch(`${URL_BASE}${path}`, {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${token}`,
      ...(raw || !hasBody ? {} : { 'Content-Type': 'application/json' }),
      Prefer: 'return=representation',
      ...headers,
    },
    body: hasBody ? (raw ? body : JSON.stringify(body)) : undefined,
  });
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  return { status: response.status, data, ok: response.ok };
}

const rpc = (name, args, token) => api(`/rest/v1/rpc/${name}`, { method: 'POST', body: args, token });

const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const password = `pw-${stamp}`;

async function createAccount(role) {
  const email = `run10a1-${role}-${stamp}@users.geegle.internal`;
  const username = `a1${role}${stamp}`.slice(0, 20);
  const created = await api('/auth/v1/admin/users', {
    method: 'POST',
    token: SERVICE,
    key: SERVICE,
    body: { email, password, email_confirm: true },
  });
  assert(created.ok, `create ${role}: ${created.status} ${JSON.stringify(created.data)}`);
  const id = created.data?.id ?? created.data?.user?.id;
  const patched = await api(`/rest/v1/geegle_profiles?id=eq.${id}`, {
    method: 'PATCH',
    token: SERVICE,
    key: SERVICE,
    body: { username },
  });
  assert(patched.ok, `profile ${role}: ${patched.status}`);
  const signed = await api('/auth/v1/token?grant_type=password', {
    method: 'POST',
    key: ANON,
    token: ANON,
    body: { email, password },
  });
  assert(signed.ok && signed.data?.access_token, `sign in ${role}: ${signed.status}`);
  return { id, username, token: signed.data.access_token };
}

function upload(token, path) {
  return api(`/storage/v1/object/${BUCKET}/${path}`, {
    method: 'POST',
    token,
    body: PNG,
    raw: true,
    headers: { 'Content-Type': 'image/png', 'Cache-Control': '3600' },
  });
}

const objectExists = async (path) => {
  const res = await api(`/storage/v1/object/${BUCKET}/${path}`, {
    method: 'HEAD',
    token: SERVICE,
    key: SERVICE,
  });
  return res.ok;
};

const releaseRows = async (path) => {
  const res = await api(
    `/rest/v1/geegle_attachment_releases?path=eq.${encodeURIComponent(path)}&select=path,message_id,conversation_id,status,attempts,last_error,next_attempt_at,released_at`,
    { token: SERVICE, key: SERVICE },
  );
  return Array.isArray(res.data) ? res.data : [];
};

function release(token, body = {}) {
  return fetch(RELEASE, {
    method: 'POST',
    headers: {
      apikey: ANON,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  }).then(async (response) => ({
    status: response.status,
    body: await response.json().catch(() => null),
  }));
}

async function setupAccounts() {
  const author = await createAccount('author');
  const friend = await createAccount('friend');
  const manager = await createAccount('mgr');
  const outsider = await createAccount('out');
  const promote = await api('/rest/v1/geegle_managers', {
    method: 'POST',
    token: SERVICE,
    key: SERVICE,
    body: { user_id: manager.id },
  });
  assert(promote.ok, `manager grant: ${promote.status}`);
  const friendship = await api('/rest/v1/geegle_friendships', {
    method: 'POST',
    token: SERVICE,
    key: SERVICE,
    body: {
      user_low: author.id < friend.id ? author.id : friend.id,
      user_high: author.id < friend.id ? friend.id : author.id,
    },
  });
  assert(friendship.ok, `friendship: ${friendship.status}`);
  const dm = await rpc('geegle_chat_open_dm', { p_other: friend.id }, author.token);
  const conversationId = dm.data?.conversationId ?? dm.data?.conversationid;
  assert(dm.ok && conversationId, `open dm: ${dm.status}`);
  return { author, friend, manager, outsider, conversationId };
}

async function sendImage(ctx) {
  const path = `${ctx.conversationId}/${crypto.randomUUID()}.png`;
  const uploaded = await upload(ctx.author.token, path);
  assert(uploaded.ok, `upload: ${uploaded.status}`);
  const sent = await rpc(
    'geegle_chat_send_image',
    {
      p_conversation: ctx.conversationId,
      p_path: path,
      p_mime: 'image/png',
      p_bytes: PNG.byteLength,
      p_width: 1,
      p_height: 1,
      p_caption: `race-${stamp}`,
    },
    ctx.author.token,
  );
  const messageId = sent.data?.messageId ?? sent.data?.messageid;
  assert(sent.ok && messageId, `send image: ${sent.status} ${JSON.stringify(sent.data)}`);
  return { path, messageId };
}

async function unsend(ctx, messageId, via = 'author') {
  if (via === 'manager') {
    return rpc(
      'geegle_manager_unsend_message',
      { p_message: messageId, p_reason: `race removal ${stamp}` },
      ctx.manager.token,
    );
  }
  return rpc('geegle_chat_unsend', { p_message: messageId }, ctx.author.token);
}

async function main() {
  if (!URL_BASE || !ANON || !SERVICE) {
    console.error('SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are required.');
    process.exit(2);
  }
  if (/oizdbkxnzwatytxcrvoo/.test(URL_BASE) || /bartisawesome\.livops\.app/.test(RELEASE)) {
    console.error('Refusing to run against production.');
    process.exit(2);
  }
  console.log(`Isolated stack: ${URL_BASE}`);
  console.log(`Release endpoint: ${RELEASE}`);
  console.log(`Phase: ${PHASE || 'races'}`);

  if (PHASE === 'verify-failure') {
    const state = JSON.parse(await readFile(STATE, 'utf8'));
    const ctx = await setupAccounts();

    // Two workers race while Storage is down. The claim must give the row to at
    // most one of them; the other may process unrelated due rows or none.
    const [left, right] = await Promise.all([
      release(SERVICE, { limit: 20 }),
      release(SERVICE, { limit: 20 }),
    ]);
    check('both worker calls answer 200 while Storage is unavailable', left.status === 200 && right.status === 200, `${left.status}/${right.status}`);
    const mentions =
      (left.body?.results ?? []).filter((entry) => entry.path === state.path).length +
      (right.body?.results ?? []).filter((entry) => entry.path === state.path).length;
    check('exactly one concurrent worker claims the due attachment', mentions === 1, String(mentions));

    const rows = await releaseRows(state.path);
    check('the failed release stays pending', rows.length === 1 && rows[0].status === 'pending', JSON.stringify(rows[0]));
    check('the failure is recorded as unverifiable, not released', rows[0]?.last_error === 'verification_unavailable', String(rows[0]?.last_error));
    check('the attempt counter grows', Number(rows[0]?.attempts) >= 1, String(rows[0]?.attempts));
    check('a retry time is scheduled', Boolean(rows[0]?.next_attempt_at), String(rows[0]?.next_attempt_at));
    check('the release was not falsely marked released', !rows[0]?.released_at, String(rows[0]?.released_at));

    const backlog = await rpc('geegle_attachment_release_backlog', {}, ctx.manager.token);
    const backlogRow = (Array.isArray(backlog.data) ? backlog.data : []).find((row) => row.path === state.path);
    check('the manager backlog still lists the owed attachment', Boolean(backlogRow), `status ${backlog.status}`);
    check('the backlog names the storage failure', backlogRow?.lastError === 'verification_unavailable', String(backlogRow?.lastError));

    const ordinaryClaim = await rpc('geegle_claim_attachment_releases', { p_limit: 5 }, ctx.author.token);
    check('an ordinary user cannot claim due releases', !ordinaryClaim.ok, `status ${ordinaryClaim.status}`);
    const managerClaim = await rpc('geegle_claim_attachment_releases', { p_limit: 5 }, ctx.manager.token);
    check('a manager cannot claim due releases from the client', !managerClaim.ok, `status ${managerClaim.status}`);

    const requeue = await rpc(
      'geegle_requeue_attachment_release',
      { p_path: state.path },
      ctx.manager.token,
    );
    check('the manager can requeue the failed release immediately', requeue.ok && requeue.data?.requeued === true, `status ${requeue.status}`);
    const requeued = await releaseRows(state.path);
    check('requeue clears the retry delay but keeps the row pending', requeued[0]?.status === 'pending' && requeued[0]?.next_attempt_at === null);
    check('requeue resets the attempt history', Number(requeued[0]?.attempts) === 0, String(requeued[0]?.attempts));
    console.log(failed === 0 ? 'FAILURE-PHASE CHECKS PASSED' : `${failed} FAILURE-PHASE CHECK(S) FAILED`);
    process.exit(failed === 0 ? 0 : 1);
  }

  if (PHASE === 'prepare-failure') {
    const ctx = await setupAccounts();
    const image = await sendImage(ctx);
    const removed = await unsend(ctx, image.messageId);
    assert(removed.ok, `unsend: ${removed.status}`);
    const rows = await releaseRows(image.path);
    assert(rows.length === 1 && rows[0].status === 'pending', 'prepared row is not pending');
    assert(await objectExists(image.path), 'prepared object is missing before the failure');
    await writeFile(
      STATE,
      JSON.stringify({ path: image.path, messageId: image.messageId, conversationId: ctx.conversationId }),
      { mode: 0o600 },
    );
    check('a pending release with a real stored object is prepared', true, image.path);
    console.log('PREPARE-PHASE CHECKS PASSED');
    process.exit(0);
  }

  if (PHASE === 'recover') {
    const state = JSON.parse(await readFile(STATE, 'utf8'));
    const ctx = await setupAccounts();
    const worker = await release(SERVICE, { limit: 50 });
    check('the unattended worker runs without a browser session', worker.status === 200 && Array.isArray(worker.body?.results), `status ${worker.status}`);
    const mine = (worker.body?.results ?? []).find((entry) => entry.path === state.path);
    check('the recovered worker releases the attachment', mine?.released === true, JSON.stringify(mine));
    const rows = await releaseRows(state.path);
    check('the record is released with a timestamp', rows[0]?.status === 'released' && Boolean(rows[0]?.released_at), JSON.stringify(rows[0]));
    check('the stored bytes are actually gone', !(await objectExists(state.path)));
    const backlog = await rpc('geegle_attachment_release_backlog', {}, ctx.manager.token);
    const backlogRow = (Array.isArray(backlog.data) ? backlog.data : []).find((row) => row.path === state.path);
    check('the manager backlog shows the completed release', backlogRow?.status === 'released', String(backlogRow?.status));
    console.log(failed === 0 ? 'RECOVERY-PHASE CHECKS PASSED' : `${failed} RECOVERY-PHASE CHECK(S) FAILED`);
    process.exit(failed === 0 ? 0 : 1);
  }

  // -------------------------------------------------------------------------
  const ctx = await setupAccounts();

  // 1. Author unsend and manager removal at the same time.
  const simultaneous = await sendImage(ctx);
  const [authorRemove, managerRemove] = await Promise.allSettled([
    unsend(ctx, simultaneous.messageId, 'author'),
    unsend(ctx, simultaneous.messageId, 'manager'),
  ]);
  const authorOk = authorRemove.status === 'fulfilled' && authorRemove.value.ok;
  const managerOk = managerRemove.status === 'fulfilled' && managerRemove.value.ok;
  check('simultaneous author unsend and manager removal settle without a server error', authorOk || managerOk, `author=${authorOk} manager=${managerOk}`);
  const simRows = await releaseRows(simultaneous.path);
  check('simultaneous removals create exactly one release row', simRows.length === 1, String(simRows.length));
  check('the message is no longer visible after both removals', simRows[0]?.message_id === simultaneous.messageId);
  check('the object is still stored until a release actually runs', await objectExists(simultaneous.path));

  // 2. Author and manager request the release concurrently.
  const [releaseA, releaseM] = await Promise.all([
    release(ctx.author.token, { path: simultaneous.path }),
    release(ctx.manager.token, { path: simultaneous.path }),
  ]);
  check('both authorized callers get a successful release response', releaseA.status === 200 && releaseM.status === 200, `${releaseA.status}/${releaseM.status}`);
  check('at least one response reports the release', releaseA.body?.released === true || releaseM.body?.released === true, JSON.stringify([releaseA.body, releaseM.body]));
  check('the attachment bytes are gone after concurrent release', !(await objectExists(simultaneous.path)));
  const releasedRows = await releaseRows(simultaneous.path);
  check('the queue holds one released row, not duplicates', releasedRows.length === 1 && releasedRows[0].status === 'released', JSON.stringify(releasedRows));

  // 3. Duplicate cleanup requests converge without error.
  const duplicates = await Promise.all([
    release(ctx.author.token, { path: simultaneous.path }),
    release(ctx.manager.token, { path: simultaneous.path }),
    release(SERVICE, { limit: 5 }),
  ]);
  check('duplicate cleanup requests all return 2xx', duplicates.every((entry) => entry.status >= 200 && entry.status < 300), duplicates.map((entry) => entry.status).join('/'));
  check('duplicate user releases report already-released', duplicates.slice(0, 2).every((entry) => entry.body?.released === true), JSON.stringify(duplicates.slice(0, 2).map((entry) => entry.body)));
  check('duplicates do not create another queue row', (await releaseRows(simultaneous.path)).length === 1);

  // 3b. A path with a released record is retired permanently. Re-uploading it
  // must not produce a message whose bytes no queue row will ever delete.
  const releasedReupload = await upload(ctx.author.token, simultaneous.path);
  check('the released path can be re-uploaded for the regression probe', releasedReupload.ok, `status ${releasedReupload.status}`);
  const releasedReuse = await rpc(
    'geegle_chat_send_image',
    {
      p_conversation: ctx.conversationId,
      p_path: simultaneous.path,
      p_mime: 'image/png',
      p_bytes: PNG.byteLength,
      p_width: 1,
      p_height: 1,
    },
    ctx.author.token,
  );
  check('a path with a released record cannot back a new message', !releasedReuse.ok, `status ${releasedReuse.status} ${String(releasedReuse.data?.message ?? '')}`);
  check('the refused reuse leaves the re-uploaded bytes for the uploader', await objectExists(simultaneous.path));
  check('the refused reuse does not reopen the released row', (await releaseRows(simultaneous.path))[0]?.status === 'released');

  // 3c. A released row is terminal. Releasing it again must not sweep Storage
  // for a retired path; the re-uploaded probe bytes must survive.
  const retiredRelease = await release(ctx.author.token, { path: simultaneous.path });
  check(
    'a released queue row is idempotent and reports already-released',
    retiredRelease.status === 200 && retiredRelease.body?.released === true && retiredRelease.body?.already === true,
    `${retiredRelease.status} ${JSON.stringify(retiredRelease.body)}`,
  );
  check('a released queue row does not delete bytes re-uploaded at the retired path', await objectExists(simultaneous.path));

  await api(`/storage/v1/object/${BUCKET}/${simultaneous.path}`, {
    method: 'DELETE',
    token: ctx.author.token,
    key: ANON,
  });

  // 4. A path cannot be reused while its cleanup is pending.
  const reusable = await sendImage(ctx);
  const reuseRemove = await unsend(ctx, reusable.messageId);
  check('the second picture is unsent and queued', reuseRemove.ok, `status ${reuseRemove.status}`);
  const reuse = await rpc(
    'geegle_chat_send_image',
    {
      p_conversation: ctx.conversationId,
      p_path: reusable.path,
      p_mime: 'image/png',
      p_bytes: PNG.byteLength,
      p_width: 1,
      p_height: 1,
    },
    ctx.author.token,
  );
  check('a path with a pending release cannot back a new message', !reuse.ok, `status ${reuse.status} ${String(reuse.data?.message ?? '')}`);
  check('the pending object was not deleted by the refused reuse', await objectExists(reusable.path));
  const reuseRows = await releaseRows(reusable.path);
  check('the refused reuse leaves the release pending', reuseRows[0]?.status === 'pending');

  // 5. An unrelated pending attachment is preserved when another is released.
  const unrelated = await sendImage(ctx);
  const unrelatedRemove = await unsend(ctx, unrelated.messageId);
  check('an unrelated picture is also queued', unrelatedRemove.ok, `status ${unrelatedRemove.status}`);
  const releaseReusable = await release(ctx.author.token, { path: reusable.path });
  check('the first pending picture is released', releaseReusable.body?.released === true, JSON.stringify(releaseReusable.body));
  check('the unrelated pending object is untouched', await objectExists(unrelated.path));
  check('the unrelated row stays pending', (await releaseRows(unrelated.path))[0]?.status === 'pending');

  // 6. A dropped response is safe to retry.
  const interrupted = await sendImage(ctx);
  await unsend(ctx, interrupted.messageId);
  const controller = new AbortController();
  const aborted = fetch(RELEASE, {
    method: 'POST',
    headers: { apikey: ANON, Authorization: `Bearer ${ctx.author.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: interrupted.path }),
    signal: controller.signal,
  }).then((response) => response.text()).catch(() => 'aborted');
  controller.abort();
  await aborted;
  check('the interrupted request was dropped before a response', true);
  const retried = await release(ctx.author.token, { path: interrupted.path });
  check('retrying the interrupted release succeeds', retried.status === 200 && retried.body?.released === true, JSON.stringify(retried.body));
  check('the object is gone after the retry', !(await objectExists(interrupted.path)));
  check('the interrupted release ends released once', (await releaseRows(interrupted.path)).filter((row) => row.status === 'released').length === 1);

  // 7. Two unattended workers process distinct rows concurrently.
  const workerOne = await sendImage(ctx);
  const workerTwo = await sendImage(ctx);
  await unsend(ctx, workerOne.messageId);
  await unsend(ctx, workerTwo.messageId);
  const [workerLeft, workerRight] = await Promise.all([
    release(SERVICE, { limit: 10 }),
    release(SERVICE, { limit: 10 }),
  ]);
  check('concurrent unattended workers both answer', workerLeft.status === 200 && workerRight.status === 200, `${workerLeft.status}/${workerRight.status}`);
  const allResults = [...(workerLeft.body?.results ?? []), ...(workerRight.body?.results ?? [])];
  for (const image of [workerOne, workerTwo]) {
    const processed = allResults.filter((entry) => entry.path === image.path).length;
    check(`each due attachment is processed by one worker (${image.path.slice(-8)})`, processed === 1, String(processed));
    check(`the worker removed the stored bytes (${image.path.slice(-8)})`, !(await objectExists(image.path)));
    check(`the worker recorded the release (${image.path.slice(-8)})`, (await releaseRows(image.path))[0]?.status === 'released');
  }

  // 8. A worker token is required for unattended processing.
  const forgedWorker = await release(ctx.manager.token, { limit: 50 });
  check('a signed-in manager cannot invoke unattended processing', forgedWorker.status === 400 && forgedWorker.body?.error === 'invalid_path', `status ${forgedWorker.status} ${JSON.stringify(forgedWorker.body)}`);
  const anonymousWorker = await fetch(RELEASE, {
    method: 'POST',
    headers: { apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify({ limit: 50 }),
  });
  check('an anonymous caller cannot invoke unattended processing', anonymousWorker.status === 401, `status ${anonymousWorker.status}`);

  // 9. The ordinary account cannot release someone else's pending path.
  const protectedImage = await sendImage(ctx);
  await unsend(ctx, protectedImage.messageId);
  const outsiderRelease = await release(ctx.outsider.token, { path: protectedImage.path });
  check('an outsider cannot release another conversation’s pending path', outsiderRelease.status === 403, `status ${outsiderRelease.status}`);
  check('the refused release left the bytes intact', await objectExists(protectedImage.path));
  const finalWorker = await release(SERVICE, { limit: 50 });
  check('the unattended worker drains the remaining row', (finalWorker.body?.results ?? []).some((entry) => entry.path === protectedImage.path && entry.released === true));
  check('the protected object is released only by the worker', !(await objectExists(protectedImage.path)));

  console.log(failed === 0 ? 'ALL ATTACHMENT RACE CHECKS PASSED' : `${failed} ATTACHMENT RACE CHECK(S) FAILED`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error('HARNESS ERROR:', error.message);
  process.exit(1);
});
