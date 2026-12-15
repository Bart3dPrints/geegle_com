// Changelog guards: only merged pull requests become releases, entries are
// keyed by PR number (never duplicated), newest first, with real merge times
// shown in Eastern Time including the daylight-saving adjustment.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import { build } from 'esbuild';

const { outputFiles: [{ text }] } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: "export { mergedPullEntries, formatEastern } from './src/lib/changelog.ts';",
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
});
const { mergedPullEntries, formatEastern } = await import(
  `data:text/javascript;base64,${Buffer.from(text).toString('base64')}`
);

const pulls = [
  { number: 3, title: 'Third change', merged_at: '2026-11-26T00:37:32Z' },
  { number: 5, title: 'Fifth change', merged_at: null },
  { number: 4, title: 'Fourth change', merged_at: '2026-11-25T22:48:31Z' },
  { number: 3, title: 'Third change', merged_at: '2026-11-26T00:37:32Z' },
];

test('only merged pull requests become changelog entries', () => {
  const entries = mergedPullEntries(pulls, {});
  assert.deepEqual(entries.map((entry) => entry.pr), [3, 4]);
  assert.equal(entries.some((entry) => entry.pr === 5), false);
});

test('entries are keyed by PR number, so a repeated pull is not duplicated', () => {
  const entries = mergedPullEntries(pulls, {});
  assert.equal(entries.length, new Set(entries.map((entry) => entry.pr)).size);
  const repeated = mergedPullEntries([...pulls, { number: 4, title: 'Fourth change', merged_at: '2026-11-25T22:48:31Z' }], {});
  assert.equal(repeated.filter((entry) => entry.pr === 4).length, 1);
});

test('newest release comes first', () => {
  const entries = mergedPullEntries(
    [
      { number: 1, title: 'Oldest', merged_at: '2026-11-24T23:55:59Z' },
      { number: 2, title: 'Newest', merged_at: '2026-12-01T12:00:00Z' },
      { number: 3, title: 'Middle', merged_at: '2026-11-25T22:48:31Z' },
    ],
    {}
  );
  assert.deepEqual(entries.map((entry) => entry.pr), [2, 3, 1]);
});

test('a written note is used, otherwise the pull request title is the summary', () => {
  const entries = mergedPullEntries(pulls, { 3: 'Written for readers.' });
  assert.equal(entries.find((entry) => entry.pr === 3).summary, 'Written for readers.');
  assert.equal(entries.find((entry) => entry.pr === 4).summary, 'Fourth change');
});

test('merge times are converted to Eastern Time with the DST adjustment', () => {
  // November: EST (UTC-5).
  assert.deepEqual(formatEastern('2026-11-26T19:56:39Z'), { date: 'November 26, 2026', time: '2:56 PM EST' });
  // UTC after midnight is the previous evening in New York.
  assert.deepEqual(formatEastern('2026-11-26T00:37:32Z'), { date: 'November 25, 2026', time: '7:37 PM EST' });
  // July: EDT (UTC-4).
  assert.deepEqual(formatEastern('2026-07-01T16:05:00Z'), { date: 'July 1, 2026', time: '12:05 PM EDT' });
  // The DST switch itself: 2026-03-08 07:00 UTC is 2:00 AM EST, then 3:00 AM EDT.
  assert.deepEqual(formatEastern('2026-03-08T06:59:00Z'), { date: 'March 8, 2026', time: '1:59 AM EST' });
  assert.deepEqual(formatEastern('2026-03-08T07:01:00Z'), { date: 'March 8, 2026', time: '3:01 AM EDT' });
});

test('the committed changelog holds the real merged history', () => {
  assert.ok(existsSync('src/data/changelog.json'), 'the changelog data is committed');
  const data = JSON.parse(readFileSync('src/data/changelog.json', 'utf8'));
  const entries = data.entries ?? [];
  assert.ok(entries.length >= 9, `only ${entries.length} entries`);
  const prNumbers = [...entries].map((entry) => entry.pr).sort((a, b) => a - b);
  // The early run is a complete merged series. It stops being contiguous from
  // PR 24 on because #28 and #29 merged while #24-#27 were still open, and the
  // Run 6 release PR folds their content into one release. The record therefore
  // only requires the historical series to be complete, never a filled gap.
  assert.deepEqual(
    prNumbers.filter((number) => number <= 23),
    Array.from({ length: 23 }, (_, index) => index + 1),
  );
  assert.ok(prNumbers.includes(9), 'the first post-restoration merged PR is present');
  const prs = entries.map((entry) => entry.pr);
  assert.equal(new Set(prs).size, prs.length, 'no PR appears twice');
  const times = entries.map((entry) => entry.mergedAt);
  assert.deepEqual([...times].sort().reverse(), times, 'newest first');
  for (const entry of entries) {
    assert.match(entry.mergedAt, /^\d{4}-\d{2}-\d{2}T/, `PR ${entry.pr} has a real merge time`);
    assert.ok(entry.summary.length > 10 && entry.summary.length <= 200, `PR ${entry.pr} summary is short`);
    assert.ok(!/prompt|codebuff|\bAI\b|supabase\.co|service_role/i.test(entry.summary), `PR ${entry.pr} summary is safe`);
  }
  // Each release carries a written note rather than its development
  // pull-request title.
  // PR #30 merged after #24/#26/#29, so the newest entries are the Run 6
  // merges. Look releases up by number rather than by a fixed index; the
  // ordering and the written-note rules below still apply to every entry.
  const byPr = new Map(entries.map((entry) => [entry.pr, entry]));
  for (const pr of [31, 30, 29, 28, 26, 24, 23]) {
    assert.ok(byPr.has(pr), `PR ${pr} is in the merged history`);
  }
  // Run 6 family: integration (#24, #26, #30) and the 6.1 repairs (#31, #32).
  // Run 7 merged after Run 6 (#33 and #39 landed together) and Run 9.1 (#44)
  // after Run 9 (#42, #41), so the newest release may be any of those
  // families. What matters is that it carries a written note, which the loop
  // below checks for every entry.
  // The hosting merges (#45, #46) are part of this branch's real merged
  // history; worker C's older base predates them, so keep them accepted here.
  assert.ok([55, 54, 53, 46, 45, 44, 42, 41, 39, 33, 32, 31, 30, 26, 24].includes(entries[0].pr), `the newest merge is a real release (got ${entries[0].pr})`);
  const latest = byPr.get(29);
  assert.deepEqual(formatEastern(latest.mergedAt), { date: 'November 29, 2026', time: '8:03 PM EST' });
  assert.ok(!/^Run \d/i.test(latest.summary), 'no raw development PR title is shown');
  const previous = byPr.get(28);
  assert.deepEqual(formatEastern(previous.mergedAt), { date: 'November 29, 2026', time: '7:03 PM EST' });
  assert.ok(!/^Run \d/i.test(previous.summary), 'no raw development PR title is shown');
  const beforePrevious = byPr.get(23);
  assert.deepEqual(formatEastern(beforePrevious.mergedAt), { date: 'November 28, 2026', time: '9:48 PM EST' });
  assert.ok(!/^Run \d/i.test(beforePrevious.summary), 'no raw development PR title is shown');
  for (const pr of [41, 32, 30, 26, 24]) {
    assert.ok(!/^Run \d/i.test(byPr.get(pr).summary), `PR ${pr} carries a written note`);
  }
});

test('the Changelog offers both sort directions and no sorting explanation', () => {
  const component = readFileSync('src/components/Changelog.tsx', 'utf8');
  assert.match(component, /<option value="newest">Newest first<\/option>/);
  assert.match(component, /<option value="oldest">Oldest first<\/option>/);
  assert.match(component, /useState<SortOrder>\('newest'\)/, 'newest first is the default');
  assert.ok(!/Times are Eastern/.test(component), 'the explanatory line is gone');
  assert.ok(!/Newest first\. Times/.test(component));
});

test('Changelog is the last Settings tab and its own component renders the list', () => {
  const settings = readFileSync('src/components/Settings.tsx', 'utf8');
  const tabs = settings.slice(settings.indexOf('const TABS = ['), settings.indexOf('] as const'));
  assert.match(tabs, /label: 'Changelog'/);
  const labels = [...tabs.matchAll(/label: '([^']+)'/g)].map((match) => match[1]);
  assert.equal(labels.at(-1), 'Changelog');
  assert.ok(labels.length >= 4, 'existing tabs are preserved');
  assert.deepEqual(labels.slice(0, 5), ['Theme', 'Profile', 'Appearance', 'Performance', 'Preferences']);

  const component = readFileSync('src/components/Changelog.tsx', 'utf8');
  assert.match(component, /formatEastern/);
  assert.match(component, /<ol/);
  // No decorative extras: no emoji/badges/timeline art, plain grayscale.
  assert.ok(!/[\u{1F300}-\u{1FAFF}]/u.test(component), 'no emoji');
  assert.ok(!/gradient|purple|indigo|blue-|shadow-lg/.test(component), 'neutral styling only');
});
