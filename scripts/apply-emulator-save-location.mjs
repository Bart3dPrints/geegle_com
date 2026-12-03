// Set EmulatorJS's save-state location to browser storage for every emulator
// wrapper Geegle ships.
//
// EmulatorJS 4.2.3 defaults `save-state-location` to "download": pressing
// Save State downloads a file, and nothing is written to the
// `EmulatorJS-states` database that Geegle's cloud-save adapter captures. A
// wrapper therefore cannot honestly be described as cloud-saving save states
// unless it keeps them in the browser.
//
// The edit is one inline property, added after the `{` of every existing
// `EJS_defaultOptions` assignment (some wrappers assign it twice, and the last
// assignment wins), or as a single new line when a wrapper has no options
// object. No other line is touched, so the diff is one added property per
// assignment rather than a re-indent of the whole config block. The pinned
// runtime version is never changed.
//
//   node scripts/apply-emulator-save-location.mjs [--check]
//
// --check exits 1 when a wrapper still needs the setting, without writing.

import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const dir = path.join(process.cwd(), 'public', 'games');
const checkOnly = process.argv.includes('--check');
const setting = "'save-state-location': 'browser'";
const assignment = /EJS_defaultOptions\s*=\s*\{/g;

/** Add the setting to one `EJS_defaultOptions` object body, inline. */
function withSetting(html, match) {
  const at = match.index + match[0].length;
  return `${html.slice(0, at)} ${setting},${html.slice(at)}`;
}

function needsSetting(html) {
  // Every assignment must carry it: a later duplicate assignment that lacks
  // the property silently overrides an earlier one.
  const assignments = [...html.matchAll(assignment)];
  if (!assignments.length) return true;
  return assignments.some((match) => {
    const at = match.index + match[0].length;
    const end = html.indexOf('}', at);
    return end < 0 || !html.slice(at, end).includes('save-state-location');
  });
}

function applySetting(html) {
  let next = html;
  const assignments = [...html.matchAll(assignment)];
  for (const match of [...assignments].reverse()) {
    const at = match.index + match[0].length;
    const end = html.indexOf('}', at);
    if (end > 0 && !next.slice(at, end).includes('save-state-location')) {
      next = `${next.slice(0, at)} ${setting},${next.slice(at)}`;
    }
  }
  // A global regex's lastIndex survives `.test()`, so `test` here would skip
  // the anchor on the next file. Use the collected assignments instead.
  if (assignments.length) return next;
  // No options object yet: add one line before the loader reads its config.
  const anchor = /\bEJS_(pathtodata|player)\s*=/.exec(next);
  if (!anchor) return null;
  const lineStart = next.lastIndexOf('\n', anchor.index) + 1;
  const indent = next.slice(lineStart, anchor.index).match(/^\s*/)?.[0] ?? '';
  return `${next.slice(0, lineStart)}${indent}EJS_defaultOptions = { ${setting} };\n${next.slice(lineStart)}`;
}

const files = await readdir(dir);
const wrappers = [];
const changed = [];
const withoutAnchor = [];

for (const file of files) {
  if (!file.endsWith('.html')) continue;
  const full = path.join(dir, file);
  const html = await readFile(full, 'utf8');
  // Only EmulatorJS wrappers (the config the loader reads).
  if (!/\bEJS_core\s*=/.test(html)) continue;
  wrappers.push(file);
  if (!needsSetting(html)) continue;
  const next = applySetting(html);
  if (!next) {
    withoutAnchor.push(file);
    continue;
  }
  changed.push(file);
  if (!checkOnly) await writeFile(full, next);
}

console.log(JSON.stringify({
  mode: checkOnly ? 'check' : 'apply',
  emulatorWrappers: wrappers.length,
  changed: changed.length,
  withoutAnchor,
  sample: changed.slice(0, 10),
}, null, 2));
if (checkOnly && (changed.length || withoutAnchor.length)) process.exitCode = 1;
