#!/usr/bin/env node
// Run 7E: substitute Ruffle's unsubstituted player.load("$1") with the
// player target already declared in the same wrapper. Never invents a URL.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { localFilename, readCatalogRows } from '../catalog-data.mjs';
import { basenameOf, isPlaceholderAsset, normalizeText, parseWrapper } from './catalog-integrity.mjs';

const apply = process.argv.includes('--apply');
const root = process.cwd();
// Confirmed mismatches: the only declared SWF belongs to a different game.
// Substituting it would make the card open the wrong game, so fail closed.
const KNOWN_MISMATCHES = new Map([
  ['clgettothetopalthoughthereisnotop', 'declared SWF is a Battle for Dream Island game, not Get to the Top'],
  ['clicantbelievegoogleflaggedmeforthenameofthefilelol', 'declared SWF is Riddle School 5, not the titled game'],
  ['clumstickmangameidkiforgor', 'declared SWF is ava.swf with no title relationship'],
]);
const rows = readCatalogRows();

function scoreCandidate(url, title, id) {
  const base = normalizeText(basenameOf(url).replace(/\.[a-z0-9]+$/i, ''));
  const titleText = normalizeText(title);
  const idText = normalizeText(id.replace(/^cl/i, ''));
  const compactTitle = titleText.replace(/\s+/g, '');
  const compactId = idText.replace(/\s+/g, '');
  const compactBase = base.replace(/\s+/g, '');
  if (!base) return -1;
  const titleNumbers = (titleText.match(/\d+/g) ?? []).join(',');
  const baseNumbers = (base.match(/\d+/g) ?? []).join(',');
  if (titleNumbers && titleNumbers !== baseNumbers) return 0;
  if (compactBase === compactTitle || compactBase === compactId) return 3;
  if (!titleNumbers && (compactBase.includes(compactTitle) || compactTitle.includes(compactBase))) return 2;
  const words = base.split(' ').filter((word) => word.length >= 3);
  return words.some((word) => titleText.includes(word) || idText.includes(word)) ? 1 : 0;
}

function chooseTarget(parsed, title, id) {
  const candidates = [];
  if (parsed.resolved.embed && /\.swf(?:[?#]|$)/i.test(parsed.resolved.embed)) {
    candidates.push({ url: parsed.resolved.embed, source: 'embed' });
  }
  if (parsed.resolved.param && /\.swf(?:[?#]|$)/i.test(parsed.resolved.param)) {
    candidates.push({ url: parsed.resolved.param, source: 'param' });
  }
  const unique = [...new Map(candidates.map((candidate) => [candidate.url, candidate])).values()];
  if (unique.length === 0) return { target: null, reason: 'no swf candidate' };
  for (const candidate of unique) candidate.score = scoreCandidate(candidate.url, title, id);
  unique.sort((a, b) => b.score - a.score || (a.source === 'embed' ? -1 : 1));
  const best = unique[0];
  const tied = unique.filter((candidate) => candidate.score === best.score);
  if (best.score === 0 && tied.length > 1) {
    return { target: null, reason: 'ambiguous unrelated candidates', candidates: unique };
  }
  if (tied.length > 1 && tied[0].url !== tied[1].url) {
    const embed = tied.find((candidate) => candidate.source === 'embed');
    const param = tied.find((candidate) => candidate.source === 'param');
    if (embed && param) {
      // A numbered sequel must not silently load a different numbered build.
      const numbers = (value) => (basenameOf(value).match(/\d+/g) ?? []).join(',');
      if (numbers(embed.url) && numbers(param.url) && numbers(embed.url) !== numbers(param.url)) {
        return { target: null, reason: 'ambiguous numbered candidates', candidates: unique };
      }
    }
  }
  return { target: best.url, source: best.source, score: best.score, candidates: unique };
}

const repaired = [];
const nameRepairs = [];
const unresolved = [];
const skipped = [];
for (const row of rows) {
  if (!row.path.startsWith('/games/')) continue;
  const name = localFilename(row.path);
  if (!name) continue;
  const file = `${root}/public/games/${name}`;
  if (!existsSync(file)) continue;
  const html = readFileSync(file, 'utf8');
  let updated = html;

  // Ruffle wrappers copied from the same template declare the literal
  // "i-forgot" placeholder name. The catalog title is the authoritative
  // display name; replacing it is a presentation repair, not new metadata.
  const placeholderName = /EJS_gameName\s*=\s*(["'])i-forgot\1/i;
  if (placeholderName.test(updated)) {
    updated = updated.replace(placeholderName, `EJS_gameName = ${JSON.stringify(row.title)}`);
    nameRepairs.push({ id: row.id, title: row.title, path: row.path });
  }

  if (!/player\.load\(\s*(["'])\$1\1\s*\)/.test(updated)) {
    if (apply && updated !== html) writeFileSync(file, updated);
    continue;
  }
  const parsed = parseWrapper(updated);
  const knownMismatch = KNOWN_MISMATCHES.get(row.id);
  if (knownMismatch) {
    if (apply && updated !== html) writeFileSync(file, updated);
    unresolved.push({ id: row.id, title: row.title, path: row.path, reason: knownMismatch, candidates: [] });
    continue;
  }
  const choice = chooseTarget(parsed, row.title, row.id);
  if (!choice.target) {
    if (apply && updated !== html) writeFileSync(file, updated);
    unresolved.push({ id: row.id, title: row.title, path: row.path, reason: choice.reason, candidates: choice.candidates ?? [] });
    continue;
  }
  const record = {
    id: row.id, title: row.title, path: row.path, target: choice.target,
    source: choice.source, confidence: choice.score >= 2 ? 'derived-high' : 'derived-low',
    candidates: (choice.candidates ?? []).map(({ url, source, score }) => ({ url, source, score })),
  };
  if (!apply) { repaired.push(record); continue; }
  const replacement = `player.load(${JSON.stringify(choice.target)})`;
  const next = updated.replace(/player\.load\(\s*(["'])\$1\1\s*\)/, replacement);
  if (next === updated) { skipped.push({ id: row.id, reason: 'no textual change' }); continue; }
  writeFileSync(file, next);
  repaired.push(record);
}
mkdirSync('docs/run7', { recursive: true });
const report = {
  mode: apply ? 'apply' : 'dry-run',
  repaired: repaired.length,
  repairedNames: nameRepairs.length,
  unresolved: unresolved.length,
  skipped: skipped.length,
  repairs: repaired,
  nameRepairs,
  unresolvedEntries: unresolved,
};
writeFileSync('docs/run7/7E-wrapper-repairs.json', `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({ mode: report.mode, repaired: report.repaired, repairedNames: report.repairedNames, unresolved: report.unresolved, skipped: report.skipped }, null, 2));
if (unresolved.length) console.log(JSON.stringify(unresolved.map((entry) => ({ id: entry.id, reason: entry.reason })), null, 2));
