#!/usr/bin/env node
// Run 4.4 — deterministic derived metadata, applied to the WHOLE catalog.
//
// This is not research and never claims to be: every value here is computed from
// the catalog title or from the shipped build itself, carries status "derived",
// and cites provenance (local-artifact / catalog-title). Research records always
// win over the values produced here.
//
//   aliases: acronyms of multi-word titles ("Bloons TD 5" -> BTD5), plus the
//            Unity build's own productName when it differs from the shelf title.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const inventory = JSON.parse(readFileSync(join(ROOT, 'docs/run44/inventory.json'), 'utf8'));
const artifacts = JSON.parse(readFileSync(join(ROOT, 'docs/run44/artifacts.json'), 'utf8'));
const unityPath = join(ROOT, 'docs/run44/unity-builds.json');
const unity = existsSync(unityPath) ? JSON.parse(readFileSync(unityPath, 'utf8')) : {};

const STOPWORDS = new Set(['the', 'a', 'an', 'of', 'and', 'in', 'to', 'vs', 'for', 'on', 'at', 'with']);
const normalize = (value) => value.toLowerCase().replace(/[^a-z0-9]/g, '');

function acronym(title) {
  // Version-like numbers ("Famidash 1.2.8") make a meaningless abbreviation.
  if (/\d\.\d/.test(title)) return null;
  const cleaned = title.replace(/\([^)]*\)/g, ' ').trim();
  const rawWords = cleaned.split(/[\s\-–—:,.!"\/]+/).filter(Boolean);
  const words = rawWords
    .map((word) => word.replace(/['’]s$/i, '').replace(/[^A-Za-z0-9]/g, ''))
    .filter((word) => /^[A-Za-z]/.test(word))
    .filter((word) => !STOPWORDS.has(word.toLowerCase()));
  if (words.length < 2) return null;
  // Ambiguous inputs: an all-caps initialism ("Bloons TD 5") or a number in the
  // middle ("Super Mario 3 Mix") would produce a name the game never has.
  const tailToken = rawWords[rawWords.length - 1] ?? '';
  if (rawWords.slice(0, -1).some((word) => /^\d+$/.test(word))) return null;
  if (rawWords.some((word) => /^[A-Z]{2,}$/.test(word))) return null;
  // Initial letter of each word — never a digit, so "Factory Balls 4" cannot become "FB44".
  const letters = words.map((word) => word[0].toUpperCase()).join('');
  // A single trailing number is meaningful ("Bloons TD 5" -> BTD5); repeated ones are not.
  const number = /^\d{1,2}$/.test(tailToken) ? tailToken : '';
  const value = letters + number;
  if (value.length < 3 || value.length > 6) return null;
  if (normalize(value) === normalize(title)) return null;
  // A two-letter abbreviation without a number is too ambiguous to be useful.
  if (letters.length < 3 && !number) return null;
  return value;
}

const derived = {};
let acronymCount = 0;
let productCount = 0;

for (const entry of inventory.entries) {
  const record = {};
  const aliases = [];

  const short = acronym(entry.title);
  if (short) {
    aliases.push(short);
    acronymCount += 1;
  }

  const artifact = artifacts.entries.find((rec) => rec.id === entry.id);
  const build = artifact?.assetUrl ? unity[artifact.assetUrl] : null;
  if (build?.productName && normalize(build.productName) !== normalize(entry.title)) {
    if (build.productName.length <= 80) {
      aliases.push(build.productName);
      productCount += 1;
    }
  }

  if (aliases.length) {
    record.aliases = [...new Set(aliases)];
    record.status = 'derived';
    record.sources = [{ kind: 'catalog-title', note: 'acronym derived from the shelf title' }];
    if (build?.productName) {
      record.sources.push({
        kind: 'local-artifact',
        url: artifact.assetUrl,
        note: `Unity build productName "${build.productName}"${build.companyName ? `, companyName "${build.companyName}"` : ''}`,
      });
    }
  }
  if (Object.keys(record).length) derived[entry.id] = record;
}

writeFileSync(
  join(ROOT, 'docs/run44/derived.json'),
  JSON.stringify({ generatedBy: 'scripts/run44/derive-metadata.mjs', status: 'derived', games: derived }, null, 1) + '\n',
);
console.log(JSON.stringify({ games: Object.keys(derived).length, acronymAliases: acronymCount, productNameAliases: productCount }, null, 1));
