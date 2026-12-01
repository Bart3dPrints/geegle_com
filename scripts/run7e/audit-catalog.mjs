#!/usr/bin/env node
// Deterministic Run 7E catalog audit. Writes docs/run7/7E-catalog-audit.json.
import { mkdirSync, writeFileSync } from 'node:fs';
import { classifyCatalog } from './catalog-integrity.mjs';

const report = classifyCatalog(process.cwd());
mkdirSync('docs/run7', { recursive: true });
writeFileSync('docs/run7/7E-catalog-audit.json', `${JSON.stringify(report, null, 2)}\n`);
const summary = {
  rows: report.rows,
  uniqueIds: report.uniqueIds,
  localWrappers: report.localWrappers,
  missing: report.missing.length,
  duplicatePathGroups: report.duplicatePaths.length,
  sharedAssetGroups: report.sharedAssets.length,
  sharedBuildGroups: report.sharedBuilds.length,
  duplicateTitleGroups: report.duplicateTitles.filter((group) => group.duplicate).length,
  distinctTitleCollisions: report.duplicateTitles.filter((group) => !group.duplicate).length,
  suspiciousSharedAssetGroups: report.sharedAssets.filter((group) => group.suspicious).length,
  placeholderLoads: report.placeholderLoads.length,
  fixablePlaceholderLoads: report.placeholderLoads.filter((entry) => entry.target).length,
  placeholderNames: report.placeholderNames.length,
  repeatedCategories: report.repeatedCategories.length,
  categoryCounts: report.categoryCounts,
};
console.log(JSON.stringify(summary, null, 2));
