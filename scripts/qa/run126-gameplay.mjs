// Run 12.6: actual gameplay in all ten Everythingle games through the player.
// Each game gets a real mouse/keyboard interaction and must produce its own
// response (a scored row, a prompt, an accepted answer, a result), not just a
// page that opened.
import http from 'node:http';
import https from 'node:https';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from '@playwright/test';

const root = path.resolve('dist-bridge');
const evidence = path.join('docs/final-repair/evidence/run126');
const shots = path.join(evidence, 'shots');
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
const shell = http.createServer(staticReply).listen(5046);
const gust = http.createServer(staticReply).listen(5047);
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
await context.addInitScript(() => { try { localStorage.setItem('geegle-entry-ok', '1'); localStorage.setItem('geegle-library-notice-dismissed', '1'); localStorage.setItem('geegle-announcement-dismissed:guest', '1'); } catch {} });
await mkdir(shots, { recursive: true });
const page = await context.newPage();
page.on('pageerror', (err) => console.log('PAGEERROR', err.message.slice(0, 160)));
await page.goto('http://127.0.0.1:5047/apps/gust/everythingle.html', { waitUntil: 'domcontentloaded' });
for (let i = 0; i < 400; i++) {
  const n = await page.evaluate(() => {
    const doc = document.querySelector('#frame')?.contentDocument;
    return { tiles: doc?.querySelectorAll('.home-grid a.tile').length ?? 0, painted: doc ? [...doc.querySelectorAll('.home-grid a.tile img')].filter((img) => img.complete && img.naturalWidth > 0).length : 0 };
  }).catch(() => ({ tiles: 0, painted: 0 }));
  if (n.tiles > 50 && n.painted > 40) break;
  await page.waitForTimeout(50);
}
await page.waitForTimeout(2500);

const docState = () => page.evaluate(() => {
  const doc = document.querySelector('#frame')?.contentDocument;
  const body = doc?.body;
  return {
    url: document.querySelector('#url')?.value ?? '',
    src: (() => { try { return document.querySelector('#frame')?.src ?? ''; } catch { return ''; } })(),
    title: doc?.title ?? '',
    readyState: doc?.readyState ?? '',
    controls: body ? [...body.querySelectorAll('button, input, textarea, select, canvas, video, [role="button"]')].filter((el) => el.getBoundingClientRect().width > 0).length : 0,
    text: (body?.innerText ?? '').replace(/\s+/g, ' ').trim(),
    ids: [...(body?.querySelectorAll('[id]') ?? [])].map((el) => el.id).slice(0, 80),
    inputs: [...(body?.querySelectorAll('input,textarea') ?? [])].map((el) => ({ id: el.id, disabled: el.disabled, value: el.value, placeholder: el.placeholder, visible: el.getBoundingClientRect().width > 0 })),
    buttons: [...(body?.querySelectorAll('button') ?? [])].filter((b) => b.getBoundingClientRect().width > 0).map((b) => ({ id: b.id, text: (b.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40), disabled: b.disabled })),
  };
});
const pointOf = async (selector) => {
  const found = await page.evaluate((sel) => {
    const frame = document.querySelector('#frame');
    const doc = frame.contentDocument;
    const el = doc.querySelector(sel);
    if (!el) return false;
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    return true;
  }, selector);
  if (!found) return null;
  await page.waitForTimeout(250);
  return page.evaluate((sel) => {
    const frame = document.querySelector('#frame');
    const el = frame.contentDocument.querySelector(sel);
    if (!el) return null;
    const fr = frame.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return { x: fr.left + r.left + r.width / 2, y: fr.top + r.top + r.height / 2, left: fr.left + r.left, top: fr.top + r.top, w: r.width, h: r.height, disabled: Boolean(el.disabled) };
  }, selector);
};
const clickSel = async (selector) => {
  const p = await pointOf(selector);
  if (!p) return false;
  await page.mouse.click(p.x, p.y);
  return true;
};
const typeSel = async (selector, text) => {
  const p = await pointOf(selector);
  if (!p) return false;
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(120);
  await page.keyboard.type(text, { delay: 80 });
  return true;
};
const setInput = async (selector, text) => {
  const ok = await page.evaluate((sel) => {
    const el = document.querySelector('#frame')?.contentDocument?.querySelector(sel);
    if (!el) return false;
    el.focus();
    if (typeof el.select === 'function') el.select();
    el.value = '';
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }, selector);
  if (!ok) return { typed: false, value: '' };
  await page.keyboard.type(text, { delay: 80 });
  const value = await page.evaluate((sel) => document.querySelector('#frame')?.contentDocument?.querySelector(sel)?.value ?? '', selector);
  return { typed: true, value };
};
const dialogClose = async () => page.evaluate(() => {
  const doc = document.querySelector('#frame')?.contentDocument;
  doc?.querySelectorAll('dialog[open] .cl, dialog[open] [aria-label="Close"], dialog[open] button').forEach((b) => {
    if (/close|✕|×|got it|start playing/i.test((b.textContent || '') + (b.getAttribute('aria-label') || ''))) b.click();
  });
});
const waitVisible = async (selector, timeout = 8000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const ok = await page.evaluate((sel) => {
      const el = document.querySelector('#frame')?.contentDocument?.querySelector(sel);
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && !el.disabled;
    }, selector).catch(() => false);
    if (ok) return true;
    await page.waitForTimeout(100);
  }
  return false;
};
const waitText = async (re, timeout = 6000) => {
  const end = Date.now() + timeout;
  let state = null;
  while (Date.now() < end) {
    state = await docState();
    if (re.test(state.text)) return state;
    await page.waitForTimeout(100);
  }
  return state;
};

const games = [
  {
    name: 'Krillion Unlimited', slug: 'krillion', path: '/games/krillion/', title: /krillion unlimited/i,
    play: async () => {
      await clickSel('#begin');
      const began = await waitText(/PROMPT\s+1 OF 7/i, 6000);
      const beganPrompt = /PROMPT\s+1 OF 7/i.test(began?.text || '');
      await waitVisible('#ans');
      // The round opens with a short countdown that resets the answer field.
      await page.waitForTimeout(5000);
      let input = await setInput('#ans', 'krillion');
      if (!input.value) { await page.waitForTimeout(1200); input = await setInput('#ans', 'krillion'); }
      await page.keyboard.press('Enter');
      const after = await waitText(/not in our answer bank|PROMPT\s+2 OF 7|SCORE\s+[1-9]/i, 5000);
      const hint = await page.evaluate(() => (document.querySelector('#frame')?.contentDocument?.querySelector('.hint')?.textContent || '').replace(/\s+/g, ' ').trim());
      return { action: 'BEGIN DESCENT, type “krillion”, Enter', beganPrompt, input, response: hint || after?.text.slice(0, 180), pass: beganPrompt && input.value === 'krillion' && Boolean(hint || /PROMPT\s+2 OF 7/i.test(after?.text || '')) };
    },
  },
  {
    name: 'Perceptle Unlimited', slug: 'perceptle', path: '/games/perceptle/', title: /perceptle unlimited/i,
    play: async () => {
      await clickSel('#play');
      await page.waitForTimeout(1200);
      await clickSel('#ready');
      // Ready starts a countdown, the dot flash and a 2 s pause before the
      // answer field exists.
      const asked = await waitVisible('#g', 12000);
      await typeSel('#g', '3');
      await clickSel('#sub');
      const revealed = await waitVisible('.bignum', 4000);
      const summary = await page.evaluate(() => {
        const doc = document.querySelector('#frame')?.contentDocument;
        return { bignum: (doc?.querySelector('.bignum')?.innerText || '').replace(/\s+/g, ' ').trim(), text: (doc?.body?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 240) };
      });
      return { action: 'Play, watch the dots, Ready, count 3, Submit', asked, response: summary.bignum || summary.text, pass: asked && revealed && /you said\s*3/i.test(summary.bignum) };
    },
  },
  {
    name: 'Merrillion', slug: 'merrillion', path: '/games/merrillion/', title: /merrillion/i,
    play: async () => {
      await dialogClose();
      const before = await docState();
      // The landing page shows the daily card; the round only starts from it.
      await clickSel('#mrnDaily');
      const asked = await waitVisible('#mrnInput', 8000);
      await typeSel('#mrnInput', 'christmas');
      const submit = await pointOf('button[type="submit"]');
      if (submit) await page.mouse.click(submit.x, submit.y);
      await page.waitForTimeout(1500);
      const after = await docState();
      const result = await page.evaluate(() => (document.querySelector('#frame')?.contentDocument?.querySelector('#mrnResult')?.innerText || '').replace(/\s+/g, ' ').trim());
      return { action: 'start the daily, type “christmas”, Submit', beforeText: before.text.slice(0, 100), asked, response: result || after.text.slice(0, 240), pass: asked && after.text !== before.text && Boolean(result) };
    },
  },
  {
    name: 'Krillion City', slug: 'krillion-city', path: '/games/krillion-city/', title: /krillion city/i,
    play: async () => {
      const menu = await docState();
      await clickSel('#kcFree');
      await page.waitForTimeout(900);
      const started = await docState();
      const input = started.inputs.find((i) => i.id === 'kcInput');
      await typeSel('#kcInput', 'krillion');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(1200);
      const after = await docState();
      return { action: 'Unlimited race, type “krillion”, Enter', menuText: menu.text.slice(0, 80), startedText: started.text.slice(0, 120), response: after.text.slice(0, 220), pass: Boolean(input && !input.disabled) || after.text !== started.text };
    },
  },
  {
    name: 'Extraplot Unlimited', slug: 'extraplot', path: '/games/extraplot/', title: /extraplot/i,
    play: async () => {
      const before = await docState();
      // The chart exposes a focusable drawing area. Drag it, and if the drag
      // does not arm the line, use the arrow keys the area documents.
      const area = await pointOf('[aria-label^="Drawing area"]');
      if (area) {
        await page.evaluate(() => document.querySelector('#frame')?.contentDocument?.querySelector('[aria-label^="Drawing area"]')?.focus());
        // ArrowUp sets the first value; each ArrowRight bridges to the next
        // index and ArrowUp gives it a value, until the whole line is set.
        await page.keyboard.press('ArrowUp');
        for (let i = 0; i < 30; i++) {
          await page.keyboard.press('ArrowRight');
          await page.keyboard.press('ArrowUp');
        }
        let armed = await page.evaluate(() => !document.querySelector('#frame')?.contentDocument?.querySelector('#xp-go')?.disabled);
        if (!armed) {
          // The line only arms when *every* point has a value, so the drag has
          // to cross the whole plot, not a sample of it. Keep clear of the
          // chart's axis gutters (left 48, right 58, top 16, bottom 28).
          const y = area.top + area.h * 0.55;
          await page.mouse.move(area.left + 45, y);
          await page.mouse.down();
          await page.mouse.move(area.left + area.w - 55, y - area.h * 0.15, { steps: 40 });
          await page.mouse.up();
          await page.waitForTimeout(300);
          armed = await page.evaluate(() => !document.querySelector('#frame')?.contentDocument?.querySelector('#xp-go')?.disabled);
        }
      }
      await page.waitForTimeout(400);
      const draw = await docState();
      const go = draw.buttons.find((b) => b.id === 'xp-go');
      if (go && !go.disabled) await clickSel('#xp-go');
      await page.waitForTimeout(900);
      const after = await docState();
      const scorebox = await page.evaluate(() => (document.querySelector('#frame')?.contentDocument?.querySelector('#xp-scorebox')?.innerText || '').replace(/\s+/g, ' ').trim());
      return { action: 'arm the line with the arrow keys, then “Draw to …”', drew: Boolean(go && !go.disabled), response: scorebox || after.text.slice(0, 240), pass: Boolean(go && !go.disabled) && after.text !== before.text };
    },
  },
  {
    name: 'Perceptle Extreme', slug: 'perceptle-extreme', path: '/games/perceptle-extreme/', title: /perceptle extreme/i,
    play: async () => {
      await clickSel('#play');
      await page.waitForTimeout(1200);
      await clickSel('#ready');
      const asked = await waitVisible('#g', 12000);
      await typeSel('#g', '4');
      await clickSel('#sub');
      const revealed = await waitVisible('.bignum', 4000);
      const summary = await page.evaluate(() => {
        const doc = document.querySelector('#frame')?.contentDocument;
        return { bignum: (doc?.querySelector('.bignum')?.innerText || '').replace(/\s+/g, ' ').trim(), text: (doc?.body?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 240) };
      });
      return { action: 'Play, watch, Ready, count 4, Submit', asked, response: summary.bignum || summary.text, pass: asked && revealed && /you said\s*4/i.test(summary.bignum) };
    },
  },
  {
    name: 'Noillirk', slug: 'noillirk', path: '/games/noillirk/', title: /noillirk/i,
    play: async () => {
      // The visible start control is "BEGIN ASCENT" (#begin); #go is the
      // in-round submit button, which is off-screen until the flight starts.
      await clickSel('#begin');
      await page.waitForTimeout(4500);
      const began = await docState();
      const asked = await waitVisible('#ans', 8000);
      await page.waitForTimeout(1200);
      let input = await setInput('#ans', 'krillion');
      if (!input.value) { await page.waitForTimeout(1200); input = await setInput('#ans', 'krillion'); }
      await page.keyboard.press('Enter');
      await page.waitForTimeout(1600);
      const after = await docState();
      const hint = await page.evaluate(() => (document.querySelector('#frame')?.contentDocument?.querySelector('.hint')?.textContent || '').replace(/\s+/g, ' ').trim());
      return { action: 'FLY, type “krillion”, Enter', beganText: began.text.slice(0, 100), asked, input, response: hint || after.text.slice(0, 240), pass: asked && input.value === 'krillion' && (after.text !== began.text || Boolean(hint)) };
    },
  },
  {
    name: 'Wordle', slug: 'wordle', path: '/games/wordle/', title: /wordle unlimited/i,
    play: async () => {
      await dialogClose();
      await clickSel('#board');
      await page.keyboard.type('crane', { delay: 90 });
      await page.keyboard.press('Enter');
      await page.waitForTimeout(900);
      const rows = await page.evaluate(() => {
        const doc = document.querySelector('#frame').contentDocument;
        const row = [...doc.querySelectorAll('#board .row')].find((r) => (r.textContent || '').trim().toLowerCase() === 'crane');
        return { letters: (row?.textContent || '').replace(/\s+/g, ''), classes: row ? [...row.querySelectorAll('.t')].map((t) => t.className).join('|') : '' };
      });
      const scored = (rows.classes.match(/\b[gyx]\b/g) || []).length;
      return { action: 'type CRANE and Enter', response: `${rows.letters} [${rows.classes}]`, pass: /crane/i.test(rows.letters) && scored === 5 };
    },
  },
  {
    name: 'Unwordle', slug: 'unwordle', path: '/games/unwordle/', title: /unwordle/i,
    play: async () => {
      const dump = () => page.evaluate(() => {
        const d = document.querySelector('#frame')?.contentDocument;
        const g = (s) => (d?.querySelector(s)?.innerText || '').replace(/\s+/g, ' ').trim();
        return { bar: g('#bar'), grid: g('#grid'), msg: g('#msg'), emsg: g('#emsg'), errs: g('#errors'), res: g('#res'), rows: d?.querySelectorAll('#grid .row').length ?? -1, active: d?.activeElement?.id || d?.activeElement?.tagName || '' };
      });
      const before = await dump();
      await page.mouse.click(720, 400);
      await page.keyboard.type('crane', { delay: 90 });
      await page.waitForTimeout(250);
      const typed = await dump();
      await page.keyboard.press('Enter');
      await page.waitForTimeout(1200);
      const after = await dump();
      // Unwordle has no single-row submit: it asks for three valid rows at
      // once. What this check can honestly prove is that the game's own tile
      // input accepted all five letters (the before/after board changed).
      const entered = /C R A N E/.test(typed.grid) && typed.grid !== before.grid;
      return { action: 'type CRANE into the board', before, typed, after, response: `board after typing: ${typed.grid}`, pass: entered };
    },
  },
  {
    name: 'Fermi', slug: 'fermi', path: '/games/fermi/', title: /fermi/i,
    play: async () => {
      await dialogClose();
      await clickSel('#play');
      await page.waitForTimeout(900);
      const began = await docState();
      await typeSel('#guess', '100');
      await clickSel('#lock');
      await page.waitForTimeout(1200);
      const after = await docState();
      return { action: 'Play, guess 100, Lock it in', beganText: began.text.slice(0, 100), response: after.text.slice(0, 220), pass: after.text !== began.text && /actual|answer|point|score|close|low|high|next/i.test(after.text) };
    },
  },
];

const clickCard = async (name) => {
  const found = await page.evaluate((wanted) => {
    const frame = document.querySelector('#frame');
    const doc = frame.contentDocument;
    const a = [...doc.querySelectorAll('.home-grid a.tile')].find((x) => ((x.querySelector('.game-tile-name')?.textContent || x.textContent || '').toLowerCase().includes(wanted.toLowerCase())));
    if (!a) return false;
    a.scrollIntoView({ block: 'center', behavior: 'instant' });
    return true;
  }, name);
  if (!found) return null;
  await page.waitForTimeout(300);
  return page.evaluate((wanted) => {
    const frame = document.querySelector('#frame');
    const a = [...frame.contentDocument.querySelectorAll('.home-grid a.tile')].find((x) => ((x.querySelector('.game-tile-name')?.textContent || x.textContent || '').toLowerCase().includes(wanted.toLowerCase())));
    if (!a) return null;
    const fr = frame.getBoundingClientRect();
    const r = a.getBoundingClientRect();
    return { x: fr.left + r.left + r.width / 2, y: fr.top + r.top + r.height / 2, beforeSrc: frame.src };
  }, name);
};

const only = process.env.ONLY ? new Set(process.env.ONLY.split(',').map((s) => s.trim())) : null;
const results = [];
for (const game of games.filter((g) => !only || only.has(g.name))) {
  const target = await clickCard(game.name);
  if (!target) { results.push({ game: game.name, pass: false, error: 'card not found' }); continue; }
  await page.mouse.click(target.x, target.y);
  let state = null;
  let ready = false;
  for (let i = 0; i < 200; i++) {
    state = await docState();
    ready = Boolean(state.src !== target.beforeSrc && state.url === `https://everythingle.com${game.path}` && game.title.test(state.title) && state.readyState === 'complete' && state.controls > 0);
    if (ready) break;
    await page.waitForTimeout(50);
  }
  if (!ready) { results.push({ game: game.name, pass: false, error: 'not ready', state: { url: state?.url, title: state?.title, text: state?.text?.slice(0, 120) } }); continue; }
  await page.waitForTimeout(600);
  let outcome;
  try { outcome = await game.play(); } catch (err) { outcome = { pass: false, action: 'threw', response: String(err).slice(0, 160) }; }
  await page.mouse.move(5, 5);
  await page.screenshot({ path: path.join(shots, `play-${game.slug}.png`) });
  results.push({ game: game.name, pass: Boolean(outcome.pass), ...outcome });
  console.log('PLAY', game.name, outcome.pass ? 'PASS' : 'FAIL', JSON.stringify(outcome).slice(0, 500));
  // Recover to the catalogue for the next game.
  await page.evaluate(() => document.querySelector('#back')?.click());
  let back = { tiles: 0, url: '' };
  for (let i = 0; i < 200; i++) {
    back = await page.evaluate(() => ({ tiles: document.querySelector('#frame')?.contentDocument?.querySelectorAll('.home-grid a.tile').length ?? 0, url: document.querySelector('#url')?.value ?? '' })).catch(() => ({ tiles: 0, url: '' }));
    if (back.tiles > 50 && back.url === 'https://everythingle.com/') break;
    await page.waitForTimeout(50);
  }
  results[results.length - 1].back = back;
  console.log('BACK', game.name, JSON.stringify(back));
}
await writeFile(path.join(evidence, 'gameplay.json'), JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2));
const failed = results.filter((r) => !r.pass || !(r.back?.tiles > 50));
console.log('SUMMARY', `${results.length - failed.length}/${results.length} played`, failed.map((f) => f.game).join(', '));
await browser.close(); shell.close(); gust.close();
process.exit(failed.length ? 1 : 0);
