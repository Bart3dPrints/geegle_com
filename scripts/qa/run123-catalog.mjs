// Verify the catalog: GUST Browser is exactly one Proxies card, not an app.
import { chromium } from '@playwright/test';

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.addInitScript(() => { try { localStorage.setItem('geegle-entry-ok', '1'); localStorage.setItem('geegle-library-notice-dismissed', '1'); localStorage.setItem('geegle-announcement-dismissed:guest', '1'); } catch {} });
const page = await context.newPage();
await page.goto('http://127.0.0.1:5199/', { waitUntil: 'networkidle' });
const box = page.getByRole('combobox').first();
if (await box.count()) { await box.fill('games'); await box.press('Enter'); }
await page.waitForTimeout(6000);
await page.getByRole('button', { name: /^got it$/i }).first().click({ timeout: 4000 }).catch(() => {});
await page.waitForTimeout(1500);

await page.locator('[data-tab="apps"]').first().click({ timeout: 10000 });
await page.waitForTimeout(800);
const apps = await page.evaluate(() => {
  const cards = [...document.querySelectorAll('.card')];
  return {
    cards: cards.length,
    gustCards: cards.filter((card) => /GUST Browser/.test(card.textContent ?? '')).length,
    gustMentions: (document.body.innerText.match(/GUST Browser/g) ?? []).length,
    hasEverythingle: /Everythingle/.test(document.body.innerText),
    hasKrillionBackup: /Krillion Backup/.test(document.body.innerText),
  };
});
console.log('APPS', JSON.stringify(apps));
await page.screenshot({ path: '/tmp/g123/apps.png' });

await page.locator('[data-tab="proxies"]').first().click({ timeout: 10000 });
await page.waitForTimeout(1500);
const proxies = await page.evaluate(() => {
  const cards = [...document.querySelectorAll('.card')];
  const gust = cards.filter((card) => /GUST Browser/.test(card.textContent ?? ''));
  const img = gust[0]?.querySelector('img');
  return {
    cards: cards.length,
    gustCards: gust.length,
    image: img?.getAttribute('src') ?? null,
    imagePainted: Boolean(img && img.complete && img.naturalWidth > 0),
    servers: gust[0] ? [...gust[0].querySelectorAll('option')].map((o) => o.textContent?.trim()) : [],
    names: cards.map((card) => card.querySelector('h3')?.textContent?.trim()).slice(0, 10),
  };
});
console.log('PROXIES', JSON.stringify(proxies));
await page.screenshot({ path: '/tmp/g123/proxies.png' });

const open = page.locator('.card').filter({ hasText: /GUST Browser/ }).getByRole('button', { name: /^open$/i }).first();
await open.click({ timeout: 5000 }).catch((error) => console.log('OPENERR', String(error).slice(0, 120)));
await page.waitForTimeout(1000);
const notice = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 400));
console.log('NOTICE', JSON.stringify(notice));
await page.screenshot({ path: '/tmp/g123/gust-open.png' });
await browser.close();
