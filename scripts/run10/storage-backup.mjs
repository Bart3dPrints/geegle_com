#!/usr/bin/env node
// Run 10: storage object content backup and restore for Geegle buckets.
//
//   node scripts/run10/storage-backup.mjs backup  --url <api> --key <service> --out <dir>
//   node scripts/run10/storage-backup.mjs restore --url <api> --key <service> --dir <dir>
//
// The service key is read from arguments/environment and is never written to
// disk. Only buckets whose name begins with `geegle-` are touched. Listing is
// authoritative: an error aborts the backup instead of producing a silently
// incomplete copy.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, posix } from 'node:path';

const args = process.argv.slice(2);
const command = args[0];
function option(name, fallback = '') {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
}
const url = (option('url') || process.env.STORAGE_URL || '').replace(/\/$/, '');
const key = option('key') || process.env.SERVICE_KEY || '';
const root = option('out') || option('dir');

if (!['backup', 'restore'].includes(command) || !url || !key || !root) {
  console.error('usage: storage-backup.mjs backup|restore --url <api> --key <service> --out|--dir <path>');
  process.exit(2);
}

const headers = { Authorization: `Bearer ${key}`, apikey: key };

async function listBuckets() {
  const response = await fetch(`${url}/storage/v1/bucket`, { headers });
  if (!response.ok) throw new Error(`bucket list failed: HTTP ${response.status}`);
  const buckets = await response.json();
  return (buckets ?? []).map((bucket) => bucket.name ?? bucket.id).filter((name) => name?.startsWith('geegle-'));
}

async function listObjects(bucket, prefix = '') {
  const found = [];
  for (let offset = 0; ; offset += 1000) {
    const response = await fetch(`${url}/storage/v1/object/list/${encodeURIComponent(bucket)}`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix, limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } }),
    });
    if (!response.ok) throw new Error(`list ${bucket}/${prefix} failed: HTTP ${response.status}`);
    const page = await response.json();
    if (!Array.isArray(page)) throw new Error(`list ${bucket}/${prefix} returned a non-array`);
    for (const entry of page) {
      const name = prefix ? posix.join(prefix, entry.name) : entry.name;
      // Folders have no id and no metadata; recurse into them.
      if (!entry.id) found.push(...await listObjects(bucket, name));
      else found.push({ name, size: entry.metadata?.size ?? null, contentType: entry.metadata?.mimetype ?? null });
    }
    if (page.length < 1000) break;
  }
  return found;
}

function encodePath(path) {
  return path.split('/').map(encodeURIComponent).join('/');
}

if (command === 'backup') {
  const buckets = await listBuckets();
  const manifest = { created: new Date().toISOString(), buckets: {} };
  for (const bucket of buckets) {
    const objects = await listObjects(bucket);
    manifest.buckets[bucket] = objects;
    for (const object of objects) {
      const response = await fetch(`${url}/storage/v1/object/${encodeURIComponent(bucket)}/${encodePath(object.name)}`, { headers });
      if (!response.ok) throw new Error(`download ${bucket}/${object.name} failed: HTTP ${response.status}`);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (object.size !== null && Number(object.size) !== bytes.length) {
        throw new Error(`size mismatch for ${bucket}/${object.name}: listed ${object.size}, read ${bytes.length}`);
      }
      const target = join(root, 'storage', bucket, object.name);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, bytes);
    }
    console.log(`[storage] backup ${bucket}: ${objects.length} object(s)`);
  }
  await writeFile(join(root, 'storage-manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`[storage] backup complete: ${Object.values(manifest.buckets).flat().length} object(s)`);
} else {
  const manifest = JSON.parse(await readFile(join(root, 'storage-manifest.json'), 'utf8'));
  let restored = 0;
  for (const [bucket, objects] of Object.entries(manifest.buckets)) {
    for (const object of objects) {
      const bytes = await readFile(join(root, 'storage', bucket, object.name));
      const response = await fetch(`${url}/storage/v1/object/${encodeURIComponent(bucket)}/${encodePath(object.name)}`, {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': object.contentType || 'application/octet-stream',
          'x-upsert': 'true',
        },
        body: bytes,
      });
      if (!response.ok) throw new Error(`upload ${bucket}/${object.name} failed: HTTP ${response.status}`);
      restored += 1;
    }
    console.log(`[storage] restore ${bucket}: ${objects.length} object(s)`);
  }
  console.log(`[storage] restore complete: ${restored} object(s)`);
}
