// Run 10B.1: account and profile requirements, through the real settings UI.
//
// Two independent accounts against the isolated stack. A edits alias, bio and
// avatar, reloads, and B views the result as a friend. A's private settings are
// not writable by B, sessions are listed, preferences stay per account, and a
// username change keeps the account's data and works for the next sign-in.

import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';

const env = {};
for (const line of readFileSync('.env.qa.local', 'utf8').split('\n')) {
  const match = line.match(/^([A-Z_]+)=(.*)$/);
  if (match) env[match[1]] = match[2].trim();
}
const API = env.VITE_SUPABASE_URL;
const ANON = env.VITE_SUPABASE_ANON_KEY;
const SERVICE = env.SUPABASE_SERVICE_ROLE_KEY;
const APP = process.argv[2] ?? 'http://127.0.0.1:4319';
if (!API || !ANON || !SERVICE) {
  console.error('The isolated stack credentials are missing from .env.qa.local.');
  process.exit(2);
}
if (/oizdbkxnzwatytxcrvoo/.test(API)) {
  console.error('Refusing to run against production.');
  process.exit(2);
}

const results = [];
let failures = 0;
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

async function api(path, { method = 'GET', token = ANON, key = ANON, body } = {}) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const raw = await response.text();
  let data = null;
  if (raw) {
    try {
      data = JSON.parse(raw);
    } catch {
      data = raw;
    }
  }
  return { status: response.status, ok: response.ok, data };
}

const rpc = (token, fn, args = {}) => api(`/rest/v1/rpc/${fn}`, { method: 'POST', token, body: args });
const stamp = Date.now().toString(36);
const password = `Run10b1-${stamp}-Acct1`;

async function account(label) {
  const username = `${label}${stamp}`.slice(0, 20);
  const email = `${username}@users.geegle.internal`;
  const created = await api('/auth/v1/admin/users', {
    method: 'POST',
    token: SERVICE,
    key: SERVICE,
    body: { email, password, email_confirm: true },
  });
  const id = created.data?.id ?? created.data?.user?.id;
  if (!id) throw new Error(`account create failed: ${created.status} ${JSON.stringify(created.data)}`);
  await api(`/rest/v1/geegle_profiles?id=eq.${id}`, {
    method: 'PATCH',
    token: SERVICE,
    key: SERVICE,
    body: { username },
  });
  const signed = await api('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: { email, password },
  });
  if (!signed.data?.access_token) throw new Error(`sign in failed: ${signed.status}`);
  return { id, username, email, password, token: signed.data.access_token };
}

async function profileRow(id) {
  const read = await api(`/rest/v1/geegle_profiles?id=eq.${id}&select=id,username,alias,bio,avatar_path`, {
    token: SERVICE,
    key: SERVICE,
  });
  return Array.isArray(read.data) ? read.data[0] : null;
}

async function incomingRequestId(viewer, sender) {
  const social = await rpc(viewer.token, 'geegle_list_social');
  const request = (social.data?.incoming ?? []).find((entry) => entry.userId === sender.id);
  if (!request?.requestId) throw new Error('friend request missing');
  return request.requestId;
}

async function befriend(sender, recipient) {
  const sent = await rpc(sender.token, 'geegle_send_friend_request', { p_recipient: recipient.id });
  if (!sent.ok) throw new Error(`request failed: ${JSON.stringify(sent.data)}`);
  const accepted = await rpc(recipient.token, 'geegle_respond_friend_request', {
    p_request: await incomingRequestId(recipient, sender),
    p_accept: true,
  });
  if (!accepted.ok) throw new Error(`accept failed: ${JSON.stringify(accepted.data)}`);
}

const browser = await chromium.launch();
async function newPage() {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return { context, page, errors };
}

async function dismissOverlays(page) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if (!(await page.locator('div.fixed.inset-0.z-50').count())) return;
    const stopper = page.getByRole('button', { name: /don't remind me again/i }).first();
    if (await stopper.count()) {
      await stopper.click().catch(() => {});
      await page.waitForTimeout(300);
      continue;
    }
    const closer = page.getByRole('button', { name: /^(close|got it|skip|dismiss|not now|ok)$/i }).first();
    if (await closer.count()) {
      await closer.click().catch(() => {});
      await page.waitForTimeout(300);
      continue;
    }
    return;
  }
}

async function signIn(page, { username, password }) {
  await page.goto(`${APP}/?signed=1`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /^sign in$/i }).first().click();
  const dialog = page.locator('[role="dialog"]').filter({ has: page.locator('input[type="password"]') }).first();
  await dialog.waitFor({ state: 'visible', timeout: 8000 });
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    await dialog.locator('input:not([type="password"])').first().fill(username);
    await dialog.locator('input[type="password"]').first().fill(password);
    await dialog.locator('input[type="password"]').first().press('Enter');
    try {
      await dialog.waitFor({ state: 'hidden', timeout: 12000 });
      return;
    } catch {
      if (attempt === 2) throw new Error(`sign in failed for ${username}`);
      await page.waitForTimeout(4000);
    }
  }
}

async function enterLibrary(page) {
  await page.goto(`${APP}/?signed=1`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  await dismissOverlays(page);
  const search = page.getByRole('combobox', { name: /search the web/i });
  if (await search.isVisible().catch(() => false)) {
    await search.fill('games');
    await page.getByRole('button', { name: /geegle search/i }).click();
  }
  await page.locator('[data-startup-animation]').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
  await page.locator('[data-card]').first().waitFor({ state: 'visible', timeout: 20000 });
}

async function openTab(page, tab) {
  await dismissOverlays(page);
  await page.locator(`[data-tab="${tab}"]`).click({ force: true });
  await page.waitForTimeout(700);
}

async function openSettings(page, tab) {
  await dismissOverlays(page);
  const dialog = page.locator('[role="dialog"][aria-label="Settings"]');
  if (await dialog.count()) {
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden', timeout: 4000 }).catch(() => {});
  }
  await page.locator('[aria-label="Settings"]').first().click({ force: true });
  await dialog.waitFor({ state: 'visible', timeout: 10000 });
  await page.waitForTimeout(700);
  const tabButton = dialog.getByRole('tab', { name: new RegExp(`^${tab}$`, 'i') });
  await tabButton.waitFor({ state: 'visible', timeout: 10000 });
  if ((await tabButton.getAttribute('aria-selected').catch(() => null)) !== 'true') {
    await tabButton.click({ force: true });
  }
  await page.waitForTimeout(700);
  return dialog;
}

async function png(page) {
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const context = canvas.getContext('2d');
    context.fillStyle = '#7c3aed';
    context.fillRect(0, 0, 128, 128);
    context.fillStyle = '#ffffff';
    context.beginPath();
    context.arc(64, 64, 34, 0, Math.PI * 2);
    context.fill();
    return canvas.toDataURL('image/png');
  });
  return Buffer.from(dataUrl.split(',')[1], 'base64');
}

const A = await account('pA');
const B = await account('pB');
await befriend(A, B);

const a = await newPage();
const b = await newPage();

try {
  await signIn(a.page, A);
  await enterLibrary(a.page);
  await signIn(b.page, B);
  await enterLibrary(b.page);

  const alias = `Alias ${stamp}`;
  const bio = `Bio written by account A at ${stamp}.`;

  // -----------------------------------------------------------------------
  // 1. Alias, bio and avatar through the profile settings UI
  // -----------------------------------------------------------------------
  await openSettings(a.page, 'Profile');
  await a.page.locator('[data-profile-alias]').fill(alias);
  await a.page.locator('[data-profile-bio]').fill(bio);
  await a.page.getByRole('button', { name: /^save profile$/i }).click();
  await a.page.locator('[data-profile-status]').filter({ hasText: /profile saved/i })
    .waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
  const savedRow = await profileRow(A.id);
  check('alias and bio save to the account', savedRow?.alias === alias && savedRow?.bio === bio,
    `alias=${savedRow?.alias} bio=${savedRow?.bio}`);

  await a.page.locator('input[aria-label="Choose a profile picture"]').setInputFiles({
    name: 'avatar.png',
    mimeType: 'image/png',
    buffer: await png(a.page),
  });
  await a.page.locator('[data-profile-status]').filter({ hasText: /picture updated/i })
    .waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
  const withAvatar = await profileRow(A.id);
  const avatarLoaded = await a.page.locator('[data-profile-avatar] img')
    .evaluate((element) => element.complete && element.naturalWidth > 0)
    .catch(() => false);
  check('the avatar uploads and renders in settings', Boolean(withAvatar?.avatar_path) && avatarLoaded,
    `path=${withAvatar?.avatar_path ? 'set' : 'none'} loaded=${avatarLoaded}`);

  await a.page.locator('[role="dialog"][aria-label="Settings"] [aria-label="Close settings"]').click();
  await a.page.reload({ waitUntil: 'networkidle' });
  await enterLibrary(a.page);
  await openSettings(a.page, 'Profile');
  const aliasAfterReload = await a.page.locator('[data-profile-alias]').inputValue();
  const bioAfterReload = await a.page.locator('[data-profile-bio]').inputValue();
  const avatarAfterReload = await a.page.locator('[data-profile-avatar] img').count();
  check('alias, bio and avatar survive a reload',
    aliasAfterReload === alias && bioAfterReload === bio && avatarAfterReload === 1,
    `alias=${aliasAfterReload === alias} bio=${bioAfterReload === bio} avatar=${avatarAfterReload}`);
  await a.page.locator('[role="dialog"][aria-label="Settings"] [aria-label="Close settings"]').click();

  // -----------------------------------------------------------------------
  // 2. Another account sees the public profile, not the settings
  // -----------------------------------------------------------------------
  await openTab(b.page, 'friends');
  const friendRow = b.page.locator(`[data-friend="${A.id}"]`);
  await friendRow.waitFor({ state: 'visible', timeout: 10000 });
  await friendRow.locator('button').first().click();
  const card = b.page.locator(`[data-profile="${A.id}"]`);
  await card.waitFor({ state: 'visible', timeout: 8000 });
  const shownName = (await card.locator('[data-profile-name]').innerText()).trim();
  const shownUsername = (await card.locator('[data-profile-username]').innerText()).trim();
  const shownBio = (await card.locator('[data-profile-bio]').innerText()).trim();
  const shownAvatar = await card.locator('img').evaluate((element) => element.complete && element.naturalWidth > 0)
    .catch(() => false);
  check('a friend sees the alias, bio, username and avatar',
    shownName === alias && shownUsername.includes(A.username) && shownBio === bio && shownAvatar,
    `name=${shownName} username=${shownUsername} avatar=${shownAvatar}`);
  check('the profile card offers no private settings controls',
    (await card.locator('input, textarea').count()) === 0 &&
      (await card.getByRole('button', { name: /save profile/i }).count()) === 0);
  await b.page.getByRole('button', { name: /^close$/i }).first().click().catch(() => {});

  // B cannot write A's profile through the RPC or a direct row update.
  const bProfileWrite = await rpc(B.token, 'geegle_update_profile', {
    p_alias: 'B private alias',
    p_bio: 'B private bio',
  });
  const aAfterBWrite = await profileRow(A.id);
  check('another account’s profile save changes only its own row',
    bProfileWrite.ok && aAfterBWrite?.alias === alias && aAfterBWrite?.bio === bio);
  const directWrite = await api(`/rest/v1/geegle_profiles?id=eq.${A.id}`, {
    method: 'PATCH',
    token: B.token,
    body: { alias: 'tampered' },
  });
  const aAfterDirect = await profileRow(A.id);
  check('a direct profile row update from another account cannot change A',
    !directWrite.ok || (Array.isArray(directWrite.data) && directWrite.data.length === 0),
    `status=${directWrite.status}`);
  check('A’s alias is unchanged after both attempts', aAfterDirect?.alias === alias);

  // -----------------------------------------------------------------------
  // 3. Sessions and per-account preferences
  // -----------------------------------------------------------------------
  await openSettings(a.page, 'Preferences');
  let sessionCount = 0;
  for (let i = 0; i < 20; i += 1) {
    sessionCount = await a.page.locator('[data-session]').count();
    if (sessionCount > 0) break;
    await a.page.waitForTimeout(500);
  }
  check('the account lists its active sessions', sessionCount > 0, `sessions=${sessionCount}`);
  const dnd = a.page.getByLabel(/do not disturb/i).first();
  if (await dnd.count()) {
    await dnd.check();
    await a.page.waitForTimeout(900);
  }
  const aPrefs = await rpc(A.token, 'geegle_chat_prefs');
  const bPrefs = await rpc(B.token, 'geegle_chat_prefs');
  check('a notification preference is saved for account A', aPrefs.data?.dnd === true,
    JSON.stringify(aPrefs.data));
  check('the same preference is not applied to account B', bPrefs.data?.dnd !== true,
    JSON.stringify(bPrefs.data));
  if (await dnd.count()) {
    await dnd.uncheck();
    await a.page.waitForTimeout(700);
  }
  await a.page.locator('[role="dialog"][aria-label="Settings"] [aria-label="Close settings"]').click();

  // -----------------------------------------------------------------------
  // 4. Avatar removal persists
  // -----------------------------------------------------------------------
  await openSettings(a.page, 'Profile');
  await a.page.locator('[data-profile-avatar] img').waitFor({ state: 'visible', timeout: 12000 });
  await a.page.locator('[data-profile-settings]').getByRole('button', { name: /^remove$/i }).first().click();
  await a.page.locator('[data-profile-status]').filter({ hasText: /picture removed/i })
    .waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
  await a.page.reload({ waitUntil: 'networkidle' });
  await enterLibrary(a.page);
  await openSettings(a.page, 'Profile');
  const removedRow = await profileRow(A.id);
  const avatarAfterRemove = await a.page.locator('[data-profile-avatar] img').count();
  check('removing the avatar persists and shows the initial again',
    !removedRow?.avatar_path && avatarAfterRemove === 0,
    `path=${removedRow?.avatar_path ?? 'none'} images=${avatarAfterRemove}`);
  await a.page.locator('[role="dialog"][aria-label="Settings"] [aria-label="Close settings"]').click();

  // -----------------------------------------------------------------------
  // 5. Username change keeps the account and works at sign-in
  // -----------------------------------------------------------------------
  const newUsername = `ren${stamp}`.slice(0, 20);
  const friendsBefore = await rpc(A.token, 'geegle_list_social');
  const friendCountBefore = (friendsBefore.data?.friends ?? []).length;
  await openSettings(a.page, 'Profile');
  await a.page.locator('[data-profile-username-input]').fill(newUsername);
  await a.page.locator('[data-profile-username-save]').click();
  await a.page.locator('[data-profile-status]').filter({ hasText: /username changed/i })
    .waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
  const renamed = await profileRow(A.id);
  check('the username change is stored on the same account id',
    renamed?.username === newUsername, `username=${renamed?.username}`);
  const friendsAfter = await rpc(A.token, 'geegle_list_social');
  check('the username change keeps the account’s friends',
    (friendsAfter.data?.friends ?? []).length === friendCountBefore,
    `${friendCountBefore}->${(friendsAfter.data?.friends ?? []).length}`);

  const fresh = await newPage();
  try {
    await signIn(fresh.page, { username: newUsername, password: A.password });
    await enterLibrary(fresh.page);
    check('the new username signs in through the real dialog',
      (await fresh.page.getByRole('button', { name: /^sign in$/i }).count()) === 0);
    await openTab(fresh.page, 'notifications');
    let loginNotice = 0;
    for (let i = 0; i < 20; i += 1) {
      loginNotice = await fresh.page.locator('[data-notification]').filter({ hasText: /new sign-in/i }).count();
      if (loginNotice > 0) break;
      await fresh.page.waitForTimeout(500);
    }
    check('a new sign-in produces a login notification', loginNotice > 0, `rows=${loginNotice}`);
  } finally {
    await fresh.context.close();
  }

  const oldSignIn = await api('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: { email: `${A.username}@users.geegle.internal`, password: A.password },
  });
  const newSignIn = await api('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: { email: `${newUsername}@users.geegle.internal`, password: A.password },
  });
  check('the old sign-in address no longer resolves', !oldSignIn.ok, `status=${oldSignIn.status}`);
  check('the new sign-in address resolves', newSignIn.ok, `status=${newSignIn.status}`);

  const unexpected = [...a.errors, ...b.errors]
    .filter((entry) => !/Failed to load resource|Unauthorized|403|400/.test(entry));
  check('no unexpected page error during the account run', unexpected.length === 0,
    unexpected.slice(0, 3).join(' | '));

  console.log(`\n${failures === 0 ? 'PASS' : 'FAIL'}  ${results.length - failures}/${results.length} checks passed`);
  process.exit(failures === 0 ? 0 : 1);
} catch (error) {
  console.error(`\nUNCAUGHT  ${String(error?.stack ?? error)}`);
  console.log(`\nFAIL  ${results.filter((entry) => entry.ok).length}/${results.length + 1} checks passed before the error`);
  process.exit(1);
} finally {
  await browser.close();
}
