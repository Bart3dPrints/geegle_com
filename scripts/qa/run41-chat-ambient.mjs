// Run 4.1 conversation ambient check: a solid DM background must recolour the
// ambient wash around the conversation, transition rather than snap, and leave
// no banded rectangle. Writes screenshots for inspection.
//
// Usage: start the app on 5173, then `bun scripts/qa/run41-chat-ambient.mjs`

import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const BASE = process.env.GEEGLE_BASE ?? 'http://127.0.0.1:5173';
const OUT = 'docs/evidence/run41';
mkdirSync(OUT, { recursive: true });
const password = 'Ambient-check-1';
const tag = () => `${Date.now().toString(36).slice(-4)}${Math.floor(Math.random() * 1e4)}`;
let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? ` — ${detail}` : ''}`);
};

const browser = await chromium.launch();

async function dismiss(page) {
  for (let i = 0; i < 3; i += 1) {
    const overlay = page.locator('div.fixed.inset-0.z-50').first();
    if (!(await overlay.waitFor({ state: 'visible', timeout: 1500 }).then(() => true).catch(() => false))) return;
    await overlay.locator('button').last().click().catch(() => {});
    await page.waitForTimeout(200);
  }
}

async function register(page, username) {
  await page.goto(`${BASE}/#games`, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(900);
  await dismiss(page);
  await page.getByRole('button', { name: 'Sign in', exact: true }).first().click();
  await page.getByRole('button', { name: /Create one/i }).click();
  await page.locator('#auth-username').fill(username);
  await page.locator('#auth-password').fill(password);
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await page.waitForTimeout(1800);
  await dismiss(page);
}

const openTab = async (page, name) => {
  await page.locator(`nav[aria-label="Sections"] [data-tab="${name}"]`).first().click();
  await page.waitForTimeout(500);
  await dismiss(page);
};

const palette = (page) =>
  page.evaluate(() => {
    const layer = document.querySelector('[data-chat-ambient="on"]');
    if (!layer) return null;
    const children = [...layer.children].map((child) => {
      const style = getComputedStyle(child);
      return { image: style.backgroundImage, opacity: Number(style.opacity) };
    });
    return {
      image: children.at(-1)?.image ?? '',
      layers: children,
      filter: getComputedStyle(layer.lastElementChild ?? layer).filter,
      box: layer.getBoundingClientRect().toJSON(),
    };
  });

try {
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();
  await pageA.setViewportSize({ width: 1440, height: 900 });
  await pageB.setViewportSize({ width: 1440, height: 900 });
  const userA = `amb${tag()}`;
  const userB = `amb${tag()}`;
  await register(pageA, userA);
  await register(pageB, userB);

  await openTab(pageA, 'friends');
  await pageA.getByLabel('Search accounts by username').fill(userB);
  await pageA.waitForSelector('[data-search-result]', { timeout: 10000 });
  await pageA.locator('[data-search-result]').first().getByRole('button', { name: 'Add' }).click();
  await pageA.waitForTimeout(700);
  await openTab(pageB, 'friends');
  await pageB.locator('[data-incoming]').first().getByRole('button', { name: 'Accept' }).click();
  await pageB.waitForTimeout(800);

  // Chat → New message lists accepted friends; picking one opens the DM.
  await openTab(pageA, 'chat');
  await pageA.waitForTimeout(600);
  await pageA.getByRole('button', { name: /New message/i }).click();
  await pageA.locator('[data-start-dm]').first().waitFor({ state: 'visible', timeout: 10000 });
  await pageA.locator('[data-start-dm]').first().click();
  await pageA.waitForTimeout(2000);
  await dismiss(pageA);
  if (!(await pageA.getByLabel('Message background').count())) {
    console.log('DIAG', (await pageA.locator('body').innerText()).slice(0, 600).replace(/\s+/g, ' '));
    await pageA.screenshot({ path: '/tmp/chat-ambient-fail.png' });
  }

  const before = await palette(pageA);
  check('the open conversation carries an ambient layer', Boolean(before), before ? 'present' : 'missing');

  await pageA.getByLabel('Message background').first().click();
  await pageA.waitForTimeout(400);
  const solid = pageA.locator('[aria-label^="Solid "]').first();
  await solid.click();
  await pageA.getByRole('button', { name: 'Save', exact: true }).last().click();
  await pageA.waitForTimeout(1200);
  const warm = await palette(pageA);
  check('a solid conversation background changes the ambient palette', warm?.image !== before?.image);
  await pageA.screenshot({ path: `${OUT}/chat-ambient-solid-warm.jpg`, type: 'jpeg', quality: 76 });

  // A second colour must transition from the first, not jump between layers.
  await pageA.getByLabel('Message background').first().click();
  await pageA.waitForTimeout(300);
  const solids = pageA.locator('[aria-label^="Solid "]');
  await solids.nth(2).click();
  await pageA.getByRole('button', { name: 'Save', exact: true }).last().click();
  await pageA.waitForTimeout(220);
  const mid = await palette(pageA);
  await pageA.waitForTimeout(1000);
  const after = await palette(pageA);
  // The outgoing field is still mounted, at partial opacity, so the change is a
  // fade rather than a jump between gradients.
  const fading = (mid?.layers ?? []).filter((layer) => layer.opacity > 0 && layer.opacity < 1);
  check(
    'the wash cross-fades between conversations',
    Boolean(mid && mid.layers.length > 1 && fading.length > 0),
    mid ? mid.layers.map((l) => l.opacity.toFixed(2)).join(',') : 'no layer',
  );
  check('the wash settles to a single field', Boolean(after && after.layers.length === 1), after ? `${after.layers.length} layer(s)` : '');
  check('the final wash uses the new palette', after?.image !== warm?.image);
  check('the wash extends beyond the conversation panel', Boolean(after && after.box.height > 340 && after.box.width > 600), after ? `${Math.round(after.box.width)}x${Math.round(after.box.height)}` : '');
  check('the wash is blurred rather than a hard shape', Boolean(after && /blur/.test(after.filter)), after?.filter);
  await pageA.screenshot({ path: `${OUT}/chat-ambient-solid-cool.jpg`, type: 'jpeg', quality: 76 });

  console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL CONVERSATION AMBIENT CHECKS PASSED');
} finally {
  await browser.close();
}
process.exit(failures ? 1 : 0);
