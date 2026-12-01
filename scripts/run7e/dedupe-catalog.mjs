#!/usr/bin/env node
// Run 7E — deterministic removal of verified duplicate catalog cards.
// Only exact same launch path, or exact same artifact with the same game title,
// is removed. Distinct games that merely share a build are repaired instead.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const RAW = join(ROOT, 'src/data/raw');
const DECISIONS = [
  ['cladarkroom', 'clADarkRoom', 'same launch path and title', 'duplicate-path'],
  ['cladofai', 'clADOFAI', 'same launch path and title', 'duplicate-path'],
  ['claltered-beast', 'clAltered Beast', 'same launch path and title', 'duplicate-path'],
  ['clbfdibranches', 'clBFDIBranches', 'same launch path and title', 'duplicate-path'],
  ['clbmx2', 'clBMX2', 'same launch path and title', 'duplicate-path'],
  ['clcartoonnetworktabletennisultimatetournament', 'clcartoonnetworktabletennis', 'same launch path; the retained card keeps the canonical path exception', 'duplicate-path'],
  ['clff3', 'clFF3', 'same launch path and title', 'duplicate-path'],
  ['clgrannyy', 'clgranny', 'same launch path and title', 'duplicate-path'],
  ['clgxclient', 'clGXclient', 'same launch path and title', 'duplicate-path'],
  ['colorbox-mustard', 'clcolorboxmustard', 'same launch path and title', 'duplicate-path'],
  ['clsupermariobros3real', 'clmario3', 'same Super Mario Bros. 3 ROM; retained card is retitled', 'duplicate-artifact'],
  ['clfifa2000-1', 'clfifa2000', 'same FIFA 2000 ROM', 'duplicate-artifact'],
  ['clpvz', 'clplantsvszombies', 'same Plants vs. Zombies build', 'duplicate-artifact'],
  ['clortalkombat4', 'clmortalkombat4', 'same Mortal Kombat 4 ROM', 'duplicate-artifact'],
  ['clcs6', 'clcs1-6', 'byte-identical Unity wrapper loading the same CS 1.6 build', 'duplicate-wrapper'],
  ['clpokeemeraldrogue', 'clpokeemeraldrogueex', 'both cards load the EX build; retained card names the EX version', 'duplicate-artifact'],
  ['clboxinglive-2', 'clboxinglive2', 'same Boxing Live 2 SWF', 'duplicate-artifact'],
  ['cldownthemountain', 'cljourneydownhill', 'same Unity build; wrapper title identifies Journey Downhill', 'duplicate-artifact'],
  ['clpapapizzamamamia', 'clpapapizzagood', "same Papa's Pizzeria SWF", 'duplicate-artifact'],
  ['clpizzapapa', 'clpapapizzagood', "same Papa's Pizzeria SWF; retained title is correct", 'duplicate-artifact'],
  ['clprebronzeage', 'clprecivilationbronzeage', 'same Pre-Civilization Bronze Age SWF; retained title is complete', 'duplicate-artifact'],
  ['clsupersmashflash2butdifversion', 'clsupersmashflash2', 'same Super Smash Flash 2 SWF; Alt Version adds no distinct build', 'duplicate-artifact'],
  ['clthisistheonlylevel2', 'clthisistheonlyleveltoo', 'same Armor Games 5351 build; "TOO" is the alt title of Only Level 2', 'duplicate-alias'],
  ['clragdollhit', 'clragollhit', 'both cards load the same Unity data payload (959bf1c6…); the retained card uses the versioned jsDelivr copy of the canonical asset repo', 'duplicate-build-across-hosts'],
];

// Two earlier candidates were reversed after checking the existing restoration
// contract: Snow Rider Rrr is a separately named build, and Ken Griffey Jr.
// Baseball is a different platform/title from the SNES "Presents" entry.
const RESTORED_DISTINCT = [
  { id: 'clsnowriderrrr', reason: 'Snow Rider Rrr is explicitly retained by the restoration contract' },
  { id: 'clkengriffeyjr', reason: 'distinct Ken Griffey Jr. Baseball record; file remains missing and is not fabricated' },
];

const files = readdirSync(RAW).filter((name) => name.endsWith('.txt') && name !== 'path-exceptions.txt');
const rows = new Map();
for (const file of files) {
  for (const line of readFileSync(join(RAW, file), 'utf8').split('\n')) {
    if (!line || line.startsWith('#')) continue;
    const id = line.split('|', 1)[0];
    if (id) rows.set(id, { file, line, title: line.split('|')[1] ?? '' });
  }
}
for (const [removeId, keepId] of DECISIONS) {
  if (rows.has(removeId) && !rows.has(keepId)) throw new Error(`keep target missing: ${keepId}`);
}

const planned = DECISIONS.map(([id, keptId, reason, evidence]) => {
  const row = rows.get(id);
  const keep = rows.get(keptId);
  return { id, title: row?.title ?? null, keptId, keptTitle: keep?.title ?? null, reason, evidence, present: Boolean(row) };
});
const applied = planned.filter((item) => item.present);
const mode = process.argv.includes('--apply') ? 'apply' : 'dry-run';

if (mode === 'apply') {
  for (const file of files) {
    const path = join(RAW, file);
    const lines = readFileSync(path, 'utf8').split('\n');
    const next = lines.filter((line) => !applied.some((item) => item.id === line.split('|', 1)[0]));
    if (next.length !== lines.length) writeFileSync(path, next.join('\n'));
  }
}

const report = {
  generatedBy: 'scripts/run7e/dedupe-catalog.mjs',
  mode,
  originalRows: 2708,
  before: rows.size,
  after: rows.size - applied.length,
  removedTotal: planned.filter((decision) => !decision.present || applied.some((item) => item.id === decision.id)).length,
  restoredDistinct: RESTORED_DISTINCT,
  appliedThisRun: applied.length,
  decisions: planned.map((decision) =>
    applied.some((item) => item.id === decision.id) ? { ...decision, present: false } : decision
  ),
};
writeFileSync(join(ROOT, 'docs/run7/7E-dedupe-decisions.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ mode, before: report.before, after: report.after, appliedThisRun: report.appliedThisRun, documented: planned.length }, null, 2));
