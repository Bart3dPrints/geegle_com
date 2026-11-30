// Run 4.3A: personal public-chat backgrounds and shared game cards.
//
// Two independent accounts and browser contexts prove that:
//   * a public-room background is stored per account and repaints only its owner;
//   * a stable `geegle-game:<id>|<title>` payload renders as a real card with
//     artwork and name in public, private and group conversations;
//   * clicking the card opens the exact catalog entry.
//
// Usage: local stack + app on 5176, then
//   bun scripts/qa/run43a-public-background-share.mjs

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
const GAME_ID = 'clslope';
const GAME_BODY = `geegle-game:${GAME_ID}|Slope`;
const BACKGROUND = '#3b0764';
const BACKGROUND_RGB = 'rgb(59, 7, 100)';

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

const A = await signup('pba');
const B = await signup('pbb');

const sent = await rpc(A.token, 'geegle_send_friend_request', { p_recipient: B.id });
const socialB = await rpc(B.token, 'geegle_list_social');
const request = socialB.body?.incoming?.find((entry) => entry.userId === A.id);
const accepted = request
  ? await rpc(B.token, 'geegle_respond_friend_request', { p_request: request.requestId, p_accept: true })
  : { status: 0 };
check('two disposable accounts become friends', sent.status === 200 && accepted.status === 200);

const dm = await rpc(A.token, 'geegle_chat_open_dm', { p_other: B.id });
const dmId = dm.body?.conversationId;
check('a direct conversation exists', Boolean(dmId));

const stamp = suffix();
const group = await rpc(A.token, 'geegle_chat_create_group', { p_title: `Share ${stamp}` });
const groupId = group.body?.conversationId;
const invite = await rpc(A.token, 'geegle_chat_invite', { p_conversation: groupId, p_user: B.id });
check('the group invitation is sent without membership', invite.body?.status === 'invited');

const browser = await chromium.launch();
const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const contextB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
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

async function openConversation(page, title) {
  await dismiss(page);
  await page.waitForTimeout(300);
  await dismissAndClick(page, page.locator('[data-tab="chat"]'));
  await page.waitForSelector('[data-tutorial="chat-panel"]', { timeout: 15000 });
  await page.waitForTimeout(600);
  const item = page.locator('[aria-label="Conversations"]').getByText(title, { exact: false }).first();
  await item.waitFor({ state: 'visible', timeout: 20000 }).catch(() => {});
  await dismissAndClick(page, item);
  await page.waitForTimeout(900);
}

async function openPublic(page) {
  await dismiss(page);
  await page.waitForTimeout(300);
  await dismissAndClick(page, page.locator('[data-tab="chat"]'));
  await page.waitForSelector('[data-tutorial="chat-panel"]', { timeout: 15000 });
  await page.waitForTimeout(600);
  await dismissAndClick(page, page.locator('[data-conversation-kind="public"] button').first());
  await page.waitForTimeout(900);
}

async function send(page, body) {
  await page.locator('textarea[aria-label="Message text"]').fill(body);
  await page.locator('button[aria-label="Send message"]').click();
  await page.waitForTimeout(1400);
}

async function cardVisible(page) {
  return page
    .locator(`[data-shared-game="${GAME_ID}"]`)
    .first()
    .waitFor({ state: 'visible', timeout: 12000 })
    .then(() => true)
    .catch(() => false);
}

await login(pageA, A.username);
await login(pageB, B.username);

// ---- Personal public-room background -------------------------------------
await openPublic(pageA);
await pageA.locator('button[aria-label="Message background"]').click();
await pageA.locator('div[role="group"][aria-label="Message background"]').waitFor({ state: 'visible', timeout: 8000 });
await pageA.locator(`button[aria-label="Solid ${BACKGROUND}"]`).click();
await pageA.locator('div[role="group"][aria-label="Message background"]').getByRole('button', { name: 'Save', exact: true }).click();
await pageA.waitForTimeout(1200);

const bgA = pageA.locator('[data-chat-background="solid"]').first();
const bgAVisible = await bgA.waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false);
const bgAColor = bgAVisible
  ? await bgA.locator('div').first().evaluate((element) => getComputedStyle(element).backgroundColor)
  : 'none';
check('the public room accepts a personal solid background', bgAVisible && bgAColor === BACKGROUND_RGB, bgAColor);
await pageA.screenshot({ path: `${OUT}/public-background-owner-1440.png` });

// Reload: the background is server-backed, not local state.
await pageA.reload({ waitUntil: 'domcontentloaded' });
await pageA.waitForTimeout(1800);
await dismiss(pageA);
await openPublic(pageA);
const persisted = await pageA
  .locator('[data-chat-background="solid"]')
  .first()
  .waitFor({ state: 'visible', timeout: 8000 })
  .then(() => true)
  .catch(() => false);
check('the personal public background survives a reload', persisted);

await openPublic(pageB);
const bgBCount = await pageB.locator('[data-chat-background]').count();
check('another account is not repainted by that background', bgBCount === 0, String(bgBCount));
await pageB.screenshot({ path: `${OUT}/public-background-other-1440.png` });

// ---- Shared game card in the public room --------------------------------
await send(pageA, GAME_BODY);
check('the shared game renders as a card for the sender', await cardVisible(pageA));
const artwork = await pageA.locator(`[data-shared-game="${GAME_ID}"] img`).first().getAttribute('src').catch(() => null);
check('the card carries real artwork', Boolean(artwork && artwork.includes('artwork')), artwork ?? 'no image');

// Incoming messages depend on Realtime, which this stack lacks; a reload proves
// the stored message, not a transport.
await pageB.reload({ waitUntil: 'domcontentloaded' });
await pageB.waitForTimeout(1800);
await dismiss(pageB);
await openPublic(pageB);
check('the public card is stored and renders for the recipient', await cardVisible(pageB));
await pageB.screenshot({ path: `${OUT}/shared-game-public-1440.png` });

await pageB.locator(`[data-shared-game="${GAME_ID}"]`).first().click();
await pageB.waitForTimeout(1600);
const frameSrc = await pageB
  .locator('div.fixed.inset-0.z-50 iframe')
  .first()
  .getAttribute('src')
  .catch(() => null);
check('clicking the card opens the exact game', Boolean(frameSrc && frameSrc.includes('/games/clslope.html')), frameSrc ?? 'no iframe');
await pageB.screenshot({ path: `${OUT}/shared-game-open-1440.png` });
await pageB.locator('div.fixed.inset-0.z-50').first().getByRole('button', { name: /Exit|Close|Back/i }).first().click({ force: true }).catch(() => {});
await pageB.waitForTimeout(800);

// ---- Shared card in a private conversation ------------------------------
await openConversation(pageA, B.username);
await send(pageA, GAME_BODY);
check('the shared game renders in a direct conversation', await cardVisible(pageA));
await pageA.screenshot({ path: `${OUT}/shared-game-dm-1440.png` });

await pageB.reload({ waitUntil: 'domcontentloaded' });
await pageB.waitForTimeout(1800);
await dismiss(pageB);
await pageB.locator('[data-tab="chat"]').click();
await pageB.waitForSelector('[data-tutorial="chat-panel"]', { timeout: 15000 });
await pageB.waitForTimeout(700);
await pageB.locator('[aria-label="Conversations"]').getByText(A.username, { exact: false }).first().click();
await pageB.waitForTimeout(1000);
check('the direct card renders for the recipient', await cardVisible(pageB));

// ---- Shared card in a group ---------------------------------------------
const inviteCard = pageB.locator('[data-group-invitation]').first();
if (await inviteCard.waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false)) {
  await pageB.locator('[data-invite-accept]').first().click();
  await pageB.waitForTimeout(1600);
}
await openConversation(pageA, `Share ${stamp}`);
await send(pageA, GAME_BODY);
check('the shared game renders in a group conversation', await cardVisible(pageA));

await pageB.reload({ waitUntil: 'domcontentloaded' });
await pageB.waitForTimeout(1800);
await dismiss(pageB);
await openConversation(pageB, `Share ${stamp}`);
check('the group card renders for an accepted member', await cardVisible(pageB));
await pageB.screenshot({ path: `${OUT}/shared-game-group-1440.png` });

// The repository does not ship game files, so the dev server answers
// /games/clslope.html with the SPA fallback and the real Slope loader is fetched
// from jsDelivr inside the frame. Errors from that third-party document belong
// to the game, not this bundle, and are reported separately.
const isThirdPartyGameError = (error) =>
  error.includes('Script error') || error.includes('unityloader') || error.includes('cdn.jsdelivr.net');
const appErrors = errors.filter((error) => !isThirdPartyGameError(error));
const gameErrors = errors.filter(isThirdPartyGameError);
check('no application page errors were raised', appErrors.length === 0, appErrors.slice(0, 2).join(' | '));
if (gameErrors.length) console.log(`NOTE  ${gameErrors.length} error(s) came from the embedded game document`);

await browser.close();
console.log(failures === 0 ? 'ALL RUN 4.3A BACKGROUND + SHARED GAME CHECKS PASSED' : `${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
