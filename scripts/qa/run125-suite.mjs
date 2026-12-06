// Run 12.5 suite: build the bridge player, then run the honest acceptance
// harness, the full-catalogue visual parity, the official Krillion dive and a
// real Everythingle Wordle guess.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
const env = {
  ...process.env,
  SHOT_DIR: process.env.SHOT_DIR || 'docs/final-repair/evidence/run125/shots',
};
const scripts = [
  'scripts/qa/run124-acceptance.mjs',
  'scripts/qa/run125-visual.mjs',
  'scripts/qa/run125-everythingle-play.mjs',
  'scripts/qa/run124-krillion-play.mjs',
];
console.log('BUILD', 'dist-bridge');
execFileSync('npx', ['vite', 'build', '--outDir', 'dist-bridge'], {
  stdio: 'inherit',
  env: { ...env, VITE_GUST_APP_ORIGIN: 'http://127.0.0.1:5007', VITE_GUST_ASSET_ORIGIN: '/gust-assets' },
});
for (const script of scripts) {
  console.log('RUN', script);
  execFileSync(process.execPath, [path.resolve(script)], { stdio: 'inherit', env });
}
console.log('SUITE', `${scripts.length} scripts PASS`);
