// Run 4.1c: real DM image upload against a hosted project with Storage.
//
// The local stack has no Storage API, so this drives the hosted isolated project
// (BASE defaults to the dev server on 5174, which uses `.env.local`). Real files
// are chosen through the real file picker; every assertion reads the rendered
// page, the stored background row, or the Storage API.
//
// Usage: `npm run dev -- --port 5174` then
// `bun scripts/qa/run41c-upload-ambient.mjs`

import { chromium } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

const BASE = process.env.GEEGLE_BASE ?? 'http://127.0.0.1:5174';
const OUT = 'docs/evidence/run41';
mkdirSync(OUT, { recursive: true });

const env = Object.fromEntries(
  readFileSync('.env.local', 'utf8')
    .split('\n')
    .filter((line) => line.includes('='))
    .map((line) => [line.slice(0, line.indexOf('=')).trim(), line.slice(line.indexOf('=') + 1).trim()]),
);
const anon = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, {
  auth: { persistSession: false },
});

let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures += 1;
};

const tag = () => `${Date.now().toString(36).slice(-4)}${Math.floor(Math.random() * 1e4)}`;
const password = 'Upload-check-1';

const browser = await chromium.launch();

async function dismiss(page) {
  for (let i = 0; i < 3; i += 1) {
    const overlay = page.locator('div.fixed.inset-0.z-50').first();
    if (!(await overlay.waitFor({ state: 'visible', timeout: 1500 }).then(() => true).catch(() => false))) return;
    await overlay.locator('button').last().click().catch(() => {});
    await page.waitForTimeout(200);
  }
}

async function openLibrary(page) {
  await page.goto(`${BASE}/#games`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1000);
  await dismiss(page);
}

async function signIn(page, username, mode = 'create') {
  await openLibrary(page);
  await page.getByRole('button', { name: 'Sign in', exact: true }).first().click();
  if (mode === 'create') {
    await page.getByRole('button', { name: /Create one/i }).click();
  }
  await page.locator('#auth-username').fill(username);
  await page.locator('#auth-password').fill(password);
  await page.getByRole('button', { name: mode === 'create' ? 'Create account' : 'Sign in', exact: true }).last().click();
  await page.waitForTimeout(2000);
  await dismiss(page);
}

const openTab = async (page, name) => {
  // A reminder or notice can mount late and intercept the tab click.
  await dismiss(page);
  const tab = page.locator(`nav[aria-label="Sections"] [data-tab="${name}"]`).first();
  try {
    await tab.click({ timeout: 5000 });
  } catch {
    await dismiss(page);
    await tab.click({ timeout: 5000 });
  }
  await page.waitForTimeout(500);
  await dismiss(page);
};

async function openDmWith(page, friendName) {
  await openTab(page, 'chat');
  await page.getByRole('button', { name: /New message/i }).click();
  const target = page.locator('[data-start-dm]').filter({ hasText: friendName }).first();
  await target.waitFor({ state: 'visible', timeout: 10000 });
  await target.click();
  await page.waitForTimeout(1200);
  await dismiss(page);
}

const backgroundState = (page) =>
  page.evaluate(() => {
    const layer = document.querySelector('[data-chat-background]');
    const inner = layer?.firstElementChild;
    const style = inner ? getComputedStyle(inner) : null;
    const ambient = document.querySelector('[data-chat-ambient="on"]');
    return {
      kind: layer?.getAttribute('data-chat-background') ?? 'none',
      image: style?.backgroundImage ?? '',
      size: style?.backgroundSize ?? '',
      overlays: [...(layer?.children ?? [])].length,
      ambient: ambient
        ? [...ambient.children].map((child) => getComputedStyle(child).backgroundImage)
        : [],
      ambientBlur: ambient && ambient.lastElementChild
        ? getComputedStyle(ambient.lastElementChild).filter
        : '',
    };
  });

async function upload(page, file) {
  await page.getByRole('group', { name: 'Message background' }).waitFor({ state: 'visible', timeout: 8000 });
  await page.locator('input[type="file"]').setInputFiles(file);
  // The editor previews the compressed file before saving.
  await page.waitForTimeout(2500);
  await page.getByRole('button', { name: 'Save', exact: true }).last().click();
  await page.waitForTimeout(2500);
}

const signedPath = (image) => {
  const match = image.match(/\/storage\/v1\/object\/sign\/([^"?]+)/);
  return match ? decodeURIComponent(match[1]) : null;
};

try {
  const userA = `ua${tag()}`;
  const userB = `ub${tag()}`;

  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();
  await pageA.setViewportSize({ width: 1440, height: 900 });
  await pageB.setViewportSize({ width: 1440, height: 900 });

  await signIn(pageA, userA);
  await signIn(pageB, userB);
  check('both disposable accounts exist on the hosted project', (await pageA.getByLabel('Account').count()) === 1 && (await pageB.getByLabel('Account').count()) === 1);

  await openTab(pageA, 'friends');
  await pageA.getByLabel('Search accounts by username').fill(userB);
  await pageA.waitForSelector('[data-search-result]', { timeout: 15000 });
  await pageA.locator('[data-search-result]').first().getByRole('button', { name: 'Add' }).click();
  await pageA.waitForTimeout(800);
  await openTab(pageB, 'friends');
  await pageB.locator('[data-incoming]').first().getByRole('button', { name: 'Accept' }).click();
  await pageB.waitForTimeout(1000);

  await openDmWith(pageA, userB);
  await pageA.getByLabel('Message background').click();

  await upload(pageA, '/tmp/bg-warm.jpg');
  let warm = await backgroundState(pageA);
  check('an uploaded image becomes the conversation background', warm.kind === 'image' && warm.image.includes('http'), warm.kind);
  check('the image covers the area without stretching', warm.size === 'cover', warm.size);
  check('the stored URL is a signed URL, not a public one', Boolean(signedPath(warm.image)), warm.image.slice(0, 60));
  await pageA.screenshot({ path: `${OUT}/upload-warm-ambient.jpg`, type: 'jpeg', quality: 76 });

  const warmToken = new URL(warm.image.match(/url\("([^"]+)"\)/)[1]).searchParams.get('token');
  await pageA.reload({ waitUntil: 'domcontentloaded' });
  await pageA.waitForTimeout(2500);
  await dismiss(pageA);
  await openTab(pageA, 'chat');
  await pageA.waitForTimeout(1500);
  let afterReload = await backgroundState(pageA);
  check('the image survives a reload', afterReload.kind === 'image' && afterReload.image.includes('http'), afterReload.kind);
  const reloadToken = afterReload.image ? new URL(afterReload.image.match(/url\("([^"]+)"\)/)[1]).searchParams.get('token') : '';
  check('the signed URL is re-issued on reload', Boolean(reloadToken) && reloadToken !== warmToken, `${warmToken?.slice(0, 8)} -> ${reloadToken?.slice(0, 8)}`);

  // --- cross-device: a second signed-in session sees the same background ---
  const ctxA2 = await browser.newContext();
  const pageA2 = await ctxA2.newPage();
  await pageA2.setViewportSize({ width: 1440, height: 900 });
  await signIn(pageA2, userA, 'login');
  await openTab(pageA2, 'chat');
  await pageA2.waitForTimeout(1200);
  const otherDevice = await backgroundState(pageA2);
  check('the same account on another device restores the image', otherDevice.kind === 'image', otherDevice.kind);

  // --- confidentiality: the other participant gets no background ---------
  await openDmWith(pageB, userA);
  const partner = await backgroundState(pageB);
  check('the other participant does not inherit the image', partner.kind !== 'image', partner.kind);

  // --- the stored object is not readable by the other account ------------
  const path = signedPath(afterReload.image);
  if (path) {
    const asB = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const creds = await pageB.evaluate(async (url) => {
      const raw = window.localStorage.getItem(Object.keys(window.localStorage).find((k) => k.includes('auth-token')) ?? '');
      return raw ? JSON.parse(raw) : null;
    }, env.VITE_SUPABASE_URL);
    if (creds?.access_token && creds?.refresh_token) {
      await asB.auth.setSession({ access_token: creds.access_token, refresh_token: creds.refresh_token });
      const denied = await asB.storage.from('geegle-chat-backgrounds').createSignedUrl(path, 60);
      check('the other account cannot sign a URL for the stored image', Boolean(denied.error), denied.error?.message ?? 'signed for another account');
    } else {
      check('the other account cannot sign a URL for the stored image', false, 'no session available to test');
    }
  } else {
    check('the other account cannot sign a URL for the stored image', false, 'no storage path found');
  }

  // --- a second image derives a different ambient palette ----------------
  await openTab(pageA, 'chat');
  await pageA.waitForTimeout(800);
  await pageA.getByLabel('Message background').click();
  await upload(pageA, '/tmp/bg-cool.jpg');
  const cool = await backgroundState(pageA);
  check('replacing the image keeps an image background', cool.kind === 'image');
  check(
    'a different image produces a different ambient palette',
    warm.ambient.join('|') !== cool.ambient.join('|'),
    `${warm.ambient.length} vs ${cool.ambient.length} layers`,
  );
  check('the ambient layer is blurred, not a hard edge', /blur/.test(cool.ambientBlur), cool.ambientBlur || 'none');
  await pageA.screenshot({ path: `${OUT}/upload-cool-ambient.jpg`, type: 'jpeg', quality: 76 });

  // --- ambient off keeps the image ---------------------------------------
  await openTab(pageA, 'settings');
  await pageA.getByRole('tab', { name: 'Theme', exact: true }).click();
  await pageA.waitForTimeout(500);
  const toggle = pageA.getByRole('switch', { name: /Ambient/i }).first();
  if (await toggle.count()) {
    await toggle.click();
    await pageA.waitForTimeout(600);
    await openTab(pageA, 'chat');
    await pageA.waitForTimeout(900);
    const off = await backgroundState(pageA);
    check('ambient off removes the lighting only', off.ambient.length === 0 && off.kind === 'image', `${off.ambient.length} layers, ${off.kind}`);
    await pageA.screenshot({ path: `${OUT}/upload-ambient-off.jpg`, type: 'jpeg', quality: 76 });
    // Put the preference back so later runs start from the default.
    await openTab(pageA, 'settings');
    await pageA.getByRole('tab', { name: 'Theme', exact: true }).click();
    await pageA.waitForTimeout(400);
    await pageA.getByRole('switch', { name: /Ambient/i }).first().click();
    await pageA.waitForTimeout(400);
    await openTab(pageA, 'chat');
    await pageA.waitForTimeout(600);
  } else {
    check('the ambient toggle is available', false, 'no switch found');
  }

  // --- reset returns the conversation to the default ---------------------
  await pageA.getByLabel('Message background').click();
  await pageA.getByRole('button', { name: 'Reset' }).click();
  await pageA.waitForTimeout(2000);
  const reset = await backgroundState(pageA);
  check('reset returns the conversation to its default background', reset.kind === 'default' || reset.kind === 'none', reset.kind);

  // --- another conversation is untouched ---------------------------------
  await pageA.locator('[data-conversation-kind="public"]').first().click();
  await pageA.waitForTimeout(900);
  const publicChat = await backgroundState(pageA);
  check('another conversation never inherits the image', publicChat.kind === 'none' || publicChat.kind === 'default', publicChat.kind);

  console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL UPLOAD AND AMBIENT CHECKS PASSED');
} finally {
  await browser.close();
}

process.exit(failures ? 1 : 0);
