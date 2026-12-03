// Set EmulatorJS's save-state location to browser storage for every emulator
// wrapper Geegle ships.
//
// EmulatorJS 4.2.3 defaults `save-state-location` to "download": pressing
// Save State downloads a file, and nothing is written to the
// `EmulatorJS-states` database that Geegle's cloud-save adapter captures. A
// wrapper therefore cannot honestly be described as cloud-saving save states
// unless it keeps them in the browser. This edits the wrappers' existing
// `EJS_defaultOptions` object (or adds one) without touching the pinned
// runtime version or any other setting.
//
//   node scripts/apply-emulator-save-location.mjs [--check]
//
// --check exits 1 when a wrapper still needs the setting, without writing.

import { readFile, writeFile } from 'node:fs/promises';
import { readdir } from 'node:fs/promises';
import path from 'node:path';

const dir = path.join(process.cwd(), 'public', 'games');
const checkOnly = process.argv.includes('--check');
const setting = "'save-state-location': 'browser'";

const files = (await readdir(dir)).filter((file) => file.endsWith('.html'));
const changed = [];
const skipped = [];
const withoutObject = [];

for (const file of files) {
  const full = path.join(dir, file);
  const html = await readFile(full, 'utf8');
  // Only EmulatorJS wrappers: the string appears in the wrapper's EJS_core.
  if (!/\bEJS_core\s*=/.test(html)) continue;
  if (html.includes(setting)) {
    skipped.push(file);
    continue;
  }
  let next;
  const object = /EJS_defaultOptions\s*=\s*\{/.exec(html);
  if (object) {
    // Insert as the first entry, keeping the wrapper's own settings.
    const at = object.index + object[0].length;
    next = `${html.slice(0, at)}\n            ${setting},${html.slice(at)}`;
  } else {
    // No options object yet: declare one before the loader reads its config.
    const anchor = /\bEJS_pathtodata\s*=|\bEJS_player\s*=/.exec(html);
    if (!anchor) {
      withoutObject.push(file);
      continue;
    }
    const at = anchor.index;
    next = `${html.slice(0, at)}EJS_defaultOptions = { ${setting} };\n          ${html.slice(at)}`;
  }
  if (next !== html) {
    changed.push(file);
    if (!checkOnly) await writeFile(full, next);
  }
}

console.log(JSON.stringify({
  mode: checkOnly ? 'check' : 'apply',
  wrappers: files.filter((file) => file.endsWith('.html')).length,
  changed: changed.length,
  alreadySet: skipped.length,
  withoutAnchor: withoutObject,
  sample: changed.slice(0, 10),
}, null, 2));
if (checkOnly && (changed.length || withoutObject.length)) process.exitCode = 1;
