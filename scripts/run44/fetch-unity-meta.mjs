#!/usr/bin/env node
// Fetches the Unity build JSON that a wrapper already points at and records the
// build's own productName / companyName. Free, public, no key. Results are cached
// in docs/run44/unity-builds.json so reruns make no network calls.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CACHE = join(ROOT, 'docs/run44/unity-builds.json');
const artifacts = JSON.parse(readFileSync(join(ROOT, 'docs/run44/artifacts.json'), 'utf8'));
const cache = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, 'utf8')) : {};

const targets = new Map(); // url -> [ids]
for (const rec of artifacts.entries) {
  if (rec.assetKind !== 'unity-build' || !rec.assetUrl) continue;
  if (!/^https?:\/\//.test(rec.assetUrl)) continue; // relative build paths cannot be resolved offline
  if (!targets.has(rec.assetUrl)) targets.set(rec.assetUrl, []);
  targets.get(rec.assetUrl).push(rec.id);
}

const pending = [...targets.keys()].filter((url) => !cache[url]);
console.log(JSON.stringify({ uniqueUrls: targets.size, cached: targets.size - pending.length, pending: pending.length }));

async function grab(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return { error: `HTTP ${res.status}` };
    const json = JSON.parse(await res.text());
    if (!json || typeof json !== 'object') return { error: 'not a build manifest' };
    return {
      productName: typeof json.productName === 'string' ? json.productName.trim() : null,
      companyName: typeof json.companyName === 'string' ? json.companyName.trim() : null,
      unityVersion: typeof json.unityVersion === 'string' ? json.unityVersion : null,
    };
  } catch (err) {
    return { error: err.name === 'AbortError' ? 'timeout' : String(err.message).slice(0, 80) };
  } finally {
    clearTimeout(timer);
  }
}

const CONCURRENCY = 6;
let cursor = 0;
let ok = 0;
while (cursor < pending.length) {
  const slice = pending.slice(cursor, cursor + CONCURRENCY);
  cursor += CONCURRENCY;
  const results = await Promise.all(slice.map((url) => grab(url)));
  slice.forEach((url, i) => {
    cache[url] = results[i];
    if (results[i].productName) ok += 1;
  });
  process.stdout.write('.');
}
writeFileSync(CACHE, JSON.stringify(cache, null, 1) + '\n');
console.log(`\nfetched ${pending.length}, with productName ${ok}`);
