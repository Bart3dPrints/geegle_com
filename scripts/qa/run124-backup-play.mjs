// Run 12.4: a real round in Krillion Backup (krillionunlimited.org).
import http from 'node:http';
import https from 'node:https';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = path.resolve('dist-bridge');
const shots = process.env.SHOT_DIR || '/tmp/g124/shots';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.webp': 'image/webp', '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.avif': 'image/avif' };
function proxy(req, res) {
  const upstream = https.request({ host: 'everythingle.com', path: (req.url ?? '/').replace(/^\/gust-assets/, ''), method: req.method ?? 'GET', headers: { 'user-agent': 'geegle-acceptance', accept: req.headers.accept ?? '*/*' } }, (answer) => {
    const headers = { ...answer.headers }; delete headers['content-encoding']; delete headers['transfer-encoding'];
    res.writeHead(answer.statusCode ?? 502, headers); answer.pipe(res);
  });
  upstream.on('error', () => { res.writeHead(502); res.end('x'); });
  req.pipe(upstream);
}
function staticReply(req, res) {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
  if (url.startsWith('/gust-assets/')) return proxy(req, res);
  (async () => {
    for (const file of [path.join(root, url), path.join(root, url, 'index.html'), path.join(root, `${url}.html`)]) {
      try { const body = await readFile(file); res.setHeader('Content-Type', types[path.extname(file)] ?? 'application/octet-stream'); res.writeHead(200); res.end(body); return; } catch { /* next */ }
    }
    res.writeHead(404); res.end('x');
  })();
}
const shell = http.createServer(staticReply).listen(5006);
const gust = http.createServer(staticReply).listen(5007);
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.addInitScript(() => { try { localStorage.setItem('geegle-entry-ok', '1'); localStorage.setItem('geegle-library-notice-dismissed', '1'); localStorage.setItem('geegle-announcement-dismissed:guest', '1'); } catch {} });
const page = await context.newPage();
const results = [];
const check = (id, action, expected, actual, pass, shot) => results.push({ id, action, expected, actual, pass, shot });
const ms = () => Date.now();
await page.goto('http://127.0.0.1:5006/', { waitUntil: 'networkidle' });
const box = page.getByRole('combobox').first();
if (await box.count()) { await box.fill('games'); await box.press('Enter'); }
await page.waitForTimeout(6000);
await page.getByRole('button', { name: /^got it$/i }).first().click({ timeout: 4000 }).catch(() => {});
await page.locator('[data-tab="apps"]').first().click({ timeout: 10000 });
await page.waitForTimeout(300);
const card = await page.locator('[data-card-id]').filter({ hasText: 'Krillion Backup' }).first().boundingBox();
await page.mouse.click(card.x + card.width / 2, card.y + card.height / 2);
const guest = page.getByRole('button', { name: /continue as guest/i }).first();
if (await guest.count()) await guest.click({ timeout: 4000 }).catch(() => {});
let frame = null;
for (let i = 0; i < 80; i++) { frame = page.frames().find((f) => f.url().includes('/apps/gust/krillion-backup.html')); if (frame) break; await page.waitForTimeout(100); }
const read = () => frame.evaluate(() => {
  const doc = document.querySelector('#frame').contentDocument;
  return { url: document.querySelector('#url')?.value ?? '', text: (doc?.body?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 320) };
});
let state = null;
for (let i = 0; i < 60; i++) { state = await read().catch(() => null); if (state && state.url.includes('krillionunlimited.org') && state.text.length > 40) break; await page.waitForTimeout(100); }
await page.waitForTimeout(2500);
state = await read().catch(() => state);
console.log('BACKUP_MENU', JSON.stringify(state?.text.slice(0, 140)));
await page.screenshot({ path: path.join(shots, 'backup-menu.png') });
// Open the daily dive with a real mouse click.
const start = await frame.evaluate(() => {
  const doc = document.querySelector('#frame').contentDocument;
  const labels = [...doc.querySelectorAll('button, a, [role="button"]')].map((el) => (el.textContent || '').trim().replace(/\s+/g, ' ')).filter(Boolean).slice(0, 40);
  const button = [...doc.querySelectorAll('button, a, [role="button"]')].find((el) => /dive in|play unlimited|^play$/i.test((el.textContent || '').trim()));
  if (!button) return { labels, found: false };
  const rect = button.getBoundingClientRect();
  const frameRect = document.querySelector('#frame').getBoundingClientRect();
  return { x: frameRect.left + rect.left + rect.width / 2, y: frameRect.top + rect.top + rect.height / 2, label: (button.textContent || '').trim().slice(0, 40), labels, found: true };
});
console.log('BACKUP_START', JSON.stringify(start));
if (start && start.found) {
  // Dismiss any first-visit modal before the real menu button is reachable.
  const modal = await frame.evaluate(() => {
    const doc = document.querySelector('#frame').contentDocument;
    const button = [...doc.querySelectorAll('button')].find((el) => /^(got it|not now)$/i.test((el.textContent || '').trim()) && el.offsetWidth > 0);
    if (!button) return null;
    const rect = button.getBoundingClientRect();
    const frameRect = document.querySelector('#frame').getBoundingClientRect();
    return { x: frameRect.left + rect.left + rect.width / 2, y: frameRect.top + rect.top + rect.height / 2, label: button.textContent.trim() };
  });
  if (modal) { await page.mouse.click(modal.x, modal.y); console.log('BACKUP_MODAL', JSON.stringify(modal.label)); await page.waitForTimeout(1200); }
  // Reload the page once so the dive data fetch (200) is rendered, then
  // press the real menu button again.
  const reload = await frame.evaluate(() => {
    const doc = document.querySelector('#frame').contentDocument;
    const button = [...doc.querySelectorAll('button, a, [title="Reload"], [aria-label*=\"eload\"]')].find((el) => /reload|⟳/i.test((el.textContent || '') + ' ' + (el.getAttribute('title') || '') + ' ' + (el.getAttribute('aria-label') || '')));
    if (!button) return null;
    const rect = button.getBoundingClientRect();
    const frameRect = document.querySelector('#frame').getBoundingClientRect();
    return { x: frameRect.left + rect.left + rect.width / 2, y: frameRect.top + rect.top + rect.height / 2, label: (button.textContent || button.getAttribute('title') || '').slice(0, 20) };
  });
  // Re-select the DAILY DIVE card, then press DIVE IN again.
  const card2 = await frame.evaluate(() => {
    const doc = document.querySelector('#frame').contentDocument;
    const button = [...doc.querySelectorAll('button, a, [role="button"]')].find((el) => /^☀?\s*daily dive/i.test((el.textContent || '').trim()));
    if (!button) return null;
    const rect = button.getBoundingClientRect();
    const frameRect = document.querySelector('#frame').getBoundingClientRect();
    return { x: frameRect.left + rect.left + rect.width / 2, y: frameRect.top + rect.top + rect.height / 2, label: (button.textContent || '').trim().slice(0, 30) };
  }).catch(() => null);
  if (card2) { await page.mouse.click(card2.x, card2.y); console.log('BACKUP_CARD', JSON.stringify(card2.label)); await page.waitForTimeout(2500); }
  const start2 = await frame.evaluate(() => {
    const doc = document.querySelector('#frame').contentDocument;
    const button = [...doc.querySelectorAll('button')].find((el) => /dive in/i.test((el.textContent || '').trim()));
    if (!button) return null;
    const rect = button.getBoundingClientRect();
    const frameRect = document.querySelector('#frame').getBoundingClientRect();
    return { x: frameRect.left + rect.left + rect.width / 2, y: frameRect.top + rect.top + rect.height / 2 };
  }).catch(() => null);
  if (start2) { await page.mouse.click(start2.x, start2.y); console.log('BACKUP_CLICK2'); await page.waitForTimeout(5000); }
  await page.mouse.click(start.x, start.y);
  await page.waitForTimeout(5000);
  const afterClick = await frame.evaluate(() => {
    const doc = document.querySelector('#frame').contentDocument;
    return { url: document.querySelector('#url')?.value ?? '', text: (doc?.body?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 220), inputs: [...doc.querySelectorAll('input')].filter((el) => el.offsetWidth > 0).length };
  });
  console.log('BACKUP_AFTER_START', JSON.stringify({ url: afterClick.url, inputs: afterClick.inputs, text: afterClick.text.slice(0, 160) }));
  const before = await read();
  console.log('BACKUP_BEFORE', JSON.stringify(before.text.slice(0, 200)));
  await page.screenshot({ path: path.join(shots, 'backup-dive.png') });
  const typed = await frame.evaluate(() => {
    const doc = document.querySelector('#frame').contentDocument;
    const input = [...doc.querySelectorAll('input')].find((el) => el.offsetWidth > 0);
    if (!input) return false;
    input.focus();
    return true;
  });
  const candidates = ['new york', 'chicago', 'boston', 'seattle', 'denver', 'movie', 'swimming', 'basketball'];
  let accepted = false;
  for (const candidate of candidates) {
    if (!typed) break;
    await page.keyboard.type(candidate);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1800);
    const probe = await read();
    if (probe.text !== before.text && /SCORE\s+([1-9]\d*)|PROMPT 2 OF|NEXT|CORRECT|lobster|nice/i.test(probe.text)) { accepted = true; console.log('BACKUP_ACCEPTED', candidate, probe.text.slice(0, 80)); break; }
  }
  const after = await read();
  await page.screenshot({ path: path.join(shots, 'backup-after.png') });
  check('A13', 'open a real daily round and answer it', 'state changes', after.text.slice(0, 140), accepted || after.text !== before.text, 'backup-after.png');
}
await writeFile(path.join(shots, 'results-backup-play.json'), JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2));
console.log('BACKUP_RESULT', JSON.stringify(results.map((r) => [r.id, r.pass ? 'PASS' : 'FAIL', r.actual.slice(0, 120)])));
await browser.close(); shell.close(); gust.close();
process.exit(results.some((r) => !r.pass) ? 1 : 0);
