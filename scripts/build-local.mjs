// Post-process the file:// build.
//
// A page opened from disk cannot load ES modules: the browser refuses the
// request because a file:// document has an opaque origin. `vite build` with
// GEEGLE_LOCAL_BUILD=1 emits one IIFE bundle instead, but it still writes the
// bundle as `<script type="module" crossorigin>` in <head>, which is both
// blocked and too early for #root. This rewrites that single tag into a classic
// script placed at the end of <body>.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] ?? 'dist-local';
const file = join(dir, 'index.html');

let html = readFileSync(file, 'utf8');

const scriptRe = /<script\b[^>]*\bsrc="([^"]+)"[^>]*><\/script>/g;
const sources = [...html.matchAll(scriptRe)].map((match) => match[1]);
if (sources.length === 0) {
  console.error('No external script tag found in', file);
  process.exit(1);
}

html = html
  // modulepreload hints are meaningless for a classic script, and any
  // crossorigin attribute makes the browser attempt a CORS check that a
  // file:// document cannot satisfy
  .replace(/<link rel="modulepreload"[^>]*>/g, '')
  .replace(/\s+crossorigin(="[^"]*")?/g, '')
  .replace(scriptRe, '')
  .replace(/\n\s*\n\s*\n/g, '\n');

const tags = sources.map((src) => `<script src="${src}"></script>`).join('\n    ');
html = html.replace('</body>', `    ${tags}\n  </body>`);

writeFileSync(file, html);
console.log(`Rewrote ${sources.length} script tag(s) as classic scripts in ${file}`);
