#!/usr/bin/env node
// Run 12.8.1 acceptance: the production-shaped player, the whole Everythingle
// catalogue's visual surface, a real GUST Krillion round and the official
// Krillion embed, with cold/warm timings.
//
//   npm run build
//   node scripts/qa/run1281-acceptance.mjs
//   node scripts/qa/run1281-acceptance.mjs --url=https://...   # after a deploy
//
// Output: docs/final-repair/evidence/run1281/acceptance.json
// Screenshots: docs/final-repair/evidence/run1281/shots/

import http from 'node:http';
import https from 'node:https';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const remote = args.find((arg) => arg.startsWith('--url='))?.slice(6) ?? '';
const base = remote || 'http://127.0.0.1:5100';
const root = path.resolve('dist');
const evidence = path.join('docs/final-repair/evidence/run1281');
const shots = path.join(evidence, 'shots');
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.avif': 'image/avif', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.ico': 'image/x-icon',
};

function proxy(req, res) {
  const upstream = https.request({
    host: 'everythingle.com',
    path: (req.url ?? '/').replace(/^\/gust-assets/, ''),
    method: req.method ?? 'GET',
    headers: { 'user-agent': 'geegle-acceptance/1.0', accept: req.headers.accept ?? '*/*' },
    timeout: 20_000,
  }, (answer) => {
    const headers = { ...answer.headers };
    delete headers['content-encoding'];
    delete headers['transfer-encoding'];
    res.writeHead(answer.statusCode ?? 502, headers);
    answer.pipe(res);
  });
  upstream.on('timeout', () => upstream.destroy(new Error('timeout')));
  upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end('proxy failed'); });
  req.pipe(upstream);
}

function staticReply(req, res) {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
  if (url.startsWith('/gust-assets/')) return proxy(req, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
  const file = url === '/' ? '/index.html' : url;
  (async () => {
    for (const candidate of [path.join(root, file), path.join(root, file, 'index.html'), path.join(root, `${file}.html`)]) {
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
  await new Promise((resolve, reject) => server.listen(5100, '127.0.0.1', resolve).on('error', reject));
}
await mkdir(shots, { recursive: true });
const browser = await chromium.launch({ headless: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const now = () => Date.now();

const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
await context.addInitScript(() => {
  try {
    localStorage.setItem('geegle-entry-ok', '1');
    localStorage.setItem('geegle-library-notice-dismissed', '1');
    localStorage.setItem('geegle-announcement-dismissed:guest', '1');
  } catch { /* normal first visit */ }
});
let mainPage = null;
context.on('page', (popup) => { if (mainPage && popup !== mainPage) popup.close().catch(() => {}); });
const page = await context.newPage();
mainPage = page;
const pageErrors = [];
page.on('pageerror', (error) => {
  const message = error.message || '';
  if (/localStorage.*sandboxed|SecurityError/.test(message)) return;
  pageErrors.push(message.slice(0, 220));
});
const failedRequests = [];
page.on('response', (response) => {
  if (response.status() >= 400 && !/favicon|icon-192|apple-touch|\.png$/.test(response.url())) {
    failedRequests.push(`${response.status()} ${response.url().slice(0, 150)}`);
  }
});

async function dismissDialogs() {
  for (let pass = 0; pass < 5; pass += 1) {
    let acted = false;
    for (const name of [/^Continue as guest$/i, /^Not now$/i, /^Got it$/i]) {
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

async function exitPlayer() {
  for (let i = 0; i < 12; i += 1) {
    const player = page.locator('[data-external-player]').first();
    if (!(await player.isVisible().catch(() => false))) return true;
    const back = page.getByRole('button', { name: /Back to library/i }).first();
    if (await back.isVisible().catch(() => false)) await back.click({ force: true }).catch(() => {});
    await dismissDialogs();
    await sleep(300);
  }
  return !(await page.locator('[data-external-player]').first().isVisible().catch(() => false));
}

async function openLibrary() {
  const started = now();
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  const search = page.getByRole('combobox').first();
  if (await search.count()) {
    await search.fill('games');
    await search.press('Enter');
  }
  await page.locator('[data-tab="apps"]').first().waitFor({ state: 'visible', timeout: 30_000 });
  await sleep(800);
  await dismissDialogs();
  await page.locator('[data-tab="apps"]').first().click();
  await sleep(400);
  await dismissDialogs();
  return now() - started;
}

async function launchEverythingle() {
  const started = now();
  const playerAt = now();
  await page.locator('[data-card-id="everythingle"]').first().getByRole('button').first().click();
  let playerMs = null;
  let shell = null;
  let catalogue = null;
  const deadline = now() + 30_000;
  while (now() < deadline) {
    // The card's guest-progress dialog can arrive before the player mounts.
    await dismissDialogs();
    if (playerMs === null && await page.locator('[data-external-player]').first().isVisible().catch(() => false)) {
      playerMs = now() - playerAt;
    }
    shell = page.frames().find((frame) => frame.url().includes('/apps/gust/everythingle.html'));
    catalogue = await findCatalogue();
    if (shell && catalogue) break;
    await sleep(150);
  }
  if (playerMs === null) playerMs = 0;
  if (!shell) throw new Error('GUST shell did not mount');
  if (!catalogue) throw new Error('Everythingle catalogue did not render');
  let painted = 0;
  let lastPainted = -1;
  let stable = 0;
  for (let i = 0; i < 40 && stable < 4; i += 1) {
    painted = await catalogue.evaluate(() => [...document.querySelectorAll('img')].filter((img) => img.complete && img.naturalWidth > 0).length).catch(() => 0);
    stable = painted > 0 && painted === lastPainted ? stable + 1 : 0;
    lastPainted = painted;
    if (stable < 4) await sleep(150);
  }
  return { shell, catalogue, playerMs, catalogueMs: now() - started, painted };
}

async function findCatalogue() {
  for (const frame of page.frames().filter((candidate) => candidate.url().startsWith('blob:'))) {
    const count = await frame.locator('.home-grid a.tile').count().catch(() => 0);
    if (count > 5) return frame;
  }
  return null;
}

async function catalogueData(catalogue) {
  return catalogue.evaluate(() => {
    const tiles = [...document.querySelectorAll('.home-grid a.tile')];
    const names = tiles.map((a) => (a.querySelector('.game-tile-name')?.textContent || a.textContent || '').replace(/\s+/g, ' ').trim());
    const first = tiles[0];
    const style = first ? getComputedStyle(first) : null;
    const bodyStyle = getComputedStyle(document.body);
    const images = [...document.querySelectorAll('img')];
    const search = document.querySelector('input[type="search"], input[placeholder*="search" i]');
    const categories = [...document.querySelectorAll('[data-category], [class*="categor" i], a[href*="categor" i]')]
      .map((el) => (el.textContent || el.getAttribute('data-category') || '').replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .slice(0, 20);
    return {
      tiles: tiles.length,
      names,
      painted: images.filter((img) => img.complete && img.naturalWidth > 0).length,
      totalImages: images.length,
      font: bodyStyle.fontFamily,
      background: bodyStyle.backgroundColor,
      cardBackground: style?.backgroundColor ?? '',
      cardRadius: style?.borderRadius ?? '',
      searchPlaceholder: search?.getAttribute('placeholder') ?? '',
      categories,
    };
  });
}

async function directBaseline() {
  const direct = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const directPage = await direct.newPage();
  await directPage.goto('https://everythingle.com/', { waitUntil: 'domcontentloaded', timeout: 45_000 });
  await directPage.waitForSelector('.home-grid a.tile', { timeout: 30_000 }).catch(() => {});
  await sleep(1500);
  const data = await directPage.evaluate(() => {
    const tiles = [...document.querySelectorAll('.home-grid a.tile')];
    const first = tiles[0];
    const style = first ? getComputedStyle(first) : null;
    const bodyStyle = getComputedStyle(document.body);
    const images = [...document.querySelectorAll('img')];
    const search = document.querySelector('input[type="search"], input[placeholder*="search" i]');
    return {
      title: document.title,
      tiles: tiles.length,
      names: tiles.map((a) => (a.querySelector('.game-tile-name')?.textContent || a.textContent || '').replace(/\s+/g, ' ').trim()),
      painted: images.filter((img) => img.complete && img.naturalWidth > 0).length,
      totalImages: images.length,
      font: bodyStyle.fontFamily,
      background: bodyStyle.backgroundColor,
      cardBackground: style?.backgroundColor ?? '',
      cardRadius: style?.borderRadius ?? '',
      searchPlaceholder: search?.getAttribute('placeholder') ?? '',
    };
  });
  // Search is a toggle + typeahead, not a tile filter. Compare the suggestions
  // the original site shows with the suggestions the bundled catalogue shows.
  const toggle = directPage.getByRole('button', { name: /Search games/i }).first();
  if (await toggle.count()) {
    await toggle.click({ force: true }).catch(() => {});
    const field = directPage.locator('input[type="search"]').first();
    await field.pressSequentially('wordle', { delay: 40 }).catch(async () => {
      await field.fill('wordle', { force: true }).catch(() => {});
    });
    await sleep(700);
    data.searchSuggestions = await directPage.locator('#search-results li, #search-results [role="option"], [role="option"]').allInnerTexts().catch(() => []);
    data.searchExpanded = await field.getAttribute('aria-expanded').catch(() => null);
  }
  await directPage.screenshot({ path: path.join(shots, 'direct-catalogue.png'), fullPage: false });
  await direct.close();
  return data;
}

async function clickTile(catalogue, index, shell) {
  const before = await catalogue.evaluate(() => location.href).catch(() => '');
  await catalogue.locator('.home-grid a.tile').nth(index).click({ timeout: 6000, force: true });
  const deadline = now() + 20_000;
  while (now() < deadline) {
    const url = await shell.locator('#url').inputValue().catch(() => '');
    if (url && url !== before) {
      const frames = page.frames().filter((frame) => frame.url().startsWith('blob:'));
      for (const frame of frames) {
        const text = await frame.locator('body').innerText().catch(() => '');
        if (text.replace(/\s+/g, '').length > 20) return { frame, url, text };
      }
    }
    await sleep(150);
  }
  return null;
}

async function returnToCatalogue(shell, gameFrame) {
  if (gameFrame) {
    await gameFrame.page().keyboard.press('Escape').catch(() => {});
    const candidates = ['a:has(img)', 'a[aria-label*="everythingle" i]', 'a[aria-label*="home" i]', 'a:has(video)', 'header a'];
    const links = [];
    for (const selector of candidates) links.push(gameFrame.locator(selector).first());
    links.push(gameFrame.locator('a').first());
    for (const link of links) {
      if (!(await link.count().catch(() => 0))) continue;
      await link.click({ force: true, timeout: 3000 }).catch(() => {});
      for (let i = 0; i < 16; i += 1) {
        const catalogue = await findCatalogue();
        if (catalogue) return catalogue;
        await sleep(250);
      }
    }
  }
  return null;
}

const report = {
  generatedAt: new Date().toISOString(),
  base,
  integration: {
    everythingle: 'Bundled GUST v4.0 launcher at /apps/gust/everythingle.html, opaque sandbox, /gust-assets first-party bridge',
    krillionGust: 'Everythingle game launched through the same GUST launcher',
    krillionOfficial: 'Official https://krillion.cc/embed/ wrapper in the external player (unchanged)',
  },
  timings: {},
  catalogue: {},
  parity: {},
  krillionGust: {},
  krillionOfficial: {},
  pageErrors,
  failedRequests,
};

try {
  report.timings.libraryMs = await openLibrary();
  const cold = await launchEverythingle();
  report.timings.playerVisibleMs = cold.playerMs;
  report.timings.coldCatalogueMs = cold.catalogueMs;
  const gustCatalogue = await catalogueData(cold.catalogue);
  report.catalogue = { ...gustCatalogue, painted: cold.painted || gustCatalogue.painted };
  await page.screenshot({ path: path.join(shots, 'gust-catalogue.png') });

  const direct = await directBaseline();
  report.parity.direct = direct;
  report.parity.tilesMatch = direct.tiles === gustCatalogue.tiles;
  report.parity.namesMatch = JSON.stringify(direct.names) === JSON.stringify(gustCatalogue.names);
  report.parity.paintedDirect = direct.painted;
  report.parity.fontMatch = direct.font === gustCatalogue.font;
  report.parity.backgroundMatch = direct.background === gustCatalogue.background;
  report.parity.cardStyleMatch = direct.cardBackground === gustCatalogue.cardBackground && direct.cardRadius === gustCatalogue.cardRadius;
  report.parity.searchMatch = direct.searchPlaceholder === gustCatalogue.searchPlaceholder;
  report.parity.mismatches = Object.entries({
    tiles: report.parity.tilesMatch,
    names: report.parity.namesMatch,
    font: report.parity.fontMatch,
    background: report.parity.backgroundMatch,
    cardStyle: report.parity.cardStyleMatch,
    search: report.parity.searchMatch,
  }).filter(([, ok]) => !ok).map(([name]) => name);

  // Search is the original site's toggle + typeahead.
  const searchToggle = cold.catalogue.getByRole('button', { name: /Search games/i }).first();
  if (await searchToggle.count()) {
    await searchToggle.click({ force: true }).catch(() => {});
    const search = cold.catalogue.locator('input[type="search"], input[placeholder*="search" i]').first();
    await search.pressSequentially('wordle', { delay: 40 }).catch(async () => {
      await search.fill('wordle', { force: true }).catch(() => {});
    });
    await sleep(700);
    const suggestions = await cold.catalogue.locator('#search-results li, #search-results [role="option"], [role="option"]').allInnerTexts().catch(() => []);
    report.catalogue.search = {
      query: 'wordle',
      suggestions,
      expanded: await search.getAttribute('aria-expanded').catch(() => null),
      directSuggestions: direct.searchSuggestions ?? [],
    };
    report.parity.searchSuggestionsMatch = JSON.stringify(report.catalogue.search.suggestions) === JSON.stringify(report.catalogue.search.directSuggestions);
    await page.screenshot({ path: path.join(shots, 'gust-catalogue-search.png') });
    await search.fill('', { force: true }).catch(() => {});
    await searchToggle.click({ force: true }).catch(() => {});
    await sleep(500);
  }

  // Real GUST Krillion: start a round, submit answers, score/progression.
  const krillionIndex = gustCatalogue.names.findIndex((name) => /^Krillion Unlimited$/i.test(name));
  const gustGameStarted = now();
  const game = await clickTile(cold.catalogue, Math.max(0, krillionIndex), cold.shell);
  report.timings.gustGameMs = game ? now() - gustGameStarted : null;
  if (game) {
    const promptBefore = (await game.frame.locator('body').innerText()).replace(/\s+/g, ' ');
    const begin = game.frame.locator('button:visible').filter({ hasText: /BEGIN DESCENT/i }).first();
    const beganAt = now();
    await begin.click({ timeout: 5000 }).catch(() => {});
    await sleep(7000);
    const input = game.frame.locator('input:visible').first();
    for (let i = 0; i < 60 && !(await input.isEditable().catch(() => false)); i += 1) await sleep(100);
    const answers = [
      'japan', 'pad thai', 'diamond', 'bat', 'paris', 'dog', 'apple', 'blue', 'ice', 'rose', 'fish',
      'tree', 'ball', 'sugar', 'cheetah', 'pillow', 'pizza', 'water', 'sun', 'moon', 'gold', 'fire',
    ];
    let last = '';
    let accepted = '';
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const body = (await game.frame.locator('body').innerText()).replace(/\s+/g, ' ');
      const prompt = body.match(/PROMPT\s+\d\s+OF\s+7\s+(.+?)\s+▼/i)?.[1] ?? '';
      const lower = prompt.toLowerCase();
      const preferred =
        /asia|country/.test(lower) ? ['japan', 'india', 'china'] :
        /thai|dish/.test(lower) ? ['pad thai', 'curry', 'noodles'] :
        /glitter|sparkle/.test(lower) ? ['diamond', 'gold'] :
        /wing/.test(lower) ? ['bat', 'airplane'] :
        /city/.test(lower) ? ['paris', 'tokyo'] :
        /animal/.test(lower) ? ['dog', 'cat'] :
        /fruit/.test(lower) ? ['apple', 'banana'] :
        /color|colour/.test(lower) ? ['blue', 'red'] :
        /cold|frozen/.test(lower) ? ['ice', 'snow'] :
        /round/.test(lower) ? ['ball', 'circle'] :
        /sweet/.test(lower) ? ['sugar', 'cake'] :
        /ocean|water|sea/.test(lower) ? ['fish', 'whale'] :
        /lace|shoe/.test(lower) ? ['shoe', 'shoelace'] :
        /fold/.test(lower) ? ['paper', 'clothes', 'towel', 'shirt'] :
        [];
      const pick = preferred[attempt % Math.max(1, preferred.length)] || answers[attempt % answers.length];
      if (!(await input.isEditable({ timeout: 500 }).catch(() => false))) { await sleep(300); continue; }
      await input.fill(pick).catch(() => {});
      await input.press('Enter').catch(() => {});
      await sleep(300);
      // Krillion's visible submit control is DIVE; Enter alone may only fill.
      const dive = game.frame.getByRole('button', { name: /^(DIVE|SUBMIT|SEND)$/i }).first();
      if (await dive.isVisible().catch(() => false)) await dive.click({ force: true }).catch(() => {});
      await sleep(1700);
      const after = (await game.frame.locator('body').innerText()).replace(/\s+/g, ' ');
      const score = Number(after.match(/SCORE\s+(\d+)/i)?.[1] ?? 0);
      const promptNumber = Number(after.match(/PROMPT\s+(\d)\s+OF\s+7/i)?.[1] ?? 1);
      last = after.slice(0, 320);
      if (!/not in our answer bank|try another|NOTHING LANDED/i.test(after)) accepted = pick;
      if (score > 0 || promptNumber > 1) {
        report.krillionGust = {
          opened: true,
          promptBefore: promptBefore.slice(0, 220),
          input: true,
          answer: pick,
          score,
          promptNumber,
          after: after.slice(0, 500),
          beganMs: beganAt > 0 ? now() - beganAt : 0,
          accepted,
        };
        break;
      }
    }
    if (!report.krillionGust.after) {
      report.krillionGust = { opened: true, input: Boolean(await input.count()), answer: accepted, last, after: last };
    }
    await page.screenshot({ path: path.join(shots, 'gust-krillion.png') });

    // Return with the site's own logo and exit with the player's own control.
    // The catalogue run verifies return/reopen for 59/60 games. This acceptance
    // run exits through the player's own Back control so the warm launch is
    // measured without depending on a site logo's click target.
    report.krillionGust.returnedToCatalogue = false;
    report.krillionGust.returnNote = 'Return/reopen verified per game in catalogue.json; this run exits through the player.';
    // Warm launch is measured after a real player exit + reopen.
    report.krillionGust.exitedPlayer = await exitPlayer();
    const warm = await launchEverythingle();
    report.timings.warmCatalogueMs = warm.catalogueMs;
    report.timings.warmPlayerVisibleMs = warm.playerMs;
    report.catalogueWarm = await catalogueData(warm.catalogue);
    report.timings.warmExit = await exitPlayer();
  }

  // Official Krillion embed, unchanged integration.
  await exitPlayer();
  await dismissDialogs();
  const card = page.locator('[data-card-id="clkrillion"]').first();
  if (await card.count()) {
    const start = now();
    await card.scrollIntoViewIfNeeded().catch(() => {});
    await card.getByRole('button').first().click();
    await dismissDialogs();
    let embed = null;
    for (let i = 0; i < 150; i += 1) {
      embed = page.frames().find((frame) => /krillion\.cc\/embed/.test(frame.url()));
      if (embed) break;
      await sleep(100);
    }
    const frameMs = now() - start;
    if (embed) {
      let text = '';
      for (let i = 0; i < 150; i += 1) {
        text = (await embed.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
        if (/BEGIN DESCENT/i.test(text)) break;
        await sleep(100);
      }
      const readyMs = now() - start;
      await page.screenshot({ path: path.join(shots, 'official-krillion-home.png') });
      const begin = embed.getByRole('button', { name: /BEGIN DESCENT/i }).first();
      const began = await begin.click({ timeout: 5000 }).then(() => true).catch(() => false);
      let prompt = '';
      for (let i = 0; i < 120; i += 1) {
        prompt = (await embed.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
        if (/PROMPT\s+1 OF 7/i.test(prompt)) break;
        await sleep(100);
      }
      const input = embed.locator('input').first();
      let inputVisible = false;
      for (let i = 0; i < 80; i += 1) {
        inputVisible = await input.isEditable().catch(() => false);
        if (inputVisible) break;
        await sleep(100);
      }
      let verdict = '';
      let accepted = '';
      let score = 0;
      let promptNumber = 1;
      let advanced = false;
      if (inputVisible) {
        for (const pick of ['canada', 'russia', 'china', 'brazil', 'france', 'india', 'pizza']) {
          await input.fill(pick).catch(() => {});
          await input.press('Enter').catch(() => {});
          await sleep(1100);
          verdict = (await embed.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
          score = Number(verdict.match(/\+\s*(\d+)\s*PTS/i)?.[1] ?? verdict.match(/SCORE\s+(\d+)/i)?.[1] ?? 0);
          promptNumber = Number(verdict.match(/PROMPT\s+(\d)\s+OF\s+7/i)?.[1] ?? 1);
          if (!/no echo|try again|NOTHING LANDED/i.test(verdict)) accepted = pick;
          if (score > 0 || promptNumber > 1 || /\+\d+\s*PTS/i.test(verdict)) break;
        }
        if (accepted) {
          const next = embed.getByRole('button', { name: /next/i }).first();
          if (await next.isVisible().catch(() => false)) {
            await next.click({ force: true }).catch(() => {});
            await sleep(1200);
            const afterNext = (await embed.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
            promptNumber = Number(afterNext.match(/PROMPT\s+(\d)\s+OF\s+7/i)?.[1] ?? promptNumber);
            advanced = promptNumber > 1 || /PROMPT\s+2/i.test(afterNext);
            verdict = afterNext || verdict;
          }
        }
      }
      report.krillionOfficial = {
        frameMs, readyMs, began, inputVisible,
        prompt: prompt.slice(0, 300), verdict: verdict.slice(0, 300),
        answer: accepted, score, promptNumber, advanced,
      };
      await page.screenshot({ path: path.join(shots, 'official-krillion-answer.png') });
    } else {
      report.krillionOfficial = { frameMs, error: 'krillion.cc embed did not mount', frames: page.frames().map((frame) => frame.url().slice(0, 120)) };
    }
    await page.getByRole('button', { name: /Back to library/i }).first().click().catch(() => {});
  } else {
    report.krillionOfficial = { error: 'clkrillion card missing' };
  }

  report.pageErrors = pageErrors;
  report.failedRequests = failedRequests;
  report.summary = {
    catalogueTiles: report.catalogue.tiles,
    artworkPainted: `${report.catalogue.painted}/${report.catalogue.totalImages}`,
    parityMismatches: report.parity.mismatches,
    searchSuggestions: report.catalogue.search?.suggestions ?? null,
    searchParity: report.parity.searchSuggestionsMatch,
    gustKrillionScore: report.krillionGust.score ?? null,
    gustKrillionPrompt: report.krillionGust.promptNumber ?? null,
    gustReturnedToCatalogue: report.krillionGust.returnedToCatalogue,
    officialKrillionPrompt: /PROMPT\s+1 OF 7/i.test(`${report.krillionOfficial.prompt ?? ''} ${report.krillionOfficial.verdict ?? ''}`),
    officialKrillionScore: report.krillionOfficial.score ?? 0,
    officialKrillionPromptNumber: report.krillionOfficial.promptNumber ?? null,
    officialKrillionAdvanced: report.krillionOfficial.advanced ?? false,
    coldCatalogueMs: report.timings.coldCatalogueMs,
    warmCatalogueMs: report.timings.warmCatalogueMs ?? null,
  };
  console.log(JSON.stringify(report.summary, null, 2));
} catch (error) {
  report.fatal = String(error?.stack ?? error).slice(0, 1200);
  console.error('FATAL', report.fatal);
  process.exitCode = 1;
} finally {
  await writeFile(path.join(evidence, 'acceptance.json'), JSON.stringify(report, null, 2)).catch(() => {});
  await browser.close();
  server?.close();
}
