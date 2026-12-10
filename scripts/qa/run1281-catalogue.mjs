#!/usr/bin/env node
// Run 12.8.1 catalogue acceptance.
//
// Opens Everythingle through the real Geegle player (opaque sandbox, bundled GUST
// launcher, /gust-assets bridge), enumerates every catalogue card and records,
// per game: launch, destination, interface, real input, state change, return and
// reopen. It does not use a hard-coded game list.
//
//   node scripts/qa/run1281-catalogue.mjs                 # local dist, :5099
//   node scripts/qa/run1281-catalogue.mjs --url=https://...  # deployed site
//   LIMIT=3 node scripts/qa/run1281-catalogue.mjs         # debug first three
//
// Output: docs/final-repair/evidence/run1281/catalogue.json
// Screenshots: docs/final-repair/evidence/run1281/shots/

import http from 'node:http';
import https from 'node:https';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const remote = args.find((arg) => arg.startsWith('--url='))?.slice(6) ?? '';
const limit = Number(process.env.LIMIT ?? 0);
const startAt = Number(process.env.START ?? 0);
// A focused rerun can name the games it needs without touching the committed
// 60-game evidence: ONLY='Doomscrillion|Scale of Things'.
const only = process.env.ONLY ? new RegExp(process.env.ONLY, 'i') : null;
const root = path.resolve('dist');
const base = remote || 'http://127.0.0.1:5099';
const evidence = path.resolve(process.env.EVIDENCE_DIR ?? 'docs/final-repair/evidence/run1281');
const shots = path.join(evidence, 'shots');
const timeout = Number(process.env.GAME_TIMEOUT ?? 20_000);
const capturedAssets = new Map();
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
  '.ico': 'image/x-icon',
};

function proxy(req, res) {
  const upstream = https.request(
    {
      host: 'everythingle.com',
      path: (req.url ?? '/').replace(/^\/gust-assets/, ''),
      method: req.method ?? 'GET',
      headers: { 'user-agent': 'geegle-catalogue-qa', accept: req.headers.accept ?? '*/*' },
      timeout: 20_000,
    },
    (answer) => {
      const headers = { ...answer.headers };
      const assetPath = (req.url ?? '').replace(/^\/gust-assets/, '');
      const assetType = String(answer.headers['content-type'] ?? '').toLowerCase();
      if (/^(image|font|audio|video)\//.test(assetType)) capturedAssets.set(assetPath, assetType);
      delete headers['content-encoding'];
      delete headers['transfer-encoding'];
      res.writeHead(answer.statusCode ?? 502, headers);
      answer.pipe(res);
    },
  );
  upstream.on('timeout', () => upstream.destroy(new Error('timeout')));
  upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end('proxy failed'); });
  req.pipe(upstream);
}

function staticReply(req, res) {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
  if (url.startsWith('/gust-assets/')) return proxy(req, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
  const file = url === '/' ? '/index.html' : url;
  const candidates = [path.join(root, file), path.join(root, file, 'index.html'), path.join(root, `${file}.html`)];
  (async () => {
    for (const candidate of candidates) {
      try {
        const body = await readFile(candidate);
        res.setHeader('content-type', types[path.extname(candidate)] ?? 'application/octet-stream');
        res.writeHead(200);
        res.end(req.method === 'HEAD' ? undefined : body);
        return;
      } catch { /* next */ }
    }
    res.writeHead(404);
    res.end('not found');
  })();
}

let server = null;
if (!remote) {
  server = http.createServer(staticReply);
  await new Promise((resolve, reject) => server.listen(5099, '127.0.0.1', resolve).on('error', reject));
}

await mkdir(shots, { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.addInitScript(() => {
  try {
    localStorage.setItem('geegle-entry-ok', '1');
    localStorage.setItem('geegle-library-notice-dismissed', '1');
    localStorage.setItem('geegle-announcement-dismissed:guest', '1');
  } catch { /* a normal first visit shows the entry screen; this harness skips it */ }
});
let mainPage = null;
context.on('page', (popup) => { if (mainPage && popup !== mainPage) popup.close().catch(() => {}); });
const page = await context.newPage();
mainPage = page;
page.setDefaultTimeout(8_000);

function withTimeout(promise, ms, label) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(`step timeout: ${label}`)), ms)),
  ]);
}
page.on('pageerror', (error) => {
  const message = error.message || '';
  // Expected in the opaque sandbox and handled by the bundled storage shims.
  if (/localStorage.*sandboxed|SecurityError/.test(message)) return;
  pageErrors.push(message.slice(0, 220));
});
const pageErrors = [];
const failedRequests = [];
page.on('response', (response) => {
  if (response.status() >= 400 && !/favicon|icon-192|apple-touch/.test(response.url())) {
    failedRequests.push(`${response.status()} ${response.url().slice(0, 160)}`);
  }
});

const now = () => Date.now();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function dismissDialogs() {
  for (let pass = 0; pass < 5; pass += 1) {
    let acted = false;
    for (const name of [/^Continue as guest$/i, /^Not now$/i, /^Got it$/i, /^Skip$/i]) {
      const button = page.getByRole('button', { name }).first();
      if (await button.isVisible().catch(() => false)) {
        await button.click({ force: true }).catch(() => {});
        acted = true;
        await sleep(250);
      }
    }
    if (!acted) break;
  }
}

async function libraryOpen() {
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  const search = page.getByRole('combobox').first();
  if (await search.count()) {
    await search.fill('games');
    await search.press('Enter');
  }
  await page.locator('[data-tab="apps"]').first().waitFor({ state: 'visible', timeout: 30_000 });
  await sleep(1200);
  await dismissDialogs();
  await page.locator('[data-tab="apps"]').first().click();
  await sleep(500);
  await dismissDialogs();
}

async function launchEverythingle() {
  const launchedAt = now();
  await page.locator('[data-card-id="everythingle"]').first().getByRole('button').first().click();
  for (let i = 0; i < 4; i += 1) await dismissDialogs();
  const shell = await frameByUrl('/apps/gust/everythingle.html', 20_000);
  if (!shell) throw new Error('GUST shell frame did not mount');
  let catalogue = null;
  const deadline = now() + 30_000;
  while (now() < deadline) {
    catalogue = await findCatalogue();
    if (catalogue) {
      // Artwork arrives through /gust-assets after the DOM; let it settle so
      // the catalogue report describes what the player actually sees.
      let stable = 0;
      let last = -1;
      for (let i = 0; i < 30 && stable < 4; i += 1) {
        const painted = await catalogue.evaluate(() => [...document.querySelectorAll('img')].filter((img) => img.complete && img.naturalWidth > 0).length).catch(() => 0);
        stable = painted === last && painted > 0 ? stable + 1 : 0;
        last = painted;
        if (stable < 4) await sleep(150);
      }
      return { shell, catalogue, catalogueMs: now() - launchedAt, painted: last };
    }
    await sleep(150);
  }
  throw new Error('Everythingle catalogue did not become usable');
}

async function frameByUrl(fragment, waitMs) {
  const deadline = now() + waitMs;
  while (now() < deadline) {
    const frame = page.frames().find((candidate) => candidate.url().includes(fragment));
    if (frame) return frame;
    await sleep(100);
  }
  return null;
}

async function findCatalogue() {
  const frames = page.frames().filter((frame) => frame.url().startsWith('blob:'));
  for (const frame of frames) {
    const count = await frame.locator('.home-grid a.tile').count().catch(() => 0);
    if (count > 5) return frame;
  }
  return null;
}

async function shellUrl(shell) {
  return shell.locator('#url').inputValue().catch(() => '');
}

async function tiles(catalogue) {
  return catalogue.evaluate(() => [...document.querySelectorAll('.home-grid a.tile')].map((a) => ({
    name: (a.querySelector('.game-tile-name')?.textContent || a.textContent || '').replace(/\s+/g, ' ').trim(),
    href: a.getAttribute('data-gust-href') || a.getAttribute('href') || '',
    hasArtwork: Boolean(a.querySelector('img')?.complete && a.querySelector('img')?.naturalWidth > 0),
  })));
}

/** Wait for the destination document after a card click. */
async function waitForGame(href, previousUrl, shell) {
  const deadline = now() + timeout;
  while (now() < deadline) {
    const url = await shellUrl(shell);
    if (url && url !== previousUrl && /everythingle\.com/.test(url)) {
      const frames = page.frames().filter((frame) => frame.url().startsWith('blob:'));
      for (const frame of frames) {
        if (frame.url() === previousUrl) continue;
        const body = await frame.locator('body').innerText().catch(() => '');
        const ready = await frame.evaluate(() => document.readyState).catch(() => '');
        if (ready === 'complete' && body.replace(/\s+/g, '').length > 20) return { frame, url, body };
      }
    }
    await sleep(150);
  }
  return null;
}

async function play(game) {
  // Some destinations (Doomscrillion) put the actual game in a child frame.
  // Use it only when it carries visible controls; ad frames do not.
  let frame = game.frame;
  for (let i = 0; i < 20 && frame === game.frame; i += 1) {
    for (const child of game.frame.childFrames()) {
      const controls = await child.locator('button:visible, input:visible, textarea:visible, [role="button"]:visible').count().catch(() => 0);
      if (controls > 0) { frame = child; break; }
    }
    if (frame === game.frame) await sleep(200);
  }
  const buttons = frame.locator('button:visible');
  const inputs = frame.locator('input:visible, textarea:visible');
  const canvases = frame.locator('canvas:visible');
  const beforeText = game.body;
  let inputMethod = 'none';
  let inputDetail = '';
  const stage = async (name, fn, ms = 6000) => {
    console.error('  play stage', name);
    try { return await withTimeout(fn(), ms, name); } catch (error) {
      console.error('  play stage failed', name, String(error?.message ?? error).slice(0, 100));
      return null;
    }
  };
  try {
    // Prefer a real text field. Games that need a start screen are handled by
    // the button branch first if the field is hidden.
    const textInput = frame.locator('input[type="text"]:visible, input[type="search"]:visible, input:not([type]):visible, textarea:visible').first();
    if (await stage('text input count', () => textInput.count(), 4000)) {
      const value = /wordle|dordle|quordle|spankle|letroso|expresso/i.test(game.url) ? 'crane' : 'test';
      await textInput.fill(value).catch(async () => {
        await textInput.click();
        await game.frame.locator('body').press('Control+a').catch(() => {});
        await game.frame.locator('body').type(value).catch(() => {});
      });
      await textInput.press('Enter').catch(() => {});
      inputMethod = 'text';
      inputDetail = value;
    } else {
      const start = buttons
        .filter({ hasText: /begin|start|play|new game|daily|continue|descend|dive|lock it in|lock in|submit|check|guess|reveal|confirm/i })
        .filter({ hasNotText: /restart|how to play/i })
        .first();
      const help = buttons.filter({ hasText: /how to play/i }).first();
      if (!(await start.count()) && (await help.count())) {
        await help.click({ timeout: 3000 }).catch(() => {});
        await sleep(700);
        await frame.locator('button:visible').filter({ hasText: /close|got it|begin|start|play|continue/i }).first().click({ timeout: 2000 }).catch(() => {});
      }
      if (await stage('start count', () => start.count(), 4000)) {
        inputDetail = (await stage('start label', () => start.innerText(), 3000) ?? '').replace(/\s+/g, ' ').slice(0, 40);
        // A real pointer click at the control's box, without scrolling the
        // canvas frame (Scale of Things' draw loop wedges under Playwright's
        // scroll-into-view). Fall back to the locator and then a DOM click.
        const box = await stage('start box', () => start.boundingBox(), 3000);
        let clicked = null;
        const viewport = page.viewportSize();
        if (box && box.width > 0 && box.y >= 0 && box.y + box.height <= (viewport?.height ?? 900)) {
          await stage('start mouse', () => page.mouse.click(box.x + box.width / 2, box.y + box.height / 2), 3000);
          clicked = true;
        }
        if (!clicked) clicked = await stage('start click', () => start.click({ timeout: 1500, force: true }), 3000);
        if (!clicked) await stage('start dom click', () => start.evaluate((button) => button.click()), 5000);
        inputMethod = 'button';
        await sleep(1200);
        const lateInput = frame.locator('input:visible, textarea:visible, [contenteditable="true"]:visible').first();
        for (let i = 0; i < 20 && !(await lateInput.count().catch(() => 0)); i += 1) await sleep(250);
        if (await stage('late input count', () => lateInput.count(), 3000)) {
          await stage('late input fill', () => lateInput.fill('test'), 3000);
          await stage('late input enter', () => lateInput.press('Enter'), 3000);
          inputMethod = 'button+text';
        }
      } else if (await stage('button count', () => buttons.count(), 4000)) {
        const first = buttons.first();
        inputDetail = (await stage('button label', () => first.innerText(), 3000) ?? '').replace(/\s+/g, ' ').slice(0, 40) || '(icon button)';
        const iconBox = await stage('button box', () => first.boundingBox(), 3000);
        if (iconBox) await stage('button mouse', () => page.mouse.click(iconBox.x + iconBox.width / 2, iconBox.y + iconBox.height / 2), 3000);
        else await stage('button dom click', () => first.evaluate((button) => button.click()), 5000);
        inputMethod = 'button';
      } else if (await canvases.count()) {
        const box = await canvases.first().boundingBox();
        if (box) {
          await frame.locator('body').click({ position: { x: 20, y: 20 } }).catch(() => {});
          await page.keyboard.press('ArrowRight').catch(() => {});
          await page.keyboard.press('Space').catch(() => {});
          inputMethod = 'canvas-keys';
        }
      }
    }
          await sleep(1800);
  } catch { /* the state comparison below records what happened */ }
  const afterText = await withTimeout(frame.locator('body').innerText(), 12_000, 'state sample').catch(() => beforeText);
  const afterUrl = await game.frame.evaluate(() => location.href).catch(() => game.url);
  const changed = afterText !== beforeText || afterUrl !== game.url;
  return {
    inputMethod,
    inputDetail,
    changed,
    afterSample: afterText.replace(/\s+/g, ' ').slice(0, 200),
  };
}

async function recoverPlayer() {
  // A game can wedge its renderer (Scale of Things did in Run 12.8.1). Close
  // the player from the parent app, reload the shell and reopen the catalogue
  // so one broken destination cannot stop the rest of the enumeration.
  await page.getByRole('button', { name: /Back to library/i }).first().click({ force: true, timeout: 4000 }).catch(() => {});
  await sleep(500);
  await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
  await openLibrary().catch(() => {});
  return launchEverythingle();
}

async function backToCatalogue(shell, game) {
  // The bundled launcher hides GUST's chrome, so its back button has no box.
  // Every Everythingle page carries the site's own logo link back to the
  // catalogue; prefer it, exactly as a visitor would. The address bar is a
  // last in-app resort before exiting and reopening the application.
  if (game) {
    await game.frame.page().keyboard.press('Escape').catch(() => {});
    const selectors = [
      'a[aria-label*="everythingle" i]',
      'a[aria-label*="home" i]',
      'a:has(img)',
      'header a',
      'a[href="/"]',
      'a[href="https://everythingle.com/"]',
    ];
    const links = [game.frame.locator('a').first()];
    for (const selector of selectors) links.push(game.frame.locator(selector).first());
    for (const link of links) {
      if (await link.count().catch(() => 0)) {
        await link.click({ force: true, timeout: 2500 }).catch(() => {});
        for (let i = 0; i < 12; i += 1) {
          const catalogue = await findCatalogue();
          if (catalogue && (await catalogue.locator('.home-grid a.tile').count().catch(() => 0)) > 5) return catalogue;
          await sleep(250);
        }
      }
    }
    const back = shell.locator('#back');
    if (await back.isVisible().catch(() => false)) {
      await back.click({ timeout: 2000 }).catch(() => {});
    }
  }
  const deadline = now() + 10_000;
  while (now() < deadline) {
    const catalogue = await findCatalogue();
    if (catalogue && (await catalogue.locator('.home-grid a.tile').count().catch(() => 0)) > 5) return catalogue;
    // Use GUST's own address bar even when the launcher hides the chrome; it is
    // still the application's navigation control, not a harness shortcut.
    if (now() > deadline - 6000) {
      await shell.locator('#url').evaluate((input) => {
        input.value = 'https://everythingle.com/';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      }).catch(() => {});
    }
    await sleep(400);
  }
  return null;
}

const report = {
  generatedAt: new Date().toISOString(),
  base,
  totalGames: 0,
  tested: 0,
  playable: 0,
  games: [],
  pageErrors,
  failedRequests,
};

try {
  const started = now();
  await libraryOpen();
  let { shell, catalogue, catalogueMs, painted } = await launchEverythingle();
  const catalogueReadyMs = now() - started;
  const listed = await tiles(catalogue);
  report.totalGames = listed.length;
  report.catalog = {
    tiles: listed.length,
    named: listed.filter((tile) => tile.name).length,
    artwork: listed.filter((tile) => tile.hasArtwork).length,
    painted,
    title: await catalogue.title(),
    search: await catalogue.locator('input[type="search"]').count(),
    bodyFont: await catalogue.evaluate(() => getComputedStyle(document.body).fontFamily),
    background: await catalogue.evaluate(() => getComputedStyle(document.body).backgroundColor),
    readyMs: catalogueReadyMs,
    clickToCatalogueMs: catalogueMs,
  };
  const failuresBefore = pageErrors.length + failedRequests.length;
  const end = limit ? Math.min(listed.length, startAt + limit) : listed.length;
  const targets = listed
    .map((tile, index) => ({ tile, index }))
    .filter(({ tile, index }) => (!only || only.test(tile.name))
      && (!limit || (index >= startAt && index < end)));

  for (const { tile, index } of targets) {
    const slug = tile.name || tile.href.replace(/^https?:\/\/[^/]+\//, '').replace(/\/$/, '').replace(/\W+/g, '-');
    const record = {
      index,
      name: tile.name || `(unnamed) ${tile.href}`,
      href: tile.href,
      artwork: tile.hasArtwork,
    };
    const launchStarted = now();
    let game = null;
    let timedOut = false;
    try {
      const previous = await catalogue.evaluate(() => location.href).catch(() => '');
      await withTimeout(catalogue.locator('.home-grid a.tile').nth(index).click({ timeout: 5000, force: true }), 10_000, 'card click');
      game = await withTimeout(waitForGame(tile.href, previous, shell), 25_000, 'destination');
      record.launchMs = now() - launchStarted;
      if (!game) {
        record.launch = 'failed';
        record.error = 'destination did not become ready';
      } else {
        record.destination = (await shellUrl(shell)) || game.url;
        record.title = await withTimeout(game.frame.title(), 8_000, 'title').catch(() => '');
        record.bodyChars = game.body.replace(/\s+/g, '').length;
        record.controls = await withTimeout(game.frame.locator('button, input, textarea, select, canvas, [role="button"]').count(), 8_000, 'controls').catch(() => 0);
        record.iframe = await game.frame.locator('iframe').count().catch(() => 0);
        record.launch = 'ok';
        record.play = await withTimeout(play(game), 30_000, 'play').catch((error) => {
          if (/step timeout/.test(String(error?.message))) timedOut = true;
          return { inputMethod: 'timeout', inputDetail: '', changed: false, afterSample: '' };
        });
        // A timer changing the page is not gameplay: require a real input
        // method that reached the game.
        record.playable = ['text', 'button', 'button+text', 'canvas-keys'].includes(record.play.inputMethod) && record.play.changed;
        if (record.playable) report.playable += 1;
        await withTimeout(page.screenshot({ path: path.join(shots, `${String(index).padStart(2, '0')}-${slug}.png`) }), 10_000, 'screenshot').catch(() => {});
      }
    } catch (error) {
      record.launch = 'error';
      record.error = String(error?.message ?? error).slice(0, 200);
      if (/step timeout/.test(String(error?.message))) timedOut = true;
    }

    // Return to the catalogue. A game that leaves the shell wedged is recovered
    // by reloading the player, and the failure stays in its record.
    let catalogueBack = timedOut ? null : await withTimeout(backToCatalogue(shell, game?.frame ? game : null), 30_000, 'back').catch(() => null);
    if (!catalogueBack) {
      record.return = 'failed';
      await recoverPlayer().then((next) => {
        shell = next.shell;
        catalogueBack = next.catalogue;
      }).catch(() => {});
    } else {
      record.return = 'ok';
    }
    if (catalogueBack) {
      record.returnTiles = await catalogueBack.locator('.home-grid a.tile').count().catch(() => 0);
      // Reopen the same card and verify it launches again.
      try {
        const before = await catalogueBack.evaluate(() => location.href).catch(() => '');
        await withTimeout(catalogueBack.locator('.home-grid a.tile').nth(index).click({ timeout: 5000, force: true }), 10_000, 'reopen click');
        const reopened = await withTimeout(waitForGame(tile.href, before, shell), 25_000, 'reopen destination').catch(() => null);
        record.reopen = reopened ? 'ok' : 'failed';
        if (reopened) {
          record.reopenUrl = reopened.url;
          const back = await withTimeout(backToCatalogue(shell, reopened ? { frame: reopened.frame } : null), 30_000, 'reopen back').catch(() => null);
          if (!back) {
            const next = await recoverPlayer().catch(() => null);
            if (next) { shell = next.shell; catalogue = next.catalogue; }
          }
        }
      } catch (error) {
        record.reopen = 'error';
        record.reopenError = String(error?.message ?? error).slice(0, 160);
      }
    } else {
      record.reopen = 'skipped';
    }

    record.playable = Boolean(record.playable);
    record.pageErrors = pageErrors.length - failuresBefore;
    report.tested += 1;
    report.games.push(record);
    console.log(JSON.stringify({
      i: index,
      name: record.name,
      launch: record.launch,
      launchMs: record.launchMs,
      controls: record.controls,
      input: record.play?.inputMethod,
      changed: record.play?.changed,
      back: record.return,
      reopen: record.reopen,
    }));
    const nextCatalogue = await findCatalogue();
    if (!nextCatalogue) break;
    catalogue = nextCatalogue;
  }

  report.summary = {
    clickToCatalogueMs: catalogueMs,
    tested: report.tested,
    launchOk: report.games.filter((game) => game.launch === 'ok').length,
    playable: report.games.filter((game) => game.playable).length,
    returnOk: report.games.filter((game) => game.return === 'ok').length,
    reopenOk: report.games.filter((game) => game.reopen === 'ok').length,
    catalogueReadyMs,
  };
  console.log('SUMMARY', JSON.stringify(report.summary));
  // A focused run is a pass/fail sample. With no ONLY filter this stays the
  // historical report-only mode used by the 60-game evidence.
  if (only) {
    const failed = report.games.filter((game) =>
      !game.playable || game.return !== 'ok' || game.reopen !== 'ok');
    if (report.tested === 0) {
      console.error(`ONLY=${process.env.ONLY} matched no games`);
      process.exitCode = 1;
    } else if (failed.length) {
      console.error('FOCUSED FAILURES', failed.map((game) => game.name).join(', '));
      process.exitCode = 1;
    }
  }
} catch (error) {
  report.fatal = String(error?.stack ?? error).slice(0, 1000);
  console.error('FATAL', report.fatal);
  process.exitCode = 1;
} finally {
  await mkdir(evidence, { recursive: true }).catch(() => {});
  await writeFile(path.join(evidence, 'catalogue.json'), JSON.stringify(report, null, 2)).catch(() => {});
  await writeFile('/tmp/gust-assets-captured.json', JSON.stringify([...capturedAssets], null, 2)).catch(() => {});
  await browser.close();
  server?.close();
}
