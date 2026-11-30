#!/usr/bin/env node
// Generate the persistent compatibility manifest for every catalog entry.
//
// Usage:
//   node scripts/generate-compatibility-manifest.mjs          # write
//   node scripts/generate-compatibility-manifest.mjs --check  # verify current file
//
// The record separates launch (wrapper exists), gameplay (a human reached real
// gameplay) and save support (progress can actually be captured and reset).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';
import { catalogRoot, localFilename, readCatalogRows } from './catalog-data.mjs';

const output = new URL('docs/game-compatibility.json', catalogRoot);

const { outputFiles: [{ text }] } = await build({
  stdin: {
    resolveDir: new URL('../', import.meta.url).pathname,
    contents: "export * from './src/lib/gameCompatibility.ts';",
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  plugins: [{
    name: 'no-backend',
    setup(builder) {
      builder.onResolve({ filter: /^\.\/supabase$/ }, () => ({ path: 'supabase', namespace: 'stub' }));
      builder.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
        contents: 'export const T = {}; export const supabase = null; export const isSupabaseConfigured = false;',
      }));
    },
  }],
});
const { buildCompatibilityManifest } = await import(
  `data:text/javascript;base64,${Buffer.from(text).toString('base64')}`
);

const rows = readCatalogRows();
const missing = new Set();
for (const row of rows) {
  const file = localFilename(row.path);
  if (file && !existsSync(new URL(`public/games/${file}`, catalogRoot))) missing.add(row.id);
}

const manifest = buildCompatibilityManifest(
  rows.map((row) => ({ id: row.id, title: row.title, path: row.path, kind: 'game' })),
  { missing },
);
const serialized = `${JSON.stringify(manifest, null, 2)}\n`;

if (process.argv.includes('--check')) {
  const current = readFileSync(output, 'utf8');
  if (current !== serialized) {
    throw new Error('Compatibility manifest is stale; run node scripts/generate-compatibility-manifest.mjs');
  }
} else {
  writeFileSync(output, serialized);
}

console.log(`[compatibility] total=${manifest.summary.total}`, manifest.summary);
