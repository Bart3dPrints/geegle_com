// Read-only existence probe against production PostgREST.
// Distinguishes: exists-but-not-granted (42501) from missing table/function
// (PGRST205/PGRST202). Sends no writes: table probes are GET with limit=0; RPC
// probes post an empty object that cannot satisfy a required argument, so no
// function body executes. The publishable key is the public key already shipped
// in the deployed bundle; it is read from a local file and never printed.
import { readFileSync, writeFileSync } from 'node:fs';

const KEY = readFileSync('/tmp/prod/key.txt', 'utf8').trim();
const BASE = 'https://oizdbkxnzwatytxcrvoo.supabase.co/rest/v1';
const tables = readFileSync('/tmp/prod/tables.txt', 'utf8').split('\n').filter(Boolean);
const functions = readFileSync('/tmp/prod/functions.txt', 'utf8').split('\n').filter(Boolean);

async function probeTable(name) {
  const r = await fetch(`${BASE}/${name}?select=*&limit=0`, {
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}` },
  });
  let body = '';
  try { body = await r.text(); } catch {}
  if (r.ok) return { name, status: 'EXISTS_PUBLIC_READ', code: r.status };
  try {
    const j = JSON.parse(body);
    const code = j.code || '';
    if (code === '42501') return { name, status: 'EXISTS_NO_ANON_GRANT', code };
    if (code === '42P01' || code === 'PGRST205') return { name, status: 'MISSING', code };
    return { name, status: 'OTHER', code: code || `http${r.status}`, msg: (j.message || '').slice(0, 120) };
  } catch {
    return { name, status: 'OTHER', code: `http${r.status}` };
  }
}

async function probeFn(name) {
  const r = await fetch(`${BASE}/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: '{}',
  });
  let body = '';
  try { body = await r.text(); } catch {}
  try {
    const j = JSON.parse(body);
    const code = j.code || '';
    if (code === 'PGRST202') return { name, status: 'MISSING', code };
    return { name, status: 'EXISTS', code: code || `http${r.status}`, msg: (j.message || '').slice(0, 140) };
  } catch {
    return { name, status: 'OTHER', code: `http${r.status}` };
  }
}

async function pool(items, fn, size = 8) {
  const out = [];
  let i = 0;
  await Promise.all(Array.from({ length: size }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx]);
    }
  }));
  return out;
}

const t = await pool(tables, probeTable);
const f = await pool(functions, probeFn);
writeFileSync('/tmp/prod/prod-schema.json', JSON.stringify({ tables: t, functions: f }, null, 2));

const missingTables = t.filter((x) => x.status === 'MISSING');
const otherTables = t.filter((x) => !['MISSING', 'EXISTS_NO_ANON_GRANT', 'EXISTS_PUBLIC_READ'].includes(x.status));
console.log(`TABLES ${t.length}: exists=${t.length - missingTables.length} missing=${missingTables.length}`);
console.log('MISSING TABLES:', missingTables.map((x) => x.name).join(', ') || '(none)');
if (otherTables.length) console.log('OTHER TABLES:', JSON.stringify(otherTables));
const missingFn = f.filter((x) => x.status === 'MISSING');
console.log(`FUNCTIONS ${f.length}: exists=${f.length - missingFn.length} missing=${missingFn.length}`);
console.log('MISSING FUNCTIONS:', missingFn.map((x) => x.name).join(', ') || '(none)');
console.log('SAMPLE EXISTING FN MSGS:', JSON.stringify(f.filter((x) => x.status === 'EXISTS').slice(0, 4)));
