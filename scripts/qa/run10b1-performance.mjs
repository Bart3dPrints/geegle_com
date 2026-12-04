// Run 10B.1: measure reconciliation and polling behaviour.
//
// This does not claim Realtime delivery. It records the actual request rate of
// the polling design in a production build, the observed delivery latency of a
// message, the effect of a hidden tab, and whether a burst of activity multiplies
// requests. The history window is bounded; a full reconcile only runs when more
// than 30 rows are loaded, which is reported separately.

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
const password = `Run10b1-${stamp}-Perf1`;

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
  await api(`/rest/v1/geegle_profiles?id=eq.${id}`, {
    method: 'PATCH', token: SERVICE, key: SERVICE, body: { username },
  });
  const signed = await api('/auth/v1/token?grant_type=password', {
    method: 'POST', body: { email, password },
  });
  return { id, username, password, token: signed.data.access_token };
}

async function befriend(sender, recipient) {
  const sent = await rpc(sender.token, 'geegle_send_friend_request', { p_recipient: recipient.id });
  if (!sent.ok) throw new Error('friend request failed');
  const social = await rpc(recipient.token, 'geegle_list_social');
  const request = (social.data?.incoming ?? []).find((entry) => entry.userId === sender.id);
  await rpc(recipient.token, 'geegle_respond_friend_request', {
    p_request: request?.requestId, p_accept: true,
  });
}

const browser = await chromium.launch();

async function newPage() {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await context.newPage();
  return { context, page };
}

async function signIn(page, who) {
  await page.goto(`${APP}/?signed=1`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /^sign in$/i }).first().click();
  const dialog = page.locator('[role="dialog"]').filter({ has: page.locator('input[type="password"]') }).first();
  await dialog.waitFor({ state: 'visible', timeout: 8000 });
  await dialog.locator('input:not([type="password"])').first().fill(who.username);
  await dialog.locator('input[type="password"]').first().fill(who.password);
  await dialog.locator('input[type="password"]').first().press('Enter');
  await dialog.waitFor({ state: 'hidden', timeout: 12000 });
  await page.goto(`${APP}/?signed=1`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  const search = page.getByRole('combobox', { name: /search the web/i });
  if (await search.isVisible().catch(() => false)) {
    await search.fill('games');
    await page.getByRole('button', { name: /geegle search/i }).click();
  }
  await page.locator('[data-card]').first().waitFor({ state: 'visible', timeout: 20000 });
}

async function openChat(page) {
  const tab = page.locator('[data-tab="chat"]');
  await tab.waitFor({ state: 'visible', timeout: 15000 });
  // A first-run overlay can sit above the tab; invoke the button directly so
  // the measurement does not depend on dismissing a tutorial dialog.
  await tab.evaluate((element) => element.click());
  const thread = page.locator('[data-chat-thread]');
  if (!(await thread.isVisible().catch(() => false))) {
    await tab.evaluate((element) => element.click());
  }
  await thread.waitFor({ state: 'visible', timeout: 15000 });
}

async function openConversation(page, id) {
  const row = page.locator(`[data-conversation="${id}"]`).first();
  await row.waitFor({ state: 'visible', timeout: 12000 });
  const button = row.locator('button').first();
  await (await button.count() ? button : row).click({ force: true });
  await page.locator('[data-chat-thread]').waitFor({ state: 'visible', timeout: 12000 });
  await page.waitForTimeout(800);
}

function watch(page) {
  const counts = { thread: 0, overview: 0, unread: 0, other: 0 };
  page.on('request', (request) => {
    const url = request.url();
    if (/\/rpc\/geegle_chat_messages/.test(url)) counts.thread += 1;
    else if (/\/rpc\/geegle_chat_overview/.test(url)) counts.overview += 1;
    else if (/\/rpc\/geegle_notifications_unread/.test(url)) counts.unread += 1;
    else if (/\/rpc\/geegle_/.test(url)) counts.other += 1;
  });
  return counts;
}

const A = await account('tA');
const B = await account('tB');
await befriend(A, B);
const open = await rpc(A.token, 'geegle_chat_open_dm', { p_other: B.id });
const dm = open.data.conversationId;

// Seed a long history directly as the service role: this puts the reader on the
// newest page of a 150-row thread without spending 150 rate-limited sends.
const base = Date.now() - 150_000;
const rows = Array.from({ length: 150 }, (_, index) => ({
  conversation_id: dm,
  author_id: index % 2 === 0 ? A.id : B.id,
  body: `seed-${stamp}-${String(index).padStart(3, '0')}`,
  created_at: new Date(base + index * 1000).toISOString(),
}));
const seeded = await api('/rest/v1/geegle_messages', {
  method: 'POST',
  token: SERVICE,
  key: SERVICE,
  body: rows,
});
console.log(`Seed: ${seeded.status} (${Array.isArray(seeded.data) ? seeded.data.length : 0} rows)`);

const a = await newPage();
const b = await newPage();
try {
  await signIn(a.page, A);
  await signIn(b.page, B);
  await openChat(a.page);
  await openChat(b.page);
  await b.page.bringToFront();
  await openConversation(b.page, dm);
  const counts = watch(b.page);

  console.log('\n# Visible thread, 20 seconds (30-row window, 150-row history)');
  await b.page.waitForTimeout(20_000);
  console.log(`thread=${counts.thread} overview=${counts.overview} unread=${counts.unread} other=${counts.other}`);

  console.log('\n# Delivery latency for five ordinary messages (polling, not instant delivery)');
  const latencies = [];
  for (let index = 0; index < 5; index += 1) {
    const text = `latency-${stamp}-${index}`;
    const started = Date.now();
    await rpc(A.token, 'geegle_chat_send', {
      p_conversation: dm, p_body: text, p_reply_to: null,
    });
    let seen = false;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      seen = (await b.page.getByText(text, { exact: false }).count()) > 0;
      if (seen) break;
      await b.page.waitForTimeout(50);
    }
    if (seen) latencies.push(Date.now() - started);
    await b.page.waitForTimeout(400);
  }
  latencies.sort((left, right) => left - right);
  const p50 = latencies[Math.floor(latencies.length / 2)] ?? null;
  const p95 = latencies[Math.max(0, Math.ceil(latencies.length * 0.95) - 1)] ?? null;
  console.log(`delivered=${latencies.length}/5 p50=${p50}ms p95=${p95}ms max=${latencies.at(-1) ?? null}ms`);

  console.log('\n# Burst of ten messages in one second');
  const beforeBurst = { ...counts };
  const burst = await Promise.all(
    Array.from({ length: 10 }, (_, index) =>
      rpc(A.token, 'geegle_chat_send', {
        p_conversation: dm, p_body: `burst-${stamp}-${index}`, p_reply_to: null,
      }),
    ),
  );
  await b.page.waitForTimeout(8000);
  const burstDelta = {
    thread: counts.thread - beforeBurst.thread,
    overview: counts.overview - beforeBurst.overview,
    unread: counts.unread - beforeBurst.unread,
  };
  console.log(`sent=${burst.filter((entry) => entry.ok).length}/10 requests=${JSON.stringify(burstDelta)}`);

  console.log('\n# Hidden tab for 20 seconds');
  await b.page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const beforeHidden = { ...counts };
  await b.page.waitForTimeout(20_000);
  const hiddenDelta = {
    thread: counts.thread - beforeHidden.thread,
    overview: counts.overview - beforeHidden.overview,
    unread: counts.unread - beforeHidden.unread,
  };
  console.log(`hidden requests=${JSON.stringify(hiddenDelta)}`);
  await b.page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });

  console.log('\n# Bounded loaded window: page back twice, then 12 seconds');
  await b.page.evaluate(() => {
    const thread = document.querySelector('[data-chat-thread]');
    if (thread) thread.scrollTop = 0;
  });
  await b.page.waitForTimeout(2500);
  await b.page.evaluate(() => {
    const thread = document.querySelector('[data-chat-thread]');
    if (thread) thread.scrollTop = 0;
  });
  await b.page.waitForTimeout(2500);
  const loaded = await b.page.locator('[data-message]').count();
  const beforeDeeper = { ...counts };
  await b.page.waitForTimeout(12_000);
  const deeperDelta = {
    thread: counts.thread - beforeDeeper.thread,
    overview: counts.overview - beforeDeeper.overview,
  };
  console.log(`loadedRows=${loaded} requests=${JSON.stringify(deeperDelta)}`);

  console.log('\n# Summary');
  console.log(`Visible 20s: ${counts.thread} thread reads + ${counts.overview} list reads + ${counts.unread} unread reads`);
  console.log(`Polling latency p50 ${p50}ms / p95 ${p95}ms (not Realtime delivery)`);
  console.log(`Hidden 20s: ${hiddenDelta.thread} thread reads, ${hiddenDelta.overview} list reads`);
} finally {
  await browser.close();
}
