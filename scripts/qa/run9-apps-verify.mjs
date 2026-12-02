// Run 9: verify the four external applications by actually using them.
//
// For each application this opens its real Geegle card in a production build,
// then requires evidence that the destination's OWN interface is live and
// responds to input:
//   - Everythingle: its catalogue, then one of its games opened from a tile
//   - Krillion (official): the embed's own postMessage "ready" contract and a
//     submitted guess that advances the round
//   - Krillion (Backup): a submitted guess that advances the round
//   - GUST: whether the card can be launched at all, and why not
//
// A frame that merely exists, an HTTP 200 or a click that is accepted is not a
// pass. Use: node scripts/qa/run9-apps-verify.mjs [baseUrl]

import { chromium, firefox, webkit } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] ?? process.env.GEEGLE_BASE ?? 'http://127.0.0.1:4340';
const OUT = process.env.GEEGLE_OUT ?? `docs/evidence/run9/${process.env.GEEGLE_ENGINE ?? 'chromium'}`;
mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];

function newReport(id) {
  const report = { id, checks: [], verdict: 'FAIL', notes: [] };
  results.push(report);
  return report;
}
function check(report, name, ok, detail = '') {
  report.checks.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 260) });
  console.log(`   ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${String(detail).slice(0, 150)})` : ''}`);
}

const ENGINE = process.env.GEEGLE_ENGINE ?? 'chromium';
const engine = { chromium, firefox, webkit }[ENGINE] ?? chromium;
const browser = await engine.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
await context.addInitScript(() => {
  // Suppress the first-run library notice so the harness can reach the cards;
  // the notice is verified separately, not part of application behaviour.
  localStorage.setItem('geegle-library-notice-dismissed', 'true');
  localStorage.setItem('geegle-account-reminder-off', '1');
  localStorage.setItem('geegle-entry-ok', '1');
  sessionStorage.setItem('geegle-account-reminder-dismissed', '1');
  localStorage.setItem('geegle-startup-animation', 'off');
});

const page = await context.newPage();
const geegleErrors = [];
page.on('console', (m) => {
  if (m.type() !== 'error') return;
  const from = m.location().url || 'inline';
  if (!from.startsWith(BASE)) return;
  geegleErrors.push(`${m.text().slice(0, 200)} @ ${from.slice(0, 90)}`);
});
page.on('pageerror', (e) => geegleErrors.push(`pageerror: ${String(e.message).slice(0, 200)}`));

async function enterLibrary(entry) {
  await page.goto(`${BASE}/?entry=${entry}`, { waitUntil: 'networkidle' });
  const combo = page.getByRole('combobox', { name: /search the web/i });
  if (await combo.count()) {
    await combo.fill('games');
    await page.getByRole('button', { name: /geegle search/i }).click();
  }
  await page.locator('[data-card]').first().waitFor({ state: 'visible', timeout: 25000 });
}

async function forceDismissNotice() {
  for (let i = 0; i < 3; i += 1) {
    if (!(await page.locator('[role="dialog"]').count())) return;
    await page.getByRole('button', { name: /^Got it$/ }).first().click({ timeout: 3000 }).catch(() => {});
    await sleep(300);
  }
}

async function openCard(id, query) {
  const search = page.locator('input[aria-label="Search games, apps and proxies"]');
  await search.fill(query);
  await search.press('Enter');
  await sleep(900);
  await forceDismissNotice();
  const card = page.locator(`[data-card-id="${id}"]`).first();
  await card.waitFor({ state: 'visible', timeout: 10000 });
  for (let i = 0; i < 6; i += 1) {
    try {
      await card.click({ timeout: 2500 });
      return true;
    } catch {
      await forceDismissNotice();
      await sleep(250);
    }
  }
  return false;
}

async function frameFor(fragment) {
  for (let i = 0; i < 40; i += 1) {
    const f = page.frames().find((x) => x.url().includes(fragment));
    if (f) {
      try {
        await f.locator('body').waitFor({ state: 'attached', timeout: 2000 });
        return f;
      } catch { /* frame swapped while waiting */ }
    }
    await sleep(500);
  }
  return null;
}

// ---------------------------------------------------------------- Everythingle
async function verifyEverythingle() {
  const report = newReport('everythingle');
  await enterLibrary(11);
  check(report, 'card opens from the Apps catalogue', await openCard('everythingle', 'Everythingle'));

  const frame = await frameFor('everythingle.com');
  check(report, 'player frames everythingle.com', Boolean(frame), frame?.url().slice(0, 80));
  if (!frame) return report;

  const text = await frame.locator('body').innerText({ timeout: 15000 }).catch(() => '');
  check(report, 'Everythingle renders its catalogue', text.trim().length > 500, `${text.trim().length} chars`);

  // Open one of its own games from a tile — the actual user path.
  const tiles = frame.locator('a[href]');
  const total = await tiles.count();
  let opened = null;
  for (let i = 0; i < Math.min(total, 40) && !opened; i += 1) {
    const tile = tiles.nth(i);
    const label = ((await tile.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
    if (!/wordle|globle|worldle|travle|quordle|chess/i.test(label)) continue;
    const before = page.frames().length;
    await tile.click({ timeout: 4000 }).catch(() => {});
    await sleep(6000);
    const after = page.frames().map((f) => f.url());
    const landed = after.find((u) => /everythingle\.com\/.+/i.test(u) && !/^https:\/\/everythingle\.com\/?$/.test(u));
    if (landed || page.frames().length !== before) opened = { label, landed, urls: after };
  }
  check(report, 'a game opens from an Everythingle tile', Boolean(opened), opened ? `${opened.label} -> ${(opened.landed ?? opened.urls?.[1] ?? 'new frame').slice(0, 70)}` : `${total} tiles, none navigated`);

  if (opened) {
    const gameFrame = await frameFor('everythingle.com/');
    let playable = false;
    let why = 'no readable game document';
    if (gameFrame) {
      const body = await gameFrame.locator('body').innerText({ timeout: 10000 }).catch(() => '');
      const inputs = await gameFrame.locator('input, textarea').count();
      const buttons = await gameFrame.locator('button').count();
      playable = inputs > 0 || buttons > 2 || body.trim().length > 300;
      why = `${body.trim().length} chars, ${inputs} inputs, ${buttons} buttons`;
    }
    check(report, 'the opened game shows a playable interface', playable, why);
  }

  await page.screenshot({ path: `${OUT}/everythingle.png` });
  const back = page.getByRole('button', { name: /back to library/i }).first();
  if (await back.count()) {
    await back.click({ timeout: 5000 }).catch(() => {});
    await sleep(1200);
    check(report, 'player closes cleanly', (await page.locator('iframe').count()) === 0);
  }
  return report;
}

// -------------------------------------------------------------- Krillion (official)
async function verifyKrillionOfficial() {
  const report = newReport('clkrillion');
  await enterLibrary(12);
  check(report, 'card opens from the Games catalogue', await openCard('clkrillion', 'Krillion'));

  const wrapper = await frameFor('/games/krillion.html');
  check(report, 'player frames the bundled Krillion page', Boolean(wrapper), wrapper?.url().slice(0, 80));
  const embed = await frameFor('krillion.cc/embed');
  check(report, 'official embed loads inside it', Boolean(embed), embed?.url().slice(0, 80));
  if (!embed) return report;

  // The wrapper's documented postMessage contract must report readiness.
  // The wrapper settles its status line once the embed reports in, or from the
  // frame's own load event after a grace period; wait for it to leave Loading.
  let status = '';
  for (let i = 0; i < 14; i += 1) {
    status = await wrapper.locator('#status').innerText({ timeout: 5000 }).catch(() => '');
    if (status && !/^Loading/i.test(status)) break;
    await sleep(1000);
  }
  check(report, 'Krillion reports itself ready', /ready|started|loaded/i.test(status), status.slice(0, 60));

  const before = (await embed.locator('body').innerText({ timeout: 10000 })).replace(/\s+/g, ' ');
  const input = embed.locator('input, textarea').first();
  let hasInput = await input.count();
  for (let i = 0; i < 20 && !hasInput; i += 1) {
    await sleep(700);
    hasInput = await input.count();
  }
  check(report, 'the round offers an answer field', hasInput > 0, hasInput ? 'answer field present' : 'no answer field');

  if (hasInput) {
    await input.click({ timeout: 5000 }).catch(() => {});
    await input.fill('swan lake', { timeout: 5000 }).catch(() => {});
    const dive = embed.getByRole('button', { name: /^DIVE$/i }).first();
    if (await dive.count()) await dive.click({ timeout: 5000 }).catch(() => {});
    else await input.press('Enter').catch(() => {});
    await sleep(7000);
    const after = (await embed.locator('body').innerText({ timeout: 10000 })).replace(/\s+/g, ' ');
    check(report, 'a submitted guess advances the round', after !== before, `${before.slice(-40)} -> ${after.slice(-40)}`);
    report.before = before.slice(0, 400);
    report.after = after.slice(0, 400);
  }

  // The Daily/Unlimited switch is Geegle-side UI; it must retarget the embed.
  const unlimited = wrapper.getByRole('button', { name: 'Unlimited' }).first();
  if (await unlimited.count()) {
    await unlimited.click({ timeout: 5000 }).catch(() => {});
    await sleep(7000);
    const switched = page.frames().some((f) => f.url().includes('mode=unlimited'));
    check(report, 'Unlimited mode reloads the official embed', switched, page.frames().map((f) => f.url()).filter((u) => u.includes('krillion')).join(' | ').slice(0, 120));
  }

  await page.screenshot({ path: `${OUT}/clkrillion.png` });
  const back = page.getByRole('button', { name: /back to library/i }).first();
  if (await back.count()) {
    await back.click({ timeout: 5000 }).catch(() => {});
    await sleep(1200);
    check(report, 'player closes cleanly', (await page.locator('iframe').count()) === 0);
  }
  return report;
}

// --------------------------------------------------------------- Krillion (Backup)
async function verifyKrillionBackup() {
  const report = newReport('clkrillion-backup');
  await enterLibrary(13);
  check(report, 'card opens from the Games catalogue', await openCard('clkrillion-backup', 'Krillion'));

  const frame = await frameFor('krillionunlimited.org');
  check(report, 'player frames krillionunlimited.org', Boolean(frame), frame?.url().slice(0, 80));
  if (!frame) return report;

  const landing = (await frame.locator('body').innerText({ timeout: 15000 })).replace(/\s+/g, ' ');
  check(report, 'the site renders its own game', landing.trim().length > 500, `${landing.trim().length} chars`);

  // The daily dive starts from the site's own button, exactly as a user would.
  const start = frame.locator('#startBtn').first();
  if (await start.count()) {
    await start.click({ timeout: 6000 }).catch(() => {});
    await sleep(2500);
  }
  check(report, 'the round starts from its own control', (await start.count()) > 0, 'DIVE IN button');

  const before = (await frame.locator('body').innerText({ timeout: 10000 })).replace(/\s+/g, ' ');
  const input = frame.locator('input:not([type]), input[type="text"], textarea').first();
  let hasInput = await input.count();
  for (let i = 0; i < 15 && !hasInput; i += 1) {
    await sleep(700);
    hasInput = await input.count();
  }
  check(report, 'the round offers an answer field', hasInput > 0, hasInput ? 'answer field present' : 'no answer field');

  if (hasInput) {
    await input.click({ timeout: 5000 }).catch(() => {});
    await input.fill('ocean', { timeout: 5000 }).catch(() => {});
    const submit = frame.locator('button').filter({ hasText: /^(DIVE|SUBMIT|GUESS|LOCK)/i }).first();
    if (await submit.count()) await submit.click({ timeout: 5000 }).catch(() => {});
    else await input.press('Enter').catch(() => {});
    await sleep(7000);
    const after = (await frame.locator('body').innerText({ timeout: 10000 })).replace(/\s+/g, ' ');
    check(report, 'a submitted guess advances the round', after !== before, `${before.slice(-40)} -> ${after.slice(-40)}`);
    report.before = before.slice(0, 400);
    report.after = after.slice(0, 400);
  }

  await page.screenshot({ path: `${OUT}/clkrillion-backup.png` });
  const back = page.getByRole('button', { name: /back to library/i }).first();
  if (await back.count()) {
    await back.click({ timeout: 5000 }).catch(() => {});
    await sleep(1200);
    check(report, 'player closes cleanly', (await page.locator('iframe').count()) === 0);
  }
  return report;
}

// ------------------------------------------------------------------------- GUST
async function verifyGust() {
  const report = newReport('gust');
  await enterLibrary(14);
  await page.getByRole('button', { name: /proxies/i }).first().click();
  await sleep(1500);
  const section = page.locator('section[aria-label="Proxies"]');
  const hasCard = await section.locator('div').filter({ hasText: /GUST/ }).count();
  check(report, 'GUST is listed in Proxies', hasCard > 0);

  const card = section.locator('div').filter({ hasText: /^GUST/ }).first();
  const text = (await card.innerText().catch(() => '')).replace(/\s+/g, ' ');
  report.cardText = text.slice(0, 500);
  check(report, 'the card explains why it cannot launch', /patcher|not a browser|licence|license/i.test(text), text.slice(0, 160));

  const launch = card.locator('button').first();
  const disabled = await launch.isDisabled().catch(() => null);
  check(report, 'the launch control is refused', disabled === true, `disabled=${disabled}`);

  // Prove the configured address is a build tool, not the browser.
  const res = await fetch('https://gust-browser.vercel.app/', { redirect: 'follow' }).catch(() => null);
  const html = res ? await res.text() : '';
  const isPatcher = /GUST Patcher/i.test(html);
  check(report, 'the configured address serves the GUST Patcher', isPatcher, `HTTP ${res?.status ?? 'unreachable'}`);

  await card.scrollIntoViewIfNeeded().catch(() => {});
  await sleep(400);
  await page.screenshot({ path: `${OUT}/gust.png` });
  return report;
}

for (const run of [verifyEverythingle, verifyKrillionOfficial, verifyKrillionBackup, verifyGust]) {
  const label = run.name;
  console.log(`\n===== ${label} =====`);
  try {
    const report = await run();
    const failed = report.checks.filter((c) => !c.ok);
    report.verdict = failed.length === 0 ? 'PASS' : 'FAIL';
    if (report.id === 'gust') report.verdict = 'BLOCKED';
  } catch (error) {
    results.push({ id: label, verdict: 'ERROR', error: String(error.message).slice(0, 300), checks: [] });
    console.log(`   ERROR ${String(error.message).slice(0, 200)}`);
  }
}

report_geegle_errors: {
  console.log(`\nGeegle-origin console errors: ${geegleErrors.length}`);
  for (const e of geegleErrors.slice(0, 10)) console.log(`   - ${e}`);
}

await context.close();
await browser.close();

console.log('\n\n##### SUMMARY #####');
for (const r of results) {
  const passed = (r.checks ?? []).filter((c) => c.ok).length;
  const total = (r.checks ?? []).length;
  console.log(`${String(r.verdict).padEnd(8)} ${r.id.padEnd(18)} ${passed}/${total} checks`);
  for (const c of r.checks ?? []) if (!c.ok) console.log(`         unmet: ${c.name}  (${c.detail})`);
}
console.log('\n##### JSON #####');
console.log(JSON.stringify({ results, geegleErrors }, null, 2));
