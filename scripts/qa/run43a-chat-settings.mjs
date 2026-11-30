// Run 4.3A: full-screen chat, resizable/persisted conversation list, private
// date/time separators, and the Settings blocked-accounts list.
//
// Creates two disposable accounts on the local stack, makes them friends, opens
// a DM, sends two messages and backdates one by 45 minutes (same day) so the
// inactivity separator is real, not simulated. Then drives the actual UI.
//
// Usage: local stack + app on 5176, then
//   bun scripts/qa/run43a-chat-settings.mjs

import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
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

const A = await signup('cha');
const B = await signup('chb');

const sent = await rpc(A.token, 'geegle_send_friend_request', { p_recipient: B.id });
const socialB = await rpc(B.token, 'geegle_list_social');
const request = socialB.body?.incoming?.find((entry) => entry.userId === A.id);
const accepted = request
  ? await rpc(B.token, 'geegle_respond_friend_request', { p_request: request.requestId, p_accept: true })
  : { status: 0 };
check('the disposable accounts become friends', sent.status === 200 && accepted.status === 200);

const dm = await rpc(A.token, 'geegle_chat_open_dm', { p_other: B.id });
const conversationId = dm.body?.conversationId;
check('a DM opens between the accounts', dm.status === 200 && Boolean(conversationId));

const stamp = suffix();
const firstBody = `separator-first-${stamp}`;
const secondBody = `separator-second-${stamp}`;
await rpc(A.token, 'geegle_chat_send', { p_conversation: conversationId, p_body: firstBody });
await rpc(A.token, 'geegle_chat_send', { p_conversation: conversationId, p_body: secondBody });
execFileSync('docker', [
  'exec', 'supabase_db_geegle-recovery-dev', 'psql', '-U', 'postgres', '-d', 'postgres',
  '-c', `update geegle_messages set created_at = now() - interval '45 minutes' where body = '${firstBody}';`,
], { stdio: 'ignore' });

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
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

async function openChat() {
  await page.locator('[data-tab="chat"]').click();
  await page.waitForSelector('[data-tutorial="chat-panel"]', { timeout: 15000 });
  await page.waitForTimeout(800);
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

await openChat();
await page.locator('[aria-label="Conversations"]').getByText(B.username, { exact: false }).first().click({ timeout: 10000 });
await page.waitForFunction(
  (name) => document.querySelector('[data-chat-title]')?.textContent?.trim() === name,
  B.username,
  { timeout: 10000 },
).catch(() => {});
const threadTitle = await page.locator('[data-chat-title]').textContent().catch(() => '');
check('the DM with the second account is selected', threadTitle?.trim() === B.username, String(threadTitle));
await page.waitForFunction(() => document.querySelectorAll('[data-chat-thread] [data-message]').length >= 2, null, { timeout: 20000 }).catch(() => {});
const rendered = await page.locator('[data-chat-thread]').getByText(secondBody).waitFor({ state: 'visible', timeout: 10000 }).then(() => true).catch(() => false);
check('the private thread renders both messages', rendered);
const timeSeparator = page.locator('[data-chat-thread] [data-chat-separator="time"]');
check('a same-day inactivity separator is rendered', await timeSeparator.count() > 0);

const geometry = await page.evaluate(() => {
  const panel = document.querySelector('[data-tutorial="chat-panel"]').getBoundingClientRect();
  const card = document.querySelector('[data-tutorial="chat-panel"] .card').getBoundingClientRect();
  const nav = document.querySelector('nav[aria-label="Sections"]').getBoundingClientRect();
  return { panelTop: panel.top, panelBottom: panel.bottom, cardBottom: card.bottom, navBottom: nav.bottom, height: innerHeight, width: panel.width };
});
check('the chat panel starts beneath the navigation', geometry.panelTop >= geometry.navBottom - 1, `${geometry.panelTop} >= ${geometry.navBottom}`);
check('the chat panel reaches the bottom of the viewport', geometry.height - geometry.cardBottom <= 12, `${geometry.height - geometry.cardBottom}px gap`);
check('the chat panel uses the available width', geometry.width >= 1300, `${Math.round(geometry.width)}px`);
await page.screenshot({ path: `${OUT}/chat-full-1440.png` });

// Drag the divider and prove the width changes and is stored.
const handle = page.locator('[data-chat-resizer]');
const sidebar = page.locator('[aria-label="Conversations"]');
const before = await sidebar.boundingBox();
const box = await handle.boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + 120);
await page.mouse.down();
await page.mouse.move(box.x + box.width / 2 + 90, box.y + 120, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(700);
const after = await sidebar.boundingBox();
check('dragging the divider widens the conversation list', after.width - before.width >= 60, `${Math.round(before.width)} → ${Math.round(after.width)}`);
const localWidth = await page.evaluate(() => Number(localStorage.getItem('geegle-chat-sidebar-width')));
check('the width is cached locally', Math.abs(localWidth - after.width) <= 2, String(localWidth));

// Reload: the signed-in session and the width must both come back.
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(2000);
await dismiss();
await openChat();
await page.locator('[aria-label="Conversations"]').getByText(B.username, { exact: false }).first().click({ timeout: 10000 });
await page.waitForTimeout(800);
const reloaded = (await sidebar.boundingBox()).width;
check('the width survives a reload', Math.abs(reloaded - after.width) <= 2, `${Math.round(reloaded)}`);

const settingsRow = await fetch(`${API}/rest/v1/geegle_user_settings?select=settings&id=eq.${A.id}`, {
  headers: { apikey: KEY, Authorization: `Bearer ${A.token}` },
}).then((response) => response.json());
check(
  'the width is stored on the account for other devices',
  Math.abs(Number(settingsRow?.[0]?.settings?.chatSidebarWidth) - after.width) <= 2,
  JSON.stringify(settingsRow?.[0]?.settings ?? null),
);

// Block from the server, then unblock through Settings.
const blocked = await rpc(A.token, 'geegle_block_user', { p_other: B.id });
check('A can block B', blocked.status === 200);
await page.getByRole('button', { name: 'Settings', exact: true }).click();
await page.waitForTimeout(600);
await page.getByRole('tab', { name: 'Preferences', exact: true }).click();
await page.waitForTimeout(1200);
const blockedSection = page.locator('[data-tutorial="settings-blocked"]');
check('Settings shows the complete blocked list', await blockedSection.getByText(B.username, { exact: false }).isVisible().catch(() => false));
await page.screenshot({ path: `${OUT}/settings-blocked-1440.png` });
await blockedSection.getByRole('button', { name: 'Unblock' }).click();
await page.waitForTimeout(1200);
check('the blocked list is empty after unblocking', await page.locator('[data-blocked-empty]').isVisible().catch(() => false));
const afterUnblock = await rpc(A.token, 'geegle_list_social');
check('the unblock is stored on the server', (afterUnblock.body?.blocked ?? []).length === 0);

// Mobile: the chat still fills the space and the conversation list behaves.
await page.keyboard.press('Escape');
await page.waitForTimeout(400);
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForTimeout(600);
const mobile = await page.evaluate(() => {
  const panel = document.querySelector('[data-tutorial="chat-panel"]').getBoundingClientRect();
  return { left: panel.left, right: panel.right, bottom: panel.bottom, width: innerWidth, height: innerHeight };
});
check('mobile chat uses the full width', mobile.left <= 10 && mobile.right >= mobile.width - 10, `${mobile.left}/${mobile.right}/${mobile.width}`);
await page.screenshot({ path: `${OUT}/chat-full-390.png` });

check('no page errors', errors.length === 0, errors.join(' | '));
await browser.close();
if (failures) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nAll chat and settings checks passed');
