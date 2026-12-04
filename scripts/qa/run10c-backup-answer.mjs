// Run 10C — find the real submission gate on the live Krillion Backup dive,
// then submit an accepted answer and record the destination's own response.

import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://127.0.0.1:4174';
const answer = process.argv[3] ?? 'Tashkent';
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
await context.addInitScript(() => {
  localStorage.setItem('geegle-library-notice-dismissed', 'true');
  localStorage.setItem('geegle-account-reminder-off', '1');
});
const page = await context.newPage();
await page.goto(base + '/', { waitUntil: 'load' });
const landing = page.getByRole('combobox', { name: /search the web/i });
const librarySearch = page.getByRole('combobox', { name: /search games, apps and proxies/i });
await Promise.race([landing.waitFor({ timeout: 20000 }), librarySearch.waitFor({ timeout: 20000 })]);
if (await landing.isVisible().catch(() => false)) {
  await landing.fill('games');
  await landing.press('Enter');
}
await librarySearch.waitFor({ timeout: 20000 });
await librarySearch.fill('krillion');
await librarySearch.press('Enter');
await page.locator('[data-card-id="clkrillion-backup"]').first().waitFor({ timeout: 20000 });
await page.locator('[data-card-id="clkrillion-backup"]').getByRole('button').first().click();
await page.waitForTimeout(1200);
const frame = page.frames().find((candidate) => candidate !== page.mainFrame());
await frame.waitForSelector('#startBtn', { timeout: 20000 });
await frame.locator('#startBtn').click({ force: true });
await frame.waitForSelector('#promptBox:not([hidden])', { timeout: 20000 });
console.log('PROMPT', (await frame.locator('#promptBox').innerText()).replace(/\s+/g, ' '));
for (let i = 0; i < 40; i += 1) {
  const state = await frame.evaluate(() => ({
    inputDisabled: Boolean(document.getElementById('answerInput')?.disabled),
    submitDisabled: Boolean(document.getElementById('submitBtn')?.disabled),
    hud: document.getElementById('hudRound')?.textContent ?? '',
    text: (document.body.innerText ?? '').includes('get ready'),
  }));
  if (i % 4 === 0) console.log('STATE', i, JSON.stringify(state));
  if (!state.inputDisabled && !state.submitDisabled) break;
  await page.waitForTimeout(250);
}
const input = frame.locator('#answerInput');
console.log('INPUT_ENABLED', await input.isEnabled());
await input.fill(answer);
await page.waitForTimeout(300);
console.log('SUBMIT_ENABLED_AFTER_FILL', await frame.locator('#submitBtn').isEnabled().catch(() => 'n/a'));
await frame.locator('#submitBtn').click({ force: true });
await page.waitForTimeout(2500);
console.log(JSON.stringify(await frame.evaluate(() => {
  const text = (element) => element ? (element.textContent ?? '').replace(/\s+/g, ' ').trim() : '';
  return {
    feedbackVisible: !document.getElementById('feedbackPanel')?.hidden,
    feedback: text(document.getElementById('feedbackPanel')),
    hudRound: text(document.getElementById('hudRound')),
    hudDepth: text(document.getElementById('hudDepth')),
    body: (document.body.innerText ?? '').replace(/\s+/g, ' ').slice(0, 700),
  };
}), null, 2));
await page.screenshot({ path: 'docs/run10c/apps/backup-answer.png' });
await browser.close();
