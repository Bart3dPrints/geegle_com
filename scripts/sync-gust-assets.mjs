#!/usr/bin/env node
// Copy the inert Everythingle assets the bundled player asks for through
// `/gust-assets` into `public/gust-assets`, so the existing Render Static Site
// can serve them without a Node proxy. HTML, JavaScript and other executable
// types are never mirrored: a same-origin document there could read Geegle's
// session.
//
//   node scripts/sync-gust-assets.mjs                 # uses scripts/gust-assets.json
//   node scripts/sync-gust-assets.mjs path/to/list.json

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, normalize, resolve } from 'node:path';
import https from 'node:https';

const root = resolve('public/gust-assets');
const manifestPath = process.argv[2] ?? 'scripts/gust-assets.json';
const entries = JSON.parse(await readFile(manifestPath, 'utf8'));
const allowed = /^(image|font|audio|video)\//i;

function fetchAsset(assetPath) {
  return new Promise((resolvePromise, reject) => {
    const req = https.get(
      {
        host: 'everythingle.com',
        path: assetPath,
        headers: { 'user-agent': 'geegle-static-assets/1.0', accept: '*/*' },
        timeout: 20_000,
      },
      (res) => {
        const type = String(res.headers['content-type'] ?? '').toLowerCase();
        if ((res.statusCode ?? 0) >= 400 || !allowed.test(type)) {
          res.resume();
          reject(new Error(`skip ${assetPath}: ${res.statusCode} ${type}`));
          return;
        }
        const chunks = [];
        let total = 0;
        res.on('data', (chunk) => {
          total += chunk.length;
          if (total <= 4_000_000) chunks.push(chunk);
        });
        res.on('end', () => {
          if (total > 4_000_000) reject(new Error(`skip ${assetPath}: too large`));
          else resolvePromise({ body: Buffer.concat(chunks), type });
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

let written = 0;
const failures = [];
const queue = [...new Map(entries.map(([entryPath, type]) => [entryPath.split('?')[0], type])).entries()];
async function worker() {
  while (queue.length) {
    const [assetPath, declaredType] = queue.shift();
    try {
      if (!allowed.test(declaredType)) continue;
      const clean = normalize(assetPath).replace(/^([/\\])+/, '');
      if (!clean || clean.startsWith('..')) continue;
      const target = join(root, clean);
      if (!target.startsWith(`${root}/`)) continue;
      const { body } = await fetchAsset(assetPath);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, body);
      written += 1;
    } catch (error) {
      failures.push(String(error?.message ?? error));
    }
  }
}
await mkdir(root, { recursive: true });
await Promise.all(Array.from({ length: 8 }, worker));
if (written === 0) {
  console.error(`sync-gust-assets: nothing written; check ${manifestPath}`);
  process.exit(1);
}
console.log(`sync-gust-assets: ${written} files, ${failures.length} skipped`);
for (const failure of failures.slice(0, 10)) console.log(`  ${failure}`);
