// Local QA environment for Geegle apps.
//
// Builds the bridge bundle, serves the shell on 5006 and the second GUST origin
// on 5007, and proxies the official Everythingle assets from everythingle.com.
// The shell page gets a local-only entry unlock so a tester reaches the library
// without the production Supabase gate; nothing here is part of `dist` or the
// deployed site. Ctrl+C stops both servers.
import http from 'node:http';
import https from 'node:https';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = path.resolve('dist-bridge');
const shellPort = Number(process.env.QA_SHELL_PORT ?? 5006);
const gustPort = Number(process.env.QA_GUST_PORT ?? 5007);
const unlock = !process.argv.includes('--no-unlock');
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.webp': 'image/webp',
  '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.avif': 'image/avif',
  '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.wasm': 'application/wasm',
};
const UNLOCK = `<script>try{localStorage.setItem('geegle-entry-ok','1')}catch(e){}</script>`;

const build = spawnSync('npx', ['vite', 'build', '--outDir', 'dist-bridge', '--emptyOutDir'], {
  stdio: 'inherit',
  env: { ...process.env, VITE_GUST_APP_ORIGIN: `http://127.0.0.1:${gustPort}`, VITE_GUST_ASSET_ORIGIN: '/gust-assets' },
});
if (build.status !== 0) {
  console.error('\nqa:apps: the bridge build failed; fix the error above and run it again.');
  process.exit(build.status ?? 1);
}

function proxyEverythingle(req, res) {
  const upstream = https.request({
    host: 'everythingle.com',
    path: (req.url ?? '/').replace(/^\/gust-assets/, ''),
    method: req.method ?? 'GET',
    headers: { 'user-agent': 'geegle-local-qa', accept: req.headers.accept ?? '*/*' },
  }, (answer) => {
    const headers = { ...answer.headers };
    delete headers['content-encoding'];
    delete headers['transfer-encoding'];
    res.writeHead(answer.statusCode ?? 502, headers);
    answer.pipe(res);
  });
  upstream.on('error', () => { res.writeHead(502); res.end('Everythingle asset proxy failed'); });
  req.pipe(upstream);
}

function makeServer(withUnlock) {
  return http.createServer((req, res) => {
    const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
    if (url.startsWith('/gust-assets/')) return proxyEverythingle(req, res);
    (async () => {
      const files = [path.join(root, url), path.join(root, url, 'index.html'), path.join(root, `${url}.html`)];
      for (const file of files) {
        try {
          let body = await readFile(file);
          if (withUnlock && unlock && path.basename(file) === 'index.html' && path.extname(file) === '.html') {
            body = body.toString('utf8').replace('</head>', `${UNLOCK}</head>`);
          }
          res.setHeader('Content-Type', types[path.extname(file)] ?? 'application/octet-stream');
          res.writeHead(200);
          res.end(body);
          return;
        } catch { /* next candidate */ }
      }
      res.writeHead(404);
      res.end('Not found');
    })().catch(() => { res.writeHead(500); res.end('Local QA server error'); });
  });
}

const shell = makeServer(true);
const gust = makeServer(false);
let ready = 0;
const started = () => {
  ready += 1;
  if (ready !== 2) return;
  const url = `http://127.0.0.1:${shellPort}/`;
  console.log(`\nGeegle local QA is running.
  Open:            ${url}
  Everythingle:    ${url} → Apps → Everythingle (served from the isolated origin on ${gustPort})
  Krillion:        ${url} → Apps → Krillion (official https://krillion.cc/embed/)
  Entry gate:      ${unlock ? 'unlocked for this local build (localStorage geegle-entry-ok=1; start with --no-unlock to test the real gate)' : 'left enabled; sign in / enter the real password'}
  Accounts:        need VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local before this command is run
  Stop:            Ctrl+C (stops both servers)

First visit: dismiss the one-time library notice (optional: tick "Don't remind me again").
Opening an app may also ask you to sign in: choose "Continue as guest" to test it.
Startup animation: Settings → Startup animation plays the wordmark when it is on.
`);
};
shell.on('error', (error) => {
  console.error(`\nqa:apps: port ${shellPort} is unavailable (${error.code}). Stop the other server or set QA_SHELL_PORT.`);
  process.exit(1);
});
gust.on('error', (error) => {
  console.error(`\nqa:apps: port ${gustPort} is unavailable (${error.code}). Stop the other server or set QA_GUST_PORT.`);
  process.exit(1);
});
shell.listen(shellPort, '127.0.0.1', started);
gust.listen(gustPort, '127.0.0.1', started);

const stop = () => {
  console.log('\nStopping Geegle local QA…');
  shell.close();
  gust.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
