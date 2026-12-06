// Run 12.4: one command for the whole application acceptance suite.
// Builds the production-shaped candidate, then runs every acceptance script
// and exits non-zero if any check fails.
import { execFileSync } from 'node:child_process';

const steps = [
  ['run124-acceptance.mjs', 'catalogue cards and game launches'],
  ['run124-krillion-app.mjs', 'krillion.cc and milestones'],
  ['run124-backup.mjs', 'krillionunlimited.org'],
  ['run124-reopen.mjs', 'Exit and repeated launches'],
  ['run124-perf.mjs', 'loading milestones'],
  ['run124-krillion-play.mjs', 'a real Krillion dive'],
  ['run124-visual-play.mjs', 'visual parity and a real answer'],
];
const env = { ...process.env, SHOT_DIR: process.env.SHOT_DIR || 'docs/final-repair/evidence/run124/shots' };
let failures = 0;
try {
  console.log('BUILD  dist-bridge (VITE_GUST_APP_ORIGIN=http://127.0.0.1:5007)');
  execFileSync('npx', ['vite', 'build', '--outDir', 'dist-bridge'], {
    stdio: 'inherit',
    env: { ...env, VITE_GUST_APP_ORIGIN: 'http://127.0.0.1:5007', VITE_GUST_ASSET_ORIGIN: '/gust-assets' },
  });
  console.log('BUILD  ok');
} catch (error) {
  console.error('BUILD  failed');
  process.exit(2);
}
for (const [script, label] of steps) {
  try {
    console.log(`RUN    ${script} — ${label}`);
    execFileSync('node', [`scripts/qa/${script}`], { stdio: 'inherit', env });
    console.log(`PASS   ${script}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL   ${script} — ${label}`);
  }
}
console.log(`RESULT ${steps.length - failures}/${steps.length} acceptance scripts passed`);
process.exit(failures ? 1 : 0);
