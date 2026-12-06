// Run 12.7: honest end-to-end journey timing.
//
// No fixed "wait 6 s" anywhere: every mark is the moment the next real control
// actually responds. Runs with the startup wordmark on (the default) and off,
// then opens official Krillion through Apps and plays one real prompt.
import http from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

async function dismissNotices(page) {
  // One Escape closes the informational notice. Wait for it to leave instead
  // of clicking an exiting node: the old loop hit the fade-out copy twice and
  // inflated the measured entry by about two seconds.
  for (let i = 0; i < 20; i++) {
    const dialog = page.locator('[role="dialog"]').first();
    if (!(await dialog.isVisible().catch(() => false))) return;
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
  }
}


/** Rendered text without script/style payloads (textContent alone can match hidden code). */
function visibleText(frame) {
  return frame.locator('body').evaluate((el) => {
    const copy = el.cloneNode(true);
    copy.querySelectorAll('script, style, noscript').forEach((node) => node.remove());
    return copy.textContent ?? '';
  });
}

const root = path.resolve('dist-bridge');
const evidence = path.join('docs/final-repair/evidence/run127');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.webp': 'image/webp', '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.avif': 'image/avif' };
function staticReply(req, res) {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
  (async () => {
    for (const file of [path.join(root, url), path.join(root, url, 'index.html'), path.join(root, `${url}.html`)]) {
      try { const body = await readFile(file); res.setHeader('Content-Type', types[path.extname(file)] ?? 'application/octet-stream'); res.writeHead(200); res.end(body); return; } catch { /* next */ }
    }
    res.writeHead(404); res.end('x');
  })();
}
const server = http.createServer(staticReply).listen(5006);
const browser = await chromium.launch({ headless: true });
await mkdir(evidence, { recursive: true });

async function run(label, startupAnimation) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
  await context.addInitScript(({ animation }) => {
    try {
      localStorage.setItem('geegle-entry-ok', '1');
      localStorage.setItem('geegle-account-reminder-off', '1');
      localStorage.setItem('geegle-announcement-dismissed:guest', '1');
      sessionStorage.setItem('geegle-account-reminder-dismissed', '1');
      if (!animation) localStorage.setItem('geegle-startup-animation', 'false');
    } catch { /* ignore */ }
  }, { animation: startupAnimation });
  const page = await context.newPage();
  const t0 = Date.now();
  const marks = {};
  const mark = (name) => { marks[name] = Date.now() - t0; };
  await page.goto('http://127.0.0.1:5006/', { waitUntil: 'domcontentloaded' });
  mark('domcontentloaded');
  const search = page.getByRole('combobox').first();
  await search.waitFor({ state: 'visible', timeout: 20000 });
  mark('landing-ready');
  await search.fill('games');
  await search.press('Enter');
  const appsTab = page.locator('[data-tab="apps"]').first();
  await appsTab.waitFor({ state: 'visible', timeout: 20000 });
  await dismissNotices(page);
  await appsTab.click({ timeout: 20000 });
  mark('library-interactive');
  await dismissNotices(page);
  const card = page.locator('[data-card-id]').filter({ hasText: 'Krillion' }).filter({ hasNotText: 'Backup' }).first();
  await card.waitFor({ state: 'visible', timeout: 15000 });
  mark('apps-card-visible');
  await card.getByRole('button', { name: /open krillion/i }).click();
  let game = null;
  for (let i = 0; i < 400; i++) {
    game = page.frames().find((f) => f.url().includes('krillion.cc/embed'));
    if (game) break;
    await page.waitForTimeout(25);
  }
  const openedMs = Date.now() - t0;
  let text = '';
  for (let i = 0; i < 400; i++) {
    text = game ? await visibleText(game).catch(() => '') : '';
    if (/BEGIN DESCENT/i.test(text)) break;
    await page.waitForTimeout(25);
  }
  mark('krillion-interface');
  // Press BEGIN DESCENT as soon as it responds. SSR paints the label before
  // React is listening, so retry until the official game starts its dive.
  for (let i = 0; i < 40 && game; i++) {
    await game.locator('button', { hasText: /BEGIN DESCENT/i }).first().click({ timeout: 1000 }).catch(() => {});
    text = await visibleText(game).catch(() => '');
    if (/PROMPT\s+1 OF 7/i.test(text)) break;
    await page.waitForTimeout(150);
  }
  mark('prompt-1');
  let enabled = false;
  let verdict = '';
  let value = '';
  const input = game ? game.locator('input').first() : null;
  for (let i = 0; i < 100 && input; i++) {
    enabled = await input.isVisible().catch(() => false) && await input.isEditable().catch(() => false);
    if (enabled) break;
    await page.waitForTimeout(50);
  }
  if (enabled && input) {
    await input.fill('pizza');
    value = await input.inputValue();
    await input.press('Enter');
    for (let i = 0; i < 100; i++) {
      verdict = await visibleText(game).catch(() => '');
      if (/no echo|try again|\+\d+\s*PTS|PROMPT\s+2 OF 7|NOTHING LANDED/i.test(verdict)) break;
      await page.waitForTimeout(50);
    }
  }
  mark('verdict');
  const playing = /PROMPT\s+1 OF 7/i.test(text);
  const answered = enabled && value === 'pizza' && /no echo|try again|\+\d+\s*PTS|PROMPT\s+2 OF 7|NOTHING LANDED/i.test(verdict);
  const nav = await page.evaluate(() => {
    const n = performance.getEntriesByType('navigation')[0];
    const paint = performance.getEntriesByType('paint').map((p) => [p.name, Math.round(p.startTime)]);
    return n ? { response: Math.round(n.responseEnd), dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd), paint } : null;
  });
  await page.screenshot({ path: path.join(evidence, `journey-${label}.png`) });
  await context.close();
  return { label, startupAnimation, marks, openedMs, playing, answered, verdict: (verdict.replace(/\s+/g, ' ').match(/(?:no echo|try again|\+\d+\s*PTS|NOTHING LANDED)[^.]{0,80}/i)?.[0] ?? verdict.replace(/\s+/g, ' ').slice(0, 160)), nav };
}

const results = [];
results.push(await run('animation-on', true));
results.push(await run('animation-off', false));
await writeFile(path.join(evidence, 'journey.json'), JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2));
for (const r of results) console.log('JOURNEY', r.label, JSON.stringify(r.marks), 'playing', r.playing, 'answered', r.answered, JSON.stringify(r.verdict));
await browser.close(); server.close();
process.exit(results.every((r) => r.playing && r.answered) ? 0 : 1);
