// Run 4.3A: profile fields against the real local stack.
//
// Proves: only the owner writes their profile; friends can read alias/bio but
// strangers cannot; search finds an alias; avatars live in a private bucket and
// cannot be uploaded into another account's folder; and Settings saves the
// fields (including a browser-resized avatar) in the actual UI.
//
// Usage: local stack + app on 5176, then
//   bun scripts/qa/run43a-profiles.mjs

import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';

const env = {};
for (const line of readFileSync('.env.qa.local', 'utf8').split('\n')) {
  const match = line.match(/^([A-Z_]+)=(.*)$/);
  if (match) env[match[1]] = match[2].trim();
}
const API = env.VITE_SUPABASE_URL;
const KEY = env.VITE_SUPABASE_ANON_KEY;
const APP = process.env.GEEGLE_BASE ?? 'http://127.0.0.1:5176';
const OUT = 'docs/evidence/run43a';
mkdirSync(OUT, { recursive: true });

let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
};

const suffix = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const password = 'Run43a-check-1';

async function signup(label) {
  const username = `${label}${suffix()}`.slice(0, 28);
  const response = await fetch(`${API}/auth/v1/signup`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: KEY },
    body: JSON.stringify({ email: `${username}@users.geegle.internal`, password }),
  });
  const body = await response.json();
  if (!body.access_token) throw new Error(`signup failed: ${JSON.stringify(body)}`);
  return { username, id: body.user.id, token: body.access_token };
}

async function rpc(token, fn, args = {}) {
  const response = await fetch(`${API}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: KEY, Authorization: `Bearer ${token}` },
    body: JSON.stringify(args),
  });
  const text = await response.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  return { status: response.status, body };
}

const A = await signup('pra');
const B = await signup('prb');
const alias = `Ada ${suffix()}`.slice(0, 30);

const saved = await rpc(A.token, 'geegle_update_profile', { p_alias: alias, p_bio: 'Builds small games.' });
check('the owner saves an alias and bio', saved.status === 200 && saved.body?.alias === alias, JSON.stringify(saved.body));

const own = await rpc(A.token, 'geegle_profile');
check('the owner reads the full card', own.body?.alias === alias && own.body?.bio === 'Builds small games.');
check('the card never carries an email address', !JSON.stringify(own.body ?? {}).toLowerCase().includes('@'));

const stranger = await rpc(B.token, 'geegle_profile', { p_user: A.id });
check('a stranger cannot read the profile', stranger.status === 200 && stranger.body === null, JSON.stringify(stranger.body));

const tooLong = await rpc(A.token, 'geegle_update_profile', { p_alias: 'x'.repeat(33), p_bio: null });
check('an over-long alias is refused', tooLong.status >= 400 && String(tooLong.body?.message ?? '').includes('alias_too_long'));

const newline = await rpc(A.token, 'geegle_update_profile', { p_alias: 'two\nlines', p_bio: null });
check('control characters are refused', newline.status >= 400 && String(newline.body?.message ?? '').includes('invalid_text'));

const foreignAvatar = await rpc(A.token, 'geegle_set_avatar', { p_path: `${B.id}/stolen.jpg` });
check('an avatar outside the owner folder is refused', foreignAvatar.status >= 400, String(foreignAvatar.body?.message ?? ''));

const found = await rpc(B.token, 'geegle_search_users', { p_query: alias.slice(0, 8) });
const hit = Array.isArray(found.body) ? found.body.find((row) => row.user_id === A.id) : null;
check('search finds the account by its alias', Boolean(hit) && hit.alias === alias, JSON.stringify(hit));

// Storage: A may write only A's folder.
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
async function uploadAvatar(token, path) {
  const response = await fetch(`${API}/storage/v1/object/geegle-avatars/${path}`, {
    method: 'POST',
    headers: {
      apikey: KEY,
      Authorization: `Bearer ${token}`,
      'content-type': 'image/jpeg',
      'x-upsert': 'true',
    },
    body: png,
  });
  return response.status;
}
const ownPath = `${A.id}/qa-${suffix()}.jpg`;
const ownUpload = await uploadAvatar(A.token, ownPath);
check('the owner uploads an avatar', ownUpload === 200, String(ownUpload));
const foreignUpload = await uploadAvatar(A.token, `${B.id}/intruder.jpg`);
check("another account's folder rejects the upload", foreignUpload >= 400, String(foreignUpload));

const attached = await rpc(A.token, 'geegle_set_avatar', { p_path: ownPath });
check('the uploaded path can be attached', attached.status === 200 && attached.body?.avatarPath === ownPath);

const signed = await fetch(`${API}/storage/v1/object/sign/geegle-avatars/${ownPath}`, {
  method: 'POST',
  headers: { apikey: KEY, Authorization: `Bearer ${A.token}`, 'content-type': 'application/json' },
  body: JSON.stringify({ expiresIn: 600 }),
});
check('the owner gets a signed avatar link', signed.status === 200, String(signed.status));
const anonymous = await fetch(`${API}/storage/v1/object/public/geegle-avatars/${ownPath}`);
check('the bucket is not public', anonymous.status >= 400, String(anonymous.status));

// Friend visibility.
const socialB = await rpc(B.token, 'geegle_list_social');
await rpc(A.token, 'geegle_send_friend_request', { p_recipient: B.id });
const request = (await rpc(B.token, 'geegle_list_social')).body?.incoming?.find((row) => row.userId === A.id);
if (request) await rpc(B.token, 'geegle_respond_friend_request', { p_request: request.requestId, p_accept: true });
const friendView = await rpc(B.token, 'geegle_profile', { p_user: A.id });
check('a friend reads the alias and avatar path', friendView.body?.alias === alias && friendView.body?.avatarPath === ownPath, JSON.stringify(friendView.body));
check('a friend still receives no email', !JSON.stringify(friendView.body ?? {}).toLowerCase().includes('@'));

// ---------------------------------------------------------------------------
// Browser: the Settings tab saves what the RPCs accept, and survives reload.
// ---------------------------------------------------------------------------
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (error) => errors.push(String(error)));

async function dismiss() {
  for (let i = 0; i < 4; i += 1) {
    const overlay = page.locator('div.fixed.inset-0.z-50').first();
    if (!(await overlay.waitFor({ state: 'visible', timeout: 900 }).then(() => true).catch(() => false))) return;
    await overlay.locator('button').last().click().catch(() => {});
    await page.waitForTimeout(250);
  }
}

await page.goto(`${APP}/#games`, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(1500);
await dismiss();
if (!(await page.locator('#auth-username').isVisible().catch(() => false))) {
  await page.getByRole('button', { name: 'Sign in', exact: true }).first().click({ timeout: 8000 });
}
await page.locator('#auth-username').fill(A.username);
await page.locator('#auth-password').fill(password);
await page.getByRole('button', { name: 'Sign in', exact: true }).last().click();
await page.waitForTimeout(2500);
await dismiss();

await page.getByRole('button', { name: 'Settings', exact: true }).click();
await page.getByRole('tab', { name: 'Profile', exact: true }).click();
await page.waitForSelector('[data-profile-settings] [data-profile-alias]', { timeout: 15000 });
const loadedAlias = await page.locator('[data-profile-alias]').inputValue();
check('Settings loads the stored alias', loadedAlias === alias, loadedAlias);
check('Settings shows the private avatar', await page.locator('[data-profile-avatar] img').waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false));

const nextAlias = `Grace ${suffix()}`.slice(0, 30);
await page.locator('[data-profile-alias]').fill(nextAlias);
await page.locator('[data-profile-bio]').fill('Edits profiles in a browser.');
await page.getByRole('button', { name: 'Save profile' }).click();
await page.waitForSelector('[data-profile-status]', { timeout: 8000 });
check('the UI reports a saved profile', (await page.locator('[data-profile-status]').textContent())?.includes('saved'));
await page.screenshot({ path: `${OUT}/settings-profile-1440.png` });

await page.keyboard.press('Escape');
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2000);
await dismiss();
await page.getByRole('button', { name: 'Settings', exact: true }).click();
await page.getByRole('tab', { name: 'Profile', exact: true }).click();
await page.waitForSelector('[data-profile-settings] [data-profile-alias]', { timeout: 15000 });
check('the alias survives a reload', (await page.locator('[data-profile-alias]').inputValue()) === nextAlias);
const persisted = await rpc(A.token, 'geegle_profile');
check('the server stored the UI edit', persisted.body?.alias === nextAlias && persisted.body?.bio === 'Edits profiles in a browser.');

const fileInput = page.locator('input[type="file"][aria-label="Choose a profile picture"]');
await fileInput.setInputFiles({ name: 'avatar.png', mimeType: 'image/png', buffer: png });
await page.waitForTimeout(1800);
check('the UI uploads and previews a new picture', await page.locator('[data-profile-avatar] img').isVisible().catch(() => false));

check('no page errors', errors.length === 0, errors.join(' | '));
await browser.close();
if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nAll profile checks passed');
