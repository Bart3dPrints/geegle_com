// Geegle Run 12.4 acceptance: real catalogue clicks, real game pages and a
// real Krillion answer, with structured results and screenshots.
import http from 'node:http';
import https from 'node:https';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = path.resolve('dist-bridge');
const shots = process.env.SHOT_DIR || '/tmp/g124/shots';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.webp': 'image/webp', '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.avif': 'image/avif' };
function proxy(req, res) {
  const host = (req.headers['x-target-host'] || 'everythingle.com');
  const upstream = https.request({ host, path: (req.url ?? '/').replace(/^\/gust-assets/, ''), method: req.method ?? 'GET', headers: { 'user-agent': 'geegle-acceptance', accept: req.headers.accept ?? '*/*' } }, (answer) => {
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
await context.addInitScript(() => { try { localStorage.setItem('geegle-entry-ok', '1'); localStorage.setItem('geegle-library-notice-dismissed', '1'); localStorage.setItem('geegle-announcement-dismissed:guest', '1'); localStorage.setItem('geegle-account-reminder-off', '1'); sessionStorage.setItem('geegle-account-reminder-dismissed', '1'); } catch {} });
const page = await context.newPage();
const results = [];
const check = (id, game, action, expected, actual, pass, shot) => results.push({ id, game, action, expected, actual, pass, shot });
const ms = () => Date.now();
async function dismissDialogs() {
  for (let i = 0, quiet = 0; i < 30 && quiet < 8; i++) {
    const dialog = page.locator('[role="dialog"]').first();
    if (await dialog.isVisible().catch(() => false)) {
      const guest = dialog.getByRole('button', { name: /continue as guest/i }).first();
      if (await guest.isVisible().catch(() => false)) await guest.click({ timeout: 2000 }).catch(() => {});
      else await page.keyboard.press('Escape');
      quiet = 0;
      await page.waitForTimeout(200);
    } else {
      quiet += 1;
      await page.waitForTimeout(100);
    }
  }
}
const t0 = ms();
await page.goto('http://127.0.0.1:5006/', { waitUntil: 'domcontentloaded' });
const box = page.getByRole('combobox').first();
if (await box.count()) { await box.fill('games'); await box.press('Enter'); }
const appsTab = page.locator('[data-tab="apps"]').first();
await appsTab.waitFor({ state: 'visible', timeout: 15000 });
// Dismiss the informational notice when it is actually there instead of
// sleeping six seconds. The old fixed wait was not app latency; it inflated
// the recorded library entry to 7.4 s (see RUN127.md).
for (let i = 0, quiet = 0; i < 20 && quiet < 6; i++) {
  const dialog = page.locator('[role="dialog"]').first();
  if (await dialog.isVisible().catch(() => false)) {
    await page.keyboard.press('Escape');
    quiet = 0;
    await page.waitForTimeout(200);
  } else {
    quiet += 1;
    await page.waitForTimeout(100);
  }
}
const libraryMs = ms() - t0;
await appsTab.click({ timeout: 10000 });
await page.waitForTimeout(400);
await dismissDialogs();
await page.locator('[data-card-id]').filter({ hasText: 'Everythingle' }).first().click();
const guest = page.getByRole('button', { name: /continue as guest/i }).first();
if (await guest.count()) await guest.click({ timeout: 4000 }).catch(() => {});
const appMs = ms() - t0;
const shellFrame = await (async () => {
  for (let i = 0; i < 30; i++) {
    const frame = page.frames().find((f) => f.url().includes('/apps/gust/everythingle.html'));
    if (frame) return frame;
    await page.waitForTimeout(500);
  }
  return null;
})();
if (!shellFrame) { console.error('no shell frame'); process.exit(2); }
let catalogue = { tiles: 0 };
let catalogueMs = null;
for (let i = 0; i < 240; i++) {
  catalogue = await shellFrame.evaluate(() => ({ tiles: document.querySelector('#frame').contentDocument?.querySelectorAll('a.tile').length ?? 0 })).catch(() => ({ tiles: 0 }));
  if (catalogue.tiles > 50) { catalogueMs = ms() - t0; break; }
  await page.waitForTimeout(50);
}
await page.screenshot({ path: path.join(shots, 'everythingle-grid.png') });
check('A01', 'Everythingle', 'open from Geegle Apps', 'catalogue renders', `${catalogue.tiles} tiles`, catalogue.tiles > 50, 'everythingle-grid.png');
check('P1', 'Everythingle', 'catalogue ready after player shown', 'measured catalogue usability', `${catalogueMs} ms from navigation start (library ${libraryMs} ms, app card ${appMs} ms; catalogue ${catalogueMs - appMs} ms after the card click)`, catalogue.tiles > 50, '');
const getFrameState = () => shellFrame.evaluate(() => {
  const frame = document.querySelector('#frame');
  const doc = frame?.contentDocument ?? null;
  const view = doc?.defaultView ?? null;
  const body = doc?.body ?? null;
  const visible = (el) => {
    if (!el || !view) return false;
    const style = view.getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0' && rect.width > 0 && rect.height > 0;
  };
  return {
    url: document.querySelector('#url')?.value ?? '',
    src: (() => { try { return frame?.src ?? ''; } catch { return ''; } })(),
    title: doc?.title ?? '',
    readyState: doc?.readyState ?? '',
    text: (body?.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 200),
    controls: body ? [...body.querySelectorAll('button, input, textarea, select, canvas, video, [role="button"], [role="listbox"]')].filter(visible).length : 0,
    href: doc?.location?.href ?? '',
  };
});
// Cards below the fold must be scrolled to before their click coordinates are
// read; the catalogue uses smooth scrolling, so the position is captured only
// after the scroll settles. Without this, the last card's click landed outside
// the viewport and the launch was recorded as a failure (Run 12.4's Fermi).
const clickCard = async (title) => {
  const found = await shellFrame.evaluate((wanted) => {
    const doc = document.querySelector('#frame').contentDocument;
    const match = [...doc.querySelectorAll('a.tile')].find((a) => (a.textContent || '').toLowerCase().includes(wanted.toLowerCase()));
    if (!match) return false;
    match.scrollIntoView({ block: 'center', behavior: 'instant' });
    return true;
  }, title);
  if (!found) return null;
  await page.waitForTimeout(300);
  const target = await shellFrame.evaluate((wanted) => {
    const frame = document.querySelector('#frame');
    const doc = frame.contentDocument;
    const anchors = [...doc.querySelectorAll('a.tile')];
    const match = anchors.find((a) => (a.textContent || '').toLowerCase().includes(wanted.toLowerCase()));
    if (!match) return null;
    const frameRect = frame.getBoundingClientRect();
    const rect = match.getBoundingClientRect();
    return { x: frameRect.left + rect.left + rect.width / 2, y: frameRect.top + rect.top + rect.height / 2, dest: match.getAttribute('data-gust-href'), beforeSrc: frame.src };
  }, title);
  if (!target) return null;
  await page.mouse.click(target.x, target.y);
  return target;
};
const games = ['Krillion Unlimited', 'Perceptle Unlimited', 'Merrillion', 'Krillion City', 'Extraplot Unlimited', 'Perceptle Extreme', 'Noillirk', 'Wordle', 'Unwordle', 'Fermi'];
// Each game's own title. Run 12.4 compared "title does not contain
// Everythingle", which five game pages never satisfied and which any other
// page could also satisfy; Run 12.5 accepted "some title, some text", which a
// still-mounted previous page also satisfies. Both measured the harness, not
// the game.
const titles = {
  'Krillion Unlimited': /krillion unlimited/i,
  'Perceptle Unlimited': /perceptle unlimited/i,
  Merrillion: /merrillion/i,
  'Krillion City': /krillion city/i,
  'Extraplot Unlimited': /extraplot/i,
  'Perceptle Extreme': /perceptle extreme/i,
  Noillirk: /noillirk/i,
  Wordle: /wordle unlimited/i,
  Unwordle: /unwordle/i,
  Fermi: /fermi/i,
};
for (const game of games) {
  const started = ms();
  const target = await clickCard(game);
  if (!target) { check('A04', game, 'click catalogue card', 'game opens', 'card not found', false, ''); continue; }
  // Readiness is the destination's own new document: the frame's blob source
  // must have changed, the title must name this game, readyState complete, and
  // the page must expose visible controls. The previous document shares the
  // launcher's address bar and would otherwise pass while the new page loads.
  let state = null;
  let ready = false;
  for (let i = 0; i < 200; i++) {
    state = await getFrameState();
    const newDoc = Boolean(target.beforeSrc) && state.src !== target.beforeSrc;
    ready = Boolean(newDoc && state.url === target.dest && titles[game]?.test(state.title) && state.readyState === 'complete' && state.text.length > 30 && state.controls > 0);
    if (ready) break;
    await page.waitForTimeout(50);
  }
  const shot = `game-${game.toLowerCase().replace(/\W+/g, '-')}.png`;
  await page.mouse.move(5, 5);
  await page.screenshot({ path: path.join(shots, shot) });
  const launched = ready;
  const controls = state?.controls ?? 0;
  const textLength = state?.text?.length ?? 0;
  const newDoc = Boolean(target.beforeSrc) && state?.src !== target.beforeSrc;
  check('A04', game, 'click catalogue card', `interactive game page for ${target.dest}`, `${state?.title || '?'} | ${state?.url || '?'} | ${textLength} chars | ${controls} controls | ${ms() - started} ms | new document ${newDoc}`, launched, shot);
  if (game === 'Krillion Unlimited' && launched) {
    const play = await shellFrame.evaluate(() => {
      const doc = document.querySelector('#frame').contentDocument;
      const input = doc.querySelector('input[type="text"], input[type="search"], input:not([type]), textarea');
      if (!input) return { input: false };
      input.focus();
      return { input: true };
    });
    if (play.input) {
      // The game's answer field only runs inside a round: start the descent
      // with a real click on the page's own button, as a player would.
      const begin = await shellFrame.evaluate(() => {
        const doc = document.querySelector('#frame').contentDocument;
        const button = [...doc.querySelectorAll('button, [role="button"], a')].find((el) => /begin descent/i.test(el.textContent || ''));
        if (!button) return null;
        const rect = button.getBoundingClientRect();
        const frameRect = document.querySelector('#frame').getBoundingClientRect();
        return { x: frameRect.left + rect.left + rect.width / 2, y: frameRect.top + rect.top + rect.height / 2 };
      });
      if (begin) { await page.mouse.click(begin.x, begin.y); await page.waitForTimeout(4500); }
      await shellFrame.evaluate(() => {
        const doc = document.querySelector('#frame').contentDocument;
        const input = [...doc.querySelectorAll('input')].find((el) => el.offsetWidth > 0);
        if (input) { input.focus(); input.select(); input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })); }
      });
      await page.keyboard.type('krillion');
      await page.keyboard.press('Enter');
      let verdict = '';
      let advanced = false;
      for (let i = 0; i < 40; i++) {
        const probe = await shellFrame.evaluate(() => {
          const doc = document.querySelector('#frame')?.contentDocument;
          return { hint: (doc?.querySelector('.hint')?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 120), text: (doc?.body?.innerText || '').replace(/\s+/g, ' ').slice(0, 200) };
        });
        verdict = probe.hint;
        advanced = /PROMPT 2 OF 7/.test(probe.text) || /SCORE\s+[1-9]\d*/.test(probe.text);
        if (verdict || advanced) break;
        await page.waitForTimeout(100);
      }
      // The game's own verdict on the typed answer ("…": not in our answer
      // bank / accepted answer) or a prompt/score advance proves the input
      // reached gameplay; scoring is verified separately by
      // scripts/qa/run124-krillion-play.mjs.
      check('A05', game, 'type and submit a real answer', 'the game answers the input', verdict || (advanced ? 'prompt 2 or score changed' : 'no answer'), Boolean(play.input && (verdict || advanced)), 'krillion-after-answer.png');
      await page.waitForTimeout(500);
      const after = await getFrameState();
      await page.screenshot({ path: path.join(shots, 'krillion-after-answer.png') });
      check('A10', game, 'render the prompt and progress', 'readable prompt with progress', after.text.slice(0, 160), /PROMPT\s+\d OF 7/i.test(after.text) && /SCORE/i.test(after.text), 'krillion-after-answer.png');
    }
  }
  // Back to the catalogue for the next card.
  const back = await shellFrame.evaluate(() => {
    const btn = document.querySelector('#back');
    if (btn) { btn.click(); return true; }
    return false;
  });
  if (!back) await page.keyboard.press('Alt+ArrowLeft');
  await page.waitForTimeout(2500);
  const backState = await getFrameState();
  let backTiles = 0;
  let backText = '';
  for (let i = 0; i < 200; i++) {
    const probe = await shellFrame.evaluate(() => {
      const doc = document.querySelector('#frame')?.contentDocument;
      return { tiles: doc?.querySelectorAll('a.tile').length ?? 0, text: (doc?.body?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 120) };
    });
    backTiles = probe.tiles;
    backText = probe.text;
    if (backTiles > 50 && /Everythingle/i.test(backText)) break;
    await page.waitForTimeout(100);
  }
  await page.screenshot({ path: path.join(shots, `back-${game.toLowerCase().replace(/\W+/g, '-')}.png`) });
  check('A06', game, 'return to the catalogue', 'Everythingle catalogue visible', `${backState.url} | ${backTiles} tiles | ${backText}`, backTiles > 50, `back-${game.toLowerCase().replace(/\W+/g, '-')}.png`);
}
const evidenceDir = path.join('docs/final-repair/evidence/run124');
await mkdir(evidenceDir, { recursive: true }).catch(() => {});
const summary = { generatedAt: new Date().toISOString(), results, shots: '/tmp/g124/shots' };
await writeFile(path.join(evidenceDir, 'acceptance.json'), JSON.stringify(summary, null, 2));
await writeFile(path.join(shots, 'results.json'), JSON.stringify(summary, null, 2));
console.log('RESULTS', JSON.stringify(results.map((r) => [r.id, r.game, r.pass ? 'PASS' : 'FAIL', r.actual.slice(0, 110)])));
const failed = results.filter((r) => !r.pass);
console.log('SUMMARY', `${results.length} checks, ${results.length - failed.length} PASS, ${failed.length} FAIL`);
await browser.close(); shell.close(); gust.close();
process.exit(failed.length ? 1 : 0);
