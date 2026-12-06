// One-off: the bundled GUST notice still lets the page through.
import { chromium } from '@playwright/test';

const base = process.argv[2] ?? 'http://127.0.0.1:5001';
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.addInitScript(() => {
  try {
    localStorage.setItem('geegle-entry-ok', '1');
    localStorage.setItem('geegle-library-notice-dismissed', '1');
    localStorage.setItem('geegle-announcement-dismissed:guest', '1');
  } catch { /* blocked */ }
});
const page = await context.newPage();
await page.goto(base + '/', { waitUntil: 'networkidle' });
await page.waitForTimeout(400);
const field = page.getByRole('combobox', { name: /search the web/i }).first();
if (await field.count()) {
  await field.fill('games');
  await field.press('Enter');
}
await page.waitForFunction(() => !document.querySelector('main')?.classList.contains('invisible'), null, { timeout: 30_000 });
await page.getByRole('button', { name: /^got it$/i }).first().click({ timeout: 5_000 }).catch(() => undefined);
await page.locator('[data-tab="apps"]').first().click({ timeout: 10_000 });
await page.waitForTimeout(400);
await page.locator('[data-card-id]').filter({ hasText: 'Everythingle' }).first().click();
const guest = page.getByRole('button', { name: /continue as guest/i }).first();
if (await guest.count()) await guest.click({ timeout: 5_000 }).catch(() => undefined);
const started = Date.now();
await page.waitForSelector('[data-frame-kind="needs-own-origin"]', { timeout: 20_000 });
const notice = await page.evaluate(() => ({
  ms: 0,
  text: (document.querySelector('[data-external-player]')?.textContent ?? '').replace(/\s+/g, ' ').slice(0, 200),
  frames: document.querySelectorAll('iframe').length,
  buttons: [...document.querySelectorAll('[data-external-player] button')].map((node) => (node.textContent ?? '').trim()),
}));
console.log('NOTICE', Date.now() - started, JSON.stringify(notice));
await page.getByRole('button', { name: /try anyway/i }).first().click({ timeout: 5_000 });
await page.waitForTimeout(3000);
const mounted = await page.evaluate(() => {
  const frame = document.querySelector('iframe');
  return {
    frames: document.querySelectorAll('iframe').length,
    src: frame?.getAttribute('src') ?? null,
    sandbox: frame?.getAttribute('sandbox') ?? null,
    kind: document.querySelector('[data-external-player]')?.getAttribute('data-frame-kind') ?? null,
    noticeGone: !document.querySelector('[data-frame-kind="needs-own-origin"]'),
  };
});
console.log('MOUNTED', JSON.stringify(mounted));
const inner = page.frames().find((candidate) => /\/apps\/gust\//.test(candidate.url()));
if (inner) {
  await page.waitForTimeout(4000);
  console.log('FRAME', JSON.stringify(await inner.evaluate(() => ({
    coi: window.crossOriginIsolated,
    overlay: document.getElementById('overlayText')?.textContent,
    text: (document.body.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 100),
  })).catch((error) => String(error).slice(0, 160))));
}
await page.screenshot({ path: '/tmp/geegle-run12/notice-try-anyway.png' });
await browser.close();
