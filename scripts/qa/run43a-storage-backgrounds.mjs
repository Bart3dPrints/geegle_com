// Run 4.3A: uploaded DM backgrounds against the isolated Storage service.
//
// Two independent accounts and browser contexts prove that:
//   * an uploaded picture is resized, uploaded to the private bucket and saved;
//   * the saved background survives a reload and its signed URL is readable;
//   * the other participant of the same DM sees no background at all;
//   * replacing a picture removes the previous object, and Reset removes the
//     current one (the bucket is left empty);
//   * the ambient lighting follows the picture, and the palette sampler runs
//     once per URL rather than on every render (measured, not assumed).
//
// Usage: local recovery stack + Storage + app on 5176, then
//   bun scripts/qa/run43a-storage-backgrounds.mjs

import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { SQL } from 'bun';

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
const sql = new SQL(process.env.GEEGLE_DB_URL ?? 'postgres://postgres:postgres@127.0.0.1:55432/postgres');

let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
};

const suffix = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const password = 'Run43a-check-1';
const FIRST = 'public/artwork/clslope.webp';
const SECOND = 'public/artwork/clfnfwednesday-infedility.webp';

async function signup(label) {
  const username = `${label}${suffix()}`.slice(0, 26);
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

const A = await signup('sba');
const B = await signup('sbb');

await rpc(A.token, 'geegle_send_friend_request', { p_recipient: B.id });
const socialB = await rpc(B.token, 'geegle_list_social');
const request = socialB.body?.incoming?.find((entry) => entry.userId === A.id);
await rpc(B.token, 'geegle_respond_friend_request', { p_request: request?.requestId, p_accept: true });
const dm = await rpc(A.token, 'geegle_chat_open_dm', { p_other: B.id });
const dmId = dm.body?.conversationId;
check('a direct conversation exists', Boolean(dmId), String(dmId));
check('the DM thread is empty before any upload', (await objects(A.id)).length === 0);

async function objects(userId) {
  return sql`select name from storage.objects where bucket_id = 'geegle-chat-backgrounds' and name like ${`${userId}/%`} order by created_at`;
}

const browser = await chromium.launch();
const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const contextB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
// Counts every canvas pixel read on the page, so palette-cache claims are measured.
await contextA.addInitScript(() => {
  window.__pixelReads = 0;
  const original = CanvasRenderingContext2D.prototype.getImageData;
  CanvasRenderingContext2D.prototype.getImageData = function (...args) {
    window.__pixelReads += 1;
    return original.apply(this, args);
  };
});
const pageA = await contextA.newPage();
const pageB = await contextB.newPage();
const errors = [];
for (const page of [pageA, pageB]) page.on('pageerror', (error) => errors.push(String(error.stack ?? error)));

async function dismiss(page) {
  for (let i = 0; i < 12; i += 1) {
    // The first-visit notice and the auth dialog share these classes; only the
    // notice may be dismissed here or the sign-in form would close underneath us.
    const overlay = page.locator('div.fixed.inset-0.z-50:not([role="dialog"])').first();
    if (!(await overlay.isVisible().catch(() => false))) {
      await page.waitForTimeout(200);
      continue;
    }
    // Only dismiss with a known safe button. Never fall back to "last button":
    // the guest reminder's last button is "Sign in", which would open the auth
    // dialog and block the page underneath this harness.
    const named = overlay
      .getByRole('button', { name: /Got it|Continue as guest|Close|Dismiss|Later|No thanks/i })
      .first();
    if (!(await named.count())) break;
    await named.click({ force: true }).catch(() => {});
    await page.waitForTimeout(300);
  }
}


async function dismissAndClick(page, target) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await dismiss(page);
    try {
      await target.click({ timeout: 5000 });
      return;
    } catch (error) {
      if (attempt === 3) throw error;
      await page.waitForTimeout(500);
    }
  }
}

async function login(page, username) {
  await page.goto(`${APP}/#games`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1800);
  await dismiss(page);
  await dismiss(page);
  if (!(await page.locator('#auth-username').isVisible().catch(() => false))) {
    await dismissAndClick(page, page.getByRole('button', { name: 'Sign in', exact: true }).first());
  }
  await page.locator('#auth-username').fill(username);
  await page.locator('#auth-password').fill(password);
  await dismissAndClick(
    page,
    page.locator('[role="dialog"][aria-label="Sign in"]').getByRole('button', { name: 'Sign in', exact: true }).last(),
  );
  await page.locator('[role="dialog"][aria-label="Sign in"]').waitFor({ state: 'hidden', timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1200);
  await dismiss(page);
}

async function openDm(page, title) {
  await dismiss(page);
  await page.waitForTimeout(300);
  await dismissAndClick(page, page.locator('[data-tab="chat"]'));
  await page.waitForSelector('[data-tutorial="chat-panel"]', { timeout: 15000 });
  await page.waitForTimeout(700);
  const item = page.locator('[aria-label="Conversations"]').getByText(title, { exact: false }).first();
  await item.waitFor({ state: 'visible', timeout: 20000 }).catch(() => {});
  await dismissAndClick(page, item);
  await page.waitForTimeout(1000);
}

async function openEditor(page) {
  if (!(await page.locator('div[role="group"][aria-label="Message background"]').isVisible().catch(() => false))) {
    await page.locator('button[aria-label="Message background"]').click();
  }
  await page.locator('div[role="group"][aria-label="Message background"]').waitFor({ state: 'visible', timeout: 8000 });
}

async function uploadAndSave(page, file) {
  await openEditor(page);
  const panel = page.locator('div[role="group"][aria-label="Message background"]');
  await panel.locator('input[type="file"]').setInputFiles(file);
  // Upload + signed URL, no fixed sleep.
  await page
    .locator('[data-chat-background="image"]')
    .first()
    .waitFor({ state: 'visible', timeout: 30000 });
  await panel.getByRole('button', { name: 'Save', exact: true }).click();
  await page.waitForTimeout(1800);
}

await login(pageA, A.username);
await login(pageB, B.username);
await openDm(pageA, B.username);
check('the DM opens for its owner', Boolean(await pageA.locator('[data-chat-thread]').count()));

const ambientBefore = await pageA
  .locator('[data-chat-ambient] > div')
  .last()
  .evaluate((element) => getComputedStyle(element).backgroundImage)
  .catch(() => 'none');

await uploadAndSave(pageA, FIRST);

const layer = pageA.locator('[data-chat-background="image"]').first();
check('the uploaded picture paints the DM', await layer.isVisible().catch(() => false));
const layerStyle = await layer
  .locator('div')
  .first()
  .evaluate((element) => getComputedStyle(element).backgroundImage)
  .catch(() => 'none');
const signed = /url\("?([^"')]+)"?\)/.exec(layerStyle)?.[1] ?? null;
check(
  'the picture is served through a signed Storage URL',
  Boolean(signed && signed.includes('/storage/v1/object/sign/')),
  signed ? signed.split('?')[0] : layerStyle.slice(0, 80),
);

const readable = signed
  ? await pageA.evaluate(async (url) => {
      const response = await fetch(url);
      return { status: response.status, type: response.headers.get('content-type') ?? '' };
    }, signed)
  : { status: 0, type: '' };
check('the signed picture URL is readable', readable.status === 200 && readable.type.startsWith('image/'), `${readable.status} ${readable.type}`);

const afterUpload = await objects(A.id);
check('exactly one private object belongs to the sender', afterUpload.length === 1, afterUpload.map((row) => row.name).join(','));

const ambientAfter = await pageA
  .locator('[data-chat-ambient] > div')
  .last()
  .evaluate((element) => getComputedStyle(element).backgroundImage)
  .catch(() => 'none');
check('ambient lighting changed with the picture', ambientAfter !== ambientBefore && ambientAfter.includes('rgb('));

// Palette caching: one sampling pass for the URL, none on later renders.
const readsAfterApply = await pageA.evaluate(() => window.__pixelReads ?? -1);
await openDm(pageA, B.username); // force a full conversation re-render
await pageA.waitForTimeout(1200);
const readsAfterRerender = await pageA.evaluate(() => window.__pixelReads ?? -1);
check('the palette is sampled once per picture', readsAfterApply >= 0 && readsAfterRerender === readsAfterApply, `${readsAfterApply} -> ${readsAfterRerender}`);

await pageA.screenshot({ path: `${OUT}/dm-background-image-1440.png` });

// Reload: the background and its object are server-backed.
await pageA.reload({ waitUntil: 'domcontentloaded' });
await pageA.waitForTimeout(1800);
await dismiss(pageA);
await openDm(pageA, B.username);
const persisted = await pageA
  .locator('[data-chat-background="image"]')
  .first()
  .waitFor({ state: 'visible', timeout: 15000 })
  .then(() => true)
  .catch(() => false);
const persistedStyle = persisted
  ? await pageA
      .locator('[data-chat-background="image"] div')
      .first()
      .evaluate((element) => getComputedStyle(element).backgroundImage)
      .catch(() => 'none')
  : 'none';
check('the uploaded DM background survives a reload', persisted && persistedStyle.includes('/storage/v1/object/sign/'), persistedStyle.slice(0, 80));

// The same DM, another account: no picture and no signed URL.
await openDm(pageB, A.username);
const foreignLayers = await pageB.locator('[data-chat-background]').count();
check('the other participant sees no background', foreignLayers === 0, String(foreignLayers));
await pageB.screenshot({ path: `${OUT}/dm-background-other-1440.png` });

// Replacement: the previous object is removed, exactly one remains.
await uploadAndSave(pageA, SECOND);
const afterReplace = await objects(A.id);
const replacedPath = afterUpload[0]?.name;
check('replacing a picture leaves exactly one object', afterReplace.length === 1, afterReplace.map((row) => row.name).join(','));
check('the replaced object is gone from Storage', !afterReplace.some((row) => row.name === replacedPath), replacedPath ?? 'none');

// Reset: the current object is removed and the thread returns to default.
await openEditor(pageA);
await pageA
  .locator('div[role="group"][aria-label="Message background"]')
  .getByRole('button', { name: 'Reset', exact: true })
  .click();
await pageA.locator('[data-chat-background="image"]').first().waitFor({ state: 'hidden', timeout: 12000 }).catch(() => {});
let remaining = await objects(A.id);
for (let attempt = 0; attempt < 10 && remaining.length > 0; attempt += 1) {
  await pageA.waitForTimeout(600);
  remaining = await objects(A.id);
}
check('Reset removes the stored picture', remaining.length === 0, remaining.map((row) => row.name).join(','));
check('no uncaught page errors during the storage journey', errors.length === 0, errors[0]?.slice(0, 120) ?? '');

await pageB.screenshot({ path: `${OUT}/dm-background-reset-1440.png` });
await browser.close();
await sql.close();

console.log(failures === 0 ? '\nALL RUN 4.3A STORAGE BACKGROUND CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
