// Run 7C addendum: dynamic image-attachment test against an isolated stack.
//
// Exercises the real HTTP API with real signed-in sessions: the private bucket
// policies, the send RPC, the message shape, notifications, unsend cleanup and
// every negative case (cross-conversation upload, non-member read, duplicate
// path, wrong type, oversized metadata, path traversal, forward, public room).
//
// Requires (never committed):
//   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
//   bun scripts/qa/run7c-attachments-db.mjs
// Refuses to run against production.

const URL_BASE = (process.env.SUPABASE_URL ?? '').replace(/\/$/, '');
const ANON = process.env.SUPABASE_ANON_KEY ?? '';
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
const BUCKET = 'geegle-chat-attachments';

const STAMP = Date.now().toString(36);
const accountA = { email: `run7c-img-a-${STAMP}@users.geegle.internal`, password: `pw-${STAMP}-A`, username: `r7cia${STAMP}`.slice(0, 20) };
const accountB = { email: `run7c-img-b-${STAMP}@users.geegle.internal`, password: `pw-${STAMP}-B`, username: `r7cib${STAMP}`.slice(0, 20) };
const accountC = { email: `run7c-img-c-${STAMP}@users.geegle.internal`, password: `pw-${STAMP}-C`, username: `r7cic${STAMP}`.slice(0, 20) };
const accountD = { email: `run7c-img-d-${STAMP}@users.geegle.internal`, password: `pw-${STAMP}-D`, username: `r7cid${STAMP}`.slice(0, 20) };
const accountE = { email: `run7c-img-e-${STAMP}@users.geegle.internal`, password: `pw-${STAMP}-E`, username: `r7cie${STAMP}`.slice(0, 20) };

// A real 1x1 PNG so storage validates the actual payload, not just the header.
const PNG = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64',
  ),
);

const results = [];
let failed = 0;
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function api(path, { method = 'GET', token = ANON, body, key = ANON, headers = {}, raw = false } = {}) {
  // A Content-Type of application/json on a request with no body makes the
  // storage gateway reject it (FST_ERR_CTP_EMPTY_JSON_BODY). Bodyless calls such
  // as DELETE object therefore must not advertise a JSON body.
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
  const textResponse = await response.text();
  let data = null;
  if (textResponse) {
    try {
      data = JSON.parse(textResponse);
    } catch {
      data = textResponse;
    }
  }
  return { status: response.status, data, ok: response.ok };
}

const rpc = (name, args, token) => api(`/rest/v1/rpc/${name}`, { method: 'POST', body: args, token });

async function createAccount(account) {
  const created = await api('/auth/v1/admin/users', {
    method: 'POST',
    token: SERVICE,
    key: SERVICE,
    body: { email: account.email, password: account.password, email_confirm: true },
  });
  assert(created.ok, `admin create failed: ${created.status} ${JSON.stringify(created.data)}`);
  const id = created.data?.id ?? created.data?.user?.id;
  assert(id, 'admin create returned no id');
  const patched = await api(`/rest/v1/geegle_profiles?id=eq.${id}`, {
    method: 'PATCH',
    token: SERVICE,
    key: SERVICE,
    body: { username: account.username },
  });
  assert(patched.ok, `profile update failed: ${patched.status}`);
  const signed = await api('/auth/v1/token?grant_type=password', {
    method: 'POST',
    key: ANON,
    token: ANON,
    body: { email: account.email, password: account.password },
  });
  assert(signed.ok && signed.data?.access_token, `sign-in failed: ${signed.status}`);
  account.id = id;
  account.token = signed.data.access_token;
  return account;
}

/** Uploads bytes to the private bucket exactly as the browser does. */
function upload(token, path, body = PNG, contentType = 'image/png') {
  return api(`/storage/v1/object/${BUCKET}/${path}`, {
    method: 'POST',
    token,
    body,
    raw: true,
    headers: { 'Content-Type': contentType, 'Cache-Control': '3600' },
  });
}

const signUrl = (token, path) =>
  api(`/storage/v1/object/sign/${BUCKET}/${path}`, { method: 'POST', token, body: { expiresIn: 600 } });

async function main() {
  if (!URL_BASE || !ANON || !SERVICE) {
    console.error('SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are required.');
    process.exit(2);
  }
  if (/oizdbkxnzwatytxcrvoo/.test(URL_BASE)) {
    console.error('Refusing to run against production.');
    process.exit(2);
  }
  console.log(`Isolated stack: ${URL_BASE}`);

  await createAccount(accountA);
  await createAccount(accountB);
  await createAccount(accountC);
  await createAccount(accountD);
  await createAccount(accountE);
  check(
    'five disposable accounts sign in over the real API',
    Boolean(accountA.token && accountB.token && accountC.token && accountD.token && accountE.token),
  );
  // Manager rights are an explicit table grant, never a username convention.
  const promote = await api('/rest/v1/geegle_managers', {
    method: 'POST',
    token: SERVICE,
    key: SERVICE,
    body: { user_id: accountD.id },
  });
  check('a manager grant is inserted for the moderation account', promote.ok, `status ${promote.status}`);

  const friendship = await api('/rest/v1/geegle_friendships', {
    method: 'POST',
    token: SERVICE,
    key: SERVICE,
    body: {
      user_low: accountA.id < accountB.id ? accountA.id : accountB.id,
      user_high: accountA.id < accountB.id ? accountB.id : accountA.id,
    },
  });
  check('friendship seed accepted', friendship.ok, `status ${friendship.status}`);

  const dm = await rpc('geegle_chat_open_dm', { p_other: accountB.id }, accountA.token);
  const conversationId = dm.data?.conversationId ?? dm.data?.conversationid;
  check('a friend can open a direct message', dm.ok && Boolean(conversationId), `status ${dm.status}`);

  // --- upload into the conversation's own folder ---------------------------
  const path = `${conversationId}/${crypto.randomUUID()}.png`;
  const uploadA = await upload(accountA.token, path);
  check('a member uploads a picture into the conversation folder', uploadA.ok, `status ${uploadA.status}`);

  const strangerPath = `${conversationId}/${crypto.randomUUID()}.png`;
  const uploadC = await upload(accountC.token, strangerPath);
  check('an account outside the conversation cannot upload into it', !uploadC.ok, `status ${uploadC.status}`);

  const orphanPath = `${crypto.randomUUID()}/${crypto.randomUUID()}.png`;
  const uploadOrphan = await upload(accountA.token, orphanPath);
  check('uploading under an unrelated folder is refused', !uploadOrphan.ok, `status ${uploadOrphan.status}`);

  const signedB = await signUrl(accountB.token, path);
  check('the other participant can mint a short-lived link', signedB.ok, `status ${signedB.status}`);
  const signedC = await signUrl(accountC.token, path);
  check('an outsider cannot mint a link to a private picture', !signedC.ok, `status ${signedC.status}`);

  // --- sending -------------------------------------------------------------
  const image = {
    p_conversation: conversationId,
    p_path: path,
    p_mime: 'image/png',
    p_bytes: PNG.byteLength,
    p_width: 1,
    p_height: 1,
  };
  const sent = await rpc('geegle_chat_send_image', { ...image, p_caption: 'look at this' }, accountA.token);
  const messageId = sent.data?.messageId ?? sent.data?.messageid;
  check('the uploader can send it as an image message', sent.ok && Boolean(messageId), `status ${sent.status}`);

  const listB = await rpc('geegle_chat_messages', { p_conversation: conversationId, p_limit: 30 }, accountB.token);
  const rowsB = Array.isArray(listB.data) ? listB.data : [];
  const picture = rowsB.find((row) => row.id === messageId);
  check('the recipient sees the image message', Boolean(picture));
  check('the message reports kind image', picture?.kind === 'image', String(picture?.kind));
  check('the attachment carries path, type and size', picture?.attachment?.path === path && picture?.attachment?.mime === 'image/png' && picture?.attachment?.bytes === PNG.byteLength);
  check('the attachment carries its dimensions', picture?.attachment?.width === 1 && picture?.attachment?.height === 1);
  check('the caption travels with the picture as body', picture?.body === 'look at this', String(picture?.body));
  check('no public URL is returned with the message', !JSON.stringify(picture ?? {}).includes('/storage/v1/object/public/'));

  const overview = await rpc('geegle_chat_overview', {}, accountB.token);
  const dmRow = (Array.isArray(overview.data) ? overview.data : []).find((row) => row.id === conversationId);
  check('the conversation list previews the caption', dmRow?.lastMessage?.body === 'look at this', String(dmRow?.lastMessage?.body));

  const notifyB = await rpc('geegle_notifications', { p_limit: 50 }, accountB.token);
  const imageAlert = (Array.isArray(notifyB.data) ? notifyB.data : []).find((row) => row.messageId === messageId);
  check('the recipient is notified about the picture', Boolean(imageAlert));
  check('the notification body is the caption', imageAlert?.body === 'look at this', String(imageAlert?.body));

  // A picture with no caption still reads as a photo everywhere.
  const quietPath = `${conversationId}/${crypto.randomUUID()}.png`;
  await upload(accountA.token, quietPath);
  const quiet = await rpc('geegle_chat_send_image', { ...image, p_path: quietPath }, accountA.token);
  const quietId = quiet.data?.messageId ?? quiet.data?.messageid;
  check('a picture without a caption still sends', quiet.ok && Boolean(quietId), `status ${quiet.status}`);
  const overviewQuiet = await rpc('geegle_chat_overview', {}, accountB.token);
  const quietRow = (Array.isArray(overviewQuiet.data) ? overviewQuiet.data : []).find((row) => row.id === conversationId);
  check('a caption-less picture previews as "Photo"', quietRow?.lastMessage?.body === 'Photo', String(quietRow?.lastMessage?.body));
  const quietlyNotified = await rpc('geegle_notifications', { p_limit: 50 }, accountB.token);
  const quietAlert = (Array.isArray(quietlyNotified.data) ? quietlyNotified.data : []).find((row) => row.messageId === quietId);
  check('a caption-less picture alerts as "Photo"', quietAlert?.body === 'Photo', String(quietAlert?.body));

  // --- validation ----------------------------------------------------------
  const duplicate = await rpc('geegle_chat_send_image', image, accountB.token);
  check('one storage object cannot back two messages', !duplicate.ok, `status ${duplicate.status}`);

  const missing = await rpc(
    'geegle_chat_send_image',
    { ...image, p_path: `${conversationId}/${crypto.randomUUID()}.png` },
    accountA.token,
  );
  check('an unuploaded path is refused', !missing.ok, `status ${missing.status}`);

  const tooBigRow = `${conversationId}/${crypto.randomUUID()}.png`;
  await upload(accountA.token, tooBigRow);
  const tooBig = await rpc('geegle_chat_send_image', { ...image, p_path: tooBigRow, p_bytes: 9 * 1024 * 1024 }, accountA.token);
  check('metadata claiming more than 8 MB is refused', !tooBig.ok, `status ${tooBig.status} ${String(tooBig.data?.message ?? '')}`);

  const wrongType = await upload(accountA.token, `${conversationId}/${crypto.randomUUID()}.txt`, new TextEncoder().encode('not an image'), 'text/plain');
  check('storage refuses a non-image type', !wrongType.ok, `status ${wrongType.status}`);

  const traversal = await rpc('geegle_chat_send_image', { ...image, p_path: `${conversationId}/../${path}` }, accountA.token);
  check('a path traversal reference is refused', !traversal.ok, `status ${traversal.status}`);

  const captionPath = `${conversationId}/${crypto.randomUUID()}.png`;
  await upload(accountA.token, captionPath);
  const longCaptionSend = await rpc(
    'geegle_chat_send_image',
    { ...image, p_path: captionPath, p_caption: 'x'.repeat(1001) },
    accountA.token,
  );
  check('a caption over 1,000 characters is refused', !longCaptionSend.ok, `status ${longCaptionSend.status}`);

  const overviewA = await rpc('geegle_chat_overview', {}, accountA.token);
  const publicId = (Array.isArray(overviewA.data) ? overviewA.data : []).find((row) => row.kind === 'public')?.id;
  if (publicId) {
    const publicPath = `${publicId}/${crypto.randomUUID()}.png`;
    await upload(accountA.token, publicPath);
    const publicSend = await rpc('geegle_chat_send_image', { ...image, p_conversation: publicId, p_path: publicPath }, accountA.token);
    check('the public room stays text-only', !publicSend.ok && /images_not_allowed/.test(String(publicSend.data?.message ?? '')), `status ${publicSend.status}`);
  } else {
    check('the public room stays text-only', false, 'public conversation missing');
  }

  // A database table grant must not let a client forge an attachment row.
  const forged = await api('/rest/v1/geegle_messages', {
    method: 'POST',
    token: accountA.token,
    body: { conversation_id: conversationId, body: '', kind: 'image', attachment_path: 'x' },
  });
  check('a client cannot insert a message row directly', !forged.ok, `status ${forged.status}`);

  const forgedRow = await api('/rest/v1/geegle_messages', {
    method: 'POST',
    token: SERVICE,
    key: SERVICE,
    body: { conversation_id: conversationId, author_id: accountA.id, body: '', kind: 'image' },
  });
  check('the constraint refuses an image row with no attachment', !forgedRow.ok, `status ${forgedRow.status}`);

  // --- deletion and unsend -------------------------------------------------
  const deleteByB = await api(`/storage/v1/object/${BUCKET}/${path}`, { method: 'DELETE', token: accountB.token });
  check('a participant cannot delete another account’s upload', !deleteByB.ok, `status ${deleteByB.status}`);

  const cancelPath = `${conversationId}/${crypto.randomUUID()}.png`;
  await upload(accountA.token, cancelPath);
  const cancel = await api(`/storage/v1/object/${BUCKET}/${cancelPath}`, { method: 'DELETE', token: accountA.token });
  check('the uploader can discard a cancelled upload', cancel.ok, `status ${cancel.status}`);

  const unsend = await rpc('geegle_chat_unsend', { p_message: messageId }, accountA.token);
  check('the author can unsend a picture', unsend.ok, `status ${unsend.status}`);

  const afterUnsend = await rpc('geegle_chat_messages', { p_conversation: conversationId, p_limit: 30 }, accountB.token);
  check('the unsent picture disappears from the thread', !(Array.isArray(afterUnsend.data) ? afterUnsend.data : []).some((row) => row.id === messageId));

  const rowAfter = await api(`/rest/v1/geegle_messages?id=eq.${messageId}&select=attachment_path,unsent_at`, { token: SERVICE, key: SERVICE });
  check('the message row no longer references a path', (rowAfter.data ?? [])[0]?.attachment_path == null, JSON.stringify(rowAfter.data));

  // Supabase refuses direct SQL deletes on storage.objects, so the server cannot
  // release the object by itself. It must record the release it still owes
  // instead of claiming one it did not perform (Run 8, migration 0023).
  const queued = await api(`/rest/v1/geegle_attachment_releases?path=eq.${encodeURIComponent(path)}&select=path,requested_at`, { token: SERVICE, key: SERVICE });
  check('the unsent picture is queued for release, not claimed as deleted', (queued.data ?? []).length === 1, JSON.stringify(queued.data));

  const stillThere = await api(`/storage/v1/object/${BUCKET}/${path}`, { method: 'HEAD', token: SERVICE, key: SERVICE });
  check('an unsend alone does not release the stored object', stillThere.ok, `status ${stillThere.status}`);

  // The supported path: the uploader deletes the object through the Storage API.
  const release = await api(`/storage/v1/object/${BUCKET}/${path}`, { method: 'DELETE', token: accountA.token });
  check('the uploader releases the object through the Storage API', release.ok, `status ${release.status}`);

  const signedAfter = await signUrl(accountB.token, path);
  check('a previously shared link stops resolving', !signedAfter.ok, `status ${signedAfter.status}`);

  const objectGone = await api(`/storage/v1/object/${BUCKET}/${path}`, { method: 'HEAD', token: SERVICE, key: SERVICE });
  check('the storage object itself was released', !objectGone.ok, `status ${objectGone.status}`);

  const unsignedRemoved = await api(`/rest/v1/geegle_attachment_releases?path=eq.${encodeURIComponent(path)}`, { method: 'DELETE', token: SERVICE, key: SERVICE });
  check('the release record can be cleared once the object is gone', unsignedRemoved.ok, `status ${unsignedRemoved.status}`);

  // --- Run 8.1: server-side release and moderator removal -------------------
  // A moderator must be able to remove another account's picture and release
  // the bytes without the uploader being online. Every step below deliberately
  // avoids accountA's token after the upload.
  const modPath = `${conversationId}/${crypto.randomUUID()}.png`;
  await upload(accountA.token, modPath);
  const modSent = await rpc(
    'geegle_chat_send_image',
    { ...image, p_path: modPath, p_caption: 'moderate me' },
    accountA.token,
  );
  const modMessageId = modSent.data?.messageId ?? modSent.data?.messageid;
  check('a picture is uploaded for moderation', modSent.ok && Boolean(modMessageId), `status ${modSent.status}`);

  const outsiderModerate = await rpc(
    'geegle_manager_unsend_message',
    { p_message: modMessageId, p_reason: 'not my call' },
    accountE.token,
  );
  check(
    'an ordinary account cannot moderate another account’s message',
    !outsiderModerate.ok && /not_manager/.test(String(outsiderModerate.data?.message ?? '')),
    `status ${outsiderModerate.status}`,
  );

  const moderated = await rpc(
    'geegle_manager_unsend_message',
    { p_message: modMessageId, p_reason: 'contains a private detail' },
    accountD.token,
  );
  check('a manager can remove another account’s picture message', moderated.ok, `status ${moderated.status}`);
  check(
    'the moderator response names the attachment still owed a release',
    moderated.data?.attachmentPath === modPath,
    String(moderated.data?.attachmentPath),
  );

  const queuedByTrigger = await api(
    `/rest/v1/geegle_attachment_releases?path=eq.${encodeURIComponent(modPath)}&select=path,status,requested_by,requested_reason`,
    { token: SERVICE, key: SERVICE },
  );
  const modRelease = (queuedByTrigger.data ?? [])[0];
  check('a moderated picture enters the release queue as pending', modRelease?.status === 'pending', JSON.stringify(modRelease));
  check('the queue records the uploader and the reason', modRelease?.requested_by === accountA.id && modRelease?.requested_reason === 'moderated', JSON.stringify(modRelease));

  const objectStillThere = await api(`/storage/v1/object/${BUCKET}/${modPath}`, {
    method: 'HEAD',
    token: SERVICE,
    key: SERVICE,
  });
  check('moderation alone leaves the object in storage', objectStillThere.ok, `status ${objectStillThere.status}`);

  const outsiderQueue = await rpc('geegle_queue_attachment_release', { p_path: modPath }, accountE.token);
  check('an outsider cannot queue another account’s attachment', !outsiderQueue.ok, `status ${outsiderQueue.status}`);

  const outsiderComplete = await rpc(
    'geegle_complete_attachment_release',
    { p_path: modPath, p_error: null },
    accountE.token,
  );
  check('an outsider cannot mark another account’s release complete', !outsiderComplete.ok, `status ${outsiderComplete.status}`);

  const outsiderPending = await rpc('geegle_pending_attachment_releases', {}, accountE.token);
  check(
    'an outsider sees no pending releases',
    Array.isArray(outsiderPending.data) && outsiderPending.data.length === 0,
    JSON.stringify(outsiderPending.data),
  );

  const managerPending = await rpc('geegle_pending_attachment_releases', {}, accountD.token);
  check(
    'a manager sees the pending release in the queue',
    Array.isArray(managerPending.data) && managerPending.data.some((row) => row.path === modPath),
    JSON.stringify(managerPending.data),
  );

  // A manager's direct Storage API delete must stay refused: Storage resolves
  // the object through storage.objects, so widening delete would mean letting
  // managers select every private conversation's pictures. Authorization for a
  // third-party delete belongs in the server function with the service key.
  const managerDirect = await api(`/storage/v1/object/${BUCKET}/${modPath}`, {
    method: 'DELETE',
    token: accountD.token,
  });
  check('a manager cannot bypass the server function with a direct storage delete', !managerDirect.ok, `status ${managerDirect.status}`);

  const callRelease = (token, path) =>
    api('/functions/v1/release-attachment', { method: 'POST', token, body: { path } });

  const outsiderRelease = await callRelease(accountE.token, modPath);
  check('an outsider is refused by the release function', outsiderRelease.status === 403, `status ${outsiderRelease.status}`);

  // The uploader's session is never used after the upload: the moderator's own
  // call authorizes the delete server-side.
  const managerRelease = await callRelease(accountD.token, modPath);
  check(
    'the server function releases a moderated picture without the uploader',
    managerRelease.ok && managerRelease.data?.released === true,
    `status ${managerRelease.status} ${JSON.stringify(managerRelease.data)}`,
  );

  const managerUnavailable = await callRelease(ANON, modPath);
  check('the release function requires a session', managerUnavailable.status === 401, `status ${managerUnavailable.status}`);

  const modObjectGone = await api(`/storage/v1/object/${BUCKET}/${modPath}`, {
    method: 'HEAD',
    token: SERVICE,
    key: SERVICE,
  });
  check('the moderated object is actually gone from storage', !modObjectGone.ok, `status ${modObjectGone.status}`);

  const modLinkAfter = await signUrl(accountB.token, modPath);
  check('a link minted before moderation stops resolving', !modLinkAfter.ok, `status ${modLinkAfter.status}`);

  const completed = await rpc(
    'geegle_complete_attachment_release',
    { p_path: modPath, p_error: null },
    accountD.token,
  );
  check('the release is recorded as released', completed.data?.status === 'released', JSON.stringify(completed.data));

  const completedAgain = await rpc(
    'geegle_complete_attachment_release',
    { p_path: modPath, p_error: null },
    accountD.token,
  );
  check('a duplicate completion is idempotent', completedAgain.ok && completedAgain.data?.status === 'released', JSON.stringify(completedAgain.data));

  const replay = await callRelease(accountD.token, modPath);
  check(
    'a duplicate release request is idempotent',
    replay.ok && replay.data?.already === true,
    `status ${replay.status} ${JSON.stringify(replay.data)}`,
  );

  const afterDuplicate = await api(`/storage/v1/object/${BUCKET}/${modPath}`, {
    method: 'HEAD',
    token: SERVICE,
    key: SERVICE,
  });
  check('a duplicate release does not resurrect the object', !afterDuplicate.ok, `status ${afterDuplicate.status}`);

  // A failed attempt is recorded, not swallowed, and the row stays retryable.
  const retryPath = `${conversationId}/${crypto.randomUUID()}.png`;
  await upload(accountA.token, retryPath);
  const retrySent = await rpc(
    'geegle_chat_send_image',
    { ...image, p_path: retryPath, p_caption: 'retry me' },
    accountA.token,
  );
  const retryMessageId = retrySent.data?.messageId ?? retrySent.data?.messageid;
  await rpc('geegle_chat_unsend', { p_message: retryMessageId }, accountA.token);

  const uploaderPending = await rpc('geegle_pending_attachment_releases', {}, accountA.token);
  check(
    'the uploader sees their own pending release after an unsend',
    Array.isArray(uploaderPending.data) && uploaderPending.data.some((row) => row.path === retryPath),
    JSON.stringify(uploaderPending.data),
  );

  const failedAttempt = await rpc(
    'geegle_complete_attachment_release',
    { p_path: retryPath, p_error: 'network dropped mid-delete' },
    accountA.token,
  );
  check(
    'a failed attempt increments the attempt count and stays pending',
    failedAttempt.data?.status === 'pending' && failedAttempt.data?.attempts === 1,
    JSON.stringify(failedAttempt.data),
  );

  // The failure is durable in the row (visible to the operator) even though the
  // account-facing queue hides it until the backoff elapses.
  const retryRowResponse = await api(
    `/rest/v1/geegle_attachment_releases?path=eq.${encodeURIComponent(retryPath)}&select=status,attempts,last_error,next_attempt_at`,
    { token: SERVICE, key: SERVICE },
  );
  const retryRow = (retryRowResponse.data ?? [])[0];
  check(
    'the pending row carries the recorded failure so a retry can resume',
    retryRow?.status === 'pending' &&
      retryRow?.attempts === 1 &&
      /network dropped/.test(String(retryRow?.last_error)) &&
      Boolean(retryRow?.next_attempt_at),
    JSON.stringify(retryRow),
  );

  const resumed = await api(`/storage/v1/object/${BUCKET}/${retryPath}`, {
    method: 'DELETE',
    token: accountA.token,
  });
  check('the interrupted release resumes on the next attempt', resumed.ok, `status ${resumed.status}`);
  const resumedDone = await rpc(
    'geegle_complete_attachment_release',
    { p_path: retryPath, p_error: null },
    accountA.token,
  );
  check('the resumed release is recorded as released', resumedDone.data?.status === 'released', JSON.stringify(resumedDone.data));

  const outsiderDelete = await api(`/storage/v1/object/${BUCKET}/${retryPath}`, {
    method: 'DELETE',
    token: accountE.token,
  });
  check('an outsider still cannot delete a released path', !outsiderDelete.ok, `status ${outsiderDelete.status}`);

  // --- Run 8.2: release authorization, verification and retry limits --------
  const livePath = `${conversationId}/${crypto.randomUUID()}.png`;
  await upload(accountA.token, livePath);
  const liveSent = await rpc(
    'geegle_chat_send_image',
    { ...image, p_path: livePath, p_caption: 'still visible' },
    accountA.token,
  );
  const liveMessageId = liveSent.data?.messageId ?? liveSent.data?.messageid;
  check(
    'a live picture message is sent for the release-guard checks',
    liveSent.ok && Boolean(liveMessageId),
    `status ${liveSent.status}`,
  );

  const liveQueue = await rpc('geegle_queue_attachment_release', { p_path: livePath }, accountA.token);
  check(
    'a visible picture cannot be queued for release',
    !liveQueue.ok && /attachment_in_use/.test(String(liveQueue.data?.message ?? '')),
    `status ${liveQueue.status}`,
  );

  const liveComplete = await rpc(
    'geegle_complete_attachment_release',
    { p_path: livePath, p_error: null },
    accountA.token,
  );
  check(
    'a visible picture cannot be marked released',
    liveComplete.data?.status !== 'released',
    `status ${liveComplete.status} ${JSON.stringify(liveComplete.data)}`,
  );
  const noReleaseRow = await api(
    `/rest/v1/geegle_attachment_releases?path=eq.${encodeURIComponent(livePath)}&select=path`,
    { token: SERVICE, key: SERVICE },
  );
  check(
    'no release is recorded for a visible picture',
    (noReleaseRow.data ?? []).length === 0,
    JSON.stringify(noReleaseRow.data),
  );
  const liveStillStored = await api(`/storage/v1/object/${BUCKET}/${livePath}`, {
    method: 'HEAD',
    token: SERVICE,
    key: SERVICE,
  });
  check('the visible picture survives the refused release', liveStillStored.ok, `status ${liveStillStored.status}`);

  // A client claim without proof does not mark a row released.
  const claimPath = `${conversationId}/${crypto.randomUUID()}.png`;
  await upload(accountA.token, claimPath);
  const claimSent = await rpc('geegle_chat_send_image', { ...image, p_path: claimPath }, accountA.token);
  const claimMessageId = claimSent.data?.messageId ?? claimSent.data?.messageid;
  await rpc('geegle_chat_unsend', { p_message: claimMessageId }, accountA.token);
  const falseClaim = await rpc(
    'geegle_complete_attachment_release',
    { p_path: claimPath, p_error: null },
    accountA.token,
  );
  check(
    'a bare claim of success is verified, not recorded as released',
    falseClaim.data?.status === 'pending' && falseClaim.data?.verified === true,
    JSON.stringify(falseClaim.data),
  );
  const claimRow = await api(
    `/rest/v1/geegle_attachment_releases?path=eq.${encodeURIComponent(claimPath)}&select=status,last_error`,
    { token: SERVICE, key: SERVICE },
  );
  check(
    'the release stays pending with the reason recorded',
    (claimRow.data ?? [])[0]?.status === 'pending' &&
      (claimRow.data ?? [])[0]?.last_error === 'object_still_present',
    JSON.stringify(claimRow.data),
  );

  const claimDeleted = await api(`/storage/v1/object/${BUCKET}/${claimPath}`, {
    method: 'DELETE',
    token: accountA.token,
  });
  check('the uploader deletes the claimed object', claimDeleted.ok, `status ${claimDeleted.status}`);
  const verified = await rpc(
    'geegle_complete_attachment_release',
    { p_path: claimPath, p_error: null },
    accountA.token,
  );
  check(
    'a verified delete is recorded as released',
    verified.data?.status === 'released' && verified.data?.verified === true,
    JSON.stringify(verified.data),
  );

  // A row already marked released is not trusted if the object is present again.
  await upload(SERVICE, claimPath);
  const resurrected = await rpc(
    'geegle_complete_attachment_release',
    { p_path: claimPath, p_error: null },
    accountD.token,
  );
  check(
    'a released row with a present object is reopened, not trusted',
    resurrected.data?.status === 'pending',
    JSON.stringify(resurrected.data),
  );
  await api(`/storage/v1/object/${BUCKET}/${claimPath}`, { method: 'DELETE', token: SERVICE, key: SERVICE });
  const reopened = await rpc(
    'geegle_complete_attachment_release',
    { p_path: claimPath, p_error: null },
    accountD.token,
  );
  check('the reopened release is released once the object is gone', reopened.data?.status === 'released', JSON.stringify(reopened.data));

  // A failure backs off instead of spinning.
  const backoffPath = `${conversationId}/${crypto.randomUUID()}.png`;
  await upload(accountA.token, backoffPath);
  const backoffSent = await rpc('geegle_chat_send_image', { ...image, p_path: backoffPath }, accountA.token);
  await rpc(
    'geegle_chat_unsend',
    { p_message: backoffSent.data?.messageId ?? backoffSent.data?.messageid },
    accountA.token,
  );
  const backoffFailure = await rpc(
    'geegle_complete_attachment_release',
    { p_path: backoffPath, p_error: 'gateway timeout' },
    accountA.token,
  );
  check(
    'a failure is recorded with a future retry time',
    backoffFailure.data?.status === 'pending' && Boolean(backoffFailure.data?.nextAttemptAt),
    JSON.stringify(backoffFailure.data),
  );
  const hiddenDuringBackoff = await rpc('geegle_pending_attachment_releases', {}, accountA.token);
  check(
    'a failing release is not retried before its backoff elapses',
    !(Array.isArray(hiddenDuringBackoff.data) ? hiddenDuringBackoff.data : []).some(
      (row) => row.path === backoffPath,
    ),
    JSON.stringify(hiddenDuringBackoff.data),
  );
  const managerBacklog = await rpc('geegle_attachment_release_backlog', {}, accountD.token);
  const backlogRow = (Array.isArray(managerBacklog.data) ? managerBacklog.data : []).find(
    (row) => row.path === backoffPath,
  );
  check(
    'a manager sees the waiting release with its error',
    backlogRow?.attempts === 1 && /gateway timeout/.test(String(backlogRow?.lastError)),
    JSON.stringify(backlogRow),
  );
  const outsiderRequeue = await rpc(
    'geegle_requeue_attachment_release',
    { p_path: backoffPath },
    accountE.token,
  );
  check(
    'an ordinary account cannot reset a failing release',
    !outsiderRequeue.ok && /not_manager/.test(String(outsiderRequeue.data?.message ?? '')),
    `status ${outsiderRequeue.status}`,
  );
  const managerRequeue = await rpc(
    'geegle_requeue_attachment_release',
    { p_path: backoffPath },
    accountD.token,
  );
  check('a manager can requeue a failing release', managerRequeue.ok, `status ${managerRequeue.status}`);
  const dueAgain = await rpc('geegle_pending_attachment_releases', {}, accountA.token);
  check(
    'the requeued release is due again for its owner',
    (Array.isArray(dueAgain.data) ? dueAgain.data : []).some((row) => row.path === backoffPath),
    JSON.stringify(dueAgain.data),
  );

  // Queue paths are validated, never arbitrary.
  const queueTraversal = await rpc('geegle_queue_attachment_release', { p_path: '../escape.png' }, accountA.token);
  check(
    'a path with traversal is refused by the queue',
    !queueTraversal.ok && /attachment_invalid/.test(String(queueTraversal.data?.message ?? '')),
    `status ${queueTraversal.status}`,
  );
  const unknownQueue = await rpc(
    'geegle_queue_attachment_release',
    { p_path: `${conversationId}/${crypto.randomUUID()}.png` },
    accountA.token,
  );
  check(
    'an unknown path is refused by the queue',
    !unknownQueue.ok && /attachment_unknown/.test(String(unknownQueue.data?.message ?? '')),
    `status ${unknownQueue.status}`,
  );

  const anonCanRelease = await api('/rest/v1/rpc/geegle_can_release_attachment', {
    method: 'POST',
    body: { p_path: claimPath },
    key: ANON,
    token: ANON,
  });
  check(
    'the release authorization helper is not callable anonymously',
    !anonCanRelease.ok,
    `status ${anonCanRelease.status}`,
  );

  // Moderation writes an audit row. `geegle_mod_history` is moderator-only, and
  // this account holds the manager grant instead, so the row is read with the
  // service role rather than widening either role.
  const audit = await api(
    `/rest/v1/geegle_moderation_actions?target_message=eq.${modMessageId}&select=action,target_message,reason,moderator_id`,
    { token: SERVICE, key: SERVICE },
  );
  const auditRow = (audit.data ?? [])[0];
  check(
    'the moderator removal is written to the moderation history',
    auditRow?.action === 'remove_message' &&
      auditRow?.target_message === modMessageId &&
      /private detail/.test(String(auditRow?.reason)) &&
      auditRow?.moderator_id === accountD.id,
    JSON.stringify(auditRow),
  );

  // --- forwarding ----------------------------------------------------------
  const group = await rpc('geegle_chat_create_group', { p_title: `Run 7C images ${STAMP}` }, accountA.token);
  const groupId = group.data?.conversationId ?? group.data?.conversationid;
  check('the author can create a group', group.ok && Boolean(groupId), `status ${group.status}`);
  if (groupId) {
    const invite = await rpc('geegle_chat_invite', { p_conversation: groupId, p_user: accountB.id }, accountA.token);
    check('the other account can be invited', invite.ok, `status ${invite.status}`);
    const groupPath = `${groupId}/${crypto.randomUUID()}.png`;
    const groupUpload = await upload(accountA.token, groupPath);
    check('a picture uploads into the group folder', groupUpload.ok, `status ${groupUpload.status}`);
    const groupImage = await rpc(
      'geegle_chat_send_image',
      { ...image, p_conversation: groupId, p_path: groupPath, p_caption: 'group picture' },
      accountA.token,
    );
    const groupMessageId = groupImage.data?.messageId ?? groupImage.data?.messageid;
    check('a picture sends in a group', groupImage.ok && Boolean(groupMessageId), `status ${groupImage.status}`);
    const forward = await rpc('geegle_chat_forward', { p_message: groupMessageId, p_conversation: conversationId }, accountA.token);
    check('a group picture cannot be forwarded into another conversation', !forward.ok, `status ${forward.status} ${String(forward.data?.message ?? '')}`);
    const groupList = await rpc('geegle_chat_messages', { p_conversation: groupId, p_limit: 10 }, accountA.token);
    const groupRow = (Array.isArray(groupList.data) ? groupList.data : []).find((row) => row.id === groupMessageId);
    check('the group picture is readable in its own conversation', Boolean(groupRow?.attachment?.path));
  } else {
    check('a group picture cannot be forwarded into another conversation', false, 'group not created');
  }

  // A reply to a picture shows a photo label, never a broken empty quote.
  const replyPath = `${conversationId}/${crypto.randomUUID()}.png`;
  await upload(accountA.token, replyPath);
  const replyTarget = await rpc('geegle_chat_send_image', { ...image, p_path: replyPath }, accountA.token);
  const replyTargetId = replyTarget.data?.messageId ?? replyTarget.data?.messageid;
  const reply = await rpc(
    'geegle_chat_send',
    { p_conversation: conversationId, p_body: 'nice photo', p_reply_to: replyTargetId },
    accountB.token,
  );
  check('a text message can reply to a picture', reply.ok, `status ${reply.status}`);
  const replyList = await rpc('geegle_chat_messages', { p_conversation: conversationId, p_limit: 10 }, accountA.token);
  const replyRow = (Array.isArray(replyList.data) ? replyList.data : []).find(
    (row) => row.id === (reply.data?.messageId ?? reply.data?.messageid),
  );
  check('the reply preview labels the picture "Photo"', replyRow?.replyTo?.body === 'Photo', String(replyRow?.replyTo?.body));

  console.log(`\n${results.filter((row) => row.ok === true).length} passed, ${failed} failed, ${results.filter((row) => row.ok === null).length} skipped`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error('FATAL', error);
  process.exit(1);
});
