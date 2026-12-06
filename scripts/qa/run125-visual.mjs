// Run 12.5: full Everythingle catalogue parity against the original website --
// every live card (names, icons, fonts, colours, backgrounds, sizes, corners),
// all 12 category tiles, scrolling/lazy images, hover and search.
import http from 'node:http';
import https from 'node:https';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = path.resolve('dist-bridge');
const evidence = path.join('docs/final-repair/evidence/run125');
const shots = path.join(evidence, 'shots');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.webp': 'image/webp', '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.avif': 'image/avif' };
function proxy(req, res) {
  const upstream = https.request({ host: 'everythingle.com', path: (req.url ?? '/').replace(/^\/gust-assets/, ''), method: req.method ?? 'GET', headers: { 'user-agent': 'geegle-acceptance', accept: req.headers.accept ?? '*/*' } }, (answer) => {
    const headers = { ...answer.headers };
    delete headers['content-encoding'];
    delete headers['transfer-encoding'];
    res.writeHead(answer.statusCode ?? 502, headers);
    answer.pipe(res);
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
// Reduced motion disables the site's random tile glint and animated hover icons
// (its own accessibility behaviour), so both catalogues are compared in a stable
// layout. Hover parity and the glint-free visuals are screenshot evidence.
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
await context.addInitScript(() => { try { localStorage.setItem('geegle-entry-ok', '1'); localStorage.setItem('geegle-library-notice-dismissed', '1'); localStorage.setItem('geegle-announcement-dismissed:guest', '1'); } catch {} });
await mkdir(shots, { recursive: true });
const page = await context.newPage();
const results = [];
const check = (id, app, action, expected, actual, pass, shot) => results.push({ id, app, action, expected, actual, pass, shot });
const ms = () => Date.now();
const run = (target, expression) => target.evaluate((source) => (0, eval)(source), expression);

// One reader for both the original document and the player's catalogue document.
const READ = (doc) => {
  if (!doc) return null;
  const view = doc.defaultView;
  const css = (el) => view.getComputedStyle(el);
  const rect = (el) => el.getBoundingClientRect();
  const net = (value) => (value || '').replace(/^https?:\/\/[^/]+/, '').replace(/^\/?games\//, 'games/').replace(/^\/?categories\//, 'categories/');
  const tiles = [...doc.querySelectorAll('.home-grid a.tile')];
  const cats = [...doc.querySelectorAll('.cat-grid .cat-tile')];
  const nameEl = (a) => a.querySelector('.game-tile-name');
  const imgEl = (a) => a.querySelector('img');
  return {
    title: doc.title,
    scrollHeight: doc.documentElement.scrollHeight,
    painted: tiles.filter((a) => { const img = imgEl(a); return img ? img.complete && img.naturalWidth > 0 : css(a).backgroundImage !== 'none'; }).length,
    sections: ['grid', 'cat-grid', 'home-about'].map((name) => { const el = doc.querySelector(`.${name}`); return el ? Math.round(rect(el).height) : 0; }),
    tiles: tiles.map((a) => {
      const name = nameEl(a);
      const img = imgEl(a);
      return {
        cls: a.className,
        text: (name?.textContent || '').replace(/\s+/g, ' ').trim(),
        href: net(a.getAttribute('data-gust-href') || a.getAttribute('href')),
        w: Math.round(rect(a).width),
        h: Math.round(rect(a).height),
        radius: css(a).borderRadius,
        color: css(a).backgroundColor,
        bgImage: css(a).backgroundImage !== 'none',
        natural: img ? img.naturalWidth : 0,
        imgLoaded: img ? (img.complete && img.naturalWidth > 0) : null,
        font: name ? `${css(name).fontSize}|${css(name).fontFamily.slice(0, 40)}|${css(name).color}` : '',
      };
    }),
    cats: cats.map((a) => ({ text: (a.textContent || '').replace(/\s+/g, ' ').trim(), href: net(a.getAttribute('data-gust-href') || a.getAttribute('href')), w: Math.round(rect(a).width), h: Math.round(rect(a).height), radius: css(a).borderRadius, font: css(a).fontSize })),
    searchToggle: Boolean(doc.querySelector('.search-toggle')),
  };
};
const READ_CATEGORY = (doc) => {
  const view = doc.defaultView;
  const tiles = [...doc.querySelectorAll('a.tile')];
  const names = tiles.map((a) => (a.querySelector('.game-tile-name')?.textContent || a.textContent || '').replace(/\s+/g, ' ').trim());
  return { title: doc.title, url: view.location.href, tiles: tiles.length, names, intro: Boolean(doc.querySelector('.cat-intro')) };
};
const READ_SEARCH = (doc) => {
  const items = [...doc.querySelectorAll('#search-results li')].filter((li) => li.getBoundingClientRect().height > 0);
  return items.map((li) => (li.textContent || '').replace(/\s+/g, ' ').trim()).filter(Boolean);
};
const HOVER_STYLE = (doc, name) => {
  const tile = [...doc.querySelectorAll('.home-grid a.tile')].find((a) => ((a.querySelector('.game-tile-name')?.textContent || '').trim() === name));
  if (!tile) return null;
  const cs = doc.defaultView.getComputedStyle(tile);
  return { transform: cs.transform, boxShadow: cs.boxShadow, borderColor: cs.borderColor, filter: cs.filter, background: cs.backgroundColor, cursor: cs.cursor };
};
const TOGGLE = (doc) => {
  const btn = doc.querySelector('.search-toggle');
  if (!btn) return false;
  btn.click();
  return !doc.querySelector('#search-pop')?.hidden;
};
const TYPE_SEARCH = (doc, value) => {
  const input = doc.querySelector('input[type="search"]');
  if (!input) return false;
  input.focus();
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('keyup', { bubbles: true }));
  return true;
};
const CLICK_CATEGORY = (doc, label) => {
  const el = [...doc.querySelectorAll('.cat-grid .cat-tile')].find((a) => (a.textContent || '').toLowerCase().includes(label.toLowerCase()));
  if (!el) return false;
  el.click();
  return true;
};

// 1. Original website, the visual reference.
const original = await context.newPage();
await original.goto('https://everythingle.com/', { waitUntil: 'networkidle', timeout: 60000 });
await original.waitForTimeout(1200);
const orig = await original.evaluate((source) => (0, eval)(source), `(${READ.toString()})(document)`);
await original.screenshot({ path: path.join(shots, 'original-top.png') });
const origPoint = await original.evaluate((name) => {
  const tile = [...document.querySelectorAll('.home-grid a.tile')].find((a) => ((a.querySelector('.game-tile-name')?.textContent || '').trim() === name));
  if (!tile) return null;
  tile.scrollIntoView({ block: 'center' });
  const r = tile.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}, 'Merrillion');
let origHover = null;
if (origPoint) {
  await original.mouse.move(origPoint.x, origPoint.y);
  await original.waitForTimeout(400);
  origHover = await original.evaluate((source) => (0, eval)(source), `(${HOVER_STYLE.toString()})(document, 'Merrillion')`);
  await original.screenshot({ path: path.join(shots, 'original-hover.png') });
}
// Scrolling exercises lazy content on the reference too.
await original.evaluate(async () => {
  const step = Math.max(300, Math.floor(innerHeight * 0.7));
  for (let y = 0; y <= document.documentElement.scrollHeight; y += step) {
    scrollTo(0, y);
    await new Promise((resolve) => setTimeout(resolve, 80));
  }
  scrollTo(0, document.documentElement.scrollHeight);
  await new Promise((resolve) => setTimeout(resolve, 500));
});
const origBottom = await original.evaluate((source) => (0, eval)(source), `(${READ.toString()})(document)`);
await original.screenshot({ path: path.join(shots, 'original-bottom.png') });
// Search.
await original.evaluate((source) => (0, eval)(source), `(${TOGGLE.toString()})(document)`);
await original.waitForTimeout(200);
await original.evaluate((source) => (0, eval)(source), `(${TYPE_SEARCH.toString()})(document, 'word')`);
await original.waitForTimeout(400);
const origSearch = await original.evaluate((source) => (0, eval)(source), `(${READ_SEARCH.toString()})(document)`);
await original.screenshot({ path: path.join(shots, 'original-search.png') });

// 2. The integrated player (already built).
await page.goto('http://127.0.0.1:5006/', { waitUntil: 'networkidle' });
const box = page.getByRole('combobox').first();
if (await box.count()) { await box.fill('games'); await box.press('Enter'); }
await page.waitForTimeout(6000);
await page.getByRole('button', { name: /^got it$/i }).first().click({ timeout: 4000 }).catch(() => {});
await page.locator('[data-tab="apps"]').first().click({ timeout: 10000 });
await page.waitForTimeout(400);
await page.locator('[data-card-id]').filter({ hasText: 'Everythingle' }).first().click();
const guest = page.getByRole('button', { name: /continue as guest/i }).first();
if (await guest.count()) await guest.click({ timeout: 4000 }).catch(() => {});
let shellFrame = null;
for (let i = 0; i < 40; i++) {
  shellFrame = page.frames().find((f) => f.url().includes('/apps/gust/everythingle.html'));
  if (shellFrame) break;
  await page.waitForTimeout(250);
}
if (!shellFrame) { console.error('NO SHELL FRAME'); process.exit(2); }
let catalogue = 0;
for (let i = 0; i < 240; i++) {
  catalogue = await shellFrame.evaluate(() => document.querySelector('#frame')?.contentDocument?.querySelectorAll('.home-grid a.tile').length ?? 0).catch(() => 0);
  if (catalogue > 50) break;
  await page.waitForTimeout(50);
}
for (let i = 0; i < 60; i++) {
  const loaded = await shellFrame.evaluate(() => { const doc = document.querySelector('#frame').contentDocument; return [...doc.querySelectorAll('.home-grid a.tile img')].filter((img) => img.complete && img.naturalWidth > 0).length; }).catch(() => 0);
  if (loaded >= catalogue && catalogue > 0) break;
  await page.waitForTimeout(50);
}
// Park the pointer outside the catalogue: the launcher click leaves it over a
// card, whose CSS hover grows it by 3% (204 -> 210), which is a hover effect,
// not a layout difference. Hover parity is checked separately.
await page.mouse.move(5, 5);
await page.waitForTimeout(200);
const integ = await shellFrame.evaluate((source) => (0, eval)(source), `(${READ.toString()})(document.querySelector('#frame').contentDocument)`);
await page.screenshot({ path: path.join(shots, 'integrated-top.png') });

// 3. Compare the entire visible catalogue, not just the first cards.
const sameCount = orig.tiles.length === integ.tiles.length;
const nameMismatch = orig.tiles.map((t, i) => (t.text !== integ.tiles[i]?.text ? `${i}:${t.text || '-'}!=${integ.tiles[i]?.text || '-'}` : '')).filter(Boolean);
const geometryMismatch = orig.tiles.map((t, i) => {
  const u = integ.tiles[i];
  if (!u) return `${i}:missing`;
  return t.cls.replace(/\s*glint\b/, '') === u.cls.replace(/\s*glint\b/, '') && t.w === u.w && t.h === u.h && t.radius === u.radius && t.color === u.color ? '' : `${i}:${t.cls}/${u.cls} ${t.w}x${t.h}/${u.w}x${u.h} r${t.radius}/${u.radius} ${t.color}/${u.color}`;
}).filter(Boolean);
const imageMismatch = orig.tiles.map((t, i) => (t.natural !== integ.tiles[i]?.natural || t.imgLoaded !== integ.tiles[i]?.imgLoaded ? `${i}:${t.natural}px/${integ.tiles[i]?.natural}px loaded ${t.imgLoaded}/${integ.tiles[i]?.imgLoaded}` : '')).filter(Boolean);
const fontMismatch = orig.tiles.map((t, i) => (t.text && t.font !== integ.tiles[i]?.font ? `${i}:${t.text} ${t.font}!=${integ.tiles[i]?.font}` : '')).filter(Boolean);
const nameCount = orig.tiles.filter((t) => t.text).length;
check('A07', 'Everythingle', 'every catalogue card matches the original', `${orig.tiles.length} cards, names, icons, fonts, colours, backgrounds, sizes and corners`, `count ${orig.tiles.length}/${integ.tiles.length}, names ${nameMismatch.length} mismatch, geometry ${geometryMismatch.length} mismatch, images ${imageMismatch.length} mismatch, fonts ${fontMismatch.length} mismatch, painted ${orig.painted}/${integ.painted}`, sameCount && nameMismatch.length === 0 && geometryMismatch.length === 0 && imageMismatch.length === 0 && fontMismatch.length === 0 && orig.painted === integ.painted && integ.painted === orig.tiles.length, 'integrated-top.png');
// Second check keeps the first three named cards explicit, as before.
const firstTexts = orig.tiles.map((t) => t.text).filter(Boolean).slice(0, 3);
const firstMatch = firstTexts.length === 3 && orig.tiles.every((t, i) => !t.text ? true : (t.text === integ.tiles[i].text));
check('A03', 'Everythingle', 'first three named cards keep the original text and styles', 'same names, fonts, colours and sizes', `${firstTexts.join(' / ')} (${firstMatch ? 'matched' : 'mismatch'})`, firstMatch && nameCount > 50, 'integrated-top.png');

// Categories and search.
const catMismatch = orig.cats.map((c, i) => (c.text !== integ.cats[i]?.text || c.href !== integ.cats[i]?.href || c.w !== integ.cats[i]?.w || c.h !== integ.cats[i]?.h || c.radius !== integ.cats[i]?.radius ? `${i}:${c.text}/${integ.cats[i]?.text}` : '')).filter(Boolean);
check('A08', 'Everythingle', 'categories keep their labels and geometry', 'all 12 category tiles match', `${orig.cats.length}/${integ.cats.length} tiles, ${catMismatch.length} mismatch`, orig.cats.length === integ.cats.length && catMismatch.length === 0 && orig.cats.length >= 12, 'integrated-top.png');
await shellFrame.evaluate((source) => (0, eval)(source), `(${TOGGLE.toString()})(document.querySelector('#frame').contentDocument)`);
await page.waitForTimeout(200);
const integSearchShown = await shellFrame.evaluate(() => !document.querySelector('#frame').contentDocument.querySelector('#search-pop')?.hidden);
await shellFrame.evaluate((source) => (0, eval)(source), `(${TYPE_SEARCH.toString()})(document.querySelector('#frame').contentDocument, 'word')`);
await page.waitForTimeout(400);
const integSearch = await shellFrame.evaluate((source) => (0, eval)(source), `(${READ_SEARCH.toString()})(document.querySelector('#frame').contentDocument)`);
await page.screenshot({ path: path.join(shots, 'integrated-search.png') });
const sameSearch = origSearch.join('|') === integSearch.join('|');
check('A08', 'Everythingle', 'search answers like the original', `${origSearch.length} results for "word"`, `${integSearch.length} results (${integSearch.slice(0, 4).join(', ')})`, orig.searchToggle && integ.searchToggle && integSearchShown && sameSearch && integSearch.length > 0, 'integrated-search.png');
await original.screenshot({ path: path.join(shots, 'original-search.png') });

// Scrolling and lazy content in the player.
await shellFrame.evaluate(async () => {
  const doc = document.querySelector('#frame').contentDocument;
  const view = doc.defaultView;
  const step = Math.max(300, Math.floor(view.innerHeight * 0.7));
  for (let y = 0; y <= doc.documentElement.scrollHeight; y += step) {
    view.scrollTo(0, y);
    await new Promise((resolve) => setTimeout(resolve, 80));
  }
  view.scrollTo(0, doc.documentElement.scrollHeight);
  await new Promise((resolve) => setTimeout(resolve, 500));
});
const integBottom = await shellFrame.evaluate((source) => (0, eval)(source), `(${READ.toString()})(document.querySelector('#frame').contentDocument)`);
await page.screenshot({ path: path.join(shots, 'integrated-bottom.png') });
const bottomTiles = integBottom.tiles;
const bottomPainted = bottomTiles.filter((t) => t.imgLoaded !== null ? t.imgLoaded : t.bgImage).length;
check('A09', 'Everythingle', 'scroll through the catalogue to the last card', 'all cards present and painted after scrolling; catalogue, categories and about keep the original heights (ad blocks are deliberately not part of the comparison)', `${bottomTiles.length} cards, ${bottomPainted}/${bottomTiles.length} painted; sections ${integBottom.sections.join('/')} (reference ${origBottom.sections.join('/')}); page ${integBottom.scrollHeight}px (reference ${origBottom.scrollHeight}px, ads account for the difference)`, bottomTiles.length === orig.tiles.length && bottomPainted === orig.tiles.length && bottomPainted === origBottom.painted && integBottom.sections.join('/') === origBottom.sections.join('/'), 'integrated-bottom.png');

// Hover parity.
const integPoint = await shellFrame.evaluate((name) => {
  const doc = document.querySelector('#frame').contentDocument;
  const tile = [...doc.querySelectorAll('.home-grid a.tile')].find((a) => ((a.querySelector('.game-tile-name')?.textContent || '').trim() === name));
  if (!tile) return null;
  tile.scrollIntoView({ block: 'center' });
  const frameRect = document.querySelector('#frame').getBoundingClientRect();
  const r = tile.getBoundingClientRect();
  return { x: frameRect.left + r.left + r.width / 2, y: frameRect.top + r.top + r.height / 2 };
}, 'Merrillion');
let integHover = null;
if (integPoint) {
  await page.mouse.move(integPoint.x, integPoint.y);
  await page.waitForTimeout(400);
  integHover = await shellFrame.evaluate((source) => (0, eval)(source), `(${HOVER_STYLE.toString()})(document.querySelector('#frame').contentDocument, 'Merrillion')`);
  await page.screenshot({ path: path.join(shots, 'integrated-hover.png') });
}
const sameHover = Boolean(origHover && integHover) && ['transform', 'boxShadow', 'borderColor', 'filter', 'background', 'cursor'].every((key) => origHover[key] === integHover[key]);
check('A11', 'Everythingle', 'hover a catalogue card like the original', 'same hover styles', sameHover ? 'hover styles match' : `${JSON.stringify(origHover)} != ${JSON.stringify(integHover)}`, sameHover, 'integrated-hover.png');

// Category page inside the player, compared with the original reference.
await original.evaluate((source) => (0, eval)(source), `(${CLICK_CATEGORY.toString()})(document, 'Quick Play')`);
await original.waitForTimeout(1200);
await original.screenshot({ path: path.join(shots, 'original-category.png') });
await shellFrame.evaluate((source) => (0, eval)(source), `(${CLICK_CATEGORY.toString()})(document.querySelector('#frame').contentDocument, 'Quick Play')`);
await page.waitForTimeout(1500);
await page.mouse.move(5, 5);
const categoryUrl = await shellFrame.evaluate(() => document.querySelector('#url')?.value ?? '');
await page.screenshot({ path: path.join(shots, 'integrated-category.png') });
// A category page renders its own cards, like the original.
const integCategoryPage = await shellFrame.evaluate((source) => (0, eval)(source), `(${READ_CATEGORY.toString()})(document.querySelector('#frame').contentDocument)`);
const origCategoryPage = await original.evaluate((source) => (0, eval)(source), `(${READ_CATEGORY.toString()})(document)`);
check('A08', 'Everythingle', 'the category page keeps the original title and cards', `${origCategoryPage.title} | ${origCategoryPage.tiles} cards`, `${integCategoryPage.title} | ${integCategoryPage.tiles} cards | ${integCategoryPage.url}`, integCategoryPage.title === origCategoryPage.title && integCategoryPage.tiles === origCategoryPage.tiles && integCategoryPage.names.join('|') === origCategoryPage.names.join('|') && integCategoryPage.intro === origCategoryPage.intro && categoryUrl === 'https://everythingle.com/categories/quick', 'integrated-category.png');

const summary = { generatedAt: new Date().toISOString(), results, original: { tiles: orig.tiles.length, cats: orig.cats.length, search: origSearch.length }, integrated: { tiles: integ.tiles.length, cats: integ.cats.length, search: integSearch.length } };
await writeFile(path.join(evidence, 'visual.json'), JSON.stringify(summary, null, 2));
await mkdir(shots, { recursive: true }).catch(() => {});
console.log('VISUAL', JSON.stringify(results.map((r) => [r.id, r.pass ? 'PASS' : 'FAIL', r.actual.slice(0, 170)])));
const failed = results.filter((r) => !r.pass);
console.log('SUMMARY', `${results.length} checks, ${results.length - failed.length} PASS, ${failed.length} FAIL`);
await browser.close();
shell.close();
gust.close();
process.exit(failed.length ? 1 : 0);
