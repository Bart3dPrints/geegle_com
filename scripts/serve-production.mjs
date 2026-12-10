#!/usr/bin/env node
// Production server for Geegle.
//
// A static host cannot serve Everythingle's catalogue artwork: the bundled GUST
// launcher asks this origin for the assets, and everythingle.com does not answer
// with CORS. This server serves the built shell and proxies only
// `/gust-assets/*` to that fixed host. It adds no general-purpose proxy, no
// credentials and no isolation headers (COOP/COEP were measured to break every
// remote destination).
//
//   npm run build
//   HOST=127.0.0.1 PORT=5091 node scripts/serve-production.mjs
//
// Render/Heroku set PORT; bind to 0.0.0.0 there, loopback locally.

import http from 'node:http';
import https from 'node:https';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { createGzip } from 'node:zlib';

const root = resolve(process.cwd(), 'dist');
const port = Number(process.env.PORT ?? 10000);
const host = process.env.HOST ?? '0.0.0.0';
const upstreamHost = 'everythingle.com';
const assetPrefix = '/gust-assets/';

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.webmanifest': 'application/manifest+json',
};

if (!existsSync(join(root, 'index.html'))) {
  console.error(`serve-production: ${join(root, 'index.html')} is missing; run \`npm run build\` first.`);
  process.exit(1);
}

/** Proxy one catalogue asset. The upstream host is fixed; the path is not. */
function proxyAsset(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { allow: 'GET, HEAD', 'content-type': 'text/plain; charset=utf-8' });
    res.end('Method not allowed');
    return;
  }
  const path = (req.url ?? '').slice(assetPrefix.length - 1);
  if (!path.startsWith('/') || path.includes('\0')) {
    res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Bad asset path');
    return;
  }
  const upstream = https.request(
    {
      host: upstreamHost,
      path,
      method: req.method,
      headers: {
        // The asset host serves the same bytes for its own host name; sending
        // its Host avoids a redirect and never forwards Geegle cookies.
        host: upstreamHost,
        accept: req.headers.accept ?? '*/*',
        'user-agent': 'geegle-production/1.0',
      },
      timeout: 20_000,
    },
    (answer) => {
      const headers = { ...answer.headers };
      // The body is not re-encoded; let the browser receive the upstream bytes.
      delete headers['content-encoding'];
      delete headers['transfer-encoding'];
      delete headers.connection;
      headers['x-content-type-options'] = 'nosniff';
      headers['cache-control'] = answer.headers['cache-control'] ?? 'public, max-age=3600';
      // This bridge exists for artwork, fonts and media. Never let an upstream
      // HTML or script document execute on Geegle's origin: a navigated page
      // there would share Geegle's localStorage and session. The CSP is a
      // second layer for SVG, which can carry script when opened directly.
      headers['content-security-policy'] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
      const upstreamType = String(headers['content-type'] ?? '').toLowerCase();
      if (/^(text\/html|application\/xhtml\+xml|text\/javascript|application\/javascript|application\/ecmascript)/.test(upstreamType)) {
        answer.resume();
        res.writeHead(415, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
        res.end('Only inert assets are proxied');
        return;
      }
      res.writeHead(answer.statusCode ?? 502, headers);
      answer.pipe(res);
    },
  );
  upstream.on('timeout', () => upstream.destroy(new Error('upstream timeout')));
  upstream.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
    }
    res.end('Everythingle asset proxy failed');
  });
  req.pipe(upstream);
}

/** Serve one file from dist; null when it is not a file. */
function fileFor(urlPath) {
  const decoded = decodeURIComponent(urlPath.split('?')[0]);
  if (decoded.includes('\0')) return null;
  const candidate = normalize(join(root, decoded));
  if (!candidate.startsWith(`${root}/`) && candidate !== root) return null;
  try {
    if (statSync(candidate).isFile()) return candidate;
  } catch {
    /* fall through */
  }
  return null;
}

function cacheFor(file) {
  const relative = file.slice(root.length);
  if (relative.startsWith('/assets/')) return 'public, max-age=31536000, immutable';
  if (relative.endsWith('.html')) return 'public, max-age=0, s-maxage=300, must-revalidate';
  return 'public, max-age=3600';
}

function sendFile(req, res, file) {
  const stats = statSync(file);
  const mime = types[extname(file).toLowerCase()] ?? 'application/octet-stream';
  const compressible = /^(text\/|application\/(javascript|json|manifest\+json|xml)|image\/svg)/.test(mime);
  const gzip = req.method === 'GET' && compressible && /\bgzip\b/i.test(req.headers['accept-encoding'] ?? '');
  const headers = {
    'content-type': mime,
    'cache-control': cacheFor(file),
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
  };
  if (gzip) {
    // The bundled Everythingle shell is 3.7 MB of inline HTML. Compression is
    // transport work only; it does not change the bytes the player executes.
    headers['content-encoding'] = 'gzip';
    headers.vary = 'accept-encoding';
  } else {
    headers['content-length'] = stats.size;
  }
  res.writeHead(200, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = createReadStream(file);
  stream.on('error', () => res.destroy());
  if (gzip) {
    const zip = createGzip();
    zip.on('error', () => res.destroy());
    stream.pipe(zip).pipe(res);
  } else {
    stream.pipe(res);
  }
}

const server = http.createServer((req, res) => {
  if ((req.url ?? '').startsWith(assetPrefix)) {
    proxyAsset(req, res);
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { allow: 'GET, HEAD', 'content-type': 'text/plain; charset=utf-8' });
    res.end('Method not allowed');
    return;
  }
  const urlPath = (req.url ?? '/').split('?')[0];
  const exact = fileFor(urlPath === '/' ? '/index.html' : urlPath);
  if (exact) {
    sendFile(req, res, exact);
    return;
  }
  // Client-side routes only. A missing file (including a missing app page)
  // stays a 404 instead of being replaced by the shell with a 200.
  const extension = extname(urlPath);
  if (!extension) {
    const shell = join(root, 'index.html');
    if (existsSync(shell)) {
      sendFile(req, res, shell);
      return;
    }
  }
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
  res.end('Not found');
});

server.listen(port, host, () => {
  console.log(`Geegle production server listening on http://${host}:${port}/`);
  console.log(`  static root: ${root}`);
  console.log(`  asset proxy: ${assetPrefix}* -> https://${upstreamHost}/`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
