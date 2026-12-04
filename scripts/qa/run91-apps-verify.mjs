// Run 9.1 — real-browser verification of the external applications.
//
// Every application is opened the way a visitor opens it: from the library
// search, through its own catalog card, then exercised inside the player that
// Geegle actually renders. A rendered iframe is not accepted as proof: the
// script waits for the destination's own interface and, in Chromium, completes
// a real interaction (a submitted Wordle guess, a scored Krillion dive).
//
//   bun run build && bunx vite preview --host 127.0.0.1 --port 4174
//   node scripts/qa/run91-apps-verify.mjs [baseUrl] [engine]
//
// Exit status 0 only when every check for every requested engine passed.

import { chromium, firefox, webkit } from 'playwright';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const base = process.argv[2] ?? 'http://127.0.0.1:4174';
const onlyEngine = process.argv[3];
// A later run records its own evidence without editing this harness.
const outDir = process.env.APPS_OUT_DIR ?? join(process.cwd(), 'docs', 'run91', 'apps');
mkdirSync(outDir, { recursive: true });

const engines = { chromium, firefox, webkit };
const results = [];

const SOURCE_FLAGS = JSON.stringify({
  'geegle-library-notice-dismissed': 'true',
  'geegle-account-reminder-off': '1',
});

async function prepare(context) {
  await context.addInitScript((flags) => {
    try {
      for (const [key, value] of Object.entries(flags)) localStorage.setItem(key, value);
      sessionStorage.setItem('geegle-account-reminder-dismissed', '1');
    } catch { /* storage disabled */ }
  }, JSON.parse(SOURCE_FLAGS));
}

/**
 * The visitor path: the landing search opens the library for the "games"
 * keyword, then the library's own search narrows it to one card and its launch
 * control is clicked.
 */
async function openCard(page, term, cardId) {
  const step = async (name, run) => {
    try {
      return await run();
    } catch (error) {
      throw new Error(`${cardId}/${name}: ${error.message.split('\n')[0]}`);
    }
  };
  await step('goto', () => page.goto(base + '/', { waitUntil: 'load' }));
  const landing = page.getByRole('combobox', { name: /search the web/i });
  const librarySearch = page.getByRole('combobox', { name: /search games, apps and proxies/i });
  await step('landing-search', async () => {
    // The app remembers the library view for the session, so a later visit can
    // land in the library instead of on the search page. Handle both.
    await Promise.race([
      landing.waitFor({ timeout: 20000 }),
      librarySearch.waitFor({ timeout: 20000 }),
    ]);
    if (await landing.isVisible().catch(() => false)) {
      await landing.fill('games');
      await landing.press('Enter');
    }
  });
  await step('library-search', async () => {
    await librarySearch.waitFor({ timeout: 20000 });
    await librarySearch.fill(term);
    await librarySearch.press('Enter');
  });
  await step('card', async () => {
    const card = page.locator(`[data-card-id="${cardId}"]`);
    await card.waitFor({ timeout: 20000 });
    await card.scrollIntoViewIfNeeded();
    await card.getByRole('button').first().click();
  });
}

/** Iframe elements the player owns; more than one means a duplicated mount. */
function playerFrameCount(page) {
  return page.locator('[data-game-player] iframe, [data-external-player] iframe').count();
}

async function waitForFrame(page, predicate, timeout = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const frame = page.frames().find(predicate);
    if (frame) return frame;
    await page.waitForTimeout(250);
  }
  throw new Error('frame did not appear');
}

/**
 * The persistent Geegle chrome: the top-left cluster must hold exactly EXIT and
 * the top-right cluster exactly FULLSCREEN. Everything else must live in the
 * secondary cluster whose base style hides it until hover or keyboard focus;
 * checking computed opacity while the pointer happens to sit over the player
 * would otherwise count hover-revealed buttons as persistent.
 */
async function playerChrome(page) {
  // Park the pointer over the middle of the destination. The old hover-on-the-
  // whole-player rule painted the cluster permanently at any position; this
  // position is what a player actually sees while using the application.
  await page.mouse.move(640, 450);
  await page.waitForTimeout(250);
  const player = page.locator('[data-game-player], [data-external-player]').first();
  return player.evaluate((root) => {
    const label = (node) => node.getAttribute('aria-label') ?? node.textContent?.trim() ?? '';
    const cluster = (selector) => {
      const box = root.querySelector(selector);
      return box ? [...box.querySelectorAll('button')].map(label) : [];
    };
    const secondary = root.querySelector('[data-player-secondary]');
    const secondaryStyle = secondary ? getComputedStyle(secondary) : null;
    // Everything the user can see and click that is not inside the secondary
    // cluster. Must be exactly EXIT and FULLSCREEN; the tools trigger itself is
    // transparent until hovered, so opacity is part of the test.
    const persistent = [...root.querySelectorAll('button')]
      .filter((button) => !secondary?.contains(button))
      .filter((button) => {
        const style = getComputedStyle(button);
        const rect = button.getBoundingClientRect();
        return (
          style.display !== 'none' &&
          style.visibility !== 'hidden' &&
          Number(style.opacity) > 0.05 &&
          rect.width > 0 &&
          rect.height > 0
        );
      })
      .map(label);
    return {
      exit: cluster('.absolute.left-3.top-3'),
      fullscreen: cluster('.absolute.right-3.top-3'),
      secondary: secondary ? [...secondary.querySelectorAll('button')].map(label) : [],
      secondaryHidden:
        Boolean(secondaryStyle) &&
        secondaryStyle.opacity === '0' &&
        secondaryStyle.pointerEvents === 'none',
      persistent,
    };
  });
}

/** The corner target must open the secondary actions (its touch/keyboard path). */
async function checkTools(page) {
  const trigger = page.locator('.player-tools-trigger');
  const box = await trigger.boundingBox();
  if (!box) return { hoverOpens: false, closesOnLeave: false, expanded: false };
  const read = () =>
    page.locator('[data-player-secondary]').evaluate((node) => {
      const style = getComputedStyle(node);
      return style.opacity === '1' && style.pointerEvents === 'auto';
    });
  // Hover opens the cluster and updates aria-expanded; moving off it closes it
  // again, so the tools cannot linger over the destination.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(250);
  const hoverOpens = await read();
  const expanded = (await trigger.getAttribute('aria-expanded')) === 'true';
  // The dock's layout box must be the trigger alone; a wide wrapper would
  // swallow clicks in the destination even while the cluster is closed.
  const dockWidth = await trigger.evaluate((node) => node.parentElement?.getBoundingClientRect().width ?? 0);
  await page.mouse.move(640, 450);
  await page.waitForTimeout(250);
  const closesOnLeave = !(await read());
  return { hoverOpens, closesOnLeave, expanded, dockWidth, dockNarrow: dockWidth <= 32 };
}

/** A touch screen has no hover: the trigger is visible, a tap opens, a tap in the destination closes. */
async function checkTouchTools(baseUrl) {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  });
  await prepare(context);
  const page = await context.newPage();
  try {
    await openCard(page, 'everythingle', 'everythingle');
    await waitForFrame(page, (frame) => frame.url().includes('everythingle.com'));
    const trigger = page.locator('.player-tools-trigger');
    const triggerVisible = await trigger.evaluate((node) => Number(getComputedStyle(node).opacity) > 0.5);
    await trigger.tap();
    await page.waitForTimeout(350);
    const read = () =>
      page.locator('[data-player-secondary]').evaluate((node) => {
        const style = getComputedStyle(node);
        return style.opacity === '1' && style.pointerEvents === 'auto';
      });
    const opened = await read();
    const expanded = (await trigger.getAttribute('aria-expanded')) === 'true';
    // Tapping the destination focuses its frame, which blurs this window.
    await page.touchscreen.tap(195, 420);
    await page.waitForTimeout(400);
    const closed = !(await read());
    return { triggerVisible, opened, expanded, closed };
  } finally {
    await context.close();
    await browser.close();
  }
}

/** Destination and attribution live in the information menu, not the player. */
async function checkProvenance(page, cardId) {
  const card = page.locator(`[data-card-id="${cardId}"]`);
  await card.scrollIntoViewIfNeeded();
  await card.locator('[data-card-info-button]').click();
  const panel = page.locator('[data-card-provenance]');
  await panel.waitFor({ timeout: 8000 });
  const text = (await panel.innerText()).replace(/\s+/g, ' ').trim();
  await page.getByRole('button', { name: 'Close details' }).click().catch(() => {});
  return {
    text: text.slice(0, 240),
    hasDestination: /Destination:\s*(https?:\/\/|Bundled with Geegle|In-app view)/.test(text),
    hasSource: /Source:\s*\S/.test(text),
  };
}

/** The proxy safety notice carries the destination the player no longer shows. */
async function checkProxyDestination(page) {
  let step = 'clear-search';
  try {
    // The active search is shared across tabs; 'xylora' matches no proxy and
    // would leave the grid empty.
    const search = page.getByRole('combobox', { name: /search games, apps and proxies/i });
    if (await search.count()) {
      await search.fill('');
      await search.press('Enter');
      await page.waitForTimeout(500);
    }
    step = 'tab';
    await page.locator('[data-tab="proxies"]').click({ timeout: 10000 });
    await page.waitForTimeout(900);
    step = 'open';
    // The proxy grid marks its cards aria-hidden while the tab settles, so a role
    // query can miss them; the visible text control is the reliable handle.
    await page.locator('button').filter({ hasText: /^Open$/ }).first().click({ timeout: 10000 });
    step = 'notice';
    const destination = page.locator('[data-proxy-destination]');
    await destination.waitFor({ timeout: 8000 });
    const text = (await destination.innerText()).replace(/\s+/g, ' ').trim();
    step = 'cancel';
    await page.locator('button').filter({ hasText: /^Cancel$/ }).first().click({ timeout: 10000 });
    return { text: text.slice(0, 220), hasUrl: /Destination:\s*https?:\/\//.test(text) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { step, error: message.split('\n').slice(0, 8).join(' | '), hasUrl: false };
  }
}

/** YouTube is an in-app view, never a file bundled with Geegle. */
async function checkYoutubeLabel(page) {
  const search = page.getByRole('combobox', { name: /search games, apps and proxies/i });
  await search.fill('youtube');
  await search.press('Enter');
  await page.waitForTimeout(800);
  const card = page.locator('[data-card-id="youtube"]');
  if (!(await card.count())) return { found: false, inApp: false, source: false };
  await card.locator('[data-card-info-button]').click();
  const panel = page.locator('[data-card-provenance]');
  await panel.waitFor({ timeout: 8000 });
  const text = (await panel.innerText()).replace(/\s+/g, ' ').trim();
  await page.getByRole('button', { name: 'Close details' }).click().catch(() => {});
  return {
    found: true,
    text: text.slice(0, 220),
    inApp: /Destination:\s*In-app view/.test(text),
    source: /privacy-enhanced/.test(text),
  };
}

/** Xylora is canceled: no search may surface an application or proxy card. */
async function checkXylora(page) {
  const search = page.getByRole('combobox', { name: /search games, apps and proxies/i });
  await search.fill('xylora');
  await search.press('Enter');
  await page.waitForTimeout(800);
  const cards = await page.locator('[data-card]').evaluateAll((nodes) =>
    nodes.map((node) => ({
      id: node.getAttribute('data-card-id'),
      title: node.getAttribute('data-card-title') ?? node.innerText.slice(0, 60),
    })),
  );
  return {
    cards,
    none: cards.every((card) => card.id !== 'xylora' && !/xylora/i.test(card.title)),
  };
}

async function checkFullscreen(page) {
  // WebKit's headless build does not expose the Fullscreen API. Record that
  // instead of claiming the toggle failed in an engine that cannot enter
  // fullscreen at all.
  const supported = await page.evaluate(() => document.fullscreenEnabled);
  if (!supported) return { supported: false, entered: false, toggledLabel: false, exited: false };
  const enter = page.getByRole('button', { name: 'Fullscreen', exact: true });
  await enter.click();
  await page.waitForTimeout(700);
  const entered = await page.evaluate(() => Boolean(document.fullscreenElement));
  const exit = page.getByRole('button', { name: 'Exit fullscreen', exact: true });
  const toggledLabel = (await exit.count()) > 0;
  if (entered) {
    await exit.click();
    await page.waitForTimeout(500);
  }
  const exited = await page.evaluate(() => Boolean(document.fullscreenElement));
  return { supported: true, entered, toggledLabel, exited };
}

/** Back to the library: the card is visible again and the search kept. */
async function checkBrowserBack(page, cardId, term) {
  await page.goBack({ timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(900);
  const card = page.locator(`[data-card-id="${cardId}"]`);
  const searchValue = await page.getByRole('combobox', { name: /search games, apps and proxies/i }).inputValue();
  return {
    playerClosed: (await playerFrameCount(page)) === 0,
    cardVisible: await card.isVisible().catch(() => false),
    searchKept: searchValue === term,
  };
}

async function checkExit(page, cardId, term) {
  await page.getByRole('button', { name: 'Back to library' }).click();
  await page.waitForTimeout(700);
  const card = page.locator(`[data-card-id="${cardId}"]`);
  const cardVisible = await card.isVisible();
  const searchValue = await page.getByRole('combobox', { name: /search games, apps and proxies/i }).inputValue();
  // EXIT must step off the history marker it pushed, or every close leaves a
  // dead Back entry behind. The traversal can land a tick after the click
  // (Chromium delays it while a fullscreen transition unwinds), so wait for it
  // instead of sampling once.
  let stateCleared = false;
  let stateSample = null;
  for (let attempt = 0; attempt < 30 && !stateCleared; attempt += 1) {
    stateSample = await page.evaluate(() => window.history.state);
    stateCleared = stateSample?.geeglePlayer == null;
    if (!stateCleared) await page.waitForTimeout(100);
  }
  return { cardVisible, searchValue, searchKept: searchValue === term, stateCleared, stateSample };
}

async function runEverythingle(page, deep) {
  const report = { app: 'Everythingle', cardId: 'everythingle' };
  await openCard(page, 'everythingle', 'everythingle');
  const frame = await waitForFrame(page, (f) => f.url().includes('everythingle.com'));
  await frame.waitForSelector('a[aria-label="Play Wordle Unlimited"]', { timeout: 30000 });
  report.destination = frame.url();
  report.tileFound = true;
  report.chrome = await playerChrome(page);
  report.tools = await checkTools(page);
  await page.screenshot({ path: join(outDir, `${report.app}-${engineName}-catalogue.png`) });

  if (deep) {
    await frame.locator('a[aria-label="Play Wordle Unlimited"]').click();
    await frame.waitForSelector('#board', { timeout: 30000 });
    await frame.waitForTimeout(1200);
    const closer = frame.locator('#dhelp button.cl');
    if (await closer.isVisible().catch(() => false)) await closer.click();
    await frame.locator('#board').click({ position: { x: 10, y: 10 } });
    await page.keyboard.type('slate');
    await page.waitForTimeout(400);
    const typed = (await frame.locator('.row').first().innerText()).replace(/\s+/g, '');
    if (typed.toUpperCase() !== 'SLATE') {
      // Keyboard focus can be swallowed by a cross-origin frame; the game's own
      // on-screen keyboard is the documented input path.
      for (const key of ['s', 'l', 'a', 't', 'e']) {
        await frame.locator(`#kb button[data-k="${key}"]`).click();
      }
    }
    await page.keyboard.press('Enter');
    await frame.waitForTimeout(1800);
    const classes = await frame.locator('.row').first().locator('.t').evaluateAll((tiles) =>
      tiles.map((tile) => tile.className),
    );
    const letters = (await frame.locator('.row').first().innerText()).replace(/\s+/g, '');
    report.guess = {
      typed,
      // Five evaluated tiles is the proof: the row was accepted and every
      // letter scored. Whether any tile is green depends on the day's word.
      evaluated: classes.length === 5 && classes.every((c) => /\bt [gxy]\b/.test(c)),
      submitted: classes.length === 5 && classes.every((c) => /\b[gxy]\b/.test(c)),
      letters,
      classes,
      revealed: classes.some((c) => /\b[gy]\b/.test(c)),
    };
    report.wordleUrl = frame.url();
    await page.screenshot({ path: join(outDir, `${report.app}-wordle-${engineName}.png`) });

    // Navigation between the site's own games, still inside the one player.
    await frame.locator('a.site-logo').click();
    await frame.waitForSelector('a[aria-label="Play Globle Unlimited"]', { timeout: 20000 });
    await frame.locator('a[aria-label="Play Globle Unlimited"]').click();
    await frame.waitForTimeout(2500);
    report.navigation = frame.url().includes('/games/globle/');
    await page.screenshot({ path: join(outDir, `${report.app}-navigation-${engineName}.png`) });
  }

  report.duplicateFrames = await playerFrameCount(page);
  report.fullscreen = await checkFullscreen(page);
  report.exit = await checkExit(page, 'everythingle', 'everythingle');
  report.framesAfterExit = await playerFrameCount(page);
  report.provenance = await checkProvenance(page, 'everythingle');

  // Reopening must reach the destination again from the same card.
  await openCard(page, 'everythingle', 'everythingle');
  const reopenedFrame = await waitForFrame(page, (candidate) => candidate.url().includes('everythingle.com'));
  await reopenedFrame.waitForSelector('a[aria-label="Play Wordle Unlimited"]', { timeout: 30000 });
  report.reopened = true;
  report.browserBack = await checkBrowserBack(page, 'everythingle', 'everythingle');
  return report;
}

async function runKrillion(page, deep) {
  const report = { app: 'Krillion', cardId: 'clkrillion', modes: {} };
  await openCard(page, 'krillion', 'clkrillion');
  const wrapper = await waitForFrame(page, (f) => f.url().includes('/games/krillion.html'));
  await wrapper.waitForSelector('button[data-mode="daily"]', { timeout: 20000 });
  report.destination = wrapper.url();
  report.modeChooser = true;

  for (const mode of ['daily', 'unlimited']) {
    await wrapper.locator(`button[data-mode="${mode}"]`).click();
    const embed = await waitForFrame(
      page,
      (f) => f.url().includes('krillion.cc/embed') && f.url().includes(`mode=${mode}`),
    );
    await embed.waitForSelector('.kr-input', { timeout: 40000 });
    const prompt = (await embed.locator('body').innerText()).replace(/\s+/g, ' ');
    const loaded = await wrapper.locator('#status, [data-krillion-status]').innerText().catch(() => '');
    const modeReport = {
      prompt: prompt.slice(0, 140),
      round: (prompt.match(/PROMPT \d+ OF 7/) ?? [])[0] ?? null,
      status: loaded,
    };

    if (deep) {
      // The daily prompt rotates every day, so submit an answer suited to the
      // prompt when it is one of the recurring ones and otherwise a plain
      // guess. Either way the game must evaluate it and offer the next round;
      // whether that day's answer scores is recorded, not assumed.
      let answer = 'Swan Lake';
      if (/natalie portman/i.test(prompt)) answer = 'Black Swan';
      else if (/tchaikovsky/i.test(prompt)) answer = 'Swan Lake';
      else if (/fabric/i.test(prompt)) answer = 'cotton';
      else if (/type of insurance/i.test(prompt)) answer = 'car';
      else if (/curry/i.test(prompt)) answer = 'korma';
      await embed.locator('.kr-input').fill(answer);
      await embed.getByRole('button', { name: 'DIVE', exact: true }).click();
      await embed.waitForTimeout(2600);
      const after = (await embed.locator('body').innerText()).replace(/\s+/g, ' ');
      modeReport.answer = answer;
      modeReport.scored = /\+\d+ PTS/.test(after);
      modeReport.result = (after.match(/“[^”]+”\s*\+\d+ PTS · sink \d+m/) ?? [])[0] ?? after.slice(-160);
      modeReport.nextButton = (await embed.getByRole('button', { name: /NEXT/i }).count()) > 0;
      modeReport.processed = modeReport.scored || modeReport.nextButton;
      if (modeReport.nextButton) {
        await embed.getByRole('button', { name: /NEXT/i }).click();
        await embed.waitForTimeout(2000);
        const next = (await embed.locator('body').innerText()).replace(/\s+/g, ' ');
        modeReport.nextRound = (next.match(/PROMPT \d+ OF 7/) ?? [])[0] ?? null;
        modeReport.progressed = modeReport.nextRound === 'PROMPT 2 OF 7';
      }
      await page.screenshot({ path: join(outDir, `Krillion-${mode}-dive-${engineName}.png`) });
    }
    report.modes[mode] = modeReport;
  }

  report.chrome = await playerChrome(page);
  report.tools = await checkTools(page);
  report.duplicateFrames = await playerFrameCount(page);
  report.fullscreen = await checkFullscreen(page);
  report.exit = await checkExit(page, 'clkrillion', 'krillion');
  report.framesAfterExit = await playerFrameCount(page);
  report.provenance = await checkProvenance(page, 'clkrillion');

  await openCard(page, 'krillion', 'clkrillion');
  const reopenedWrapper = await waitForFrame(page, (candidate) => candidate.url().includes('/games/krillion.html'));
  await reopenedWrapper.waitForSelector('button[data-mode="daily"]', { timeout: 20000 });
  report.reopened = true;
  report.browserBack = await checkBrowserBack(page, 'clkrillion', 'krillion');
  return report;
}

/**
 * The backup shows the day's published prompt, and only answers on that list
 * count. A fixed guess silently failed whenever the prompt rotated, so read the
 * site's own day file and answer the prompt it actually shows.
 */
async function backupAnswer(prompt) {
  const now = new Date();
  const epoch = new Date(2026, 8, 1);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = Math.max(1, Math.round((today - epoch) / 86400000) + 1);
  const shown = prompt.toUpperCase();
  for (const number of [day, day - 1, day + 1]) {
    const response = await fetch(`https://krillionunlimited.org/data/d/${number}.json`).catch(() => null);
    if (!response?.ok) continue;
    const data = await response.json();
    for (const entry of data.prompts ?? []) {
      const text = String(entry.text ?? '').toUpperCase();
      if (text && shown.includes(text)) {
        const answer = entry.answers?.[0]?.answer;
        if (answer) return answer;
      }
    }
  }
  return null;
}

async function runBackup(page, deep) {
  const report = { app: 'Krillion Backup', cardId: 'clkrillion-backup' };
  await openCard(page, 'krillion', 'clkrillion-backup');
  const frame = await waitForFrame(page, (f) => f.url().includes('krillionunlimited.org'));
  await frame.waitForSelector('#startBtn', { timeout: 30000 });
  report.destination = frame.url();
  report.title = await frame.title();
  report.artwork = await page.locator('[data-card-id="clkrillion-backup"] img').first().getAttribute('src').catch(() => null);

  if (deep) {
    await frame.locator('#startBtn').click({ force: true });
    await frame.waitForSelector('#promptBox:not([hidden])', { timeout: 15000 });
    report.prompt = (await frame.locator('#promptBox').innerText()).replace(/\s+/g, ' ');
    await frame.locator('#answerInput').scrollIntoViewIfNeeded();
    const answer = (await backupAnswer(report.prompt)) ?? 'El Capitan';
    report.answer = answer;
    await frame.locator('#answerInput').fill(answer);
    // The site's own submit control; Enter alone does not dispatch the form in
    // every browser path, and the player sandbox is a different document.
    await frame.locator('#submitBtn').click();
    await frame.waitForTimeout(2600);
    // The backup dismisses its feedback panel on a timer, so poll for it
    // instead of sampling once and missing the proof of submission.
    let feedback = '';
    for (let attempt = 0; attempt < 30; attempt += 1) {
      if (await frame.locator('#feedbackPanel').isVisible()) {
        feedback = (await frame.locator('#feedbackPanel').innerText()).replace(/\s+/g, ' ').trim();
        break;
      }
      await frame.waitForTimeout(100);
    }
    report.submitted = Boolean(feedback);
    report.feedback = feedback.slice(0, 200);
    // Then the round advances on its own, or through the panel's next control.
    let round = '';
    for (let attempt = 0; attempt < 40; attempt += 1) {
      round = (await frame.locator('#hudRound').innerText()).trim();
      if (round === 'PROMPT 2/7') break;
      const descend = frame.getByRole('button', { name: /DESCEND|NEXT PROMPT/i }).first();
      if (attempt === 10 && (await descend.count())) await descend.click({ force: true }).catch(() => {});
      await frame.waitForTimeout(200);
    }
    report.nextRound = round;
    report.progressed = round === 'PROMPT 2/7';
    await page.screenshot({ path: join(outDir, `${report.app.replace(/\s+/g, '-')}-${engineName}.png`) });
  }

  report.chrome = await playerChrome(page);
  report.tools = await checkTools(page);
  report.duplicateFrames = await playerFrameCount(page);
  report.fullscreen = await checkFullscreen(page);
  report.exit = await checkExit(page, 'clkrillion-backup', 'krillion');
  report.framesAfterExit = await playerFrameCount(page);
  report.provenance = await checkProvenance(page, 'clkrillion-backup');

  await openCard(page, 'krillion', 'clkrillion-backup');
  const reopenedFrame = await waitForFrame(page, (candidate) => candidate.url().includes('krillionunlimited.org'));
  // The site may resume a dive already in progress, so the intro button is not
  // guaranteed on reopen; the answer field is part of the game either way.
  await reopenedFrame.waitForSelector('#answerInput', { state: 'attached', timeout: 30000 });
  report.reopened = true;
  report.browserBack = await checkBrowserBack(page, 'clkrillion-backup', 'krillion');
  return report;
}

let engineName = '';

for (const [name, engine] of Object.entries(engines)) {
  if (onlyEngine && onlyEngine !== name) continue;
  engineName = name;
  const browser = await engine.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await prepare(context);
  const failures = [];
  const thirdParty = [];
  const crossProtocol = [];
  const externalPageErrors = [];
  let currentApp = 'startup';

  const page = await context.newPage();
  page.on('pageerror', (error) => {
    const message = error.message.split('\n')[0];
    if (isCrossProtocolFrameAccess(message)) {
      crossProtocol.push(message.slice(0, 200));
      return;
    }
    // The embedded destination's own trackers surface as page errors in
    // WebKit; they are the site's, not the shell's.
    if (/due to access control checks|clarity\.ms|googletagmanager|google-analytics|doubleclick/i.test(message)) {
      externalPageErrors.push({ app: currentApp, message: message.slice(0, 200) });
      return;
    }
    // Playwright also forwards errors thrown by cross-origin destinations.
    // Only a stack that resolves inside Geegle's own bundle is a shell error;
    // the rest belong to the site in the player and are reported separately.
    const stack = error.stack ?? '';
    if (stack.includes(base + '/assets/') || stack.includes(base + '/index.html')) {
      failures.push(`${currentApp}: pageerror: ${message}`);
    } else {
      externalPageErrors.push({ app: currentApp, message: message.slice(0, 200) });
    }
  });
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text().slice(0, 240);
    // A destination's own tracker refusing a cross-origin request is reported
    // against the wrapper document in some engines. It belongs to the embedded
    // site, not to Geegle's shell.
    if (/due to access control checks|clarity\.ms|googletagmanager|google-analytics|doubleclick/i.test(text)) {
      thirdParty.push(text.slice(0, 160));
      return;
    }
    const from = message.location().url ?? '';
    if (from.startsWith(base)) failures.push(text.slice(0, 200));
    else thirdParty.push(text.slice(0, 160));
  });
  // A destination served over https cannot inspect an http://127.0.0.1 parent;
  // WebKit reports that refusal as a page error. It is the destination's own
  // access attempt, caused by the local origin's protocol, not by Geegle, and
  // it cannot occur when the site is served over https.
  const isCrossProtocolFrameAccess = (text) =>
    /from accessing a frame with origin|Protocols must match|Blocked a frame with origin/.test(text);
  page.on('requestfailed', (request) => {
    if (request.url().startsWith(base)) failures.push(`requestfailed: ${request.url()}`);
  });

  const engineReport = {
    engine: name,
    apps: [],
    shellErrors: failures,
    thirdPartyErrors: [...new Set(thirdParty)].slice(0, 8),
    externalPageErrors: externalPageErrors.slice(0, 6),
    crossProtocolFrameAccess: [...new Set(crossProtocol)].slice(0, 4),
  };
  const deep = name === 'chromium';
  const onlyApp = process.env.RUN91_ONLY;

  for (const [label, fn] of [
    ['Everythingle', runEverythingle],
    ['Krillion', runKrillion],
    ['Krillion Backup', runBackup],
  ]) {
    if (onlyApp && onlyApp !== label) continue;
    try {
      currentApp = label;
      const app = await fn(page, deep);
      app.ok =
        Boolean(app.destination) &&
        app.chrome.exit.length === 1 &&
        app.chrome.exit[0] === 'Back to library' &&
        app.chrome.fullscreen.length === 1 &&
        app.chrome.fullscreen[0] === 'Fullscreen' &&
        app.chrome.secondaryHidden === true &&
        app.chrome.persistent.length === 2 &&
        app.chrome.persistent.includes('Back to library') &&
        app.chrome.persistent.includes('Fullscreen') &&
        app.tools?.hoverOpens === true &&
        app.tools?.closesOnLeave === true &&
        app.tools?.expanded === true &&
        app.tools?.dockNarrow === true &&
        app.provenance?.hasDestination === true &&
        app.provenance?.hasSource === true &&
        (!app.fullscreen.supported || (app.fullscreen.entered && app.fullscreen.toggledLabel)) &&
        !app.fullscreen.exited &&
        app.exit.cardVisible &&
        app.exit.searchKept &&
        app.exit.stateCleared &&
        app.duplicateFrames === 1 &&
        app.framesAfterExit === 0 &&
        app.reopened &&
        app.browserBack.playerClosed &&
        app.browserBack.cardVisible &&
        app.browserBack.searchKept;
      if (deep) {
        if (label === 'Everythingle') app.ok &&= Boolean(app.guess?.evaluated);
        if (label === 'Krillion') {
          app.ok &&= Boolean(app.modes.daily?.processed && app.modes.daily?.progressed);
          app.ok &&= Boolean(app.modes.unlimited?.processed && app.modes.unlimited?.progressed);
        }
        if (label === 'Krillion Backup') app.ok &&= Boolean(app.submitted && app.progressed);
      }
      engineReport.apps.push(app);
      if (!app.ok) failures.push(`${label}: checks failed ${JSON.stringify(app)}`.slice(0, 400));
    } catch (error) {
      engineReport.apps.push({ app: label, ok: false, error: error.message.split('\n')[0] });
      failures.push(`${label}: ${error.message.split('\n')[0]}`);
    }
  }

  if (name === 'chromium') {
    try {
      engineReport.youtube = await checkYoutubeLabel(page);
      if (!engineReport.youtube.found || !engineReport.youtube.inApp || !engineReport.youtube.source) {
        failures.push(`YouTube provenance: ${JSON.stringify(engineReport.youtube)}`.slice(0, 300));
      }
    } catch (error) {
      engineReport.youtube = { error: error.message.split('\n')[0] };
      failures.push(`YouTube provenance: ${engineReport.youtube.error}`);
    }
    try {
      engineReport.xylora = await checkXylora(page);
      if (!engineReport.xylora.none) {
        failures.push(`Xylora: search still shows ${JSON.stringify(engineReport.xylora.cards)}`);
      }
    } catch (error) {
      engineReport.xylora = { error: error.message.split('\n')[0], none: false };
      failures.push(`Xylora: ${engineReport.xylora.error}`);
    }
    try {
      engineReport.proxy = await checkProxyDestination(page);
      if (!engineReport.proxy.hasUrl) failures.push(`Proxy destination: ${engineReport.proxy.text}`);
    } catch (error) {
      engineReport.proxy = { error: error.message.split('\n')[0], hasUrl: false };
      failures.push(`Proxy destination: ${engineReport.proxy.error}`);
    }
    try {
      engineReport.touch = await checkTouchTools(base);
      if (!engineReport.touch.triggerVisible || !engineReport.touch.opened
        || !engineReport.touch.expanded || !engineReport.touch.closed) {
        failures.push(`Touch tools: ${JSON.stringify(engineReport.touch)}`);
      }
    } catch (error) {
      engineReport.touch = { error: error.message.split('\n')[0] };
      failures.push(`Touch tools: ${engineReport.touch.error}`);
    }
  }

  engineReport.pass = failures.length === 0;
  results.push(engineReport);
  await context.close();
  await browser.close();
}

console.log(JSON.stringify(results, null, 2));
process.exit(results.every((result) => result.pass) ? 0 : 1);
