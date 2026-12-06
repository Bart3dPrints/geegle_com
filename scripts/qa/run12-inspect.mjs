// One-off inspector: what happens inside the GUST app frame, step by step.
import { chromium } from '@playwright/test';

const base = process.argv[2] ?? 'http://127.0.0.1:5173';
const name = process.argv[3] ?? 'Everythingle';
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
const log = [];
page.on('pageerror', (error) => log.push(`PAGEERROR ${String(error).slice(0, 220)}`));
page.on('console', (message) => {
  if (message.type() === 'error' || message.type() === 'warning') log.push(`${message.type().toUpperCase()} ${message.text().slice(0, 220)}`);
});
page.on('websocket', (socket) => log.push(`WS OPEN ${socket.url().slice(0, 90)}`));
page.on('requestfailed', (request) => log.push(`REQFAIL ${request.url().slice(0, 90)} ${request.failure()?.errorText}`));
await page.goto(base + '/', { waitUntil: 'networkidle' });
const field = page.getByRole('combobox', { name: /search the web/i });
await field.fill('games');
await field.press('Enter');
await page.waitForFunction(() => !document.querySelector('main')?.classList.contains('invisible'), null, { timeout: 30_000 });
await page.getByRole('button', { name: /^got it$/i }).first().click({ timeout: 5_000 }).catch(() => undefined);
await page.locator('[data-tab="apps"]').first().click({ timeout: 10_000 });
await page.waitForTimeout(500);
await page.locator('[data-card-id]').filter({ hasText: name }).first().click();
const guest = page.getByRole('button', { name: /continue as guest/i }).first();
if (await guest.count()) await guest.click({ timeout: 5_000 }).catch(() => undefined);
const started = Date.now();
let printed = 0;
for (let second = 0; second < 40; second += 1) {
  await page.waitForTimeout(1000);
  const frame = page.frames().find((candidate) => /\/apps\/gust\//.test(candidate.url()));
  if (!frame) continue;
  const state = await frame.evaluate(() => {
    const text = (document.body.innerText ?? '').replace(/\s+/g, ' ').trim();
    return {
      url: location.href.slice(0, 60),
      coi: window.crossOriginIsolated,
      sab: typeof SharedArrayBuffer,
      origin: location.origin,
      overlay: document.getElementById('overlayText')?.textContent,
      overlayClass: document.getElementById('overlay')?.className ?? null,
      launch: document.getElementById('gust-launch-overlay')?.textContent?.replace(/\s+/g, ' ').slice(0, 70) ?? null,
      inner: document.getElementById('frame')?.getAttribute('src')?.slice(0, 40) ?? null,
      sample: text.slice(0, 80),
    };
  }).catch((error) => ({ error: String(error).slice(0, 180) }));
  console.log(`${Date.now() - started}ms`, JSON.stringify(state));
  printed += 1;
  if (state.launch === null && state.overlayClass?.includes('hidden')) {
    const inner = page.frames().find((candidate) => candidate.url().startsWith('blob:'));
    if (inner) {
      await page.waitForTimeout(2500);
      const destination = await inner.evaluate(() => ({
        url: location.href.slice(0, 80),
        coi: window.crossOriginIsolated,
        text: (document.body.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 260),
        buttons: document.querySelectorAll('button, [role=button], a').length,
      })).catch((error) => ({ error: String(error).slice(0, 180) }));
      console.log('DESTINATION', JSON.stringify(destination));
    }
    break;
  }
  if (printed > 20) break;
}
console.log('LOG', JSON.stringify(log.slice(0, 30), null, 1));
await page.screenshot({ path: `/tmp/geegle-run12/gust-${name.replace(/\W+/g, '').toLowerCase()}.png` });
await browser.close();
