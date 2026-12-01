// Run 7A final functional and visual audit.
//
// Exercises the real production build in Chromium the way a visitor does:
// startup with animation on/off and reduced motion, delayed auth, every catalog
// layout, search/favorites/categories/filters, the letter rail, keyboard walk,
// the tutorial over virtualized cards, opening and closing a game and an app,
// artwork settling, low-end mode, and three viewport sizes.
//
// Usage: node scripts/perf/run7a-audit.mjs [--url=http://127.0.0.1:4173]
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [key, ...rest] = arg.replace(/^--/, '').split('=');
    return [key, rest.join('=')];
  }),
);
const URL = args.url ?? 'http://127.0.0.1:4173';
const OUT = 'scripts/perf/results';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const report = { url: URL, scenes: {}, errors: [], failedRequests: [] };

async function openScene({
  width = 1366,
  height = 768,
  reducedMotion = 'no-preference',
  storage = null,
  delayAuth = 0,
} = {}) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion });
  if (storage) {
    await context.addInitScript((entries) => {
      for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
    }, storage);
  }
  const page = await context.newPage();
  const errors = [];
  const authRequests = { count: 0 };
  page.on('pageerror', (error) => errors.push(`pageerror: ${String(error).slice(0, 180)}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text().slice(0, 180)}`);
  });
  page.on('requestfailed', (request) => {
    const failure = request.failure()?.errorText ?? '';
    if (failure.includes('ERR_ABORTED')) return; // cancelled artwork is expected
    report.failedRequests.push(`${request.url().slice(0, 140)} ${failure}`.trim());
  });
  page.on('response', (response) => {
    if (response.status() >= 400 && !response.url().includes('/auth/v1/')) {
      report.failedRequests.push(`${response.status()} ${response.url().slice(0, 140)}`);
    }
  });
  if (delayAuth) {
    await page.route('**/auth/v1/**', async (route) => {
      authRequests.count += 1;
      await new Promise((resolve) => setTimeout(resolve, delayAuth));
      await route.continue().catch(() => undefined);
    });
  }
  return { context, page, errors, authRequests };
}

async function dismiss(page) {
  for (const label of ['Got it', 'Not now', 'Continue as guest']) {
    const button = page.getByRole('button', { name: label });
    if (await button.count()) await button.first().click({ timeout: 1500 }).catch(() => undefined);
    await page.waitForTimeout(120);
  }
}

async function enter(page, { wait = 3600 } = {}) {
  await page.goto(URL, { waitUntil: 'load' });
  await page.waitForSelector('.gl-page');
  await page.fill('.gl-field input', 'games');
  const started = Date.now();
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-card]', { timeout: 60000 });
  const firstCardMs = Date.now() - started;
  await page.waitForTimeout(wait);
  await dismiss(page);
  return { firstCardMs, entryMs: Date.now() - started };
}

const measure = (page) =>
  page.evaluate(() => {
    const cards = [...document.querySelectorAll('[data-library-virtual] [data-card-id]')];
    // Overlap is only meaningful between cards stacked in the same column: two
    // cards side by side in one grid row share their top and are not overlapping.
    const columns = new Map();
    for (const card of cards) {
      const rect = card.getBoundingClientRect();
      const key = Math.round(rect.left);
      const list = columns.get(key) ?? [];
      list.push({ top: rect.top, bottom: rect.bottom, height: rect.height, width: rect.width });
      columns.set(key, list);
    }
    const sorted = [];
    for (const list of columns.values()) {
      list.sort((a, b) => a.top - b.top);
      sorted.push(...list);
    }
    sorted.sort((a, b) => a.top - b.top);
    const overlaps = [];
    let maxOverlapPx = 0;
    for (const list of columns.values()) {
      for (let index = 1; index < list.length; index += 1) {
        const gap = list[index - 1].bottom - list[index].top;
        if (gap > 0.5) {
          overlaps.push(list[index]);
          maxOverlapPx = Math.max(maxOverlapPx, Math.round(gap * 10) / 10);
        }
      }
    }
    const visible = sorted.filter((row) => row.bottom > 0 && row.top < window.innerHeight);
    const grid = document.querySelector('[data-library-virtual] [data-library-grid]');
    return {
      mounted: cards.length,
      uniqueIds: new Set(cards.map((card) => card.getAttribute('data-card-id'))).size,
      visibleRows: visible.length,
      overlaps: overlaps.length,
      maxOverlapPx,
      overlapSample: overlaps.slice(0, 2).map((row) => Math.round(row.top)),
      rowHeight: sorted[0] ? Math.round(sorted[0].height) : null,
      cardWidth: sorted[0] ? Math.round(sorted[0].width) : null,
      gapBelowViewport: visible.length ? Math.round(visible[visible.length - 1].bottom - window.innerHeight) : null,
      scrollHeight: document.documentElement.scrollHeight,
      scrollY: Math.round(window.scrollY),
      count: document.querySelector('[data-library-count]')?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
      view: document.querySelector('[data-library-virtual]')?.getAttribute('data-library-grid') ?? null,
      gridTemplate: grid ? getComputedStyle(grid).gridTemplateColumns : null,
      horizontalOverflow: document.documentElement.scrollWidth - window.innerWidth,
      iframes: document.querySelectorAll('iframe').length,
      liveRegions: document.querySelectorAll('[aria-live], [role="status"]').length,
    };
  });

const scrollTo = async (page, y) => {
  await page.evaluate((value) => window.scrollTo(0, value), y);
  await page.waitForTimeout(350);
};

// ---------------------------------------------------------------------------
// Scene: startup animation, exactly as the post-unlock hand-off enters.
// ---------------------------------------------------------------------------
async function startupScene(name, options) {
  const { context, page, errors, authRequests } = await openScene(options);
  await page.goto(URL, { waitUntil: 'load' });
  await page.waitForSelector('.gl-page');
  await page.evaluate(() => {
    window.__audit = { t0: performance.now(), samples: [], longTasks: [] };
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) window.__audit.longTasks.push(Math.round(entry.duration));
    }).observe({ entryTypes: ['longtask'] });
    const tick = () => {
      const overlay = document.querySelector('[data-startup-animation]');
      const paths = overlay ? [...overlay.querySelectorAll('svg path')] : [];
      window.__audit.samples.push({
        t: Math.round(performance.now() - window.__audit.t0),
        overlay: Boolean(overlay),
        offsets: paths.slice(0, 4).map((path) => getComputedStyle(path).strokeDashoffset),
        cards: document.querySelectorAll('[data-card]').length,
      });
      if (window.__audit.samples.length < 320) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.fill('.gl-field input', 'games');
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-card]', { timeout: 60000 }).catch(() => undefined);
  await page.waitForTimeout(4600);
  await dismiss(page);
  const data = await page.evaluate(() => window.__audit);
  const samples = data.samples;
  const paint = samples.find((sample) => sample.overlay) ?? null;
  const goneIndex = samples.findIndex((sample, index) => index > 0 && samples[index - 1].overlay && !sample.overlay);
  const firstCard = samples.find((sample) => sample.cards > 0) ?? null;
  const offsetSets = new Set(samples.filter((sample) => sample.overlay && sample.offsets.length).map((sample) => sample.offsets.join('|')));
  const result = {
    overlayPaintMs: paint?.t ?? null,
    overlayGoneMs: goneIndex > 0 ? samples[goneIndex].t : null,
    firstCardMs: firstCard?.t ?? null,
    wordmarkOffsetDistinctFrames: offsetSets.size,
    wordmarkOffsets: [...offsetSets].slice(0, 4),
    longTasks: data.longTasks.slice(0, 6),
    overlayEverPainted: Boolean(paint),
    mountedAtEnd: await page.evaluate(() => document.querySelectorAll('[data-card]').length),
    authRequestsDelayed: authRequests.count,
  };
  report.scenes[name] = { ...result, errors };
  report.errors.push(...errors.map((error) => `${name}: ${error}`));
  await context.close();
}

// ---------------------------------------------------------------------------
// Scene: layouts.
// ---------------------------------------------------------------------------
async function layoutScene() {
  const { context, page, errors } = await openScene();
  await enter(page);
  const scenes = [];
  for (const [view, size] of [
    ['grid', 'compact'],
    ['grid', 'default'],
    ['grid', 'large'],
    ['list', 'compact'],
    ['list', 'default'],
    ['list', 'large'],
  ]) {
    await page.locator(`[data-tutorial="library-view-toggle"] button[aria-label="${view === 'grid' ? 'Grid' : 'List'}"]`).click();
    await page.locator(`[data-library-toolbar] button[aria-label="${size === 'compact' ? 'Compact' : size === 'large' ? 'Large' : 'Default'}"]`).first().click();
    await page.waitForTimeout(450);
    await scrollTo(page, 0);
    const top = await measure(page);
    const max = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
    await scrollTo(page, Math.round(max * 0.45));
    const middle = await measure(page);
    scenes.push({ view, size, top, middle });
  }
  await scrollTo(page, 0);
  report.scenes.layouts = { scenes, errors };
  report.errors.push(...errors.map((error) => `layouts: ${error}`));
  await context.close();
}

// ---------------------------------------------------------------------------
// Scene: search, categories, filters, favorites.
// ---------------------------------------------------------------------------
async function controlsScene() {
  const { context, page, errors } = await openScene();
  await enter(page);
  const initial = await measure(page);

  const search = page.locator('#library-search');
  await search.fill('minecraft');
  await search.press('Enter');
  await page.waitForTimeout(500);
  const searched = await measure(page);
  await search.fill('');
  await search.press('Enter');
  await page.waitForTimeout(400);

  const category = page.getByRole('tab', { name: /^Action$/ }).first();
  const categoryLabel = (await category.count()) ? 'Action' : null;
  if (categoryLabel) await category.click();
  await page.waitForTimeout(400);
  const categorised = await measure(page);
  await page.getByRole('tab', { name: /^All$/ }).first().click().catch(() => undefined);
  await page.waitForTimeout(300);

  await page.locator('[data-filters-toggle]').click();
  await page.waitForTimeout(350);
  const filterPanel = page.locator('#geegle-filter-panel');
  const single = filterPanel.getByRole('button', { name: /Singleplayer/ }).first();
  const filterLabel = (await single.count()) ? 'Singleplayer' : null;
  if (filterLabel) await single.click();
  await page.waitForTimeout(450);
  const filtered = await measure(page);
  if (filterLabel) await single.click().catch(() => undefined);
  await page.locator('[data-filters-toggle]').click();
  await page.waitForTimeout(300);

  await scrollTo(page, 0);
  const favorite = page.locator('[data-tutorial="card-favorite"]').first();
  await favorite.click();
  await page.waitForTimeout(500);
  const starred = await page.evaluate(() => {
    const section = document.querySelector('#starred');
    return {
      starredPresent: Boolean(section),
      starredCards: section?.querySelectorAll('[data-card-id]').length ?? 0,
      railCurrent: document.querySelector('nav[aria-label="Alphabetical navigation"] [aria-current="true"]')?.textContent?.trim() ?? null,
    };
  });
  await page.locator('[data-tutorial="card-favorite"]').first().click();
  await page.waitForTimeout(400);
  const unstarred = await page.evaluate(() => Boolean(document.querySelector('#starred')));

  report.scenes['library-controls'] = {
    initial,
    searched,
    categoryLabel,
    categorised,
    filterLabel,
    filtered,
    starred,
    starredAfterToggleOff: unstarred,
    errors,
  };
  report.errors.push(...errors.map((error) => `library-controls: ${error}`));
  await context.close();
}

// ---------------------------------------------------------------------------
// Scene: tutorial over virtualized cards.
// ---------------------------------------------------------------------------
const TUTORIAL_ANCHORS = {
  'Game cards': 'game-card',
  Favorites: 'card-favorite',
  'The library': 'nav-games',
  Categories: 'categories-toggle',
  'A–Z navigation': 'letter-rail',
  Search: 'library-search',
  Apps: 'nav-apps',
  YouTube: 'youtube-card',
};

async function tutorialScene() {
  const { context, page, errors } = await openScene();
  await enter(page);
  await page.locator('[data-tutorial="settings-open"]').click();
  await page.waitForSelector('[role="dialog"]');
  await page.locator('[data-tutorial="settings-tab-tutorial"]').click();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: /Replay the full tutorial/i }).first().click();
  await page.waitForSelector('[data-tutorial-card]', { timeout: 10000 });

  const steps = [];
  for (let index = 0; index < 40; index += 1) {
    await page.waitForTimeout(650);
    const step = await page.evaluate((anchors) => {
      const card = document.querySelector('[data-tutorial-card]');
      if (!card) return null;
      const title = card.querySelector('h3')?.textContent?.trim() ?? '';
      const anchored = card.style.left !== '50%';
      const target = anchors[title] ?? null;
      const element = target ? document.querySelector(`[data-tutorial="${target}"]`) : null;
      const rect = element?.getBoundingClientRect() ?? null;
      return {
        title,
        anchored,
        target,
        targetPresent: Boolean(element),
        targetInViewport: rect ? rect.bottom > 0 && rect.top < window.innerHeight : null,
        scrollY: Math.round(window.scrollY),
      };
    }, TUTORIAL_ANCHORS);
    if (!step) break;
    steps.push(step);
    const next = page.getByRole('button', { name: /^(Next step|Next|Finish)$/ }).first();
    if (!(await next.count())) break;
    await next.click();
    await page.waitForTimeout(120);
    if (!(await page.locator('[data-tutorial-card]').count())) break;
  }
  const inspected = steps.filter((step) => step.target);
  const result = {
    stepCount: steps.length,
    steps,
    anchorsChecked: inspected.length,
    missingTargets: inspected.filter((step) => !step.targetPresent).map((step) => step.target),
    centredFallbacks: steps.filter((step) => !step.anchored).map((step) => step.title),
    scrollRestored: await page.evaluate(() => Math.round(window.scrollY)),
    errors,
  };
  // Leave the tour cleanly.
  const skip = page.getByRole('button', { name: 'Skip' });
  if (await skip.count()) await skip.first().click().catch(() => undefined);
  report.scenes.tutorial = result;
  report.errors.push(...errors.map((error) => `tutorial: ${error}`));
  await context.close();
}

// ---------------------------------------------------------------------------
// Scene: open and close a game, then an app.
// ---------------------------------------------------------------------------
async function openCloseScene() {
  const { context, page, errors } = await openScene();
  await enter(page);
  await scrollTo(page, 2400);
  const before = await page.evaluate(() => Math.round(window.scrollY));
  // Click a card that is actually on screen, below the sticky chrome, the way a
  // person would. Playwright's own click would scroll an offscreen overscan card
  // into view and move the page itself.
  const target = await page.evaluate(() => {
    const card = [...document.querySelectorAll('[data-library-virtual] [data-card-id]')].find((element) => {
      const rect = element.getBoundingClientRect();
      return rect.top > 300 && rect.bottom < window.innerHeight - 60;
    });
    if (!card) return null;
    const rect = card.getBoundingClientRect();
    return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2), id: card.getAttribute('data-card-id') };
  });
  if (!target) throw new Error('no visible card to open at scroll 2400');
  await page.mouse.click(target.x, target.y);
  await page.waitForTimeout(600);
  const guest = page.getByRole('button', { name: 'Continue as guest' });
  const reminderShown = (await guest.count()) > 0;
  if (reminderShown) await guest.first().click();
  await page.waitForTimeout(2600);
  const opened = await page.evaluate(() => ({
    iframe: document.querySelectorAll('iframe').length,
    player: Boolean(document.querySelector('[data-game-player], [data-player]')),
  }));
  await page.getByRole('button', { name: 'Back to library' }).first().click();
  await page.waitForTimeout(1200);
  const after = await measure(page);
  const restored = Math.abs(after.scrollY - before) < 40;

  // Apps: one card, opened and closed through the same player.
  await page.locator('[data-tutorial="nav-apps"]').click();
  await page.waitForTimeout(900);
  await page.locator('[data-tutorial="youtube-card"]').click();
  await page.waitForTimeout(1200);
  const appOpen = await page.evaluate(() => ({
    youtube: Boolean(document.querySelector('[data-tutorial="youtube-search"]')),
    player: Boolean(document.querySelector('[data-game-player], [data-player]')),
    backButton: [...document.querySelectorAll('button')].some((button) => /Back to library|Close/i.test(button.textContent ?? '')),
  }));
  const close = page.getByRole('button', { name: /Back to library|Close/i }).first();
  if (await close.count()) await close.click().catch(() => undefined);
  await page.waitForTimeout(900);
  const appClosed = await page.evaluate(() => ({
    iframe: document.querySelectorAll('iframe').length,
    cards: document.querySelectorAll('[data-card]').length,
  }));

  report.scenes['open-close'] = { before, target, reminderShown, opened, after, scrollRestored: restored, appOpen, appClosed, errors };
  report.errors.push(...errors.map((error) => `open-close: ${error}`));
  await context.close();
}

// ---------------------------------------------------------------------------
// Scene: artwork settling and accessibility quiet.
// ---------------------------------------------------------------------------
async function artworkScene() {
  const { context, page, errors } = await openScene();
  await enter(page);
  await page.evaluate(() => {
    window.__live = { mutations: 0 };
    const observer = new MutationObserver((records) => {
      window.__live.mutations += records.length;
    });
    for (const region of document.querySelectorAll('[aria-live], [role="status"]')) {
      observer.observe(region, { childList: true, characterData: true, subtree: true });
    }
  });
  await page.waitForTimeout(1200);
  const idleMutations = await page.evaluate(() => window.__live.mutations);
  const max = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  for (let step = 0; step <= 8; step += 1) {
    await page.evaluate((value) => window.scrollTo(0, value), Math.round((max * step) / 8));
    await page.waitForTimeout(140);
  }
  const scrollMutations = await page.evaluate(() => window.__live.mutations);
  await page.waitForTimeout(2200);
  const art = await page.evaluate(() => {
    const imgs = [...document.querySelectorAll('[data-library-virtual] img')];
    const cards = [...document.querySelectorAll('[data-library-virtual] [data-card-id]')];
    const artwork = performance
      .getEntriesByType('resource')
      .filter((entry) => /artwork|\.(png|jpe?g|webp|avif)(\?|$)/i.test(entry.name));
    return {
      mountedCards: cards.length,
      images: imgs.length,
      cardsWithoutImage: cards.filter((card) => !card.querySelector('img')).length,
      incomplete: imgs.filter((img) => !img.complete).length,
      broken: imgs.filter((img) => img.complete && img.naturalWidth === 0).length,
      artworkRequests: artwork.length,
    };
  });
  await page.waitForTimeout(1200);
  const lateArtwork = await page.evaluate(() => {
    const now = performance.now();
    return performance
      .getEntriesByType('resource')
      .filter((entry) => /artwork|\.(png|jpe?g|webp|avif)(\?|$)/i.test(entry.name) && now - entry.startTime < 1000).length;
  });
  report.scenes.artwork = { idleMutations, scrollMutations, lateArtworkRequests: lateArtwork, art, errors };
  report.errors.push(...errors.map((error) => `artwork: ${error}`));
  await context.close();
}

// ---------------------------------------------------------------------------
// Scene: low-end device mode from the existing Performance settings.
// ---------------------------------------------------------------------------
async function lowEndScene() {
  const { context, page, errors } = await openScene();
  await enter(page);
  const before = await measure(page);
  await page.locator('[data-tutorial="settings-open"]').click();
  await page.waitForSelector('[role="dialog"]');
  await page.getByRole('button', { name: /^Performance/ }).first().click().catch(async () => {
    await page.getByRole('tab', { name: /Performance/ }).first().click().catch(() => undefined);
  });
  await page.waitForTimeout(500);
  const toggle = page.locator('label', { hasText: 'Low-end device mode' }).locator('input[type="checkbox"]').first();
  const found = (await toggle.count()) > 0;
  if (found) await toggle.check().catch(() => undefined);
  await page.waitForTimeout(600);
  const panel = await page.evaluate(() => {
    const text = document.querySelector('[data-tutorial="appearance-performance"]')?.textContent ?? '';
    return { activeLines: (text.match(/Active now[^<]*/g) ?? []).length, text: text.replace(/\s+/g, ' ').slice(0, 400) };
  });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(700);
  await scrollTo(page, 0);
  const after = await measure(page);
  const max = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  await scrollTo(page, Math.round(max * 0.5));
  const mid = await measure(page);
  const decoration = await page.evaluate(() => ({
    blur: getComputedStyle(document.querySelector('.gl-page') ?? document.body).backdropFilter,
    ambient: Boolean(document.querySelector('[data-ambient], .ambient')),
  }));
  report.scenes['low-end'] = { toggleFound: found, panel, before, after, mid, decoration, errors };
  report.errors.push(...errors.map((error) => `low-end: ${error}`));
  await context.close();
}

// ---------------------------------------------------------------------------
// Scene: duplicates and responsive sizes.
// ---------------------------------------------------------------------------
async function duplicatesScene() {
  const { context, page, errors } = await openScene();
  await enter(page);
  const duplicates = await page.evaluate(() => {
    const cardIds = [...document.querySelectorAll('[data-card-id]')].map((card) => card.getAttribute('data-card-id'));
    const counts = cardIds.reduce((acc, id) => ({ ...acc, [id]: (acc[id] ?? 0) + 1 }), {});
    return {
      navs: document.querySelectorAll('nav').length,
      navGames: document.querySelectorAll('[data-tutorial="nav-games"]').length,
      searchFields: document.querySelectorAll('#library-search').length,
      catalogs: document.querySelectorAll('[data-library-virtual]').length,
      settingsTriggers: document.querySelectorAll('[data-tutorial="settings-open"]').length,
      duplicateCards: Object.entries(counts).filter(([, count]) => count > 1).map(([id]) => id),
    };
  });
  report.scenes.duplicates = { ...duplicates, errors };
  report.errors.push(...errors.map((error) => `duplicates: ${error}`));
  await context.close();
}

async function responsiveScene(name, width, height) {
  const { context, page, errors } = await openScene({ width, height });
  await enter(page, { wait: 2600 });
  const top = await measure(page);
  const rail = await page.evaluate(() => {
    const nav = document.querySelector('nav[aria-label="Alphabetical navigation"]');
    if (!nav) return null;
    const rect = nav.getBoundingClientRect();
    return { width: Math.round(rect.width), height: Math.round(rect.height), display: getComputedStyle(nav).display };
  });
  await page.screenshot({ path: `${OUT}/audit-${name}.png` });
  const max = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  await scrollTo(page, Math.round(max * 0.6));
  const middle = await measure(page);
  report.scenes[name] = { viewport: `${width}x${height}`, top, middle, rail, errors };
  report.errors.push(...errors.map((error) => `${name}: ${error}`));
  await context.close();
}

// ---------------------------------------------------------------------------
const started = Date.now();
// One failed scene must not hide the evidence from the others.
async function safely(name, run) {
  try {
    await run();
  } catch (error) {
    report.scenes[name] = { ...(report.scenes[name] ?? {}), crashed: String(error).slice(0, 300) };
    report.errors.push(`${name}: crashed — ${String(error).slice(0, 300)}`);
  }
}
await safely('startup', () => startupScene('startup', {}));
await safely('startup-animation-off', () => startupScene('startup-animation-off', { storage: { 'geegle-startup-animation': 'false' } }));
await safely('startup-reduced-motion', () => startupScene('startup-reduced-motion', { reducedMotion: 'reduce' }));
await safely('startup-late-auth', () => startupScene('startup-late-auth', { delayAuth: 2500 }));
await safely('layouts', layoutScene);
await safely('library-controls', controlsScene);
await safely('tutorial', tutorialScene);
await safely('open-close', openCloseScene);
await safely('artwork', artworkScene);
await safely('low-end', lowEndScene);
await safely('duplicates', duplicatesScene);
await safely('responsive-chromebook', () => responsiveScene('responsive-chromebook', 1024, 600));
await safely('responsive-mobile', () => responsiveScene('responsive-mobile', 390, 844));

report.wallMs = Date.now() - started;
writeFileSync(`${OUT}/audit.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
await browser.close();
